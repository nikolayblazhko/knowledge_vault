import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import type pg from 'pg';
import { query, withTransaction } from './db.js';
import { gitBlobSha } from './crypto.js';
import { readFileInside, walkFiles, writeFileInside } from './files.js';

const FRONTMATTER_RE = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?/;
const PUBLISH_LINE_RE = /^\s*publish\s*:/;
const WIKILINK_RE = /\[\[([^[\]|#]+)(?:#[^[\]|]*)?(?:\|([^[\]]*))?\]\]/g;

export type ParsedNote = {
  path: string;
  title: string;
  frontmatter: Record<string, unknown>;
  body: string;
  blobSha: string;
  content: string;
  links: string[];
};

function splitFrontmatter(content: string): {
  frontmatter: Record<string, unknown>;
  body: string;
} {
  const match = content.match(FRONTMATTER_RE);
  if (!match) return { frontmatter: {}, body: content };

  let frontmatter: Record<string, unknown> = {};
  try {
    const parsed = parseYaml(match[1] ?? '');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      frontmatter = parsed as Record<string, unknown>;
    }
  } catch {
    frontmatter = {};
  }
  return { frontmatter, body: content.slice(match[0].length) };
}

function extractTitle(content: string, frontmatter: Record<string, unknown>, filePath: string): string {
  const fmTitle = frontmatter.title;
  if (typeof fmTitle === 'string' && fmTitle.trim()) return fmTitle.trim();

  const heading = content.match(/^#\s+(.+)$/m);
  if (heading?.[1]) return heading[1].trim();

  const base = path.basename(filePath).replace(/\.md$/i, '');
  return base || 'Без названия';
}

function extractLinks(body: string): string[] {
  const links = new Set<string>();
  for (const match of body.matchAll(WIKILINK_RE)) {
    const target = match[1]?.trim();
    if (target) links.add(target);
  }
  return [...links];
}

/**
 * Set the `publish` flag without reformatting the rest of the YAML block. The
 * key is added at the top of the frontmatter, and removing the last key drops
 * an empty block entirely so unpublished notes stay plain Markdown.
 */
export function setPublishFlag(content: string, published: boolean): string {
  const bom = content.startsWith('\uFEFF') ? '\uFEFF' : '';
  const source = bom ? content.slice(1) : content;
  const match = source.match(FRONTMATTER_RE);

  if (match) {
    const eol = match[0].includes('\r\n') ? '\r\n' : '\n';
    const lines = (match[1] ?? '').split(/\r?\n/).filter((line) => !PUBLISH_LINE_RE.test(line));
    if (published) lines.unshift('publish: true');
    const rest = source.slice(match[0].length);
    if (lines.every((line) => !line.trim())) return bom + rest;
    return `${bom}---${eol}${lines.join(eol)}${eol}---${eol}${rest}`;
  }

  if (!published) return content;
  const rest = source.replace(/^(?:\r?\n)+/, '');
  return `${bom}---${eolFor(source)}publish: true${eolFor(source)}---${eolFor(source)}${rest}`;
}

function eolFor(content: string): string {
  return content.includes('\r\n') ? '\r\n' : '\n';
}

export function parseNote(content: string, filePath: string): ParsedNote {
  const { frontmatter, body } = splitFrontmatter(content);
  return {
    path: filePath,
    title: extractTitle(content, frontmatter, filePath),
    frontmatter,
    body,
    blobSha: gitBlobSha(content),
    content,
    links: extractLinks(body),
  };
}

export async function parseNoteFile(root: string, relativePath: string): Promise<ParsedNote> {
  const content = await readFileInside(root, relativePath);
  return parseNote(content, relativePath);
}

async function upsertNote(
  client: pg.PoolClient,
  vaultId: string,
  note: ParsedNote,
): Promise<void> {
  await client.query(
    `insert into notes (id, vault_id, path, title, frontmatter, body, blob_sha, updated_at)
     values (gen_random_uuid(), $1, $2, $3, $4, $5, $6, now())
     on conflict (vault_id, path) do update
       set title = excluded.title,
           frontmatter = excluded.frontmatter,
           body = excluded.body,
           blob_sha = excluded.blob_sha,
           updated_at = now()`,
    [vaultId, note.path, note.title, JSON.stringify(note.frontmatter), note.body, note.blobSha],
  );

  await client.query('delete from links where vault_id = $1 and src_path = $2', [
    vaultId,
    note.path,
  ]);
  for (const target of note.links) {
    await client.query(
      'insert into links (vault_id, src_path, target_path, kind) values ($1, $2, $3, $4)',
      [vaultId, note.path, target, 'wiki'],
    );
  }
}

export async function indexVault(
  vaultId: string,
  root: string,
): Promise<{ notes: number; files: number }> {
  const files = await walkFiles(root);
  const markdownFiles = files.filter((file) => /\.md$/i.test(file));

  const parsed: ParsedNote[] = [];
  for (const relativePath of markdownFiles) {
    try {
      parsed.push(await parseNoteFile(root, relativePath));
    } catch {
      // Skip unreadable or non-UTF8 files; the rest of the vault still indexes.
    }
  }

  await withTransaction(async (client) => {
    for (const note of parsed) {
      await upsertNote(client, vaultId, note);
    }
    await client.query(
      'delete from notes where vault_id = $1 and not (path = any($2::text[]))',
      [vaultId, parsed.map((note) => note.path)],
    );
    await client.query(
      'delete from links where vault_id = $1 and not (src_path = any($2::text[]))',
      [vaultId, parsed.map((note) => note.path)],
    );
    await client.query('update vaults set last_synced_at = now() where id = $1', [vaultId]);
  });

  return { notes: parsed.length, files: files.length };
}

export async function indexNote(
  vaultId: string,
  root: string,
  relativePath: string,
): Promise<ParsedNote> {
  const note = await parseNoteFile(root, relativePath);
  await withTransaction(async (client) => {
    await upsertNote(client, vaultId, note);
  });
  return note;
}

export async function writeNote(
  root: string,
  relativePath: string,
  body: string,
): Promise<void> {
  await writeFileInside(root, relativePath, body);
}

export async function noteByPath(
  vaultId: string,
  relativePath: string,
): Promise<{
  id: string;
  path: string;
  title: string;
  body: string;
  frontmatter: Record<string, unknown>;
  blobSha: string;
  updatedAt: string;
} | null> {
  const result = await query<{
    id: string;
    path: string;
    title: string;
    body: string;
    frontmatter: Record<string, unknown>;
    blobSha: string;
    updatedAt: string;
  }>(
    `select id, path, title, body, frontmatter, blob_sha as "blobSha", updated_at as "updatedAt"
       from notes where vault_id = $1 and path = $2`,
    [vaultId, relativePath],
  );
  return result.rows[0] ?? null;
}

/** Paths of notes whose frontmatter carries `publish: true`. */
export async function publishedForVault(vaultId: string): Promise<Set<string>> {
  const result = await query<{ path: string }>(
    `select path from notes
      where vault_id = $1
        and path like '%.md'
        and lower(coalesce(frontmatter->>'publish', '')) = 'true'`,
    [vaultId],
  );
  return new Set(result.rows.map((row) => row.path));
}

export async function titlesForVault(vaultId: string): Promise<Map<string, string>> {
  const result = await query<{ path: string; title: string }>(
    'select path, title from notes where vault_id = $1',
    [vaultId],
  );
  return new Map(result.rows.map((row) => [row.path, row.title]));
}

export async function noteTypesForVault(vaultId: string): Promise<Map<string, string>> {
  const result = await query<{ path: string; noteType: string | null }>(
    "select path, frontmatter->>'type' as \"noteType\" from notes where vault_id = $1",
    [vaultId],
  );
  return new Map(
    result.rows
      .filter((row) => Boolean(row.noteType))
      .map((row) => [row.path, row.noteType as string]),
  );
}
