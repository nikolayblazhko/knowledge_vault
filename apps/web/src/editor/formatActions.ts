import type { EditorView } from '@codemirror/view';
import { indentLess, indentMore } from '@codemirror/commands';

export type MarkdownAction =
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bold'
  | 'italic'
  | 'strike'
  | 'code'
  | 'bullet'
  | 'ordered'
  | 'task'
  | 'quote'
  | 'codeblock'
  | 'table'
  | 'divider'
  | 'link'
  | 'indent'
  | 'outdent';

function selectedLines(view: EditorView): { first: number; last: number } {
  const { from, to } = view.state.selection.main;
  const first = view.state.doc.lineAt(from).number;
  let last = view.state.doc.lineAt(to).number;
  if (to > from && view.state.doc.lineAt(to).from === to) last = Math.max(first, last - 1);
  return { first, last };
}

function wrapSelection(view: EditorView, before: string, after: string): void {
  const { from, to } = view.state.selection.main;
  const doc = view.state.doc;
  const text = view.state.sliceDoc(from, to);
  const beforeOutside = from >= before.length
    ? view.state.sliceDoc(from - before.length, from)
    : '';
  const afterOutside = to + after.length <= doc.length
    ? view.state.sliceDoc(to, to + after.length)
    : '';

  // A second press on an already formatted selection removes the markers.
  const italicInsideBold =
    before === '*' &&
    ((from >= 2 && view.state.sliceDoc(from - 2, from) === '**') ||
      (to + 2 <= doc.length && view.state.sliceDoc(to, to + 2) === '**') ||
      (text.startsWith('**') && text.endsWith('**')));
  if (!italicInsideBold && beforeOutside === before && afterOutside === after) {
    view.dispatch({
      changes: [
        { from: from - before.length, to: from, insert: '' },
        { from: to, to: to + after.length, insert: '' },
      ],
      selection: { anchor: from - before.length, head: to - before.length },
    });
    view.focus();
    return;
  }

  if (
    text.length >= before.length + after.length &&
    text.startsWith(before) &&
    text.endsWith(after)
  ) {
    const inner = text.slice(before.length, text.length - after.length);
    view.dispatch({
      changes: { from, to, insert: inner },
      selection: { anchor: from, head: from + inner.length },
    });
    view.focus();
    return;
  }

  view.dispatch({
    changes: { from, to, insert: `${before}${text}${after}` },
    selection: { anchor: from + before.length, head: from + before.length + text.length },
  });
  view.focus();
}

function setHeading(view: EditorView, level: number): void {
  const { first, last } = selectedLines(view);
  const desired = `${'#'.repeat(level)} `;
  const changes: { from: number; to: number; insert: string }[] = [];

  for (let number = first; number <= last; number += 1) {
    const line = view.state.doc.line(number);
    const existing = /^(#{1,6})\s+/.exec(line.text);
    if (existing && existing[1].length === level) {
      changes.push({ from: line.from, to: line.from + existing[0].length, insert: '' });
    } else if (existing) {
      changes.push({ from: line.from, to: line.from + existing[0].length, insert: desired });
    } else {
      changes.push({ from: line.from, to: line.from, insert: desired });
    }
  }

  view.dispatch({ changes });
  view.focus();
}

function stripBlockPrefix(text: string): string {
  return text
    .replace(/^[-*+]\s+\[[ xX]\]\s+/, '')
    .replace(/^[-*+]\s+/, '')
    .replace(/^\d+\.\s+/, '')
    .replace(/^>\s?/, '');
}

function applyOrderedList(view: EditorView): void {
  const { first, last } = selectedLines(view);
  const lines = [];
  for (let number = first; number <= last; number += 1) {
    lines.push(view.state.doc.line(number));
  }

  const nonEmpty = lines.filter((line) => line.text.trim().length > 0);
  const allOrdered =
    nonEmpty.length > 0 && nonEmpty.every((line) => /^\s*\d+\.\s+/.test(line.text));
  const changes: { from: number; to: number; insert: string }[] = [];

  if (allOrdered) {
    for (const line of nonEmpty) {
      const indent = /^\s*/.exec(line.text)?.[0] ?? '';
      const match = /^(\d+\.\s+)/.exec(line.text.slice(indent.length));
      if (!match) continue;
      changes.push({
        from: line.from + indent.length,
        to: line.from + indent.length + match[1].length,
        insert: '',
      });
    }
  } else {
    const counters = new Map<number, number>();
    let lastIndent = -1;

    for (const line of nonEmpty) {
      const indent = /^\s*/.exec(line.text)?.[0] ?? '';
      const indentLength = indent.length;

      if (indentLength < lastIndent) {
        for (const key of [...counters.keys()]) {
          if (key > indentLength) counters.delete(key);
        }
      }

      const next = (counters.get(indentLength) ?? 0) + 1;
      counters.set(indentLength, next);
      lastIndent = indentLength;

      const body = line.text.slice(indentLength);
      changes.push({
        from: line.from,
        to: line.to,
        insert: `${indent}${next}. ${stripBlockPrefix(body)}`,
      });
    }
  }

  view.dispatch({ changes });
  view.focus();
}

function toggleBlockPrefix(view: EditorView, kind: 'bullet' | 'ordered' | 'task' | 'quote'): void {
  const { first, last } = selectedLines(view);
  const desired =
    kind === 'bullet' ? '- ' : kind === 'ordered' ? '1. ' : kind === 'task' ? '- [ ] ' : '> ';
  const patterns = {
    bullet: /^(\s*)([-*+])\s+(?!\[[ xX]\])/,
    ordered: /^(\s*)(\d+\.)\s+/,
    task: /^(\s*)([-*+])\s+\[[ xX]\]\s+/,
    quote: /^(\s*)(>)\s?/,
  } as const;

  const changes: { from: number; to: number; insert: string }[] = [];

  for (let number = first; number <= last; number += 1) {
    const line = view.state.doc.line(number);
    const indent = /^\s*/.exec(line.text)?.[0] ?? '';
    const body = line.text.slice(indent.length);
    const existing = patterns[kind].exec(line.text);

    if (existing) {
      const removeLength = existing[0].length - indent.length;
      changes.push({
        from: line.from + indent.length,
        to: line.from + indent.length + removeLength,
        insert: '',
      });
    } else if (kind === 'quote') {
      changes.push({ from: line.from, to: line.from, insert: `${indent}> ` });
    } else {
      const rest = stripBlockPrefix(body);
      changes.push({ from: line.from, to: line.to, insert: `${indent}${desired}${rest}` });
    }
  }

  view.dispatch({ changes });
  view.focus();
}

function insertBlock(view: EditorView, text: string, cursorOffset?: number): void {
  const { from, to } = view.state.selection.main;
  const line = view.state.doc.lineAt(from);
  const prefix = line.text.trim().length === 0 ? '' : '\n';
  const insert = `${prefix}${text}`;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + (cursorOffset ?? insert.length) },
  });
  view.focus();
}

function insertCodeBlock(view: EditorView): void {
  const { from, to } = view.state.selection.main;
  const text = view.state.sliceDoc(from, to);
  if (text) {
    view.dispatch({
      changes: { from, to, insert: `\`\`\`\n${text}\n\`\`\`` },
      selection: { anchor: from + 4 },
    });
    view.focus();
    return;
  }
  const line = view.state.doc.lineAt(from);
  const prefix = line.text.trim().length === 0 ? '' : '\n';
  const insert = `${prefix}\`\`\`\n\n\`\`\``;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + prefix.length + 4 },
  });
  view.focus();
}

function insertTable(view: EditorView): void {
  insertBlock(view, '| Колонка 1 | Колонка 2 |\n| --- | --- |\n|  |  |\n');
}

function insertDivider(view: EditorView): void {
  insertBlock(view, '---\n');
}

function insertLink(view: EditorView): void {
  const { from, to } = view.state.selection.main;
  const text = view.state.sliceDoc(from, to);
  const url = window.prompt('Куда ведёт ссылка?', 'https://');
  if (!url) return;

  if (text) {
    wrapSelection(view, '[', `](${url})`);
  } else {
    const insert = `[](${url})`;
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + 1 },
    });
    view.focus();
  }
}

export function applyMarkdownAction(view: EditorView, action: MarkdownAction): void {
  switch (action) {
    case 'h1':
      setHeading(view, 1);
      break;
    case 'h2':
      setHeading(view, 2);
      break;
    case 'h3':
      setHeading(view, 3);
      break;
    case 'bold':
      wrapSelection(view, '**', '**');
      break;
    case 'italic':
      wrapSelection(view, '*', '*');
      break;
    case 'strike':
      wrapSelection(view, '~~', '~~');
      break;
    case 'code':
      wrapSelection(view, '`', '`');
      break;
    case 'bullet':
      toggleBlockPrefix(view, 'bullet');
      break;
    case 'ordered':
      applyOrderedList(view);
      break;
    case 'task':
      toggleBlockPrefix(view, 'task');
      break;
    case 'quote':
      toggleBlockPrefix(view, 'quote');
      break;
    case 'codeblock':
      insertCodeBlock(view);
      break;
    case 'table':
      insertTable(view);
      break;
    case 'divider':
      insertDivider(view);
      break;
    case 'link':
      insertLink(view);
      break;
    case 'indent':
      indentMore(view);
      view.focus();
      break;
    case 'outdent':
      indentLess(view);
      view.focus();
      break;
  }
}
