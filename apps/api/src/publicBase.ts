import crypto from 'node:crypto';
import { one, query } from './db.js';
import { slugify } from './slug.js';

/**
 * A public base is a curated, read-only view over a repository. The owner edits
 * `draft`; visitors only ever see `published`, so restructuring never breaks a
 * public link mid-edit.
 */
export type PublicNoteRef = {
  id: string;
  path: string;
  title: string;
  description: string;
};

export type PublicSection = {
  id: string;
  title: string;
  description: string;
  notes: PublicNoteRef[];
};

export type PublicDoc = {
  title: string;
  description: string;
  sections: PublicSection[];
};

export type PublicBaseRow = {
  id: string;
  vaultId: string;
  workspaceId: string;
  slug: string;
  enabled: boolean;
  draft: PublicDoc;
  published: PublicDoc | null;
  publishedAt: string | null;
  updatedAt: string;
};

export type PublicNoteRow = {
  id: string;
  path: string;
  title: string;
  body: string;
  updatedAt: string;
};

export const EMPTY_DOC: PublicDoc = { title: '', description: '', sections: [] };

export function publicDoc(value: unknown): PublicDoc {
  if (!value || typeof value !== 'object') return { ...EMPTY_DOC, sections: [] };
  const raw = value as Partial<PublicDoc>;
  return {
    title: typeof raw.title === 'string' ? raw.title : '',
    description: typeof raw.description === 'string' ? raw.description : '',
    sections: Array.isArray(raw.sections) ? raw.sections : [],
  };
}

export function humanizeFolder(segment: string): string {
  const words = segment.replace(/[-_]+/g, ' ').trim();
  if (!words) return 'Раздел';
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Sections start as a suggestion from repository folders, then become manual. */
export function suggestDoc(
  vaultName: string,
  notes: Array<{ id: string; path: string; title: string }>,
): PublicDoc {
  const groups = new Map<string, Array<{ id: string; path: string; title: string }>>();
  for (const note of notes) {
    const dir = note.path.includes('/') ? note.path.slice(0, note.path.indexOf('/')) : '';
    const group = groups.get(dir) ?? [];
    group.push(note);
    groups.set(dir, group);
  }

  const sections: PublicSection[] = [];
  const root = groups.get('');
  if (root?.length) {
    sections.push({
      id: crypto.randomUUID(),
      title: 'Обзор',
      description: '',
      notes: root.map((note) => ({
        id: note.id,
        path: note.path,
        title: note.title,
        description: '',
      })),
    });
  }
  for (const dir of Array.from(groups.keys()).filter(Boolean).sort()) {
    sections.push({
      id: crypto.randomUUID(),
      title: humanizeFolder(dir),
      description: '',
      notes: (groups.get(dir) ?? []).map((note) => ({
        id: note.id,
        path: note.path,
        title: note.title,
        description: '',
      })),
    });
  }

  return {
    title: vaultName,
    description: '',
    sections: sections.filter((section) => section.notes.length > 0),
  };
}

async function slugTaken(slug: string, exceptVaultId?: string): Promise<boolean> {
  const row = await one<{ vaultId: string }>(
    'select vault_id as "vaultId" from public_bases where slug = $1',
    [slug],
  );
  return Boolean(row && row.vaultId !== exceptVaultId);
}

export async function uniquePublicSlug(candidate: string, exceptVaultId?: string): Promise<string> {
  const base = slugify(candidate, 40) || 'baza-znaniy';
  let slug = base;
  let suffix = 2;
  while (await slugTaken(slug, exceptVaultId)) {
    slug = `${base}-${suffix}`;
    suffix += 1;
  }
  return slug;
}

const BASE_SELECT = `
  select id, vault_id as "vaultId", workspace_id as "workspaceId", slug, enabled,
         draft, published, published_at as "publishedAt", updated_at as "updatedAt"
    from public_bases
`;

export async function getPublicBase(vaultId: string): Promise<PublicBaseRow | null> {
  return one<PublicBaseRow>(`${BASE_SELECT} where vault_id = $1`, [vaultId]);
}

export async function loadVaultNotes(vaultId: string): Promise<PublicNoteRow[]> {
  return (
    await query<PublicNoteRow>(
      `select id, path, title, body, updated_at as "updatedAt"
         from notes
        where vault_id = $1 and path like '%.md'
        order by path asc`,
      [vaultId],
    )
  ).rows;
}

/** Create the row on first open, seeded with folder-based section suggestions. */
export async function ensurePublicBase(
  vaultId: string,
  workspaceId: string,
  vaultName: string,
): Promise<PublicBaseRow> {
  const existing = await getPublicBase(vaultId);
  if (existing) return existing;

  const notes = await loadVaultNotes(vaultId);
  const draft = suggestDoc(vaultName, notes);
  const slug = await uniquePublicSlug(vaultName);

  const inserted = await one<PublicBaseRow>(
    `insert into public_bases (vault_id, workspace_id, slug, draft)
     values ($1, $2, $3, $4)
     on conflict (vault_id) do nothing
     returning id, vault_id as "vaultId", workspace_id as "workspaceId", slug, enabled,
               draft, published, published_at as "publishedAt", updated_at as "updatedAt"`,
    [vaultId, workspaceId, slug, draft],
  );
  return inserted ?? ((await getPublicBase(vaultId)) as PublicBaseRow);
}

/**
 * Drop notes that no longer exist (deleted or renamed to a new id), remove
 * duplicates and refresh paths/titles from the repository.
 */
export function resolveDoc(doc: PublicDoc, notes: Map<string, PublicNoteRow>): PublicDoc {
  const seen = new Set<string>();
  return {
    title: doc.title,
    description: doc.description,
    sections: doc.sections.map((section) => ({
      id: section.id || crypto.randomUUID(),
      title: section.title,
      description: section.description ?? '',
      notes: section.notes
        .filter((note) => {
          if (seen.has(note.id) || !notes.has(note.id)) return false;
          seen.add(note.id);
          return true;
        })
        .map((note) => {
          const row = notes.get(note.id) as PublicNoteRow;
          return {
            id: note.id,
            path: row.path,
            title: row.title,
            description: note.description ?? '',
          };
        }),
    })),
  };
}

/** Visitors never see empty sections or hidden notes. */
export function visibleDoc(doc: PublicDoc): PublicDoc {
  return {
    ...doc,
    sections: doc.sections.filter((section) => section.notes.length > 0),
  };
}

export function flattenNotes(doc: PublicDoc): PublicNoteRef[] {
  return doc.sections.flatMap((section) => section.notes);
}

export function resolveRelative(notePath: string, reference: string): string {
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(reference)) return reference;
  const clean = reference.split('#')[0]?.split('?')[0] ?? '';
  const segments = notePath.split('/').slice(0, -1);
  for (const part of clean.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      segments.pop();
      continue;
    }
    segments.push(part);
  }
  return segments.join('/');
}

/**
 * Only files referenced by published notes may be served without a session:
 * the rest of the repository stays private.
 */
export function publicAssets(doc: PublicDoc, notes: Map<string, PublicNoteRow>): Set<string> {
  const allowed = new Set<string>();
  for (const note of leaves(doc)) {
    const row = notes.get(note.id);
    if (!row) continue;
    const pattern = /!\[[^\]]*\]\(([^)\s]+)/g;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(row.body)) !== null) {
      const target = match[1]?.trim();
      if (!target || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(target)) continue;
      allowed.add(resolveRelative(row.path, target));
    }
    const html = /<img[^>]+src=["']([^"']+)["']/gi;
    while ((match = html.exec(row.body)) !== null) {
      const target = match[1]?.trim();
      if (!target || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(target)) continue;
      allowed.add(resolveRelative(row.path, target));
    }
  }
  return allowed;
}

function leaves(doc: PublicDoc): PublicNoteRef[] {
  return doc.sections.flatMap((section) => section.notes);
}
