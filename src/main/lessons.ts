import { rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import type { Step } from '@shared/follow';
import type { HookEvent } from './hookServer';

/**
 * Lessons and warnings that come with a change. Claude Code writes each into a small file, because a longer note between
 * two steps doesn't reach the reader word for word. AIDE takes the text from the call, lets the file be written so that
 * Claude Code sees nothing odd, and then deletes it.
 */

/** Next to the socket, so outside every project. guide.ts tells Claude Code about it. */
export const lessonsFolder = () => join(homedir(), '.aide/notes');

const LONGEST = 6000;

export interface Extra {
  file: string;
  kind: 'lesson' | 'check';
  text: string;
}

/** The lesson or warning that this call writes, or null when it does something else. */
export function extraIn({ tool_name: tool, tool_input: input }: HookEvent): Extra | null {
  const [path, content] = [input?.['file_path'], input?.['content']];
  if (tool !== 'Write' || typeof path !== 'string' || typeof content !== 'string' || relative(lessonsFolder(), dirname(path)) !== '') return null;
  const file = basename(path);
  if (!file.endsWith('.md')) return null;
  return { file, kind: file.startsWith('check') ? 'check' : 'lesson', text: content.trim().slice(0, LONGEST) };
}

export const removeExtra = ({ file }: Extra) => rm(join(lessonsFolder(), file), { force: true });

/** What was left behind, such as when AIDE closed in the middle of a request. */
export const removeAllExtras = () => rm(lessonsFolder(), { recursive: true, force: true });

/** Puts what came before a change into its step. */
export function addExtras(step: Step, extras: Iterable<Extra>): void {
  for (const { kind, text } of extras) if (text) step[kind] = step[kind] ? `${step[kind]}\n\n${text}` : text;
}
