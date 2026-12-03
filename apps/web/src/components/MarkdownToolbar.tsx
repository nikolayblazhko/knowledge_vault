import type { MarkdownAction } from '../editor/formatActions';
import { ChevronIcon, LinkIcon, PaperclipIcon } from '../icons';

type Props = {
  open: boolean;
  onToggle: () => void;
  onAction: (action: MarkdownAction) => void;
  onAttach: () => void;
};

type Button = {
  label: string;
  title: string;
  action?: MarkdownAction;
  attach?: boolean;
};

const GROUPS: Button[][] = [
  [
    { label: 'H1', title: 'Заголовок 1', action: 'h1' },
    { label: 'H2', title: 'Заголовок 2', action: 'h2' },
    { label: 'H3', title: 'Заголовок 3', action: 'h3' },
  ],
  [
    { label: 'B', title: 'Жирный · Ctrl+B', action: 'bold' },
    { label: 'I', title: 'Курсив · Ctrl+I', action: 'italic' },
    { label: 'S', title: 'Зачёркнутый', action: 'strike' },
    { label: '</>', title: 'Инлайн-код', action: 'code' },
  ],
  [
    { label: '•', title: 'Маркированный список', action: 'bullet' },
    { label: '1.', title: 'Нумерованный список', action: 'ordered' },
    { label: '☑', title: 'Чек-лист', action: 'task' },
    { label: '❝', title: 'Цитата', action: 'quote' },
    { label: '⇥', title: 'Увеличить отступ (Tab)', action: 'indent' },
    { label: '⇤', title: 'Уменьшить отступ (Shift+Tab)', action: 'outdent' },
  ],
  [
    { label: '{ }', title: 'Блок кода', action: 'codeblock' },
    { label: '▦', title: 'Таблица', action: 'table' },
    { label: '—', title: 'Разделитель', action: 'divider' },
  ],
  [
    { label: 'link', title: 'Ссылка · Ctrl+K', action: 'link' },
    { label: 'attach', title: 'Прикрепить файл', attach: true },
  ],
];

export function MarkdownToolbar({ open, onToggle, onAction, onAttach }: Props) {
  const preventBlur = (event: React.MouseEvent) => event.preventDefault();

  if (!open) {
    return (
      <div className="md-toolbar collapsed" onMouseDown={preventBlur}>
        <span className="md-toolbar-label">Markdown</span>
        <button
          className="md-toolbar-btn md-toolbar-collapse"
          onClick={onToggle}
          title="Развернуть панель"
          aria-label="Развернуть панель Markdown"
        >
          <ChevronIcon />
        </button>
      </div>
    );
  }

  return (
    <div
      className="md-toolbar"
      role="toolbar"
      aria-label="Форматирование Markdown"
      onMouseDown={preventBlur}
    >
      {GROUPS.map((group, index) => (
        <div
          key={index}
          className={index === GROUPS.length - 1 ? 'md-toolbar-group last' : 'md-toolbar-group'}
        >
          {group.map((item) => (
            <button
              key={item.label}
              className={`md-toolbar-btn${item.label === 'B' ? ' bold' : ''}${
                item.label === 'I' ? ' italic' : ''
              }${item.label === 'S' ? ' strike' : ''}`}
              title={item.title}
              aria-label={item.title}
              onClick={() => {
                if (item.attach) onAttach();
                else if (item.action) onAction(item.action);
              }}
            >
              {item.action === 'link' ? (
                <LinkIcon />
              ) : item.attach ? (
                <PaperclipIcon />
              ) : (
                item.label
              )}
            </button>
          ))}
        </div>
      ))}

      <span className="md-toolbar-spacer" />
      <span className="md-toolbar-label">Markdown</span>
      <button
        className="md-toolbar-btn md-toolbar-collapse"
        onClick={onToggle}
        title="Свернуть панель"
        aria-label="Свернуть панель Markdown"
      >
        <ChevronIcon />
      </button>
    </div>
  );
}
