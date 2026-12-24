// SPDX-License-Identifier: GPL-3.0-only
// Turns whatever was logged or thrown into text. Unlike util.inspect it leaves out the extra
// properties of errors: Drizzle puts all saved values there.
import { inspect } from 'node:util';

const MAX_TEXT = 2000;
const MAX_CAUSES = 3;

/** Cuts between words: half an e-mail address or token would no longer be recognised as one. */
const cut = (text: string): string =>
  text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT).replace(/\S*$/, '')}… (cut)` : text;

function errorText(error: Error, depth: number): string {
  const { params } = error as Error & { params?: unknown };
  // Drizzle appends the saved values to the message as "params: …".
  const message =
    params === undefined ? error.message : (error.message.split('\nparams: ')[0] ?? '');
  const code = (error as NodeJS.ErrnoException).code;
  // The stack repeats the message, and a line of a note may start with "at" as well: cut the message
  // out first, then keep only lines that end in a code position.
  const stack = error.stack ?? '';
  const start = stack.indexOf(error.message);
  const frames = stack
    .slice(start < 0 ? 0 : start + error.message.length)
    .split('\n')
    .filter((line) => /^\s+at .*(:\d+:\d+|<anonymous>|native)\)?$/.test(line));
  const head = `${error.name}${code === undefined ? '' : ` [${code}]`}: ${cut(message)}`;
  const cause =
    error.cause instanceof Error && depth < MAX_CAUSES
      ? [`caused by ${errorText(error.cause, depth + 1)}`]
      : [];
  return [head, ...frames, ...cause].join('\n');
}

export function describeValue(value: unknown): string {
  if (typeof value === 'string') return cut(value);
  if (value instanceof Error) return errorText(value, 0);
  return cut(inspect(value, { depth: 2, breakLength: Infinity }));
}
