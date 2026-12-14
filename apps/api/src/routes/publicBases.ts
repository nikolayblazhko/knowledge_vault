import type { FastifyInstance } from 'fastify';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { z } from 'zod';
import { one } from '../db.js';
import { HttpError, parseInput } from '../http.js';
import { logAudit, requireUser, requireVaultAccess } from '../auth.js';
import { mimeFor, resolveInside } from '../files.js';
import { vaultDir } from '../storage.js';
import { slugify } from '../slug.js';
import {
  buildSections,
  ensurePublicBase,
  getPublicBase,
  loadVaultNotes,
  publicAssets,
  type PublicBaseRow,
  type PublicNoteRow,
  type PublicSection,
} from '../publicBase.js';

const baseSchema = z.object({
  title: z.string().trim().min(1, 'Укажите название базы').max(120),
  description: z.string().trim().max(600).default(''),
  slug: z.string().trim().max(48).optional(),
});

type BaseInput = {
  title: string;
  description: string;
  slug?: string;
};

type PublishedBase = PublicBaseRow & { workspaceName: string; vaultName: string };

async function publishedBySlug(slug: string): Promise<PublishedBase> {
  const row = await one<PublishedBase>(
    `select pb.id, pb.vault_id as "vaultId", pb.workspace_id as "workspaceId", pb.slug,
            pb.enabled, pb.title, pb.description, pb.published_at as "publishedAt",
            pb.updated_at as "updatedAt", w.name as "workspaceName", v.name as "vaultName"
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
  };
}

/** Owner-facing payload: publication settings plus the current repository size. */
async function ownerPayload(vaultId: string, workspaceId: string, vaultName: string) {
  const base = await ensurePublicBase(vaultId, workspaceId, vaultName);
  const notes = await loadVaultNotes(vaultId);
  return {
    base: {
      slug: base.slug,
      enabled: base.enabled,
      title: base.title || vaultName,
      description: base.description,
      publishedAt: base.publishedAt,
      updatedAt: base.updatedAt,
      notesCount: notes.length,
      sectionsCount: buildSections(notes).length,
      urlPath: `/pub/${base.slug}`,
    },
  };
}

export default async function publicBaseRoutes(app: FastifyInstance) {
  app.get('/public/:slug', async (request) => {
    const { slug } = request.params as { slug: string };
    const row = await publishedBySlug(slug);
    const notes = await loadVaultNotes(row.vaultId);
    const sections = buildSections(notes);
    return { base: baseMeta(row, sections, notes), sections };
  });

  app.get('/public/:slug/note', async (request) => {
    const { slug } = request.params as { slug: string };
    const { path: notePath } = request.query as { path?: string };
    if (!notePath) throw new HttpError(400, 'Путь не указан', 'path_required');

    const row = await publishedBySlug(slug);
    const notes = await loadVaultNotes(row.vaultId);
    const sections = buildSections(notes);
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

    await one(
      `update public_bases
          set title = $2, description = $3, slug = $4, updated_at = now()
        where vault_id = $1`,
      [vaultId, body.title, body.description, slug],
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
