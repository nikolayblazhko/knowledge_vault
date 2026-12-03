import fs from 'node:fs/promises';
import path from 'node:path';
import { walkFiles } from './files.js';

const posix = path.posix;

export type RenameMap = Map<string, string>;

const WIKI_RE = /\[\[([^\[\]\n]+)\]\]/g;
const MD_LINK_RE = /(!?\[[^\]]*\]\()([^)\s]+)(\s+"[^"]*")?(\))/g;
const FENCE_RE = /^\s*(```|~~~)/;

export function normalizeRelative(value: string): string {
  return posix
    .normalize(value.replace(/\\/g, '/'))
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
}

function noteWithoutExtension(value: string): string {
  return value.replace(/\.md$/i, '');
}

function buildUniqueBasenames(oldFiles: string[]): Map<string, string> {
  const owners = new Map<string, string[]>();
  for (const file of oldFiles) {
    if (!/\.md$/i.test(file)) continue;
    const base = noteWithoutExtension(posix.basename(file));
    const list = owners.get(base) ?? [];
    list.push(file);
    owners.set(base, list);
  }

  const unique = new Map<string, string>();
  for (const [base, list] of owners) {
    if (list.length === 1) unique.set(base, list[0]);
  }
  return unique;
}

function rewriteWikiLine(line: string, renames: RenameMap, uniqueBasenames: Map<string, string>): string {
  return line.replace(WIKI_RE, (raw, inner: string) => {
    const pipe = inner.indexOf('|');
    const targetPart = pipe >= 0 ? inner.slice(0, pipe) : inner;
    const alias = pipe >= 0 ? inner.slice(pipe) : '';

    const hash = targetPart.indexOf('#');
    const target = (hash >= 0 ? targetPart.slice(0, hash) : targetPart).trim();
    const anchor = hash >= 0 ? targetPart.slice(hash) : '';
    if (!target) return raw;

    const hasExtension = /\.md$/i.test(target);
    const withExtension = hasExtension ? target : `${target}.md`;
    const resolved = normalizeRelative(withExtension);

    const renamed = renames.get(resolved);
    if (renamed) {
      const newTarget = hasExtension ? renamed : noteWithoutExtension(renamed);
      return `[[${newTarget}${anchor}${alias}]]`;
    }

    // Basename-only links: rewrite when the old basename was unambiguous.
    if (!target.includes('/')) {
      const base = noteWithoutExtension(target);
      const oldPath = uniqueBasenames.get(base);
      if (oldPath) {
        const moved = renames.get(oldPath);
        if (moved) {
          const newTarget = hasExtension ? posix.basename(moved) : noteWithoutExtension(posix.basename(moved));
          if (newTarget !== target) {
            return `[[${newTarget}${anchor}${alias}]]`;
          }
        }
      }
    }

    return raw;
  });
}

function rewriteMarkdownLine(line: string, oldPath: string, currentPath: string, renames: RenameMap): string {
  return line.replace(MD_LINK_RE, (raw, prefix: string, url: string, title: string | undefined, suffix: string) => {
    if (/^(?:[a-z][a-z0-9+.-]*:|#|\/)/i.test(url)) return raw;

    const hashIndex = url.indexOf('#');
    const clean = hashIndex >= 0 ? url.slice(0, hashIndex) : url;
    const fragment = hashIndex >= 0 ? url.slice(hashIndex) : '';
    if (!clean) return raw;

    const resolved = normalizeRelative(posix.join(posix.dirname(oldPath), clean));
    const moved = renames.get(resolved);
    if (!moved) return raw;

    const relative = posix.relative(posix.dirname(currentPath), moved);
    return `${prefix}${relative}${fragment}${title ?? ''}${suffix}`;
  });
}

function rewriteText(
  text: string,
  oldPath: string,
  currentPath: string,
  renames: RenameMap,
  uniqueBasenames: Map<string, string>,
): string {
  const lines = text.split('\n');

  let frontmatterEnd = -1;
  if (lines[0]?.trim() === '---') {
    for (let index = 1; index < lines.length; index += 1) {
      if (lines[index].trim() === '---') {
        frontmatterEnd = index;
        break;
      }
    }
  }

  let inCode = false;
  for (let index = 0; index < lines.length; index += 1) {
    if (index <= frontmatterEnd) continue;
    const line = lines[index];

    if (FENCE_RE.test(line)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;

    const withWiki = rewriteWikiLine(line, renames, uniqueBasenames);
    lines[index] = rewriteMarkdownLine(withWiki, oldPath, currentPath, renames);
  }

  return lines.join('\n');
}

/**
 * Rewrites wiki links and relative markdown links after a move/rename.
 * `renames` maps old vault-relative paths to new ones; `oldFiles` is the file
 * list before the move, used to resolve basename-only wiki links.
 */
export async function rewriteLinksAfterMove(
  root: string,
  renames: RenameMap,
  oldFiles: string[],
): Promise<number> {
  if (renames.size === 0) return 0;

  const inverse = new Map<string, string>();
  for (const [from, to] of renames) inverse.set(to, from);

  const uniqueBasenames = buildUniqueBasenames(oldFiles);
  const files = await walkFiles(root);
  let changedFiles = 0;

  for (const currentPath of files) {
    if (!/\.md$/i.test(currentPath)) continue;
    const oldPath = inverse.get(currentPath) ?? currentPath;
    const absolute = path.join(root, currentPath);

    const text = await fs.readFile(absolute, 'utf8');
    const updated = rewriteText(text, oldPath, currentPath, renames, uniqueBasenames);
    if (updated !== text) {
      await fs.writeFile(absolute, updated, 'utf8');
      changedFiles += 1;
    }
  }

  return changedFiles;
}

function countLinkTokens(line: string): number {
  const wiki = line.match(/\[\[[^\]]+\]\]/g)?.length ?? 0;
  const markdown = line.match(/!?\[[^\]]*\]\([^)]+\)/g)?.length ?? 0;
  return wiki + markdown;
}

/**
 * Read-only counterpart of rewriteLinksAfterMove. Returns the files whose
 * Markdown would change and the approximate number of link tokens on changed
 * lines, without touching the working tree.
 */
export async function previewLinksAfterMove(
  root: string,
  renames: RenameMap,
  oldFiles: string[],
): Promise<{ files: { path: string; links: number }[]; totalLinks: number }> {
  if (renames.size === 0) return { files: [], totalLinks: 0 };

  const inverse = new Map<string, string>();
  for (const [from, to] of renames) inverse.set(to, from);

  const uniqueBasenames = buildUniqueBasenames(oldFiles);
  const files = await walkFiles(root);
  const affected: { path: string; links: number }[] = [];
  let totalLinks = 0;

  for (const currentPath of files) {
    if (!/\.md$/i.test(currentPath)) continue;
    const oldPath = inverse.get(currentPath) ?? currentPath;
    const absolute = path.join(root, currentPath);
    const text = await fs.readFile(absolute, 'utf8');
    const updated = rewriteText(text, oldPath, currentPath, renames, uniqueBasenames);
    if (updated === text) continue;

    const oldLines = text.split('\n');
    const newLines = updated.split('\n');
    let links = 0;
    for (let index = 0; index < oldLines.length; index += 1) {
      if (oldLines[index] !== newLines[index]) links += countLinkTokens(oldLines[index]);
    }
    affected.push({ path: currentPath, links: Math.max(1, links) });
    totalLinks += Math.max(1, links);
  }

  return { files: affected, totalLinks };
}

export async function collectFolderRenames(
  root: string,
  from: string,
  to: string,
): Promise<{ renames: RenameMap; files: string[] }> {
  const absoluteFrom = path.join(root, from);
  const nested = await walkFiles(absoluteFrom);
  const renames: RenameMap = new Map();
  const files: string[] = [];

  for (const file of nested) {
    const oldPath = `${from}/${file}`;
    const newPath = `${to}/${file}`;
    renames.set(oldPath, newPath);
    files.push(oldPath);
  }

  return { renames, files };
}
