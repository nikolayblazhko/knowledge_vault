export type InstructionProgress = Record<string, string[]>;

const key = (vaultId: string) => `vault.instructionProgress.${vaultId}`;

export function readInstructionProgress(vaultId: string): InstructionProgress {
  try {
    const raw = localStorage.getItem(key(vaultId));
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: InstructionProgress = {};
    for (const [instruction, steps] of Object.entries(parsed as Record<string, unknown>)) {
      if (!Array.isArray(steps)) continue;
      result[instruction] = [
        ...new Set(steps.filter((step): step is string => typeof step === 'string')),
      ];
    }
    return result;
  } catch {
    return {};
  }
}

export function writeInstructionProgress(vaultId: string, progress: InstructionProgress): void {
  try {
    localStorage.setItem(key(vaultId), JSON.stringify(progress));
  } catch {
    // Progress is local-only; the instruction still works without it.
  }
}
