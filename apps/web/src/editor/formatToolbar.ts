import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';

type Action = {
  label: string;
  title: string;
  apply: (view: EditorView) => void;
};

function wrapSelection(view: EditorView, before: string, after: string): void {
  const { from, to } = view.state.selection.main;
  if (from === to) return;
  const text = view.state.sliceDoc(from, to);
  view.dispatch({
    changes: { from, to, insert: `${before}${text}${after}` },
    selection: { anchor: from + before.length, head: from + before.length + text.length },
  });
  view.focus();
}

function prefixLines(view: EditorView, prefix: string): void {
  const { from, to } = view.state.selection.main;
  if (from === to) return;
  const first = view.state.doc.lineAt(from).number;
  const last = view.state.doc.lineAt(to).number;
  const changes: { from: number; insert: string }[] = [];

  for (let number = first; number <= last; number += 1) {
    const line = view.state.doc.line(number);
    changes.push({ from: line.from, insert: prefix });
  }

  view.dispatch({
    changes,
    selection: { anchor: from + prefix.length, head: to + prefix.length * changes.length },
  });
  view.focus();
}

const ACTIONS: Action[] = [
  { label: 'B', title: 'Жирный', apply: (view) => wrapSelection(view, '**', '**') },
  { label: 'I', title: 'Курсив', apply: (view) => wrapSelection(view, '*', '*') },
  { label: 'code', title: 'Инлайн-код', apply: (view) => wrapSelection(view, '`', '`') },
  { label: 'S', title: 'Зачёркнутый', apply: (view) => wrapSelection(view, '~~', '~~') },
  { label: 'H2', title: 'Заголовок H2', apply: (view) => prefixLines(view, '## ') },
  { label: '❝', title: 'Цитата', apply: (view) => prefixLines(view, '> ') },
  {
    label: '🔗',
    title: 'Ссылка',
    apply: (view) => {
      const url = window.prompt('Куда ведёт ссылка?', 'https://');
      if (!url) return;
      const { from, to } = view.state.selection.main;
      const text = view.state.sliceDoc(from, to);
      view.dispatch({
        changes: { from, to, insert: `[${text}](${url})` },
        selection: { anchor: from + text.length + url.length + 4 },
      });
      view.focus();
    },
  },
];

export const formatToolbar = ViewPlugin.fromClass(
  class {
    readonly dom: HTMLDivElement;
    private readonly view: EditorView;
    private frame = 0;
    private readonly onScroll = () => this.schedule();

    constructor(view: EditorView) {
      this.view = view;
      this.dom = document.createElement('div');
      this.dom.className = 'cm-format-toolbar';
      this.dom.setAttribute('role', 'toolbar');
      this.dom.setAttribute('aria-label', 'Форматирование');

      for (const action of ACTIONS) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = action.label;
        button.title = action.title;
        button.addEventListener('mousedown', (event) => event.preventDefault());
        button.addEventListener('click', () => action.apply(this.view));
        this.dom.appendChild(button);
      }

      this.dom.addEventListener('mousedown', (event) => event.preventDefault());
      document.body.appendChild(this.dom);
      view.scrollDOM.addEventListener('scroll', this.onScroll, { passive: true });
      this.schedule();
    }

    update(update: ViewUpdate): void {
      if (
        update.selectionSet ||
        update.docChanged ||
        update.focusChanged ||
        update.viewportChanged ||
        update.geometryChanged
      ) {
        this.schedule();
      }
    }

    destroy(): void {
      window.cancelAnimationFrame(this.frame);
      this.view.scrollDOM.removeEventListener('scroll', this.onScroll);
      this.dom.remove();
    }

    private schedule(): void {
      if (this.frame) window.cancelAnimationFrame(this.frame);
      this.frame = window.requestAnimationFrame(() => {
        this.frame = 0;
        this.position();
      });
    }

    private position(): void {
      const range = this.view.state.selection.main;
      if (range.empty || !this.view.hasFocus) {
        this.dom.style.display = 'none';
        return;
      }

      let start: ReturnType<EditorView['coordsAtPos']> = null;
      let end: ReturnType<EditorView['coordsAtPos']> = null;
      try {
        start = this.view.coordsAtPos(range.from);
        end = this.view.coordsAtPos(range.to);
      } catch {
        this.dom.style.display = 'none';
        return;
      }
      if (!start || !end) {
        this.dom.style.display = 'none';
        return;
      }

      this.dom.style.display = 'flex';
      const width = this.dom.offsetWidth;
      const height = this.dom.offsetHeight;
      const center = (start.left + end.right) / 2;
      const left = Math.max(8, Math.min(center - width / 2, window.innerWidth - width - 8));
      const top = Math.max(8, Math.min(start.top, end.top) - height - 6);

      this.dom.style.left = `${left}px`;
      this.dom.style.top = `${top}px`;
    }
  },
);
