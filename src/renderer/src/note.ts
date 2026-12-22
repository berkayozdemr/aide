import type { Step } from '@shared/follow';

/** Reads the "What: … Why: …" note the agent writes before a step. */

export interface Note {
  what: string;
  why: string;
  /** Anything else it said, or all of it when it didn't use the labels. */
  rest: string;
}

/** Both labels can also share a line. */
const NEXT_LABEL = /(?<=[.!?。])\s+(?=[*_]*(?:what|why)[*_]*\s*:)/gi;
const LABEL = /^[\s>*_#-]*(what|why)[*_]*\s*:[*_]*\s*/i;

export function readNote(text: string): Note {
  const note: Note = { what: '', why: '', rest: '' };
  let into: keyof Note = 'rest';
  for (const line of text.replace(NEXT_LABEL, '\n').split('\n')) {
    const label = LABEL.exec(line);
    if (label) into = label[1]!.toLowerCase() as 'what' | 'why';
    const words = label ? line.slice(label[0].length) : line;
    note[into] += note[into] ? `\n${words}` : words;
  }
  return { what: note.what.trim(), why: note.why.trim(), rest: note.rest.trim() };
}

/** The first sentence as a plain title, and what comes after it. A dot inside a name like "cart.ts" doesn't end it. */
export function headline(text: string): { title: string; more: string } {
  const [first] = /^.+?(?:[.!?。](?=\s|$)|$)/m.exec(text) ?? [''];
  return { title: first.replace(/\*\*|`/g, '').replace(/[.。]$/, ''), more: text.slice(first.length).trim() };
}

/** A step in one line: what the agent said it does, or else what it can be seen to do. */
export function titleOf(step: Step): string {
  const said = headline(readNote(step.note).what).title;
  return said || (step.kind === 'edit' ? `${step.created ? 'Creates' : 'Changes'} ${step.label}` : step.label);
}
