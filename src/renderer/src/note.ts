import type { Step } from '@shared/follow';
import { labelOf, words } from '@shared/words';
import { goesOn } from './sentences';

/** Reads the "What: … Why: …" note the agent writes before a step. The labels are English in every language, but it can translate them. */

export interface Note {
  what: string;
  why: string;
  /** Anything else it said, or all of it when it didn't use the labels. */
  rest: string;
}

/** Both labels can also share a line. A label can go without a colon, but not in a list, where it's just an item. */
const WHAT = 'what|was|ne';
const WHY = 'why|warum|wieso|neden|niçin|niye';
const NEXT_LABEL = new RegExp(`(?<=[.!?。])\\s+(?=[*_]*(?:${WHAT}|${WHY})[*_]*\\s*:)`, 'gi');
const LABEL = new RegExp(`^(?!\\s*[-*+]\\s[^:]*$)[\\s>*_#-]*(?:(${WHAT})|${WHY})[*_]*\\s*(?::[*_]*\\s*|$)`, 'i');
/** Lists, tables and blocks of code. Their first line says little without the rest. */
const BLOCK = /^\s*(?:[-*+•]\s|[#>*_\s]*\d+[.)]\s|```|---|\|)/;

export function readNote(text: string): Note {
  const note: Note = { what: '', why: '', rest: '' };
  let into: keyof Note = 'rest';
  for (const line of text.replace(NEXT_LABEL, '\n').split('\n')) {
    const label = LABEL.exec(line);
    if (label) into = label[1] ? 'what' : 'why';
    const words = label ? line.slice(label[0].length) : line;
    note[into] += note[into] ? `\n${words}` : words;
  }
  return { what: note.what.trim(), why: note.why.trim(), rest: note.rest.trim() };
}

/** The first sentence as a plain title, and what comes after it. A dot inside a name like "cart.ts" doesn't end it. */
export function headline(text: string): { title: string; more: string } {
  const [line] = /^.+$/m.exec(text) ?? [''];
  const end = [...line.matchAll(/[.!?。](?=\s|$)/g)].find(({ index }) => index > 0 && !goesOn(line.slice(0, index + 1), line.slice(index + 1).trimStart()));
  const first = end ? line.slice(0, end.index + 1) : line;
  return { title: first.replace(/^\s*[#>]+\s+|\*\*|`/g, '').replace(/[.。]$/, ''), more: text.slice(first.length).trim() };
}

/**
 * What a step is called, and the rest of what the agent said it does. The name of a command says what it is for, but the
 * name of a changed file says little, so there the words come first, with or without the labels.
 */
export function describe(step: Step): { title: string; more: string; why: string } {
  const { what, why, rest } = readNote(step.note);
  const note = what || (step.kind === 'edit' ? rest : '');
  const said = headline(note);
  if (said.title && !BLOCK.test(note)) return { ...said, why };
  const { creates, changes } = words().step;
  const title = step.kind === 'edit' ? (step.created ? creates : changes)(step.label) : labelOf(step);
  return { title, more: what || rest, why };
}

/** Every lesson starts with a heading. The same sign at the start of a line of code is something else. */
export function readLessons(text: string): { title: string; body: string }[] {
  const lessons: { title: string; body: string }[] = [];
  let code = false;
  for (const line of text.trim().split('\n')) {
    if (/^\s*```/.test(line)) code = !code;
    const heading = code ? null : /^#\s+(.+)$/.exec(line);
    if (heading) lessons.push({ title: heading[1]!.replace(/\*\*|`/g, '').trim(), body: '' });
    else if (lessons.length > 0) lessons.at(-1)!.body += `${line}\n`;
    else if (line.trim()) lessons.push({ title: '', body: `${line}\n` });
  }
  return lessons;
}
