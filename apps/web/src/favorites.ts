const key = (vaultId: string) => `vault.favorites.${vaultId}`;

export function readFavorites(vaultId: string): string[] {
  try {
    const raw = localStorage.getItem(key(vaultId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((value): value is string => typeof value === 'string'))];
  } catch {
    return [];
  }
}

export function writeFavorites(vaultId: string, paths: string[]): void {
  try {
    localStorage.setItem(key(vaultId), JSON.stringify([...new Set(paths)]));
  } catch {
    // Favorites are a local convenience; ignore unavailable storage.
  }
}
