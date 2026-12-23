import type { Step } from '@shared/follow';
import { blocksOf } from './markdown';
import { describe, readLessons, readNote } from './note';
import { lettersIn, SIGN } from './reading';

/** What Hex says about a step, a sentence or two at a time. The cloud has the same in one piece. */

export interface Line {
  about: 'what' | 'why' | 'check' | 'lesson';
  /** What is new. Lessons only. */
  title?: string;
  /** As Markdown. */
  text: string;
}

export function linesOf(step: Step): Line[] {
  if (![step.note, step.check, step.lesson].some((text) => text?.trim())) return [];
  const { what, why, rest } = readNote(step.note);
  // A command goes ahead like a change does, so it is there from the start.
  const about = (about: Line['about'], text: string, title?: string): Line[] => portions(text).map((part) => ({ about, text: part, ...(title === undefined ? {} : { title }) }));
  return [
    ...about('what', (what || rest || describe(step).title) + commandOf(step)),
    ...about('why', why),
    ...about('check', step.check ?? ''),
    ...readLessons(step.lesson ?? '').flatMap(({ title, body }) => about('lesson', body, title)),
  ];
}

/** What stays when he is done. A command goes ahead with Next, so it is there once more. */
export function lastWords(step: Step): string {
  const last = linesOf(step).at(-1)?.text ?? '';
  return step.command && !last.includes(step.command.trim()) ? last + commandOf(step) : last;
}

const commandOf = ({ command }: Step) => (command ? `\n\`\`\`\n${command}\n\`\`\`` : '');

/** Whether a line is about the code itself. Then all of that has to be on screen. */
export const needsCode = (line: Line | undefined) => !line || line.about === 'check' || line.about === 'lesson';

/** About two sentences. */
const MOST_LETTERS = 160;
const MOST_LIST_LETTERS = 220;
/** What is shorter than this has no line of its own. */
const FEW_LETTERS = 40;

/** Cuts a text into parts that are short enough to be said in one go. A paragraph is about one thing, so only very short ones share a part. */
export function portions(text: string): string[] {
  const parts: string[][] = [];
  /** Belongs to what comes next. */
  let before: string[] = [];
  const add = (block: string) => {
    parts.push([...before, block]);
    before = [];
  };
  for (const [kind, lines] of blocksOf(text)) {
    const words = lines.join('\n');
    if (kind === 'heading') before.push(words);
    else if (kind === 'text') {
      if (lettersIn(words) < FEW_LETTERS && !/[:：]$/.test(words)) before.push(words);
      else evenly(sentencesIn(words)).forEach(add);
    } else if (kind === 'list' && lettersIn(words) > MOST_LIST_LETTERS) for (const item of lines) add(item.replace(/^[-*•]\s+/, ''));
    else {
      const block = kind === 'code' ? `\`\`\`\n${words}\n\`\`\`` : words;
      // It stays with the sentence before it.
      if (before.length > 0 || parts.length === 0) add(block);
      else parts.at(-1)!.push(block);
    }
  }
  if (parts.length > 0) parts.at(-1)!.push(...before);
  else if (before.length > 0) parts.push(before);
  return parts.map((blocks) => blocks.join('\n\n'));
}

/** Only where a space follows, because code such as "!=" and "app.ts" can be in there too. */
const SENTENCE_END = /[.!?…]["'”’»)\]*`]*\s+|[。！？]["'”’」』）*`]*\s*/gu;
const SHORT_FORM = /(?:^|[\s(])(?:(?:\p{L}\.)*\p{L}|vs|Mr|Mrs|Ms|Dr|ca|bzw|örn)\.\s*$/u;
const PAIRS = ['**', '`', '"'];

/** Together they are the whole text again. */
function sentencesIn(text: string): string[] {
  const all: string[] = [];
  let start = 0;
  for (const { 0: end, index } of text.matchAll(SENTENCE_END)) {
    const next = index + end.length;
    const sentence = text.slice(start, next);
    // It can also end inside bold text, code or a quote, which has to stay in one part.
    const isInside = PAIRS.some((sign) => sentence.split(sign).length % 2 === 0 && text.includes(sign, next));
    if (isInside || SHORT_FORM.test(sentence)) continue;
    all.push(sentence);
    start = next;
  }
  return start < text.length ? [...all, text.slice(start)] : all;
}

/** Puts sentences together until they are long enough, in parts of about the same length. */
function evenly(sentences: string[]): string[] {
  const total = lettersIn(sentences.join(''));
  const wanted = total / Math.ceil(total / MOST_LETTERS);
  const parts: string[] = [];
  for (const sentence of sentences) {
    const [before, more] = [lettersIn(parts.at(-1) ?? ''), lettersIn(sentence)];
    if (before > 0 && before + more / 2 < wanted && before + more <= MOST_LETTERS) parts[parts.length - 1] += sentence;
    else parts.push(sentence);
  }
  return parts.map((part) => part.trim());
}

const SAID = new RegExp(`${SIGN.source}\\p{P}*|\\s+|(?:(?!${SIGN.source})\\S)+`, 'gu');
/** The words and the spaces between them. Some languages have no spaces, so there each sign counts as a word. */
export const wordsOf = (text: string): string[] => text.match(SAID) ?? [];

/** When each word is said, in milliseconds. It is a bit faster than talking, so nobody who reads has to wait for a word. */
export function speech(start = 0): (word: string) => number {
  let next = start;
  return (word) => {
    const now = next;
    next += 45 + Math.min(word.length, 20) * 13 + (/[.!?。！？:]["'”)*]*$/.test(word) ? 260 : /[,;、，]$/.test(word) ? 110 : 0);
    return now;
  };
}

/** How long it takes to say a line. */
export function sayingMs(text: string, start = 0): number {
  const say = speech(start);
  for (const [kind, lines] of blocksOf(text)) {
    if (kind === 'code') say('');
    else for (const line of lines) for (const word of wordsOf(line)) if (word.trim()) say(/^(?:[-*•]|#+|\d+[.)])$/.test(word) ? '' : word);
  }
  return say('');
}
