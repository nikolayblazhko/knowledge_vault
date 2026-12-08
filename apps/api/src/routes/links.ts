import type { FastifyInstance } from 'fastify';
import { one, query } from '../db.js';
import { HttpError } from '../http.js';
import { requireUser, requireVaultAccess } from '../auth.js';

type NoteRow = {
  path: string;
  title: string;
  body: string;
};

type LinkRow = {
  srcPath: string;
  targetPath: string;
  title: string;
  body: string;
};

type LinkItem = {
  path: string;
  title: string;
  snippet: string;
  line: number;
};

function noteBasename(path: string): string {
  const file = path.split('/').pop() ?? path;
  return file.replace(/\.md$/i, '');
}

function excerpt(text: string, needle: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  const index = clean.toLowerCase().indexOf(needle.toLowerCase());
  if (index < 0) return clean.slice(0, 180) + (clean.length > 180 ? '…' : '');

  const start = Math.max(0, index - 70);
  const end = Math.min(clean.length, index + needle.length + 110);
  return `${start > 0 ? '…' : ''}${clean.slice(start, end)}${end < clean.length ? '…' : ''}`;
}

function lineAt(text: string, index: number): number {
  return text.slice(0, Math.max(0, index)).split('\n').length;
}

function linkExcerpt(body: string, targetPath: string): { snippet: string; line: number } {
  const candidates = new Set([
    targetPath,
    targetPath.replace(/\.md$/i, ''),
    targetPath.split('/').pop() ?? targetPath,
  ]);

  for (const match of body.matchAll(/\[\[([^\]|#]+)/g)) {
    const target = (match[1] ?? '').trim();
    if (!target) continue;
    if (candidates.has(target) || candidates.has(target.replace(/\.md$/i, ''))) {
      return {
        snippet: excerpt(body, match[0]),
        line: lineAt(body, match.index ?? 0),
      };
    }
  }

  const fallback = body.indexOf('[[');
  return {
    snippet: excerpt(body, '[['),
    line: lineAt(body, fallback >= 0 ? fallback : 0),
  };
}

export default async function linksRoutes(app: FastifyInstance) {
  app.get('/vaults/:vaultId/note/links', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    await requireVaultAccess(user.id, vaultId, 'viewer');

    const notePath = String((request.query as { path?: string }).path ?? '').trim();
    if (!notePath) throw new HttpError(400, 'Путь не указан', 'path_required');
    if (!/\.md$/i.test(notePath)) {
      throw new HttpError(400, 'Связи доступны только для markdown-заметок', 'not_markdown');
    }

    const note = await one<NoteRow>(
      'select path, title, body from notes where vault_id = $1 and path = $2',
      [vaultId, notePath],
    );
    if (!note) throw new HttpError(404, 'Заметка не найдена', 'note_not_found');

    const rows = await query<{ path: string }>('select path from notes where vault_id = $1', [
      vaultId,
    ]);

    const base = noteBasename(note.path);
    const basenameCount = rows.rows.reduce((count, row) => {
      return row.path && noteBasename(row.path) === base ? count + 1 : count;
    }, 0);

    const pathWithoutExtension = note.path.replace(/\.md$/i, '');
    const accepted = new Set<string>([note.path]);

    // Explicit paths are unambiguous; a bare basename is only accepted when
    // exactly one note in the vault has it.
    if (pathWithoutExtension.includes('/')) accepted.add(pathWithoutExtension);
    if (basenameCount === 1) accepted.add(base);

    const links = await query<LinkRow>(
      `select l.src_path as "srcPath", l.target_path as "targetPath", n.title, n.body
         from links l
         join notes n on n.vault_id = l.vault_id and n.path = l.src_path
        where l.vault_id = $1 and l.src_path <> $2 and l.target_path = any($3::text[])`,
      [vaultId, note.path, [...accepted]],
    );

    const seen = new Set<string>();
    const backlinks: LinkItem[] = [];
    for (const row of links.rows) {
      if (seen.has(row.srcPath)) continue;
      seen.add(row.srcPath);
      const excerpt = linkExcerpt(row.body, row.targetPath);
      backlinks.push({
        path: row.srcPath,
        title: row.title || noteBasename(row.srcPath),
        snippet: excerpt.snippet,
        line: excerpt.line,
      });
    }
    backlinks.sort((a, b) => a.title.localeCompare(b.title, 'ru'));

    const needle = (note.title || base).trim();
    const mentions: LinkItem[] = [];
    if (needle.length >= 3) {
      const mentionRows = await query<NoteRow>(
        `select path, title, body
           from notes
          where vault_id = $1 and path <> $2
            and strpos(public.vault_lower(body), public.vault_lower($3)) > 0
          limit 40`,
        [vaultId, note.path, needle],
      );

      for (const row of mentionRows.rows) {
        if (seen.has(row.path)) continue;
        if (row.title.toLowerCase().includes(needle.toLowerCase())) continue;

        let linksByBase = false;
        for (const match of row.body.matchAll(/\[\[([^\]|#]+)/g)) {
          const target = (match[1] ?? '').trim().replace(/\.md$/i, '');
          if (target === base || target.endsWith(`/${base}`) || target === pathWithoutExtension) {
            linksByBase = true;
            break;
          }
        }
        if (linksByBase) continue;
        const index = row.body.toLowerCase().indexOf(needle.toLowerCase());
        mentions.push({
          path: row.path,
          title: row.title || noteBasename(row.path),
          snippet: excerpt(row.body, needle),
          line: lineAt(row.body, index >= 0 ? index : 0),
        });
      }
      mentions.sort((a, b) => a.title.localeCompare(b.title, 'ru'));
    }

    return {
      path: note.path,
      backlinks: backlinks.slice(0, 100),
      mentions: mentions.slice(0, 50),
    };
  });
}
