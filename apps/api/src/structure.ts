import fs from 'node:fs/promises';
import path from 'node:path';
import { HttpError } from './http.js';
import {
  collectFolderRenames,
  normalizeRelative,
  previewLinksAfterMove,
  rewriteLinksAfterMove,
  type RenameMap,
} from './links.js';
import { walkFiles } from './files.js';

const INVALID_NAME = /[<>:"|?*\u0000-\u001f]/;
const RESERVED_ROOTS = new Set(['.git', '.trash', '_attachments']);

export function normalizeStructurePath(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) throw new HttpError(400, 'Путь не указан', 'path_required');
  if (trimmed.startsWith('/')) throw new HttpError(400, 'Путь должен быть относительным', 'invalid_path');

  const normalized = normalizeRelative(trimmed);
  const segments = normalized.split('/');
  if (segments.length > 32) throw new HttpError(400, 'Слишком глубокая вложенность', 'invalid_path');

  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..') {
      throw new HttpError(400, 'Некорректный путь', 'invalid_path');
    }
    if (segment !== segment.trim() || segment.endsWith('.')) {
      throw new HttpError(400, 'Имя не может начинаться или заканчиваться пробелом или точкой', 'invalid_name');
    }
    if (segment.startsWith('.')) {
      throw new HttpError(400, 'Имена не могут начинаться с точки', 'invalid_name');
    }
    if (INVALID_NAME.test(segment)) {
      throw new HttpError(400, 'Имя содержит недопустимые символы', 'invalid_name');
    }
    if (segment.length > 120) {
      throw new HttpError(400, 'Слишком длинное имя', 'invalid_name');
    }
  }

  if (RESERVED_ROOTS.has(segments[0])) {
    throw new HttpError(403, 'Служебная папка недоступна для изменения', 'forbidden');
  }

  return normalized;
}

async function pruneEmptyParents(root: string, relativePath: string): Promise<void> {
  let current = path.dirname(path.join(root, relativePath));

  while (current !== root && current.startsWith(`${root}${path.sep}`)) {
    const entries = await fs.readdir(current).catch(() => ['keep']);
    if (entries.length > 0) break;
    await fs.rmdir(current).catch(() => undefined);
    current = path.dirname(current);
  }
}

async function exists(absolute: string): Promise<boolean> {
  return fs
    .stat(absolute)
    .then(() => true)
    .catch(() => false);
}

export async function createFolder(root: string, relativePath: string): Promise<void> {
  const absolute = path.join(root, relativePath);
  if (await exists(absolute)) {
    throw new HttpError(409, 'Папка уже существует', 'path_exists');
  }

  await fs.mkdir(absolute, { recursive: true });
  await fs.writeFile(path.join(absolute, '.gitkeep'), '', 'utf8');
}

export async function moveEntry(
  root: string,
  from: string,
  to: string,
): Promise<{ type: 'file' | 'dir'; moved: number; linksUpdated: number }> {
  if (from === to) throw new HttpError(400, 'Пути совпадают', 'same_path');
  if (/\.md$/i.test(from) !== /\.md$/i.test(to)) {
    throw new HttpError(400, 'Заметка должна остаться markdown-файлом', 'invalid_extension');
  }

  const absoluteFrom = path.join(root, from);
  const absoluteTo = path.join(root, to);

  const stat = await fs.stat(absoluteFrom).catch(() => null);
  if (!stat) throw new HttpError(404, 'Файл или папка не найдены', 'not_found');
  if (await exists(absoluteTo)) throw new HttpError(409, 'Цель уже существует', 'path_exists');

  const parent = path.dirname(absoluteTo);
  if (!(await exists(parent))) {
    throw new HttpError(404, 'Папка назначения не найдена', 'parent_missing');
  }

  const type = stat.isDirectory() ? 'dir' : 'file';
  if (type === 'dir' && (to === from || to.startsWith(`${from}/`))) {
    throw new HttpError(400, 'Нельзя переместить папку внутрь себя', 'invalid_move');
  }

  let renames: RenameMap = new Map();
  let files: string[] = [];

  if (type === 'dir') {
    const collected = await collectFolderRenames(root, from, to);
    renames = collected.renames;
    files = collected.files;
  } else {
    renames.set(from, to);
    files = [from];
  }

  await fs.rename(absoluteFrom, absoluteTo);
  const linksUpdated = await rewriteLinksAfterMove(root, renames, files);
  await pruneEmptyParents(root, from);

  return { type, moved: renames.size, linksUpdated };
}

export async function previewMove(
  root: string,
  from: string,
  to: string,
): Promise<{
  type: 'file' | 'dir';
  moved: number;
  linksUpdated: number;
  files: { path: string; links: number }[];
}> {
  if (from === to) throw new HttpError(400, 'Пути совпадают', 'same_path');
  if (/\.md$/i.test(from) !== /\.md$/i.test(to)) {
    throw new HttpError(400, 'Заметка должна остаться markdown-файлом', 'invalid_extension');
  }

  const absoluteFrom = path.join(root, from);
  const absoluteTo = path.join(root, to);
  const stat = await fs.stat(absoluteFrom).catch(() => null);
  if (!stat) throw new HttpError(404, 'Файл или папка не найдены', 'not_found');
  if (await exists(absoluteTo)) throw new HttpError(409, 'Цель уже существует', 'path_exists');

  const parent = path.dirname(absoluteTo);
  if (!(await exists(parent))) {
    throw new HttpError(404, 'Папка назначения не найдена', 'parent_missing');
  }

  const type = stat.isDirectory() ? 'dir' : 'file';
  if (type === 'dir' && (to === from || to.startsWith(`${from}/`))) {
    throw new HttpError(400, 'Нельзя переместить папку внутрь себя', 'invalid_move');
  }

  let renames: RenameMap = new Map();
  let files: string[] = [];
  if (type === 'dir') {
    const collected = await collectFolderRenames(root, from, to);
    renames = collected.renames;
    files = collected.files;
  } else {
    renames.set(from, to);
    files = [from];
  }

  const preview = await previewLinksAfterMove(root, renames, files);
  return {
    type,
    moved: renames.size,
    linksUpdated: preview.totalLinks,
    files: preview.files,
  };
}

export async function deleteEntry(
  root: string,
  relativePath: string,
): Promise<{ type: 'file' | 'dir'; files: number }> {
  const absolute = path.join(root, relativePath);
  const stat = await fs.stat(absolute).catch(() => null);
  if (!stat) throw new HttpError(404, 'Файл или папка не найдены', 'not_found');

  if (stat.isDirectory()) {
    const files = await walkFiles(absolute);
    await fs.rm(absolute, { recursive: true, force: false });
    await pruneEmptyParents(root, relativePath);
    return { type: 'dir', files: files.length };
  }

  await fs.rm(absolute, { force: false });
  await pruneEmptyParents(root, relativePath);
  return { type: 'file', files: 1 };
}
