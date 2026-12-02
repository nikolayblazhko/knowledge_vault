import type { TreeNode } from './types';

export function collectDirs(nodes: TreeNode[]): string[] {
  const dirs: string[] = [];
  const walk = (list: TreeNode[]) => {
    for (const node of list) {
      if (node.type === 'dir') {
        dirs.push(node.path);
        if (node.children) walk(node.children);
      }
    }
  };
  walk(nodes);
  return dirs;
}

export function flattenNotes(nodes: TreeNode[]): TreeNode[] {
  const notes: TreeNode[] = [];
  const walk = (list: TreeNode[]) => {
    for (const node of list) {
      if (node.type === 'md') notes.push(node);
      if (node.children) walk(node.children);
    }
  };
  walk(nodes);
  return notes;
}

export function hasAnyNote(nodes: TreeNode[]): boolean {
  return flattenNotes(nodes).length > 0;
}

export function firstNotePath(nodes: TreeNode[]): string | null {
  return flattenNotes(nodes)[0]?.path ?? null;
}

export function pathExists(nodes: TreeNode[], path: string): boolean {
  return flattenNotes(nodes).some((node) => node.path === path);
}

export function buildNoteIndex(nodes: TreeNode[]): Map<string, string> {
  const index = new Map<string, string>();
  for (const node of flattenNotes(nodes)) {
    const keys = new Set<string>([
      node.path,
      node.path.replace(/\.md$/i, ''),
      node.name,
      node.name.replace(/\.md$/i, ''),
    ]);
    if (node.title) keys.add(node.title);
    for (const key of keys) {
      index.set(key, node.path);
      index.set(key.toLowerCase(), node.path);
    }
  }
  return index;
}

export function resolveNoteTarget(nodes: TreeNode[], target: string): string | null {
  const index = buildNoteIndex(nodes);
  const clean = target.trim();
  if (!clean) return null;

  const candidates = [clean, `${clean}.md`, clean.toLowerCase(), `${clean}.md`.toLowerCase()];
  for (const candidate of candidates) {
    const found = index.get(candidate);
    if (found) return found;
  }

  const suffix = `/${clean}`;
  for (const [key, value] of index) {
    if (key.toLowerCase().endsWith(suffix.toLowerCase())) return value;
  }
  return null;
}

export function filterTree(nodes: TreeNode[], notesOnly: boolean): TreeNode[] {
  if (!notesOnly) return nodes;

  const result: TreeNode[] = [];
  for (const node of nodes) {
    if (node.type === 'md') {
      result.push(node);
      continue;
    }
    if (node.type === 'dir') {
      const children = filterTree(node.children ?? [], true);
      if (children.length > 0) result.push({ ...node, children });
    }
  }
  return result;
}
