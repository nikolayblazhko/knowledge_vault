import { AlertIcon, XIcon } from '../icons';
import { ContextPanel, type ContextPanelProps } from './ContextPanel';
import { NoteView, type NoteViewProps } from './NoteView';

type Props = {
  splitOpen: boolean;
  panelOpen: boolean;
  error: string | null;
  onDismissError: () => void;
  primary: NoteViewProps;
  secondary: NoteViewProps | null;
  context: ContextPanelProps | null;
  onSaveSplit: () => void;
};

export function NoteArea({
  splitOpen,
  panelOpen,
  error,
  onDismissError,
  primary,
  secondary,
  context,
  onSaveSplit,
}: Props) {
  return (
    <div className={splitOpen ? 'workspace-body split-open' : 'workspace-body'}>
      <div className={splitOpen ? 'editor-pane split-pane' : 'editor-pane'}>
        {error && (
          <div className="banner error">
            <AlertIcon />
            <span className="grow">{error}</span>
            <button className="icon-btn" onClick={onDismissError} aria-label="Скрыть">
              <XIcon />
            </button>
          </div>
        )}

        <NoteView {...primary} />
      </div>

      {splitOpen && secondary && (
        <div
          className="editor-pane split-pane split-secondary"
          onKeyDownCapture={(event) => {
            const mod = event.metaKey || event.ctrlKey;
            if (mod && event.key.toLowerCase() === 's') {
              event.preventDefault();
              event.stopPropagation();
              onSaveSplit();
            }
          }}
        >
          <NoteView {...secondary} />
        </div>
      )}

      {panelOpen && !splitOpen && context && <ContextPanel {...context} />}
    </div>
  );
}
