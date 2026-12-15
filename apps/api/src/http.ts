import type { ZodType } from 'zod';

export class HttpError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: unknown;

  constructor(status: number, message: string, code?: string, details?: unknown) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function parseInput<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new HttpError(
      400,
      'Проверьте заполнение полей',
      'validation_error',
      result.error.flatten(),
    );
  }
  return result.data;
}

export type RepoCounts = { notes: number; files: number };

export type TreeNode = {
  name: string;
  path: string;
  type: 'dir' | 'md' | 'file';
  title?: string;
  noteType?: string;
  published?: boolean;
  children?: TreeNode[];
};

export type CommitInfo = {
  sha: string;
  short: string;
  author: string;
  email: string;
  date: string;
  subject: string;
};
