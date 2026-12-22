import type { Step } from '@shared/follow';

/** How long a step stays on screen when it goes ahead by itself. */

/** To look up from something else and find the change. */
const LOOK_UP_MS = 3_000;
/** A calm pace: about 15 letters a second. */
const LETTER_MS = 65;
/** The code was seen while it was typed, so this is a second look. */
const LINE_MS = 400;
const SHORTEST_MS = 6_000;
/** For the note and the change. A lesson is there to be read, so it gets all of its time. */
const LONGEST_MS = 90_000;

export function readingMs({ note, lesson, command, added = 0, removed = 0 }: Pick<Step, 'note' | 'lesson' | 'command' | 'added' | 'removed'>): number {
  const letters = note.length + (command?.length ?? 0);
  const step = Math.min(LONGEST_MS, Math.max(SHORTEST_MS, LOOK_UP_MS + letters * LETTER_MS + (added + removed) * LINE_MS));
  return step + (lesson?.length ?? 0) * LETTER_MS;
}
