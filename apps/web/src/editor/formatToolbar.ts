import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { applyMarkdownAction, type MarkdownAction } from './formatActions';

type Action = {
  label: string;
  title: string;
  action: MarkdownAction;
};

const ACTIONS: Action[] = [
  { label: 'B', title: 'Жирный', action: 'bold' },
  { label: 'I', title: 'Курсив', action: 'italic' },
  { label: 'code', title: 'Инлайн-код', action: 'code' },
  { label: 'S', title: 'Зачёркнутый', action: 'strike' },
  { label: 'H2', title: 'Заголовок H2', action: 'h2' },
  { label: '❝', title: 'Цитата', action: 'quote' },
  { label: '🔗', title: 'Ссылка', action: 'link' },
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
        button.addEventListener('click', () => {
          applyMarkdownAction(this.view, action.action);
        });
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
