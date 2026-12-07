import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { ApiError, api, describeError } from '../api';
import type { SaveResult } from '../api';
import { clearDraft, readDraft, writeDraft } from '../drafts';
import type { StoredDraft } from '../drafts';
import type { Note } from '../types';

export type AccessIssue = { title: string; message: string };

type Options = {
  vaultId: string | null;
  /** Path of the note currently shown in this pane. */
  path: string | null;
  /** Called when a load opens another note (or fails and clears the pane). */
  onPathChange?: (path: string | null) => void;
  /** True while a save is running for this pane. */
  saving: boolean;
  setSaving: (saving: boolean) => void;
  /** A note load is starting or finished. */
  onLoading?: (loading: boolean) => void;
  onError: (message: string | null) => void;
  onSaveError?: (message: string | null) => void;
  onLoaded?: (note: Note, path: string, vaultId: string) => void;
  onSaved?: (note: Note, result: SaveResult) => void;
  onAccessIssue?: (issue: AccessIssue) => void;
  onNotFound?: () => void;
  onDirty?: (path: string | null, dirty: boolean) => void;
  onDraftSaving?: (saving: boolean) => void;
};

/**
 * One editable document: the loaded note, its draft, the debounced draft
 * autosave, conflict handling and draft recovery. The workspace uses it twice —
 * the main pane and the split pane — so every cross-cutting update (tabs,
 * toasts, status, vault sync state) goes through callbacks instead of the hook
 * reaching into workspace state.
 */
export function useNoteEditor(options: Options) {
  const [note, setNote] = useState<Note | null>(null);
  const [draft, setDraft] = useState('');
  const [dirty, setDirty] = useState(false);
  const [conflict, setConflict] = useState<Note | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [recoveredDraft, setRecoveredDraft] = useState<StoredDraft | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);

  // The callbacks change on every render; keep them out of the callback
  // dependency lists so `load` and `save` keep the stable identity they had
  // when they were created once inside the workspace component.
  const handlers = useRef(options);
  handlers.current = options;
  const { vaultId, saving, path } = options;

  const load = useCallback(
    async (targetVaultId: string, notePath: string): Promise<boolean> => {
      const { onLoading, onLoaded, onAccessIssue, onNotFound, onError } =
        handlers.current;
      onLoading?.(true);
      try {
        const response = await api.note(targetVaultId, notePath);
        setNote(response.note);
        setDraft(response.note.content);
        setDirty(false);
        setConflict(null);
        setSaveError(null);
        setLastSavedAt(response.note.updatedAt);
        setDraftSavedAt(null);
        handlers.current.onPathChange?.(notePath);

        const storedDraft = readDraft(targetVaultId, notePath);
        if (storedDraft && storedDraft.content !== response.note.content) {
          setRecoveredDraft(storedDraft);
        } else {
          setRecoveredDraft(null);
          if (storedDraft) clearDraft(targetVaultId, notePath);
        }
        onLoaded?.(response.note, notePath, targetVaultId);
        onError(null);
        return true;
      } catch (err) {
        if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          setNote(null);
          handlers.current.onPathChange?.(null);
          setDraft('');
          setDirty(false);
          onNotFound?.();
          onAccessIssue?.(
            err.status === 403
              ? {
                  title: 'Нет доступа',
                  message:
                    'У вас нет прав на просмотр этой страницы в данном хранилище.',
                }
              : {
                  title: 'Страница не найдена',
                  message:
                    'Такой страницы нет — возможно, её переименовали или удалили.',
                },
          );
          return false;
        }
        onError(describeError(err));
        return false;
      } finally {
        onLoading?.(false);
      }
    },
    [],
  );

  const changeDraft = useCallback(
    (value: string) => {
      const current = handlers.current;
      setDraft(value);
      const isDirty = value !== (note?.content ?? '');
      setDirty(isDirty);
      current.onDirty?.(note?.path ?? null, isDirty);
    },
    [note],
  );

  const revertDraft = useCallback(() => {
    if (!note) return;
    setDraft(note.content);
    setDirty(false);
    setDraftSavedAt(null);
    setRecoveredDraft(null);
    if (vaultId) clearDraft(vaultId, note.path);
    handlers.current.onDirty?.(note.path, false);
  }, [note, vaultId]);

  const restoreDraft = useCallback(() => {
    if (!recoveredDraft) return;
    const isDirty = recoveredDraft.content !== (note?.content ?? '');
    setDraft(recoveredDraft.content);
    setDirty(isDirty);
    setDraftSavedAt(recoveredDraft.savedAt);
    setRecoveredDraft(null);
    handlers.current.onDirty?.(note?.path ?? null, isDirty);
  }, [recoveredDraft, note]);

  const discardRecoveredDraft = useCallback(() => {
    if (vaultId && note) clearDraft(vaultId, note.path);
    setRecoveredDraft(null);
    setDraftSavedAt(null);
  }, [vaultId, note]);

  const flushDraft = useCallback(() => {
    if (!vaultId || !path || !note || !dirty) return;
    const savedAt = Date.now();
    if (
      writeDraft(vaultId, path, {
        content: draft,
        savedAt,
        baseSha: note.blobSha,
      })
    ) {
      setDraftSavedAt(savedAt);
    }
  }, [vaultId, path, note, draft, dirty]);

  const words = useMemo(() => {
    const text = (draft || note?.body || '').trim();
    return text ? text.split(/\s+/).length : 0;
  }, [draft, note]);

  useEffect(() => {
    if (!vaultId || !path || !note || !dirty) {
      handlers.current.onDraftSaving?.(false);
      return;
    }
    handlers.current.onDraftSaving?.(true);
    const timer = window.setTimeout(() => {
      const savedAt = Date.now();
      if (
        writeDraft(vaultId, path, {
          content: draft,
          savedAt,
          baseSha: note.blobSha,
        })
      ) {
        setDraftSavedAt(savedAt);
      }
      handlers.current.onDraftSaving?.(false);
    }, 1200);
    return () => {
      window.clearTimeout(timer);
      handlers.current.onDraftSaving?.(false);
    };
  }, [vaultId, path, note, draft, dirty]);

  const save = useCallback(
    async (force = false): Promise<boolean> => {
      const { setSaving, onSaved, onSaveError } = handlers.current;
      if (!vaultId || !note || saving) return false;
      setSaving(true);
      setSaveError(null);
      try {
        const result = await api.saveNote(
          vaultId,
          note.path,
          draft,
          force ? undefined : note.blobSha,
        );
        setNote(result.note);
        setDraft(result.note.content);
        setDirty(false);
        setConflict(null);
        setSaveError(null);
        setLastSavedAt(new Date().toISOString());
        setDraftSavedAt(null);
        setRecoveredDraft(null);
        clearDraft(vaultId, result.note.path);
        onSaved?.(result.note, result);
        return true;
      } catch (err) {
        if (
          err instanceof ApiError &&
          err.status === 409 &&
          err.details &&
          typeof err.details === 'object' &&
          'current' in err.details
        ) {
          setConflict((err.details as { current: Note }).current);
        } else {
          setSaveError(describeError(err));
          onSaveError?.(describeError(err));
        }
        return false;
      } finally {
        setSaving(false);
      }
    },
    [vaultId, note, draft, saving],
  );

  return {
    note,
    setNote,
    draft,
    setDraft,
    dirty,
    setDirty,
    conflict,
    setConflict,
    saveError,
    setSaveError,
    recoveredDraft,
    setRecoveredDraft,
    lastSavedAt,
    setLastSavedAt,
    draftSavedAt,
    setDraftSavedAt,
    words,
    load,
    save,
    changeDraft,
    revertDraft,
    restoreDraft,
    discardRecoveredDraft,
    flushDraft,
  };
}

export type NoteEditor = ReturnType<typeof useNoteEditor>;
