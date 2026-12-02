export type StoredTabs = {
  tabs: string[];
  active: string | null;
};

function tabsKey(vaultId: string): string {
  return `vault.tabs.${vaultId}`;
}

export function readTabs(vaultId: string): StoredTabs | null {
  try {
    const raw = localStorage.getItem(tabsKey(vaultId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredTabs>;
    if (!Array.isArray(parsed.tabs) || parsed.tabs.some((path) => typeof path !== 'string')) {
      return null;
    }
    return {
      tabs: parsed.tabs,
      active: typeof parsed.active === 'string' ? parsed.active : null,
    };
  } catch {
    return null;
  }
}

export function writeTabs(vaultId: string, tabs: string[], active: string | null): void {
  try {
    localStorage.setItem(tabsKey(vaultId), JSON.stringify({ tabs, active }));
  } catch {
    // Session restore is best-effort; private mode may block storage.
  }
}
