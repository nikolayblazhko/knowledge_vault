import type { FastifyInstance } from 'fastify';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { z } from 'zod';
import { one, query } from '../db.js';
import { HttpError, parseInput } from '../http.js';
import { logAudit, requireUser, requireVaultAccess } from '../auth.js';
import { mimeFor, resolveInside } from '../files.js';
import { normalizeStructurePath } from '../structure.js';
import { vaultDir } from '../storage.js';
import { slugify } from '../slug.js';
import { noteByPath, publishedForVault } from '../indexer.js';
import {
  buildSections,
  ensurePublicBase,
  getPublicBase,
  homePathFor,
  loadVaultNotes,
  publicAssets,
  vaultNoteStats,
  type NewNotesMode,
  type PublicBaseRow,
  type PublicNoteRow,
  type PublicSection,
} from '../publicBase.js';

const baseSchema = z.object({
  title: z.string().trim().min(1, 'Укажите название базы').max(120),
  description: z.string().trim().max(600).default(''),
  slug: z.string().trim().max(48).optional(),
  homePath: z.string().trim().max(1000).nullable().optional(),
  newNotesMode: z.enum(['closed', 'folder']).optional(),
  folderPaths: z.array(z.string().trim().min(1).max(1000)).max(100).optional(),
});

type BaseInput = {
  title: string;
  description: string;
  slug?: string;
  homePath?: string | null;
  newNotesMode?: NewNotesMode;
  folderPaths?: string[];
};

type PublishedBase = PublicBaseRow & { workspaceName: string; vaultName: string };

async function publishedBySlug(slug: string): Promise<PublishedBase> {
  const row = await one<PublishedBase>(
    `select pb.id, pb.vault_id as "vaultId", pb.workspace_id as "workspaceId", pb.slug,
            pb.enabled, pb.title, pb.description, pb.home_path as "homePath",
            pb.new_notes_mode as "newNotesMode", pb.folder_paths as "folderPaths",
            pb.published_at as "publishedAt", pb.updated_at as "updatedAt",
            w.name as "workspaceName", v.name as "vaultName"
       from public_bases pb
       join workspaces w on w.id = pb.workspace_id
       join vaults v on v.id = pb.vault_id
      where pb.slug = $1`,
    [slug],
  );
  if (!row || !row.enabled) {
    throw new HttpError(404, 'Публичная база не найдена', 'public_base_not_found');
  }
  return row;
}

function cleanSnippet(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/<<|>>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function latestUpdate(row: PublicBaseRow, notes: PublicNoteRow[]): string {
  let latest = new Date(row.updatedAt).getTime();
  for (const note of notes) {
    latest = Math.max(latest, new Date(note.updatedAt).getTime());
  }
  return new Date(latest).toISOString();
}

function baseMeta(row: PublishedBase, sections: PublicSection[], notes: PublicNoteRow[]) {
  return {
    slug: row.slug,
    title: row.title || row.vaultName,
    description: row.description,
    updatedAt: latestUpdate(row, notes),
    workspaceName: row.workspaceName,
    vaultName: row.vaultName,
    notesCount: notes.length,
    sectionsCount: sections.length,
    homePath: homePathFor(row),
  };
}

/** Owner-facing payload: publication settings plus the current repository size. */
async function ownerPayload(vaultId: string, workspaceId: string, vaultName: string) {
  const base = await ensurePublicBase(vaultId, workspaceId, vaultName);
  const notes = await loadVaultNotes(vaultId);
  const stats = await vaultNoteStats(vaultId);
  const homePath = homePathFor(base);
  return {
    base: {
      slug: base.slug,
      enabled: base.enabled,
      title: base.title || vaultName,
      description: base.description,
      homePath: base.homePath,
      newNotesMode: base.newNotesMode,
      folderPaths: base.folderPaths,
      publishedAt: base.publishedAt,
      updatedAt: base.updatedAt,
      notesCount: notes.length,
      totalNotesCount: stats.total,
      sectionsCount: buildSections(notes, homePath).length,
      urlPath: `/pub/${base.slug}`,
    },
  };
}

export default async function publicBaseRoutes(app: FastifyInstance) {
  app.get('/public/:slug', async (request) => {
    const { slug } = request.params as { slug: string };
    const row = await publishedBySlug(slug);
    const notes = await loadVaultNotes(row.vaultId);
    const homePath = homePathFor(row);
    const sections = buildSections(notes, homePath);
    const home = notes.find((note) => note.path === homePath) ?? null;
    return { base: baseMeta(row, sections, notes), sections, home };
  });

  app.get('/public/:slug/note', async (request) => {
    const { slug } = request.params as { slug: string };
    const { path: notePath } = request.query as { path?: string };
    if (!notePath) throw new HttpError(400, 'Путь не указан', 'path_required');

    const row = await publishedBySlug(slug);
    const notes = await loadVaultNotes(row.vaultId);
    const sections = buildSections(notes, homePathFor(row));
    const flat = sections.flatMap((section) => section.notes);
    const ref = flat.find((note) => note.path === notePath);
    if (!ref) throw new HttpError(404, 'Заметка не найдена', 'public_note_not_found');

    const note = notes.find((entry) => entry.id === ref.id);
    const section = sections.find((entry) => entry.notes.some((item) => item.id === ref.id));
    if (!note || !section) throw new HttpError(404, 'Заметка не найдена', 'public_note_not_found');

    const index = flat.findIndex((item) => item.id === ref.id);
    return {
      base: baseMeta(row, sections, notes),
      sections,
      section,
      note,
      prev: index > 0 ? flat[index - 1] : null,
      next: index >= 0 && index < flat.length - 1 ? flat[index + 1] : null,
    };
  });

  app.get('/public/:slug/raw', async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const { path: rawPath } = request.query as { path?: string };
    if (!rawPath) throw new HttpError(400, 'Путь не указан', 'path_required');

    const row = await publishedBySlug(slug);
    const notes = new Map((await loadVaultNotes(row.vaultId)).map((note) => [note.id, note]));
    if (!publicAssets(notes).has(rawPath)) {
      throw new HttpError(404, 'Файл не найден', 'not_found');
    }

    const dir = vaultDir(row.vaultId);
    const absolute = resolveInside(dir, rawPath);
    const stat = await fs.stat(absolute).catch(() => null);
    if (!stat?.isFile()) throw new HttpError(404, 'Файл не найден', 'not_found');

    const mime = mimeFor(absolute);
    const inlineSafe = /^(image\/(png|jpeg|gif|webp|avif)|application\/pdf|video\/|audio\/|text\/plain)/.test(
      mime,
    );
    if (!inlineSafe) reply.header('content-disposition', 'attachment');
    reply.header('cache-control', 'public, max-age=300');
    reply.header('x-content-type-options', 'nosniff');
    reply.header('content-security-policy', "default-src 'none'; sandbox");
    return reply.type(mime).send(createReadStream(absolute));
  });

  app.get('/public/:slug/search', async (request) => {
    const { slug } = request.params as { slug: string };
    const row = await publishedBySlug(slug);
    const raw = String((request.query as { q?: string }).q ?? '').trim();
    if (raw.length < 2) return { results: [], query: raw };
    if (raw.length > 200) throw new HttpError(400, 'Слишком длинный запрос', 'query_too_long');

    const result = await query<{ path: string; title: string; snippet: string }>(
      `with q as (
         select plainto_tsquery('russian', public.vault_lower($2)) ||
                plainto_tsquery('english', public.vault_lower($2)) as tsq,
                public.vault_lower($2) as needle
       )
       select n.path, n.title,
              ts_headline(
                'russian', left(n.body, 1200), q.tsq,
                'MaxFragments=1,MinWords=2,MaxWords=22,StartSel=<<,StopSel=>>'
              ) as snippet,
              ts_rank_cd(n.search_vector, q.tsq) as rank
         from notes n, q
        where n.vault_id = $1
          and n.path like '%.md'
          and lower(coalesce(n.frontmatter->>'publish', '')) = 'true'
          and (n.search_vector @@ q.tsq or public.vault_lower(n.title) like '%' || q.needle || '%')
        order by rank desc, n.title asc
        limit 20`,
      [row.vaultId, raw],
    );

    const notes = await loadVaultNotes(row.vaultId);
    const sections = buildSections(notes, homePathFor(row));
    const sectionByPath = new Map(
      sections.flatMap((section) => section.notes.map((note) => [note.path, section.title] as const)),
    );
    return {
      results: result.rows.map((hit) => ({
        path: hit.path,
        title: hit.title,
        snippet: cleanSnippet(hit.snippet),
        section: sectionByPath.get(hit.path) ?? null,
      })),
      query: raw,
    };
  });

  app.get('/vaults/:vaultId/site', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const access = await requireVaultAccess(user.id, vaultId, 'viewer');
    const base = await getPublicBase(vaultId);
    const stats = await vaultNoteStats(vaultId);
    const publishedPaths = [...(await publishedForVault(vaultId))];
    if (!base) return { site: null, publishedPaths, stats };
    return {
      site: {
        slug: base.slug,
        title: base.title || access.name,
        enabled: base.enabled,
        urlPath: `/pub/${base.slug}`,
        homePath: homePathFor(base),
        newNotesMode: base.newNotesMode,
        folderPaths: base.folderPaths,
      },
      publishedPaths,
      stats,
    };
  });

  app.get('/vaults/:vaultId/public', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const access = await requireVaultAccess(user.id, vaultId, 'admin');
    return ownerPayload(vaultId, access.workspaceId, access.name);
  });

  app.put('/vaults/:vaultId/public', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const access = await requireVaultAccess(user.id, vaultId, 'admin');
    const body = parseInput(baseSchema, request.body) as BaseInput;

    const base = await ensurePublicBase(vaultId, access.workspaceId, access.name);
    let slug = base.slug;
    if (body.slug !== undefined && body.slug !== base.slug) {
      const wanted = slugify(body.slug, 40);
      if (!wanted) throw new HttpError(400, 'Укажите адрес базы', 'bad_slug');
      if (await one('select 1 from public_bases where slug = $1 and vault_id <> $2', [wanted, vaultId])) {
        throw new HttpError(409, 'Этот адрес уже занят', 'slug_taken');
      }
      slug = wanted;
    }

    let homePath = base.homePath;
    if (body.homePath !== undefined) {
      if (!body.homePath) {
        homePath = null;
      } else {
        const normalized = normalizeStructurePath(body.homePath);
        if (!/\.md$/i.test(normalized)) {
          throw new HttpError(400, 'Главная страница должна быть markdown-заметкой', 'home_not_markdown');
        }
        if (!(await noteByPath(vaultId, normalized))) {
          throw new HttpError(400, 'Главная страница не найдена', 'home_not_found');
        }
        homePath = normalized;
      }
    }

    let folderPaths = base.folderPaths;
    if (body.folderPaths !== undefined) {
      folderPaths = [...new Set(body.folderPaths.map(normalizeStructurePath))];
      for (const folder of folderPaths) {
        const isDir = await fs
          .stat(resolveInside(vaultDir(vaultId), folder))
          .then((stat) => stat.isDirectory())
          .catch(() => false);
        if (!isDir) throw new HttpError(400, `Папка не найдена: ${folder}`, 'folder_not_found');
      }
    }
    const newNotesMode = body.newNotesMode ?? base.newNotesMode;
    if (newNotesMode === 'folder' && folderPaths.length === 0) {
      throw new HttpError(400, 'Выберите хотя бы одну папку для новых заметок', 'folder_required');
    }

    await one(
      `update public_bases
          set title = $2, description = $3, slug = $4, home_path = $5,
              new_notes_mode = $6, folder_paths = $7::text[], updated_at = now()
        where vault_id = $1`,
      [vaultId, body.title, body.description, slug, homePath, newNotesMode, folderPaths],
    );
    await logAudit(request, user.id, 'public.update', 'vault', { vaultId, slug }, access.workspaceId);
    return ownerPayload(vaultId, access.workspaceId, access.name);
  });

  app.post('/vaults/:vaultId/public/publish', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const access = await requireVaultAccess(user.id, vaultId, 'admin');
    const base = await ensurePublicBase(vaultId, access.workspaceId, access.name);

    await one(
      `update public_bases
          set enabled = true, published_at = now(), updated_at = now()
        where vault_id = $1`,
      [vaultId],
    );
    await logAudit(request, user.id, 'public.publish', 'vault', { vaultId, slug: base.slug }, access.workspaceId);
    return ownerPayload(vaultId, access.workspaceId, access.name);
  });

  app.post('/vaults/:vaultId/public/unpublish', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const access = await requireVaultAccess(user.id, vaultId, 'admin');
    const base = await getPublicBase(vaultId);
    if (base) {
      await one('update public_bases set enabled = false, updated_at = now() where vault_id = $1', [
        vaultId,
      ]);
      await logAudit(
        request,
        user.id,
        'public.unpublish',
        'vault',
        { vaultId, slug: base.slug },
        access.workspaceId,
      );
    }
    return ownerPayload(vaultId, access.workspaceId, access.name);
  });
}
