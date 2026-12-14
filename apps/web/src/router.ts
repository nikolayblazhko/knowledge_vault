export type Route =
  | { kind: 'home' }
  | { kind: 'note'; workspaceSlug: string; vaultId: string; path: string }
  | { kind: 'folder'; workspaceSlug: string; vaultId: string; path: string }
  | { kind: 'org-admin'; workspaceSlug: string }
  | { kind: 'system-admin' }
  | { kind: 'search'; query: string }
  | { kind: 'pub-contents'; slug: string }
  | { kind: 'pub-note'; slug: string; path: string }
  | { kind: 'publish'; workspaceSlug: string; vaultId: string }
  | { kind: 'unknown'; pathname: string };

export const HOME: Route = { kind: 'home' };

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function encodePath(path: string): string {
  return path
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

export function routeKey(route: Route): string {
  switch (route.kind) {
    case 'home':
      return 'home';
    case 'note':
      return `note:${route.workspaceSlug}:${route.vaultId}:${route.path}`;
    case 'folder':
      return `folder:${route.workspaceSlug}:${route.vaultId}:${route.path}`;
    case 'org-admin':
      return `org-admin:${route.workspaceSlug}`;
    case 'system-admin':
      return 'system-admin';
    case 'search':
      return `search:${route.query}`;
    case 'pub-contents':
      return `pub-contents:${route.slug}`;
    case 'pub-note':
      return `pub-note:${route.slug}:${route.path}`;
    case 'publish':
      return `publish:${route.workspaceSlug}:${route.vaultId}`;
    case 'unknown':
      return `unknown:${route.pathname}`;
  }
}

export function parseRoute(url: string = window.location.pathname + window.location.search): Route {
  const [rawPath, rawQuery = ''] = url.split('?');
  const pathname = rawPath || '/';
  const segments = pathname.split('/').filter(Boolean);

  if (pathname === '/') return HOME;
  if (segments.length === 1 && segments[0] === 'admin') return { kind: 'system-admin' };
  if (segments.length === 1 && segments[0] === 'search') {
    return { kind: 'search', query: new URLSearchParams(rawQuery).get('q') ?? '' };
  }

  if (segments[0] === 'pub' && segments.length >= 2) {
    const slug = decode(segments[1]);
    if (segments.length >= 4 && segments[2] === 'n') {
      return { kind: 'pub-note', slug, path: segments.slice(3).map(decode).join('/') };
    }
    return { kind: 'pub-contents', slug };
  }

  if (segments[0] === 'o' && segments.length >= 3) {
    const workspaceSlug = decode(segments[1]);
    if (segments.length === 3 && segments[2] === 'admin') {
      return { kind: 'org-admin', workspaceSlug };
    }
    if (segments.length === 4 && segments[3] === 'publish') {
      return { kind: 'publish', workspaceSlug, vaultId: decode(segments[2]) };
    }
    if (segments.length >= 5 && (segments[3] === 'n' || segments[3] === 'f')) {
      const rest = segments.slice(4).map(decode).join('/');
      const vaultId = decode(segments[2]);
      return segments[3] === 'n'
        ? { kind: 'note', workspaceSlug, vaultId, path: rest }
        : { kind: 'folder', workspaceSlug, vaultId, path: rest };
    }
  }

  return { kind: 'unknown', pathname };
}

export function urlFor(route: Route): string {
  switch (route.kind) {
    case 'home':
      return '/';
    case 'note':
      return `/o/${encodeURIComponent(route.workspaceSlug)}/${encodeURIComponent(route.vaultId)}/n/${encodePath(route.path)}`;
    case 'folder':
      return `/o/${encodeURIComponent(route.workspaceSlug)}/${encodeURIComponent(route.vaultId)}/f/${encodePath(route.path)}`;
    case 'org-admin':
      return `/o/${encodeURIComponent(route.workspaceSlug)}/admin`;
    case 'system-admin':
      return '/admin';
    case 'search':
      return route.query ? `/search?q=${encodeURIComponent(route.query)}` : '/search';
    case 'pub-contents':
      return `/pub/${encodeURIComponent(route.slug)}`;
    case 'pub-note':
      return `/pub/${encodeURIComponent(route.slug)}/n/${encodePath(route.path)}`;
    case 'publish':
      return `/o/${encodeURIComponent(route.workspaceSlug)}/${encodeURIComponent(route.vaultId)}/publish`;
    case 'unknown':
      return route.pathname;
  }
}

export function currentUrl(): string {
  return window.location.pathname + window.location.search;
}
