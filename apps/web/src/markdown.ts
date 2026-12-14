import { marked } from 'marked';
import DOMPurify from 'dompurify';

// `breaks: true` keeps single line breaks inside a paragraph visible in reading
// mode (a pasted "Строка1\nСтрока2" stays on two lines). GFM block syntax —
// fenced code, tables, lists — is matched before paragraphs, so it is unaffected.
marked.setOptions({ gfm: true, breaks: true });

export function stripFrontmatter(markdown: string): string {
  return markdown.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function resolveRelative(notePath: string, reference: string): string {
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(reference)) return reference;
  const clean = reference.split('#')[0]?.split('?')[0] ?? '';
  const segments = notePath.split('/').slice(0, -1);
  for (const part of clean.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      segments.pop();
      continue;
    }
    segments.push(part);
  }
  return segments.join('/');
}

export function renderMarkdown(markdown: string, notePath: string, vaultId: string): string {
  const withWikiLinks = markdown.replace(
    /\[\[([^[\]|#]+)(?:#[^[\]|]*)?(?:\|([^[\]]*))?\]\]/g,
    (_match, rawTarget: string, rawLabel: string | undefined) => {
      const target = rawTarget.trim();
      const label = (rawLabel ?? rawTarget).trim().replace(/[[\]]/g, '');
      return `[${label}](#wiki:${encodeURIComponent(target)})`;
    },
  );

  const rawHtml = marked.parse(withWikiLinks) as string;
  const clean = DOMPurify.sanitize(rawHtml, {
    ADD_ATTR: ['target', 'rel', 'loading'],
  });

  const doc = new DOMParser().parseFromString(clean, 'text/html');

  doc.querySelectorAll('a[href]').forEach((anchor) => {
    const href = anchor.getAttribute('href') ?? '';
    if (href.startsWith('#wiki:')) {
      anchor.classList.add('wikilink');
      anchor.setAttribute('data-wiki', safeDecode(href.slice('#wiki:'.length)));
      anchor.setAttribute('href', '#');
      return;
    }
    if (/\.md(?:#.*)?$/i.test(href) && !/^(?:[a-z]+:|\/\/|#)/i.test(href)) {
      anchor.classList.add('wikilink');
      anchor.setAttribute('data-note', resolveRelative(notePath, href));
      anchor.setAttribute('href', '#');
      return;
    }
    if (/^https?:/i.test(href)) {
      anchor.classList.add('extlink');
      anchor.setAttribute('target', '_blank');
      anchor.setAttribute('rel', 'noopener noreferrer');
    }
  });

  doc.querySelectorAll('img[src]').forEach((image) => {
    const src = image.getAttribute('src') ?? '';
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(src)) return;
    const relative = resolveRelative(notePath, src);
    image.setAttribute(
      'src',
      `/api/vaults/${vaultId}/raw?path=${encodeURIComponent(relative)}`,
    );
    image.setAttribute('loading', 'lazy');
  });

  doc.querySelectorAll('input[type="checkbox"]').forEach((input) => {
    input.setAttribute('disabled', 'disabled');
  });

  return doc.body.innerHTML;
}
