import type { FastifyInstance } from 'fastify';
import crypto from 'node:crypto';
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
  ensurePublicBase,
  flattenNotes,
  getPublicBase,
  loadVaultNotes,
  publicAssets,
  publicDoc,
  resolveDoc,
  visibleDoc,
  type PublicBaseRow,
  type PublicDoc,
  type PublicNoteRow,
} from '../publicBase.js';

const noteRefSchema = z.object({
  id: z.string().uuid(),
  description: z.string().trim().max(400).default(''),
});

const sectionSchema = z.object({
  id: z.string().trim().max(64).optional(),
  title: z.string().trim().min(1, 'Укажите название раздела').max(120),
  description: z.string().trim().max(400).default(''),
  notes: z.array(noteRefSchema).max(500).default([]),
});

const docSchema = z.object({
  title: z.string().trim().min(1, 'Укажите название базы').max(120),
  description: z.string().trim().max(600).default(''),
  slug: z.string().trim().max(48).optional(),
  sections: z.array(sectionSchema).max(40).default([]),
});

type DocInput = {
  title: string;
  description: string;
  slug?: string;
  sections: Array<{
    id?: string;
    title: string;
    description: string;
    notes: Array<{ id: string; description: string }>;
  }>;
};

type PublishedBase = PublicBaseRow & { workspaceName: string; vaultName: string };

async function publishedBySlug(slug: string): Promise<PublishedBase> {
  const row = await one<PublishedBase>(
    `select pb.id, pb.vault_id as "vaultId", pb.workspace_id as "workspaceId", pb.slug,
            pb.enabled, pb.draft, pb.published, pb.published_at as "publishedAt",
            pb.updated_at as "updatedAt", w.name as "workspaceName", v.name as "vaultName"
       from public_bases pb
       join workspaces w on w.id = pb.workspace_id
       join vaults v on v.id = pb.vault_id
      where pb.slug = $1`,
    [slug],
  );
  if (!row || !row.enabled || !row.published) {
    throw new HttpError(404, 'Публичная база не найдена', 'public_base_not_found');
  }
  return row;
}

function baseMeta(row: PublishedBase, doc: PublicDoc) {
  return {
    slug: row.slug,
    title: doc.title || row.vaultName,
    description: doc.description,
    publishedAt: row.publishedAt,
    workspaceName: row.workspaceName,
    vaultName: row.vaultName,
    notesCount: flattenNotes(doc).length,
    sectionsCount: doc.sections.length,
  };
}

async function notesMap(vaultId: string): Promise<Map<string, PublicNoteRow>> {
  const rows = await loadVaultNotes(vaultId);
  return new Map(rows.map((row) => [row.id, row]));
}

/** Owner-facing payload: draft, last published snapshot and the note inventory. */
async function ownerPayload(vaultId: string, workspaceId: string, vaultName: string) {
  const base = await ensurePublicBase(vaultId, workspaceId, vaultName);
  const notes = await notesMap(vaultId);
  const draft = resolveDoc(publicDoc(base.draft), notes);
  const published = base.published ? resolveDoc(publicDoc(base.published), notes) : null;
  return {
    base: {
      slug: base.slug,
      enabled: base.enabled,
      publishedAt: base.publishedAt,
      updatedAt: base.updatedAt,
      hasPublished: Boolean(base.published),
      urlPath: `/pub/${base.slug}`,
    },
    draft,
    published,
    notes: Array.from(notes.values()).map((note) => ({
      id: note.id,
      path: note.path,
      title: note.title,
      updatedAt: note.updatedAt,
    })),
  };
}

export default async function publicBaseRoutes(app: FastifyInstance) {
  app.get('/public/:slug', async (request) => {
    const { slug } = request.params as { slug: string };
    const row = await publishedBySlug(slug);
    const doc = visibleDoc(publicDoc(row.published));
    return { base: baseMeta(row, doc), sections: doc.sections };
  });

  app.get('/public/:slug/note', async (request) => {
    const { slug } = request.params as { slug: string };
    const { path: notePath } = request.query as { path?: string };
    if (!notePath) throw new HttpError(400, 'Путь не указан', 'path_required');

    const row = await publishedBySlug(slug);
    const doc = visibleDoc(publicDoc(row.published));
    const flat = flattenNotes(doc);
    const ref = flat.find((note) => note.path === notePath);
    if (!ref) throw new HttpError(404, 'Заметка не найдена', 'public_note_not_found');

    const note = await one<PublicNoteRow>(
      `select id, path, title, body, updated_at as "updatedAt"
         from notes where id = $1 and vault_id = $2`,
      [ref.id, row.vaultId],
    );
    if (!note) throw new HttpError(404, 'Заметка не найдена', 'public_note_not_found');

    const index = flat.findIndex((item) => item.id === ref.id);
    const section = doc.sections.find((entry) => entry.notes.some((item) => item.id === ref.id));
    return {
      base: baseMeta(row, doc),
      sections: doc.sections,
      section: section ? { id: section.id, title: section.title } : null,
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
    const doc = visibleDoc(publicDoc(row.published));
    const notes = await notesMap(row.vaultId);
    if (!publicAssets(doc, notes).has(rawPath)) {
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
    const body = parseInput(docSchema, request.body) as unknown as DocInput;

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

    const notes = await notesMap(vaultId);
    const resolved = resolveDoc(
      {
        title: body.title,
        description: body.description,
        sections: body.sections.map((section) => ({
          id: section.id || crypto.randomUUID(),
          title: section.title,
          description: section.description,
          notes: section.notes.map((note) => ({
            id: note.id,
            path: '',
            title: '',
            description: note.description,
          })),
        })),
      },
      notes,
    );

    await one(
      `update public_bases
          set draft = $2, title = $3, description = $4, slug = $5, updated_at = now()
        where vault_id = $1`,
      [vaultId, resolved, resolved.title, resolved.description, slug],
    );
    await logAudit(request, user.id, 'public.draft', 'vault', { vaultId, slug }, access.workspaceId);
    return ownerPayload(vaultId, access.workspaceId, access.name);
  });

  app.post('/vaults/:vaultId/public/publish', async (request) => {
    const user = await requireUser(request);
    const { vaultId } = request.params as { vaultId: string };
    const access = await requireVaultAccess(user.id, vaultId, 'admin');
    const base = await ensurePublicBase(vaultId, access.workspaceId, access.name);

    const notes = await notesMap(vaultId);
    const resolved = visibleDoc(resolveDoc(publicDoc(base.draft), notes));
    if (flattenNotes(resolved).length === 0) {
      throw new HttpError(400, 'Добавьте хотя бы одну заметку', 'public_base_empty');
    }

    await one(
      `update public_bases
          set published = $2, published_at = now(), enabled = true, updated_at = now()
        where vault_id = $1`,
      [vaultId, resolved],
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
