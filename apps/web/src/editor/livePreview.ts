import { RangeSetBuilder } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';

const HEADING_RE = /^(#{1,6})\s+/;
const QUOTE_RE = /^>\s?/;
const CALLOUT_RE = /^>\s*\[!([A-Za-z0-9-]+)\][+-]?\s*/;
const TASK_RE = /^(\s*[-*+]\s+)\[([ xX])\]\s/;
const ORDERED_RE = /^(\s*)\d+\.\s+/;
const FENCE_RE = /^```/;
const INLINE_RE =
  /(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`|~~[^~\n]+~~|\[\[[^\]\n]+\]\]|\[[^\]\n]+\]\([^)\n]+\))/g;

const HIDE = Decoration.replace({});

const calloutLines = new Map<string, Decoration>();
function calloutLine(type: string): Decoration {
  const safe = /^[a-z0-9-]+$/.test(type) ? type : 'note';
  let decoration = calloutLines.get(safe);
  if (!decoration) {
    decoration = Decoration.line({ class: `cm-callout cm-callout-${safe}` });
    calloutLines.set(safe, decoration);
  }
  return decoration;
}

const CALLOUT_TITLE = Decoration.mark({ class: 'cm-callout-title' });

const LINE = {
  h1: Decoration.line({ class: 'cm-h1' }),
  h2: Decoration.line({ class: 'cm-h2' }),
  h3: Decoration.line({ class: 'cm-h3' }),
  h4: Decoration.line({ class: 'cm-h4' }),
  h5: Decoration.line({ class: 'cm-h5' }),
  h6: Decoration.line({ class: 'cm-h6' }),
  quote: Decoration.line({ class: 'cm-quote' }),
  fence: Decoration.line({ class: 'cm-fence' }),
  code: Decoration.line({ class: 'cm-code-line' }),
  table: Decoration.line({ class: 'cm-table-line' }),
} as const;

const MARK = {
  strong: Decoration.mark({ class: 'cm-strong' }),
  em: Decoration.mark({ class: 'cm-em' }),
  inlineCode: Decoration.mark({ class: 'cm-inline-code' }),
  strike: Decoration.mark({ class: 'cm-strike' }),
  link: Decoration.mark({ class: 'cm-link' }),
  wiki: Decoration.mark({ class: 'cm-wikilink' }),
} as const;

type OrderLevel = { indent: number; count: number };

function nextOrderedNumber(indent: string, stack: OrderLevel[]): string {
  const width = indent.replace(/\t/g, '    ').length;
  while (stack.length > 0 && width < stack[stack.length - 1].indent) stack.pop();
  if (stack.length === 0 || width > stack[stack.length - 1].indent) {
    stack.push({ indent: width, count: 1 });
  } else {
    stack[stack.length - 1].count += 1;
  }
  return stack.map((level) => level.count).join('.');
}

class OrderedWidget extends WidgetType {
  constructor(readonly label: string) {
    super();
  }

  override eq(other: OrderedWidget): boolean {
    return other.label === this.label;
  }

  override toDOM(): HTMLElement {
    const number = document.createElement('span');
    number.className = 'cm-ordered-number';
    number.textContent = `${this.label}. `;
    return number;
  }
}

class CheckboxWidget extends WidgetType {
  constructor(
    readonly checked: boolean,
    readonly position: number,
  ) {
    super();
  }

  override eq(other: CheckboxWidget): boolean {
    return other.checked === this.checked && other.position === this.position;
  }

  override toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'cm-task-checkbox';
    box.checked = this.checked;
    box.setAttribute('aria-label', 'Отметить задачу');
    box.addEventListener('change', () => {
      view.dispatch({
        changes: {
          from: this.position,
          to: this.position + 3,
          insert: box.checked ? '[x]' : '[ ]',
        },
      });
    });
    return box;
  }
}

function headingDecoration(level: number): Decoration {
  const key = `h${level}` as keyof typeof LINE;
  return LINE[key] ?? LINE.h6;
}

function buildDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const doc = view.state.doc;
  const selection = view.state.selection;

  const firstLine = doc.lineAt(view.viewport.from).number;
  const lastLine = doc.lineAt(view.viewport.to).number;

  let inCode = false;
  let calloutType: string | null = null;
  const orderedStack: OrderLevel[] = [];
  for (let n = 1; n < firstLine; n += 1) {
    const text = doc.line(n).text;
    if (FENCE_RE.test(text)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;

    const ordered = text.match(ORDERED_RE);
    if (ordered) nextOrderedNumber(ordered[1], orderedStack);
    else if (text.trim() !== '') orderedStack.length = 0;

    if (!QUOTE_RE.test(text)) {
      calloutType = null;
      continue;
    }
    const marker = text.match(CALLOUT_RE);
    if (marker) calloutType = marker[1].toLowerCase();
  }

  for (let n = firstLine; n <= lastLine; n += 1) {
    const line = doc.line(n);
    const text = line.text;

    if (FENCE_RE.test(text)) {
      builder.add(line.from, line.from, LINE.fence);
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      builder.add(line.from, line.from, LINE.code);
      continue;
    }

    const isQuote = QUOTE_RE.test(text);
    if (!isQuote) calloutType = null;

    let calloutPrefix = '';
    if (isQuote) {
      const marker = text.match(CALLOUT_RE);
      if (marker) {
        calloutType = marker[1].toLowerCase();
        calloutPrefix = marker[0];
      }
    }
    if (calloutType) {
      builder.add(line.from, line.from, calloutLine(calloutType));
    }

    const ordered = text.match(ORDERED_RE);
    const orderedLabel = ordered ? nextOrderedNumber(ordered[1], orderedStack) : '';
    if (!ordered && text.trim() !== '') orderedStack.length = 0;

    const active = selection.ranges.some(
      (range) => range.from <= line.to && range.to >= line.from,
    );

    const heading = text.match(HEADING_RE);
    if (heading) {
      builder.add(line.from, line.from, headingDecoration(heading[1].length));
    }
    if (QUOTE_RE.test(text)) {
      builder.add(line.from, line.from, LINE.quote);
    }
    if (text.startsWith('|')) {
      builder.add(line.from, line.from, LINE.table);
    }

    // The active line shows raw Markdown, like Obsidian's live preview.
    if (active) continue;

    if (heading) {
      builder.add(line.from, line.from + heading[0].length, HIDE);
    }
    if (ordered && orderedLabel) {
      builder.add(
        line.from,
        line.from + ordered[0].length,
        Decoration.replace({ widget: new OrderedWidget(orderedLabel) }),
      );
    }
    const quote = text.match(QUOTE_RE);
    if (calloutPrefix) {
      const prefixEnd = line.from + calloutPrefix.length;
      builder.add(line.from, prefixEnd, HIDE);
      if (prefixEnd < line.to) {
        builder.add(prefixEnd, line.to, CALLOUT_TITLE);
      }
    } else if (quote) {
      builder.add(line.from, line.from + quote[0].length, HIDE);
    }

    const task = text.match(TASK_RE);
    let searchFrom = line.from;
    if (task) {
      const prefixEnd = line.from + task[1].length;
      builder.add(line.from, prefixEnd, HIDE);
      builder.add(
        prefixEnd,
        prefixEnd + 3,
        Decoration.replace({
          widget: new CheckboxWidget(task[2] !== ' ', prefixEnd),
        }),
      );
      searchFrom = line.from + task[0].length;
    }

    for (const match of text.matchAll(INLINE_RE)) {
      const start = line.from + (match.index ?? 0);
      if (start < searchFrom) continue;
      const raw = match[0];
      const end = start + raw.length;

      if (raw.startsWith('**')) {
        const contentLength = raw.length - 4;
        if (contentLength <= 0) continue;
        builder.add(start, start + 2, HIDE);
        builder.add(start + 2, start + 2 + contentLength, MARK.strong);
        builder.add(end - 2, end, HIDE);
      } else if (raw.startsWith('*')) {
        const contentLength = raw.length - 2;
        if (contentLength <= 0) continue;
        builder.add(start, start + 1, HIDE);
        builder.add(start + 1, start + 1 + contentLength, MARK.em);
        builder.add(end - 1, end, HIDE);
      } else if (raw.startsWith('`')) {
        const contentLength = raw.length - 2;
        if (contentLength <= 0) continue;
        builder.add(start, start + 1, HIDE);
        builder.add(start + 1, start + 1 + contentLength, MARK.inlineCode);
        builder.add(end - 1, end, HIDE);
      } else if (raw.startsWith('~~')) {
        const contentLength = raw.length - 4;
        if (contentLength <= 0) continue;
        builder.add(start, start + 2, HIDE);
        builder.add(start + 2, start + 2 + contentLength, MARK.strike);
        builder.add(end - 2, end, HIDE);
      } else if (raw.startsWith('[[')) {
        const inner = raw.slice(2, -2);
        const pipe = inner.indexOf('|');
        if (pipe >= 0) {
          // [[target|label]] -> label, brackets and target hidden.
          const labelStart = start + 2 + pipe + 1;
          builder.add(start, labelStart, HIDE);
          builder.add(labelStart, end - 2, MARK.wiki);
          builder.add(end - 2, end, HIDE);
        } else {
          // [[target]] -> target without brackets.
          builder.add(start, start + 2, HIDE);
          builder.add(start + 2, end - 2, MARK.wiki);
          builder.add(end - 2, end, HIDE);
        }
      } else if (raw.startsWith('[')) {
        const close = raw.lastIndexOf(']');
        if (close <= 1) continue;
        builder.add(start, start + 1, HIDE);
        builder.add(start + 1, start + close, MARK.link);
        builder.add(start + close, end, HIDE);
      }
    }
  }

  return builder.finish();
}

export function livePreview() {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = buildDecorations(view);
      }

      update(update: ViewUpdate): void {
        if (update.docChanged || update.viewportChanged || update.selectionSet) {
          this.decorations = buildDecorations(update.view);
        }
      }
    },
    {
      decorations: (value) => value.decorations,
    },
  );
}
