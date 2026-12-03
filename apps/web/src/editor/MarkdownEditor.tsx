import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import { Compartment, EditorState } from '@codemirror/state';
import { drawSelection, EditorView, keymap } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { defaultHighlightStyle, foldKeymap, syntaxHighlighting } from '@codemirror/language';
import {
  autocompletion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { livePreview } from './livePreview';
import { blockWidgets } from './blocks';
import { formatToolbar } from './formatToolbar';
import { applyMarkdownAction, type MarkdownAction } from './formatActions';
import './editor.css';

type Mode = 'live' | 'source';

type Props = {
  value: string;
  docKey: string;
  mode: Mode;
  wikiTargets?: string[];
  spellcheck?: boolean;
  wikiAutocomplete?: boolean;
  onAttachFile?: (file: File) => Promise<string>;
  headingTitle?: string;
  jumpLine?: number | null;
  onJumpHandled?: () => void;
  onChange: (value: string) => void;
};

export type MarkdownEditorHandle = {
  insertText: (text: string) => void;
  focus: () => void;
  goToHeading: (index: number) => void;
  goToLine: (lineNumber: number) => void;
  applyAction: (action: MarkdownAction) => void;
};

function initialAnchor(doc: string): number {
  if (!doc.startsWith('---\n')) return 0;
  const lines = doc.split('\n');
  if (lines[0].trim() !== '---') return 0;
  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index].trim() === '---') {
      return Math.min(lines.slice(0, index + 1).join('\n').length + 1, doc.length);
    }
  }
  return 0;
}

const editorTheme = EditorView.theme(
  {
    '&': {
      backgroundColor: 'transparent',
      color: 'inherit',
      fontSize: 'var(--editor-font-size, 16px)',
    },
    '&.cm-focused': { outline: 'none' },
    '.cm-content': {
      padding: '0',
      minHeight: '55vh',
      fontFamily: 'inherit',
      caretColor: 'var(--accent)',
    },
    '.cm-line': { padding: '0' },
    '.cm-scroller': {
      fontFamily: 'inherit',
      lineHeight: 'var(--editor-line-height, 1.75)',
      overflow: 'visible',
    },
    '.cm-cursor, .cm-dropCursor': {
      borderLeftColor: 'var(--accent)',
      borderLeftWidth: '1.5px',
    },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
      backgroundColor: 'rgba(45, 212, 191, 0.18)',
    },
    '.cm-widgetBuffer': { display: 'none' },
    '.cm-tooltip-autocomplete': {
      background: 'var(--bg-elev)',
      border: '1px solid var(--border)',
      borderRadius: '6px',
      overflow: 'hidden',
    },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
      background: 'var(--accent-soft)',
      color: 'var(--text)',
    },
  },
  { dark: true },
);

export const MarkdownEditor = forwardRef<MarkdownEditorHandle, Props>(
  function MarkdownEditor(
    {
      value,
      docKey,
      mode,
      wikiTargets,
      spellcheck = true,
      wikiAutocomplete = true,
      onAttachFile,
      headingTitle,
      jumpLine,
      onJumpHandled,
      onChange,
    },
    ref,
  ) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const valueRef = useRef(value);
  const modeRef = useRef(mode);
  const targetsRef = useRef<string[]>(wikiTargets ?? []);
  const spellcheckRef = useRef(spellcheck);
  const wikiRef = useRef(wikiAutocomplete);
  const attachFileRef = useRef(onAttachFile);
  const headingTitleRef = useRef(headingTitle);
  const onJumpHandledRef = useRef(onJumpHandled);
  const compartment = useRef(new Compartment());
  const behaviorCompartment = useRef(new Compartment());

  useImperativeHandle(
    ref,
    () => ({
      insertText(text: string) {
        const view = viewRef.current;
        if (!view) return;
        const { from, to } = view.state.selection.main;
        view.dispatch({
          changes: { from, to, insert: text },
          selection: { anchor: from + text.length },
        });
        view.focus();
      },
      focus() {
        viewRef.current?.focus();
      },
      goToHeading(index: number) {
        const view = viewRef.current;
        if (!view) return;
        const doc = view.state.doc;
        let current = 0;
        let firstHeading = true;
        const skipTitle = (headingTitleRef.current ?? '').trim().toLowerCase();
        for (let lineNumber = 1; lineNumber <= doc.lines; lineNumber += 1) {
          const line = doc.line(lineNumber);
          if (!/^#{1,6}\s/.test(line.text)) continue;
          const headingText = line.text.replace(/^#{1,6}\s+/, '').trim();
          const isDuplicateTitle =
            firstHeading &&
            /^#\s/.test(line.text) &&
            skipTitle.length > 0 &&
            headingText.replace(/[*_`]/g, '').trim().toLowerCase() === skipTitle;
          firstHeading = false;
          if (isDuplicateTitle) continue;
          if (current === index) {
            view.dispatch({
              selection: { anchor: line.from },
              effects: EditorView.scrollIntoView(line.from, { y: 'start', yMargin: 64 }),
            });
            view.focus();
            return;
          }
          current += 1;
        }
      },
      goToLine(lineNumber: number) {
        const view = viewRef.current;
        if (!view) return;
        const doc = view.state.doc;
        const number = Math.min(Math.max(1, lineNumber), doc.lines);
        const line = doc.line(number);
        view.dispatch({
          selection: { anchor: line.from, head: line.to },
          effects: EditorView.scrollIntoView(line.from, { y: 'center' }),
        });
        view.focus();
      },
      applyAction(action: MarkdownAction) {
        const view = viewRef.current;
        if (!view) return;
        applyMarkdownAction(view, action);
      },
    }),
    [],
  );

  onChangeRef.current = onChange;
  valueRef.current = value;
  modeRef.current = mode;
  targetsRef.current = wikiTargets ?? [];
  spellcheckRef.current = spellcheck;
  wikiRef.current = wikiAutocomplete;
  attachFileRef.current = onAttachFile;
  headingTitleRef.current = headingTitle;
  onJumpHandledRef.current = onJumpHandled;

  const wikiSource = useCallback(
    (context: CompletionContext): CompletionResult | null => {
      const before = context.matchBefore(/\[\[[^\[\]\n]*$/);
      if (!before) return null;

      const query = before.text.slice(2).toLowerCase();
      const options = targetsRef.current
        .filter((target) => !query || target.toLowerCase().includes(query))
        .slice(0, 40)
        .map((target) => ({
          label: target,
          type: 'text',
          apply: (
            view: EditorView,
            completion: { label: string },
            from: number,
            to: number,
          ) => {
            const insert = `${completion.label}]]`;
            view.dispatch({
              changes: { from, to, insert },
              selection: { anchor: from + insert.length },
            });
          },
        }));

      if (options.length === 0) return null;
      return {
        from: before.from + 2,
        options,
        validFor: /^[^\[\]\n]*$/,
      };
    },
    [],
  );

  const behaviorExtensions = useCallback(
    () => [
      EditorView.contentAttributes.of({ spellcheck: String(spellcheckRef.current) }),
      ...(wikiRef.current
        ? [autocompletion({ override: [wikiSource], activateOnTyping: true })]
        : []),
      formatToolbar,
      EditorView.domEventHandlers({
        paste: (event, view) => {
          const transfer = event.clipboardData;
          if (!transfer || !attachFileRef.current) return false;

          const files: File[] = [];
          for (const item of Array.from(transfer.items)) {
            if (item.kind !== 'file') continue;
            const file = item.getAsFile();
            if (file) files.push(file);
          }
          if (files.length === 0) {
            files.push(...Array.from(transfer.files));
          }
          if (files.length === 0) return false;

          event.preventDefault();
          void (async () => {
            for (const file of files) {
              try {
                const markdown = await attachFileRef.current?.(file);
                if (!markdown) continue;
                const { from, to } = view.state.selection.main;
                view.dispatch({
                  changes: { from, to, insert: markdown },
                  selection: { anchor: from + markdown.length },
                });
                view.focus();
              } catch {
                // The parent component renders the upload error.
              }
            }
          })();
          return true;
        },
      }),
    ],
    [wikiSource],
  );

  const makeState = useCallback((doc: string, currentMode: Mode) => {
    return EditorState.create({
      doc,
      selection: { anchor: initialAnchor(doc) },
      extensions: [
        history(),
        drawSelection(),
        keymap.of([
          {
            key: 'Ctrl-b',
            run: (view) => {
              applyMarkdownAction(view, 'bold');
              return true;
            },
          },
          {
            key: 'Ctrl-i',
            run: (view) => {
              applyMarkdownAction(view, 'italic');
              return true;
            },
          },
          {
            key: 'Ctrl-k',
            run: (view) => {
              applyMarkdownAction(view, 'link');
              return true;
            },
          },
          ...defaultKeymap,
          indentWithTab,
          ...historyKeymap,
          ...foldKeymap,
        ]),
        markdown({ base: markdownLanguage }),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        EditorView.lineWrapping,
        editorTheme,
        behaviorCompartment.current.of(behaviorExtensions()),
        compartment.current.of(
          currentMode === 'live' ? [livePreview(), blockWidgets] : [],
        ),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
      ],
    });
  }, [wikiSource, behaviorExtensions]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const view = new EditorView({
      state: makeState(valueRef.current, modeRef.current),
      parent: host,
    });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [makeState]);

  // Switching notes resets the document and the undo history.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.setState(makeState(valueRef.current, modeRef.current));
  }, [docKey, makeState]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current === value) return;
    view.dispatch({
      changes: { from: 0, to: current.length, insert: value },
    });
  }, [value]);

  useEffect(() => {
    if (jumpLine == null) return;
    const view = viewRef.current;
    if (!view) return;
    const number = Math.min(Math.max(1, jumpLine), view.state.doc.lines);
    const line = view.state.doc.line(number);
    view.dispatch({
      selection: { anchor: line.from, head: line.to },
      effects: EditorView.scrollIntoView(line.from, { y: 'center' }),
    });
    view.focus();
    onJumpHandledRef.current?.();
  }, [jumpLine, docKey]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartment.current.reconfigure(
        mode === 'live' ? [livePreview(), blockWidgets] : [],
      ),
    });
  }, [mode]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: behaviorCompartment.current.reconfigure(behaviorExtensions()),
    });
  }, [spellcheck, wikiAutocomplete, behaviorExtensions]);

  return (
    <div
      ref={hostRef}
      className={mode === 'source' ? 'cm-host is-source' : 'cm-host'}
    />
  );
});
