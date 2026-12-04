import type { PageSummary } from './types';

const STEPS = `## Шаги

1. [[Первая страница]]
2. [[Вторая страница]]
`;

function linkStep(page: PageSummary, index: number): string {
  const target = page.path.replace(/\.md$/i, '');
  const label = (page.title || page.path.split('/').pop() || target)
    .replace(/[[\]|]/g, '')
    .trim();
  return `${index + 1}. [[${target}${label ? `|${label}` : ''}]]`;
}

export function instructionSkeleton(
  title: string,
  description: string,
  steps: PageSummary[],
): string {
  const links = steps.length
    ? steps.map((page, index) => linkStep(page, index)).join('\n')
    : STEPS.trim();
  return `---
type: instruction
title: ${JSON.stringify(title)}
description: ${JSON.stringify(description)}
---

# ${title}

## Шаги

${links}
`;
}

export type InstructionConversion = {
  content: string;
  changed: boolean;
  error?: string;
};

/**
 * Adds the minimal instruction frontmatter to an existing note without touching
 * its body, then appends a step scaffold if the note does not have one yet.
 */
export function convertToInstruction(content: string, title: string): InstructionConversion {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  let next = content;

  if (frontmatter) {
    const body = frontmatter[1] ?? '';
    const typeLine = /^type:\s*(.+)$/im.exec(body);
    if (typeLine) {
      const type = typeLine[1]?.trim().replace(/^["']|["']$/g, '');
      if (type !== 'instruction' && type !== 'route') {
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
        'type: instruction\n' +
        content.slice(insertAt);
    }
  } else {
    next = `---\ntype: instruction\ntitle: ${JSON.stringify(title)}\n---\n\n${content}`;
  }

  if (!/^##\s+Шаги\s*$/im.test(next)) {
    next = `${next.replace(/\s*$/, '')}\n\n${STEPS}`;
  }

  return { content: next, changed: next !== content };
}
