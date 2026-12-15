import fs from 'node:fs/promises';
import path from 'node:path';
import { HttpError, type TreeNode } from './http.js';

const SKIP_DIRS = new Set(['.git', '.obsidian', '.trash', 'node_modules', '.npm-cache']);

export function resolveInside(root: string, relativePath: string): string {
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized) throw new HttpError(400, 'Путь не указан', 'path_required');

  const segments = normalized.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    throw new HttpError(400, 'Некорректный путь', 'invalid_path');
  }
  if (segments[0] === '.git') {
    throw new HttpError(403, 'Доступ к служебным файлам git запрещён', 'forbidden');
  }

  const rootResolved = path.resolve(root);
  const absolute = path.resolve(rootResolved, normalized);
  if (absolute !== rootResolved && !absolute.startsWith(`${rootResolved}${path.sep}`)) {
    throw new HttpError(400, 'Некорректный путь', 'invalid_path');
  }
  return absolute;
}

export async function walkFiles(root: string): Promise<string[]> {
  const files: string[] = [];

  async function walk(directory: string, prefix: string): Promise<void> {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isDirectory() && SKIP_DIRS.has(entry.name)) continue;
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        await walk(path.join(directory, entry.name), relative);
      } else if (entry.isFile()) {
        files.push(relative);
      }
    }
  }

  await walk(root, '');
  return files;
}

export async function readTree(
  root: string,
  titles: Map<string, string>,
  noteTypes: Map<string, string> = new Map(),
  published: Set<string> = new Set(),
): Promise<TreeNode[]> {
  async function build(directory: string, prefix: string): Promise<TreeNode[]> {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    const nodes: TreeNode[] = [];

    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isDirectory() && SKIP_DIRS.has(entry.name)) continue;
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;

      if (entry.isDirectory()) {
        nodes.push({
          name: entry.name,
          path: relative,
          type: 'dir',
          children: await build(path.join(directory, entry.name), relative),
        });
      } else if (entry.isFile()) {
        const isMarkdown = /\.md$/i.test(entry.name);
        nodes.push({
          name: isMarkdown ? entry.name.replace(/\.md$/i, '') : entry.name,
          path: relative,
          type: isMarkdown ? 'md' : 'file',
          title: isMarkdown ? titles.get(relative) : undefined,
          noteType: isMarkdown ? noteTypes.get(relative) : undefined,
          published: isMarkdown ? published.has(relative) : undefined,
        });
      }
    }

    nodes.sort((a, b) => {
      if (a.type === 'dir' && b.type !== 'dir') return -1;
      if (a.type !== 'dir' && b.type === 'dir') return 1;
      return a.name.localeCompare(b.name, 'ru');
    });
    return nodes;
  }

  return build(root, '');
}

export async function writeFileInside(
  root: string,
  relativePath: string,
  content: string,
): Promise<void> {
  const absolute = resolveInside(root, relativePath);
  await fs.mkdir(path.dirname(absolute), { recursive: true });
  await fs.writeFile(absolute, content, 'utf8');
}

export async function readFileInside(root: string, relativePath: string): Promise<string> {
  const absolute = resolveInside(root, relativePath);
  try {
    return await fs.readFile(absolute, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new HttpError(404, 'Файл не найден', 'not_found');
    }
    throw error;
  }
}

const MIME_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
};

export function mimeFor(filePath: string): string {
  return MIME_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}
