import type { TreeNode } from './types';

/**
 * A note is public only when its frontmatter explicitly says `publish: true`.
 * YAML treats this as a boolean, but older notes may quote it, so accept both.
 */
export function isPublished(frontmatter: Record<string, unknown> | null | undefined): boolean {
  const value = frontmatter?.publish;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.trim().toLowerCase() === 'true';
  return false;
}

export const PUBLICATION_CHANGED_EVENT = 'vault:publication-changed';

export type PublicationChange = {
  vaultId: string;
  path: string;
  published: boolean;
};

export function notifyPublicationChanged(change: PublicationChange): void {
  window.dispatchEvent(new CustomEvent(PUBLICATION_CHANGED_EVENT, { detail: change }));
}

/** Public reader URL for a note, or null when the site has not been opened yet. */
export function publicNoteUrl(
  site: { enabled: boolean; urlPath: string } | null | undefined,
  notePath: string,
): string | null {
  if (!site?.enabled) return null;
  const base = site.urlPath.replace(/\/+$/, '');
  return `${base}/n/${notePath.split('/').map(encodeURIComponent).join('/')}`;
}

/** Flatten a tree into note rows with their published flag. */
export function flattenPublishedNotes(
  nodes: TreeNode[],
): Array<{ path: string; title: string; published: boolean }> {
  const result: Array<{ path: string; title: string; published: boolean }> = [];
  const walk = (items: TreeNode[]) => {
    for (const node of items) {
      if (node.type === 'md') {
        result.push({
          path: node.path,
          title: node.title ?? node.name.replace(/\.md$/i, ''),
          published: node.published === true,
        });
      } else if (node.children) {
        walk(node.children);
      }
    }
  };
  walk(nodes);
  return result;
}
