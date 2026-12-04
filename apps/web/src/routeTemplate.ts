const STEPS = `## Шаги

1. [[Первая страница]]
2. [[Вторая страница]]
`;

export function routeSkeleton(title: string): string {
  return `---
type: route
title: ${JSON.stringify(title)}
description: ""
---

# ${title}

${STEPS}`;
}

export type RouteConversion = {
  content: string;
  changed: boolean;
  error?: string;
};

/**
 * Adds the minimal route frontmatter to an existing note without touching its
 * body, then appends a step scaffold if the note does not have one yet.
 */
export function convertToRoute(content: string, title: string): RouteConversion {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  let next = content;

  if (frontmatter) {
    const body = frontmatter[1] ?? '';
    const typeLine = /^type:\s*(.+)$/im.exec(body);
    if (typeLine) {
      if (typeLine[1]?.trim().replace(/^["']|["']$/g, '') !== 'route') {
        return {
          content,
          changed: false,
          error: `У страницы уже указан type: ${typeLine[1].trim()}`,
        };
      }
    } else {
      const insertAt = frontmatter[0].indexOf('\n') + 1;
      next =
        content.slice(0, insertAt) +
        'type: route\n' +
        content.slice(insertAt);
    }
  } else {
    next = `---\ntype: route\ntitle: ${JSON.stringify(title)}\n---\n\n${content}`;
  }

  if (!/^##\s+Шаги\s*$/im.test(next)) {
    next = `${next.replace(/\s*$/, '')}\n\n${STEPS}`;
  }

  return { content: next, changed: next !== content };
}
