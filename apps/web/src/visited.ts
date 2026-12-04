const key = (vaultId: string) => `vault.visited.${vaultId}`;

export function readVisited(vaultId: string): string[] {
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

export function markVisited(vaultId: string, path: string): void {
  try {
    const existing = readVisited(vaultId);
    if (existing.includes(path)) return;
    localStorage.setItem(key(vaultId), JSON.stringify([...existing, path]));
  } catch {
    // Reading should never depend on local progress persistence.
  }
}
