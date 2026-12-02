import { StateField, type EditorState, type Range } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  WidgetType,
  type DecorationSet,
} from '@codemirror/view';

const FENCE_RE = /^\s*(```|~~~)/;
const PIPE_RE = /^\s*\|/;

function splitCells(line: string): string[] {
  let value = line.trim();
  if (value.startsWith('|')) value = value.slice(1);
  if (value.endsWith('|')) value = value.slice(0, -1);
  return value.split('|').map((cell) => cell.trim());
}

function isSeparator(line: string): boolean {
  if (!line.includes('-')) return false;
  const cells = splitCells(line);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function isTableStart(state: EditorState, lineNumber: number): boolean {
  if (lineNumber >= state.doc.lines) return false;
  const line = state.doc.line(lineNumber);
  const next = state.doc.line(lineNumber + 1);
  return PIPE_RE.test(line.text) && isSeparator(next.text);
}

function stripInline(value: string): string {
  return value
    .replace(/!\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|\W)\*([^*]+)\*(?=\W|$)/g, '$1$2')
    .replace(/~~([^~]+)~~/g, '$1');
}

function frontmatterRange(state: EditorState): { from: number; to: number; raw: string } | null {
  if (state.doc.lines < 2) return null;
  const first = state.doc.line(1);
  if (first.text.trim() !== '---') return null;

  for (let lineNumber = 2; lineNumber <= state.doc.lines; lineNumber += 1) {
    const line = state.doc.line(lineNumber);
    if (line.text.trim() === '---') {
      return {
        from: first.from,
        to: line.to,
        raw: state.doc.sliceString(first.from, line.to),
      };
    }
  }
  return null;
}

class PropertiesWidget extends WidgetType {
  constructor(
    readonly raw: string,
    readonly from: number,
  ) {
    super();
  }

  eq(other: PropertiesWidget): boolean {
    return other.raw === this.raw;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'cm-props-widget';

    const head = document.createElement('div');
    head.className = 'cm-props-head';
    head.textContent = 'Свойства';
    wrap.appendChild(head);

    const body = document.createElement('div');
    body.className = 'cm-props-body';

    const lines = this.raw.split('\n').slice(1, -1);
    let count = 0;
    for (const line of lines) {
      const match = /^([A-Za-zА-Яа-я0-9_-]+):\s*(.*)$/.exec(line);
      if (!match) continue;
      count += 1;
      const row = document.createElement('div');
      row.className = 'cm-props-row';

      const key = document.createElement('span');
      key.className = 'cm-props-key';
      key.textContent = match[1];
      row.appendChild(key);

      const value = document.createElement('span');
      value.className = 'cm-props-value';
      value.textContent = match[2].replace(/^["']|["']$/g, '') || '—';
      row.appendChild(value);

      body.appendChild(row);
    }

    if (count === 0) {
      const empty = document.createElement('div');
      empty.className = 'cm-props-value';
      empty.textContent = 'Нажмите, чтобы отредактировать YAML';
      body.appendChild(empty);
    }

    wrap.appendChild(body);
    wrap.title = 'Нажмите, чтобы редактировать frontmatter';

    wrap.addEventListener('mousedown', (event) => {
      event.preventDefault();
      view.dispatch({ selection: { anchor: this.from } });
      view.focus();
    });

    return wrap;
  }
}

class TableWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly from: number,
  ) {
    super();
  }

  eq(other: TableWidget): boolean {
    return other.source === this.source;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'cm-table-widget';

    const rows = this.source.split('\n').filter((line) => line.trim().length > 0);
    if (rows.length < 2) {
      wrap.textContent = this.source;
      return wrap;
    }

    const header = splitCells(rows[0]);
    const body = rows.slice(2).map(splitCells);

    const table = document.createElement('table');

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    for (const cell of header) {
      const th = document.createElement('th');
      th.textContent = stripInline(cell);
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (const row of body) {
      const tr = document.createElement('tr');
      for (let index = 0; index < header.length; index += 1) {
        const td = document.createElement('td');
        td.textContent = stripInline(row[index] ?? '');
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrap.appendChild(table);

    wrap.title = 'Нажмите, чтобы редактировать таблицу';
    wrap.addEventListener('mousedown', (event) => {
      event.preventDefault();
      view.dispatch({ selection: { anchor: this.from } });
      view.focus();
    });

    return wrap;
  }
}

function buildDecorations(state: EditorState): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  const selection = state.selection.ranges;
  const overlaps = (from: number, to: number) =>
    selection.some((range) => range.from <= to && range.to >= from);

  const frontmatter = frontmatterRange(state);
  let startLine = 1;

  if (frontmatter) {
    if (!overlaps(frontmatter.from, frontmatter.to)) {
      ranges.push(
        Decoration.replace({
          block: true,
          widget: new PropertiesWidget(frontmatter.raw, frontmatter.from),
        }).range(frontmatter.from, frontmatter.to),
      );
    }
    startLine = state.doc.lineAt(frontmatter.to).number + 1;
  }

  let inCode = false;
  for (let lineNumber = startLine; lineNumber <= state.doc.lines; lineNumber += 1) {
    const line = state.doc.line(lineNumber);

    if (FENCE_RE.test(line.text)) {
      inCode = !inCode;
      continue;
    }
    if (inCode || !isTableStart(state, lineNumber)) continue;

    let end = lineNumber + 1;
    while (end + 1 <= state.doc.lines && PIPE_RE.test(state.doc.line(end + 1).text)) {
      end += 1;
    }

    const from = line.from;
    const to = state.doc.line(end).to;
    if (!overlaps(from, to)) {
      ranges.push(
        Decoration.replace({
          block: true,
          widget: new TableWidget(state.doc.sliceString(from, to), from),
        }).range(from, to),
      );
    }

    lineNumber = end;
  }

  return Decoration.set(ranges, true);
}

export const blockWidgets = StateField.define<DecorationSet>({
  create: buildDecorations,
  update(value, transaction) {
    if (!transaction.docChanged && !transaction.selection) return value;
    return buildDecorations(transaction.state);
  },
  provide: (field) => EditorView.decorations.from(field),
});
