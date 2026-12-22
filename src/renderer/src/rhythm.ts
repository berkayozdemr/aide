/** Decides when each letter lands, so code that arrives whole can be typed out the way a person would type it. */

/** Part of a line to type. Columns start at 1, and `to` is the column after the last letter. */
export interface Stretch {
  line: number;
  from: number;
  to: number;
  /** The text between the two columns. */
  text: string;
  /** Starts a separate change. The caret goes there first, and types after a short look. */
  arrives: boolean;
}

/** From `at` milliseconds on, everything before this stretch is typed, and the stretch itself up to `column`. */
export interface Stroke {
  stretch: number;
  column: number;
  at: number;
}

/** A fluent, unhurried typist: about 30 letters a second. All other times are counted in this one. */
const BEAT_MS = 30;
const LOOK = 14;
const NEW_LINE = 5;
/** Up to here the typing keeps that pace. Longer changes go faster, so nobody waits minutes for a long file. */
const CALM_MS = 4_000;
const LONGEST_MS = 20_000;

export function strokesFor(stretches: Stretch[]): Stroke[] {
  const strokes: Stroke[] = [];
  const random = dice();
  let beats = 0;
  stretches.forEach(({ from, to, text, arrives }, stretch) => {
    if (arrives) {
      strokes.push({ stretch, column: from, at: beats });
      beats += LOOK;
    } else {
      beats += NEW_LINE;
    }
    // An editor indents a new line by itself.
    const indent = from === 1 ? text.length - text.trimStart().length : 0;
    strokes.push({ stretch, column: from + indent, at: beats });
    for (let column = from + indent + 1; column <= to; column++) {
      const letter = text[column - from - 1]!;
      const previous = text[column - from - 2];
      const weight = letter === previous ? 0.6 : previous === ' ' ? 1.3 : /[^\w\s]/.test(letter) ? 1.4 : 1;
      beats += (0.5 + random()) * weight;
      strokes.push({ stretch, column, at: beats });
    }
  });
  const natural = beats * BEAT_MS;
  const total = Math.min(natural <= CALM_MS ? natural : Math.sqrt(natural * CALM_MS), LONGEST_MS);
  for (const stroke of strokes) stroke.at *= total / (beats || 1);
  return strokes;
}

/** Numbers between 0 and 1 that look random but are the same every time, so a change is typed the same way twice. */
function dice(): () => number {
  let seed = 7;
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}
