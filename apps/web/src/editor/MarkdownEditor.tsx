import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import { Compartment, EditorState } from '@codemirror/state';
import { drawSelection, EditorView, keymap } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { livePreview } from './livePreview';
import './editor.css';

type Mode = 'live' | 'source';

type Props = {
  value: string;
  docKey: string;
  mode: Mode;
  onChange: (value: string) => void;
};

export type MarkdownEditorHandle = {
  insertText: (text: string) => void;
  focus: () => void;
};

const editorTheme = EditorView.theme(
  {
    '&': {
      backgroundColor: 'transparent',
      color: 'inherit',
      fontSize: '16px',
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
      lineHeight: '1.75',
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
  },
  { dark: true },
);

export const MarkdownEditor = forwardRef<MarkdownEditorHandle, Props>(
  function MarkdownEditor({ value, docKey, mode, onChange }, ref) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const valueRef = useRef(value);
  const modeRef = useRef(mode);
  const compartment = useRef(new Compartment());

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
    }),
    [],
  );

  onChangeRef.current = onChange;
  valueRef.current = value;
  modeRef.current = mode;

  const makeState = useCallback((doc: string, currentMode: Mode) => {
    return EditorState.create({
      doc,
      extensions: [
        history(),
        drawSelection(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        markdown({ base: markdownLanguage }),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        EditorView.lineWrapping,
        editorTheme,
        compartment.current.of(currentMode === 'live' ? livePreview() : []),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
      ],
    });
  }, []);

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
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: compartment.current.reconfigure(mode === 'live' ? livePreview() : []),
    });
  }, [mode]);

  return (
    <div
      ref={hostRef}
      className={mode === 'source' ? 'cm-host is-source' : 'cm-host'}
    />
  );
});
