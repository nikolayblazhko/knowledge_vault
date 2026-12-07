import type { InstructionSummary, PageSummary, PathPreview, CopyFolderResult, CopyNoteResult, Workspace } from '../types';
import { pluralRu } from '../utils';
import { CopyNoteDialog } from './CopyNoteDialog';
import { InstructionBuilderDialog } from './InstructionBuilderDialog';
import { CreateNoteDialog } from './CreateNoteDialog';
import { RenameDialog } from './RenameDialog';
import { PathPreviewDialog } from './PathPreviewDialog';
import { ConfirmDialog } from './ConfirmDialog';
import { UnsavedCloseDialog } from './UnsavedCloseDialog';

export type CopySource = {
  vaultId: string;
  path: string;
  title: string;
  kind: 'note' | 'folder';
};

export type CreateDialogState = {
  kind: 'note' | 'folder';
  dir: string;
  initialTitle?: string;
};

export type InstructionEditorState = {
  summary: InstructionSummary;
  content: string;
  blobSha: string;
};

export type MoveRequest = { from: string; to: string };

type Props = {
  copySource: CopySource | null;
  organizations: Workspace[];
  onCloseCopy: () => void;
  onCopied: (result: CopyNoteResult | CopyFolderResult) => void;

  instructionOpen: boolean;
  instructionEditor: InstructionEditorState | null;
  instructionNewTitle: string;
  instructionPages: PageSummary[];
  instructionFolders: string[];
  instructionInitialSteps: PageSummary[];
  onCloseInstruction: () => void;
  onCreateInstruction: (title: string, description: string, steps: PageSummary[]) => Promise<void>;

  createDialog: CreateDialogState | null;
  onCloseCreate: () => void;
  onCreateEntry: (title: string) => Promise<void>;

  renameTarget: string | null;
  onCloseRename: () => void;
  onRename: (name: string) => Promise<void>;
  onPreviewRename: (name: string) => Promise<PathPreview | null>;

  moveRequest: MoveRequest | null;
  vaultId: string | null;
  onCloseMove: () => void;
  onConfirmMove: () => Promise<void>;
  onDontAskMove: () => void;

  deleteTarget: string | null;
  deleteIsDir: boolean;
  onCloseDelete: () => void;
  onDelete: () => Promise<void>;

  closeRequest: string | null;
  saving: boolean;
  onCancelClose: () => void;
  onSaveClose: () => Promise<void>;
  onDiscardClose: () => void;

  splitCloseOpen: boolean;
  onCloseSplitClose: () => void;
  onConfirmSplitClose: () => void;

  revertOpen: boolean;
  onCloseRevert: () => void;
  onConfirmRevert: () => void;
};

export function WorkspaceEditDialogs({
  copySource,
  organizations,
  onCloseCopy,
  onCopied,
  instructionOpen,
  instructionEditor,
  instructionNewTitle,
  instructionPages,
  instructionFolders,
  instructionInitialSteps,
  onCloseInstruction,
  onCreateInstruction,
  createDialog,
  onCloseCreate,
  onCreateEntry,
  renameTarget,
  onCloseRename,
  onRename,
  onPreviewRename,
  moveRequest,
  vaultId,
  onCloseMove,
  onConfirmMove,
  onDontAskMove,
  deleteTarget,
  deleteIsDir,
  onCloseDelete,
  onDelete,
  closeRequest,
  saving,
  onCancelClose,
  onSaveClose,
  onDiscardClose,
  splitCloseOpen,
  onCloseSplitClose,
  onConfirmSplitClose,
  revertOpen,
  onCloseRevert,
  onConfirmRevert,
}: Props) {
  function baseOf(path: string): string {
    const index = path.lastIndexOf('/');
    return index >= 0 ? path.slice(index + 1) : path;
  }

  function dirOf(path: string): string {
    const index = path.lastIndexOf('/');
    return index >= 0 ? path.slice(0, index) : '';
  }

  return (
    <>
      {copySource && (
        <CopyNoteDialog
          sourceVaultId={copySource.vaultId}
          sourcePath={copySource.path}
          sourceTitle={copySource.title}
          kind={copySource.kind}
          organizations={organizations}
          onClose={onCloseCopy}
          onCopied={(result) => {
            if ('files' in result) {
              onCopied(result);
            } else {
              onCopied(result);
            }
          }}
        />
      )}
      {instructionOpen && (
        <InstructionBuilderDialog
          pages={instructionPages}
          folders={instructionFolders}
          editing={Boolean(instructionEditor)}
          initialTitle={instructionEditor?.summary.title ?? instructionNewTitle}
          initialDescription={instructionEditor?.summary.description ?? ''}
          initialSteps={instructionInitialSteps}
          onClose={onCloseInstruction}
          onCreate={onCreateInstruction}
        />
      )}
      {createDialog && (
        <CreateNoteDialog
          kind={createDialog.kind}
          dir={createDialog.dir}
          initialTitle={createDialog.initialTitle}
          onClose={onCloseCreate}
          onCreate={onCreateEntry}
        />
      )}
      {renameTarget && (
        <RenameDialog
          initial={baseOf(renameTarget).replace(/\.md$/i, '')}
          dir={dirOf(renameTarget)}
          isMarkdown={/\.md$/i.test(renameTarget)}
          onClose={onCloseRename}
          onRename={onRename}
          onPreview={onPreviewRename}
        />
      )}
      {moveRequest && vaultId && (
        <PathPreviewDialog
          vaultId={vaultId}
          from={moveRequest.from}
          to={moveRequest.to}
          onClose={onCloseMove}
          onConfirm={onConfirmMove}
          onDontAsk={onDontAskMove}
        />
      )}
      {deleteTarget && (
        <ConfirmDialog
          title={deleteIsDir ? 'Удалить папку?' : 'Удалить заметку?'}
          message={
            deleteIsDir
              ? `Папка «${deleteTarget}» и всё её содержимое будут удалены. Файлы останутся в истории git.`
              : `Файл «${deleteTarget}» будет удалён. Вернуть его можно через историю git.`
          }
          confirmLabel="Удалить"
          danger
          onClose={onCloseDelete}
          onConfirm={onDelete}
        />
      )}
      {closeRequest && (
        <UnsavedCloseDialog
          path={closeRequest}
          busy={saving}
          onCancel={onCancelClose}
          onSave={onSaveClose}
          onDiscard={onDiscardClose}
        />
      )}
      {splitCloseOpen && (
        <ConfirmDialog
          title="Закрыть вторую панель?"
          message="Есть несохранённые изменения. Они сохранятся в черновик и останутся доступны при следующем открытии."
          confirmLabel="Закрыть панель"
          onClose={onCloseSplitClose}
          onConfirm={async () => onConfirmSplitClose()}
        />
      )}
      {revertOpen && (
        <ConfirmDialog
          title="Отменить изменения?"
          message="Заметка вернётся к версии с сервера, черновик будет удалён."
          confirmLabel="Отменить изменения"
          danger
          onClose={onCloseRevert}
          onConfirm={async () => onConfirmRevert()}
        />
      )}
    </>
  );
}
