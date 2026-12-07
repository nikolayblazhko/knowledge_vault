import fs from 'node:fs/promises';
import path from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { query } from './db.js';
import { HttpError } from './http.js';
import { readFileInside, resolveInside, walkFiles, writeFileInside } from './files.js';

const META = '.folder.md';
const FRONTMATTER_RE = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

export type FolderSort = 'manual' | 'name' | 'updated';

export type FolderTocItem = {
  path: string;
  name: string;
  title: string;
  description: string | null;
  updatedAt: string | null;
  visible: boolean;
  manual: boolean;
};

export type FolderToc = {
  path: string;
  title: string;
  description: string;
  sort: FolderSort;
  includeSubfolders: boolean;
  showDescriptions: boolean;
  order: string[];
  hidden: string[];
  items: FolderTocItem[];
};

type Meta = {
  title?: string;
  description?: string;
  sort?: FolderSort;
  includeSubfolders?: boolean;
  showDescriptions?: boolean;
  order?: string[];
  hidden?: string[];
};

function normalizeDir(dir: string): string {
  return dir.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

function metaPath(dir: string): string {
  return dir ? `${dir}/${META}` : META;
}

function relativeInDir(file: string, dir: string): string | null {
  if (!dir) return file.includes('/') ? file : null;
  if (!file.startsWith(`${dir}/`)) return null;
  const rest = file.slice(dir.length + 1);
  return rest.includes('/') ? null : rest;
}

function list(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function titleFromPath(name: string): string {
  return name.replace(/\.md$/i, '').replace(/[-_]+/g, ' ').trim() || 'Без названия';
}

export async function ensureFolder(root: string, dir: string): Promise<void> {
  const absolute = dir ? resolveInside(root, dir) : root;
  const stat = await fs.stat(absolute).catch(() => null);
  if (!stat?.isDirectory()) throw new HttpError(404, 'Папка не найдена', 'folder_not_found');
}

async function readMeta(root: string, dir: string): Promise<Meta> {
  try {
    const content = await readFileInside(root, metaPath(dir));
    const match = content.match(FRONTMATTER_RE);
    if (!match) return {};
    const parsed = parseYaml(match[1] ?? '');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Meta)
      : {};
  } catch (error) {
    if ((error as { status?: number }).status === 404) return {};
    throw error;
  }
}

export async function readFolderToc(vaultId: string, root: string, rawDir: string): Promise<FolderToc> {
  const dir = normalizeDir(rawDir);
  await ensureFolder(root, dir);

  const meta = await readMeta(root, dir);
  const title = typeof meta.title === 'string' && meta.title.trim()
    ? meta.title.trim()
    : titleFromPath(dir ? dir.split('/').pop() ?? dir : 'База знаний');
  const description = typeof meta.description === 'string' ? meta.description : '';
  const sort: FolderSort =
    meta.sort === 'name' || meta.sort === 'updated' || meta.sort === 'manual'
      ? meta.sort
      : 'manual';
  const includeSubfolders = meta.includeSubfolders === true;
  const showDescriptions = meta.showDescriptions !== false;
  const order = list(meta.order);
  const hidden = list(meta.hidden);

  const files = await walkFiles(root);
  const paths = files
    .filter((file) => /\.md$/i.test(file) && path.posix.basename(file) !== META)
    .map((file) => {
      if (!dir) return file.includes('/') ? null : file;
      if (!file.startsWith(`${dir}/`)) return null;
      const rest = file.slice(dir.length + 1);
      if (rest.startsWith('.')) return null;
      return includeSubfolders || !rest.includes('/') ? file : null;
    })
    .filter((file): file is string => Boolean(file));

  const metaRows = await query<{
    path: string;
    title: string;
    description: string | null;
    updatedAt: string | null;
  }>(
    `select path, title, frontmatter->>'description' as description, updated_at as "updatedAt"
       from notes where vault_id = $1 and path = any($2::text[])`,
    [vaultId, paths],
  );
  const byPath = new Map(metaRows.rows.map((row) => [row.path, row]));

  const items: FolderTocItem[] = paths.map((filePath) => {
    const relative = dir ? filePath.slice(dir.length + 1) : filePath;
    const row = byPath.get(filePath);
    return {
      path: filePath,
      name: relative,
      title: row?.title ?? titleFromPath(relative),
      description: row?.description ?? null,
      updatedAt: row?.updatedAt ?? null,
      visible: !hidden.includes(relative),
      manual: order.includes(relative),
    };
  });

  items.sort((a, b) => {
    if (sort === 'name') return a.title.localeCompare(b.title, 'ru');
    if (sort === 'updated') {
      return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '');
    }
    const ai = order.indexOf(a.name);
    const bi = order.indexOf(b.name);
    if (ai !== -1 || bi !== -1) {
      if (ai === -1) return 1;
      if (bi === -1) return -1;
      return ai - bi;
    }
    return a.title.localeCompare(b.title, 'ru');
  });

  return {
    path: dir,
    title,
    description,
    sort,
    includeSubfolders,
    showDescriptions,
    order,
    hidden,
    items,
  };
}

export type FolderTocInput = {
  path: string;
  title?: string;
  description?: string;
  sort?: FolderSort;
  includeSubfolders?: boolean;
  showDescriptions?: boolean;
  order?: string[];
  hidden?: string[];
};

function cleanList(values: string[] | undefined, dir: string): string[] {
  if (!values) return [];
  return [...new Set(values)]
    .map((value) => value.replace(/\\/g, '/').replace(/^\/+/, ''))
    .filter((value) => {
      if (!value || value.includes('..') || path.posix.isAbsolute(value)) return false;
      if (dir && value.startsWith(`${dir}/`)) return value.slice(dir.length + 1);
      return true;
    })
    .map((value) => (dir && value.startsWith(`${dir}/`) ? value.slice(dir.length + 1) : value));
}

export async function writeFolderToc(
  vaultId: string,
  root: string,
  input: FolderTocInput,
): Promise<FolderToc> {
  const dir = normalizeDir(input.path);
  await ensureFolder(root, dir);
  const current = await readMeta(root, dir);

  const order = cleanList(input.order, dir);
  const hidden = cleanList(input.hidden, dir);
  const data = {
    type: 'folder-toc',
    title: input.title?.trim() || current.title || titleFromPath(dir.split('/').pop() ?? ''),
    description: input.description ?? current.description ?? '',
    sort: input.sort ?? current.sort ?? 'manual',
    includeSubfolders: input.includeSubfolders ?? current.includeSubfolders ?? false,
    showDescriptions: input.showDescriptions ?? current.showDescriptions ?? true,
    order,
    hidden,
  };

  const body = `---\n${stringifyYaml(data).trim()}\n---\n\n# ${data.title}\n`;
  await writeFileInside(root, metaPath(dir), body);
  return readFolderToc(vaultId, root, dir);
}
