export type ReadingPosition = {
  path: string;
  heading: string;
  level: number;
  scrollTop: number;
  updatedAt: number;
};

const storageKey = (vaultId: string, path: string) =>
  `vault.readPosition.${vaultId}.${encodeURIComponent(path)}`;

export function readReadingPosition(vaultId: string, path: string): ReadingPosition | null {
  try {
    const raw = localStorage.getItem(storageKey(vaultId, path));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ReadingPosition>;
    if (
      parsed.path !== path ||
      typeof parsed.heading !== 'string' ||
      typeof parsed.level !== 'number' ||
      typeof parsed.scrollTop !== 'number' ||
      !Number.isFinite(parsed.scrollTop)
    ) {
      return null;
    }
    return {
      path,
      heading: parsed.heading,
      level: parsed.level,
      scrollTop: Math.max(0, parsed.scrollTop),
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function writeReadingPosition(vaultId: string, position: ReadingPosition): void {
  try {
    localStorage.setItem(storageKey(vaultId, position.path), JSON.stringify(position));
  } catch {
    // Position persistence is best-effort; reading must keep working.
  }
}

export function clearReadingPosition(vaultId: string, path: string): void {
  try {
    localStorage.removeItem(storageKey(vaultId, path));
  } catch {
    // Ignore unavailable storage.
  }
}


export function latestReadingPosition(vaultId: string): ReadingPosition | null {
  const prefix = `vault.readPosition.${vaultId}.`;
  let latest: ReadingPosition | null = null;
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (!key?.startsWith(prefix)) continue;
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Partial<ReadingPosition>;
      if (
        typeof parsed.path !== 'string' ||
        typeof parsed.heading !== 'string' ||
        typeof parsed.level !== 'number' ||
        typeof parsed.scrollTop !== 'number' ||
        typeof parsed.updatedAt !== 'number'
      ) {
        continue;
      }
      if (!latest || parsed.updatedAt > latest.updatedAt) {
        latest = {
          path: parsed.path,
          heading: parsed.heading,
          level: parsed.level,
          scrollTop: parsed.scrollTop,
          updatedAt: parsed.updatedAt,
        };
      }
    }
  } catch {
    return null;
  }
  return latest;
}
