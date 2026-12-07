import { BranchIcon, IconSpinner } from '../icons';
import { pluralNotes } from '../utils';

type Props = {
  branch: string;
  syncState: string;
  syncLabel: string;
  notesCount: number;
  hasNote: boolean;
  words: number;
  busy: string | null;
};

export function WorkspaceStatusBar({
  branch,
  syncState,
  syncLabel,
  notesCount,
  hasNote,
  words,
  busy,
}: Props) {
  return (
    <footer className="statusbar">
      <div className="sb-left">
        <span className="sb-item"><BranchIcon />{branch}</span>
        <span className="sb-sep" />
        <span className="sb-item"><span className={`state-dot ${syncState}`} />{syncLabel}</span>
        <span className="sb-sep" />
        <span className="sb-item">{notesCount} {pluralNotes(notesCount)}</span>
      </div>
      <div className="sb-right">
        {hasNote && (
          <>
            <span className="sb-item">{words} слов</span>
            <span className="sb-sep" />
          </>
        )}
        <span className="sb-item">Markdown</span>
        {busy && (
          <>
            <span className="sb-sep" />
            <span className="sb-item">
              <IconSpinner className="spin" />
              {busy === 'save' ? 'Сохраняю' : busy === 'sync' ? 'Синхронизирую' : 'Загружаю'}
            </span>
          </>
        )}
      </div>
    </footer>
  );
}
