export type StoredDraft = {
  content: string;
  savedAt: number;
  baseSha: string;
};

function draftKey(vaultId: string, path: string): string {
  return `vault.draft.${vaultId}.${path}`;
}

export function readDraft(vaultId: string, path: string): StoredDraft | null {
  try {
    const raw = localStorage.getItem(draftKey(vaultId, path));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredDraft>;
    if (typeof parsed.content !== 'string' || typeof parsed.savedAt !== 'number') {
      return null;
    }
    return {
      content: parsed.content,
      savedAt: parsed.savedAt,
      baseSha: typeof parsed.baseSha === 'string' ? parsed.baseSha : '',
    };
  } catch {
    return null;
  }
}

export function writeDraft(vaultId: string, path: string, draft: StoredDraft): boolean {
  try {
    localStorage.setItem(draftKey(vaultId, path), JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(vaultId: string, path: string): void {
  try {
    localStorage.removeItem(draftKey(vaultId, path));
  } catch {
    // Storage may be unavailable in private mode; drafts are best-effort.
  }
}

export function formatDraftTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
  });
}
