/**
 * Decides when each key is pressed, so code that arrives whole can be typed out the way a fast coder would type it: single
 * letters with an uneven rhythm, brackets that open as a pair and get filled in, and an Enter that opens a new line.
 */

export interface Place {
  line: number;
  /** Counted from 1. A letter is right after its column. */
  column: number;
}

/** Part of a line to type. `to` is the column after the last letter. */
export interface Stretch {
  line: number;
  from: number;
  to: number;
  /** The text between the two columns. */
  text: string;
  /** The same text with only the brackets and quotes that an editor would close, and spaces for the rest. */
  marks: string;
  /** All of the line is new. Otherwise there is old code around it. */
  whole: boolean;
  /** Starts a separate change. The caret goes there first, and types after a short look. */
  arrives: boolean;
  /** Where the caret goes when it arrives, if that isn't here: the end of the old line that an Enter opens this one after. */
  after?: Place;
}

/** What is on screen from `at` milliseconds on. */
export interface Stroke {
  at: number;
  caret: Place;
  /** All stretches before this one are typed. */
  stretch: number;
  /** This stretch is typed up to here. It is 0 when even its line isn't there yet. */
  column: number;
  /** The closing brackets and quotes right of the caret, nearest first. An editor puts them there by itself. */
  ahead: Place[];
  /** Those that an Enter moved to a line further down. */
  below: Place[];
}

/** Up to here the typing keeps a person's pace. After that it picks up speed, so nobody waits minutes for a long file. */
const CALM_MS = 12_000;
const LONGEST_MS = 45_000;
/** Letters closer together than this would run into each other. Then their word lands in one go. */
const BLUR_MS = 16;

const CLOSING: Record<string, string> = { '(': ')', '[': ']', '{': '}', "'": "'", '"': '"', '`': '`' };

export function strokesFor(stretches: Stretch[]): Stroke[] {
  const strokes: Stroke[] = [];
  const pairs = pairsIn(stretches);
  const pause = hand();
  /** Everything that is closed on screen, but not passed by the caret yet. The innermost pair is last. */
  let open: { place: Place; below: boolean; first: boolean }[] = [];
  let at = 0;
  const show = (stretch: number, column: number, caret: Place = { line: stretches[stretch]!.line, column }) => {
    const moved = open.findLastIndex(({ below }) => below);
    strokes.push({
      at,
      caret,
      stretch,
      column,
      ahead: open.slice(moved + 1).toReversed().map(({ place }) => place),
      below: open.filter(({ below }) => below).map(({ place }) => place),
    });
  };

  stretches.forEach((stretch, index) => {
    const { line, from, text, whole, arrives, after } = stretch;
    const closes = (offset: number) => open.at(-1)?.place.line === line && open.at(-1)!.place.column === from + offset;
    // An editor indents a new line by itself.
    let offset = whole ? indentOf(text) : 0;

    if (arrives) {
      show(index, after ? 0 : from, after);
      at += pause.look();
      if (after) at += pause.enter();
    } else if (open.at(-1)?.below && open.at(-1)!.place.line === line) {
      // The end of a block is there already. The caret only goes down to it.
      at += pause.move();
      for (const one of open) if (one.place.line === line) one.below = false;
      while (closes(offset)) {
        open.pop();
        offset++;
      }
    } else if (whole) {
      at += pause.enter();
      // Between two brackets, Enter moves the closing one to a line of its own.
      const inner = open.at(-1);
      if (inner?.first && inner.place.line > line) for (const one of open) if (one.place.line === inner.place.line) one.below = true;
    } else {
      at += pause.move();
    }
    show(index, from + offset);

    while (offset < text.length) {
      const letter = String.fromCodePoint(text.codePointAt(offset)!);
      const over = closes(offset);
      at += over ? pause.over() : pause.key(letter, text[offset - 1]);
      if (over) open.pop();
      const pair = pairs[index]!.get(offset);
      if (pair) {
        const { line, from, text } = stretches[pair.stretch]!;
        open.push({ place: { line, column: from + pair.offset }, below: false, first: pair.offset === indentOf(text) });
      }
      offset += letter.length;
      show(index, from + offset);
    }
  });

  const inTime = hurry(at);
  for (const stroke of strokes) stroke.at = inTime(stroke.at);
  return strokes.filter(({ at, stretch, column }, i) => {
    const { from, text } = stretches[stretch]!;
    const inWord = /\w/.test(text.charAt(column - from - 1)) && /\w/.test(text.charAt(column - from));
    return !inWord || strokes[i + 1]!.at - at >= BLUR_MS;
  });
}

/** Leaves the calm part as it is, then gets faster for a while and stays at that speed, so the last lines don't rush by. */
function hurry(last: number): (at: number) => number {
  const late = last - CALM_MS;
  if (late <= 0) return (at) => at;
  const most = LONGEST_MS - CALM_MS;
  const takes = (most * late) / (most + late);
  // The first quarter of that time goes from normal to top speed.
  const rising = takes / 4;
  const top = (late / takes - 0.125) / 0.875;
  const risen = (rising * (1 + top)) / 2;
  return (at) => {
    const over = at - CALM_MS;
    if (over <= 0) return at;
    if (over >= risen) return CALM_MS + rising + (over - risen) / top;
    return CALM_MS + (2 * over) / (1 + Math.sqrt(1 + (2 * over * (top - 1)) / rising));
  };
}

const indentOf = (text: string) => text.length - text.trimStart().length;

interface Closing {
  stretch: number;
  offset: number;
}

/** Finds what closes each opening bracket and quote, by stretch and offset. Both sides have to be new, with nothing old in between. */
function pairsIn(stretches: Stretch[]): Map<number, Closing>[] {
  const pairs = stretches.map(() => new Map<number, Closing>());
  let open: (Closing & { letter: string })[] = [];
  stretches.forEach(({ line, marks, whole, arrives }, stretch) => {
    const before = stretches[stretch - 1];
    if (arrives || !whole || !before?.whole || before.line !== line - 1) open = [];
    // A string that goes on in the next line has no closing quote here.
    open = open.filter(({ letter }) => CLOSING[letter] !== letter);
    [...marks.matchAll(/\S/g)].forEach(({ 0: letter, index: offset }) => {
      // A quote inside brackets starts another string, as in `${of(`it`)}`.
      const at = CLOSING[letter] === letter && open.at(-1)?.letter !== letter ? -1 : open.findLastIndex((one) => CLOSING[one.letter] === letter);
      if (at !== -1) {
        pairs[open[at]!.stretch]!.set(open[at]!.offset, { stretch, offset });
        open.length = at;
      } else if (letter in CLOSING) {
        open.push({ stretch, offset, letter });
      }
    });
  });
  return pairs;
}

/** The hand on the keyboard: how long each move takes, in milliseconds. */
function hand() {
  const random = dice();
  /** Mostly close to the first number. Now and then something takes longer. */
  const between = (quick: number, slow: number) => quick + (slow - quick) * random() ** 2;
  let word = 1;
  return {
    key(letter: string, previous = ' '): number {
      if (/[^\w\s]/.test(letter)) return between(50, 145);
      if (/\s/.test(letter)) return between(30, 80);
      if (/\w/.test(previous)) return letter === previous ? between(26, 45) : between(24, 76) * word;
      // Some words are in the fingers and others aren't, and sometimes the next one takes a thought.
      word = 0.75 + random() * 0.6;
      return between(38, 130) + (random() < 0.08 ? 140 + random() * 210 : 0);
    },
    /** Typing over a bracket that is there already. */
    over: () => between(42, 100),
    enter: () => between(95, 220),
    /** To another place that is close by. */
    move: () => between(150, 280),
    look: () => 380,
  };
}

/** Numbers between 0 and 1 that look random but are the same every time, so a change is typed the same way twice. */
function dice(): () => number {
  let seed = 7;
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}
