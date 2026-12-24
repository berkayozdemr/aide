import type { Step } from '@shared/follow';

/** How long a step stays on screen when it goes ahead by itself. */

/** To look up from something else and find the change. */
const LOOK_UP_MS = 3_000;
/** A calm pace: about 15 letters a second. */
const LETTER_MS = 65;
const QUICK_LETTER_MS = 40;
/** In Chinese, Japanese and Korean a sign says about as much as three letters. */
export const SIGN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const SIGNS = new RegExp(SIGN, 'gu');
/** The code was seen while it was typed, so this is a second look. */
const LINE_MS = 400;
const SHORTEST_MS = 6_000;
/** For the note and the change. A lesson is there to be read, so it gets all of its time. */
const LONGEST_MS = 90_000;

/** For what the countdown has to scroll to. */
export const LOOK_ON_MS = 5_000;

export const lettersIn = (text: string): number => text.length + 2 * (text.match(SIGNS)?.length ?? 0);

/** `told` means that Hex has just said all of it. */
export function readingMs({ note, lesson, command, added = 0, removed = 0 }: Pick<Step, 'note' | 'lesson' | 'command' | 'added' | 'removed'>, told = false): number {
  const letters = told ? 0 : lettersIn(note) + (command?.length ?? 0);
  const step = Math.min(LONGEST_MS, Math.max(SHORTEST_MS, LOOK_UP_MS + letters * LETTER_MS + (added + removed) * LINE_MS));
  return step + (told ? 0 : lettersIn(lesson ?? '')) * LETTER_MS;
}

/** How long one of Hex's lines stays before he goes on. "Quick" is for someone who reads what a change does and why all day. */
export const lineMs = (text: string, quick = false): number => (quick ? Math.max(3_000, 1_200 + lettersIn(text) * QUICK_LETTER_MS) : Math.max(4_000, 2_000 + lettersIn(text) * LETTER_MS));
