import { one, query } from './db.js';
import { slugify } from './slug.js';

/**
 * A public base is a read-only documentation site over the repository. Only
 * notes with `publish: true` in frontmatter are exposed; sections follow the
 * folder structure automatically. The owner chooses the title, description,
 * address, home page and how new notes are treated.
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

export type NewNotesMode = 'closed' | 'folder';

export type PublicBaseRow = {
  id: string;
  vaultId: string;
  workspaceId: string;
  slug: string;
  enabled: boolean;
  title: string;
  description: string;
  homePath: string | null;
  newNotesMode: NewNotesMode;
  folderPaths: string[];
  publishedAt: string | null;
  updatedAt: string;
};

export const DEFAULT_HOME_PATH = 'README.md';

export function homePathFor(base: Pick<PublicBaseRow, 'homePath'>): string {
  return base.homePath?.trim() || DEFAULT_HOME_PATH;
}

export type PublicNoteRow = {
  id: string;
  path: string;
  title: string;
  body: string;
  updatedAt: string;
};

const FOLDER_LABELS: Record<string, string> = {
  architecture: 'Архитектура',
  decisions: 'Решения',
  design: 'Дизайн',
  docs: 'Документация',
  engineering: 'Разработка',
  guides: 'Руководства',
  incidents: 'Инциденты',
  meetings: 'Встречи',
  notes: 'Заметки',
  onboarding: 'Онбординг',
  policies: 'Политики',
  processes: 'Процессы',
  product: 'Продукт',
  projects: 'Проекты',
  research: 'Исследования',
  support: 'Поддержка',
  team: 'Команда',
};

export function humanizeFolder(segment: string): string {
  const known = FOLDER_LABELS[segment.toLowerCase()];
  if (known) return known;
  const words = segment.replace(/[-_]+/g, ' ').trim();
  if (!words) return 'Раздел';
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Sections are derived from top-level folders; root notes go to «Обзор». The
 * home note is rendered separately as the site landing page and is skipped.
 */
export function buildSections(notes: PublicNoteRow[], homePath?: string | null): PublicSection[] {
  const groups = new Map<string, PublicNoteRow[]>();
  for (const note of notes) {
    if (homePath && note.path === homePath) continue;
    const dir = note.path.includes('/') ? note.path.slice(0, note.path.indexOf('/')) : '';
    const group = groups.get(dir) ?? [];
    group.push(note);
    groups.set(dir, group);
  }

  const toRefs = (group: PublicNoteRow[]): PublicNoteRef[] =>
    group.map((note) => ({
      id: note.id,
      path: note.path,
      title: note.title,
      description: '',
    }));

  const sections: PublicSection[] = [];
  const root = groups.get('');
  if (root?.length) {
    sections.push({ id: 'root', title: 'Обзор', description: '', notes: toRefs(root) });
  }
  for (const dir of Array.from(groups.keys()).filter(Boolean).sort()) {
    sections.push({
      id: `dir:${dir}`,
      title: humanizeFolder(dir),
      description: '',
      notes: toRefs(groups.get(dir) ?? []),
    });
  }
  return sections;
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
         title, description, home_path as "homePath", new_notes_mode as "newNotesMode",
         folder_paths as "folderPaths", published_at as "publishedAt",
         updated_at as "updatedAt"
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
        where vault_id = $1
          and path like '%.md'
          and lower(coalesce(frontmatter->>'publish', '')) = 'true'
        order by path asc`,
      [vaultId],
    )
  ).rows;
}

/** Create the row on first open with a slug and a title seeded from the vault. */
export async function ensurePublicBase(
  vaultId: string,
  workspaceId: string,
  vaultName: string,
): Promise<PublicBaseRow> {
  const existing = await getPublicBase(vaultId);
  if (existing) return existing;

  const slug = await uniquePublicSlug(vaultName);
  const inserted = await one<PublicBaseRow>(
    `insert into public_bases (vault_id, workspace_id, slug, title)
     values ($1, $2, $3, $4)
     on conflict (vault_id) do nothing
     returning id, vault_id as "vaultId", workspace_id as "workspaceId", slug, enabled,
               title, description, home_path as "homePath", new_notes_mode as "newNotesMode",
               folder_paths as "folderPaths", published_at as "publishedAt",
               updated_at as "updatedAt"`,
    [vaultId, workspaceId, slug, vaultName],
  );
  return inserted ?? ((await getPublicBase(vaultId)) as PublicBaseRow);
}

/** Publication progress for the owner-facing site panel. */
export async function vaultNoteStats(
  vaultId: string,
): Promise<{ total: number; published: number }> {
  const row = await one<{ total: number; published: number }>(
    `select count(*)::int as total,
            count(*) filter (
              where lower(coalesce(frontmatter->>'publish', '')) = 'true'
            )::int as published
       from notes
      where vault_id = $1 and path like '%.md'`,
    [vaultId],
  );
  return row ?? { total: 0, published: 0 };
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
 * Only files referenced by notes may be served without a session; the rest of
 * the repository stays private.
 */
export function publicAssets(notes: Map<string, PublicNoteRow>): Set<string> {
  const allowed = new Set<string>();
  for (const row of notes.values()) {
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
