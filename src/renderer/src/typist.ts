import { monaco } from './monaco';
import { strokesFor, type Place, type Stretch, type Stroke } from './rhythm';

/**
 * Types code out in an editor, key by key. rhythm.ts decides when each key is pressed.
 *
 * The editor holds the finished text all along, and what isn't typed yet is only hidden. So the colors are right from the
 * first letter, and stopping halfway can never leave half a change on screen.
 */

/** New lines, and how many old lines they take the place of. When code only goes away, `to` is the line before `from`. */
export interface Change {
  from: number;
  to: number;
  removed: number;
  /** The new parts of these lines, when they take the place of others. If `removed` is 0, those aren't on screen anymore. */
  parts?: monaco.IRange[];
}

export interface Typist {
  /** Shows the rest at once. */
  stop(): void;
}

interface Options {
  /** How long to show the code as it is before anything moves, in milliseconds. */
  wait?: number;
  /** How many times faster than normal. Asked again at every frame. */
  speed?: () => number;
  /** Called after each frame with new letters: the caret's line, and the change it is in. */
  onType?: (line: number, change: number) => void;
  /** Called when the last letter is typed, but not when someone stops it before that. */
  onDone: () => void;
}

/** The editor has these, but its types leave them out. */
type Editor = monaco.editor.ICodeEditor & {
  /** What folding uses to hide lines. */
  setHiddenAreas(ranges: monaco.IRange[], source: object): void;
};
type Model = monaco.editor.ITextModel & { tokenization: { getLineTokens(line: number): Tokens; hasAccurateTokensForLine(line: number): boolean } };
interface Tokens {
  getCount(): number;
  /** 0 is code, 1 a comment, 2 a string and 3 a regular expression. */
  getStandardTokenType(index: number): number;
  getStartOffset(index: number): number;
  getEndOffset(index: number): number;
  findTokenIndexAtOffset(offset: number): number;
  getClassName(index: number): string;
}

/** More letters than this is a generated file, and nobody would watch that. It shows up at once. */
const MOST_LETTERS = 40_000;
/** Finding out what is a string or a comment this far down a file could be felt. */
const MOST_LINES_READ = 3_000;
const WAIT_MS = 350;
/** A moment for the caret to rest after the last letter. */
const AFTER_MS = 350;
/** The longest a frame counts for. A window nobody sees gets no frames, and the typing waits for someone to look. */
const FRAME_MS = 50;

export function typeOut(code: monaco.editor.ICodeEditor, changes: Change[], { wait = WAIT_MS, speed, onType, onDone }: Options): Typist {
  const editor = code as Editor;
  const model = editor.getModel() as Model;
  const stretches = stretchesOf(model, changes);
  const numbered = editor.getOption(monaco.editor.EditorOption.lineNumbers).renderType !== monaco.editor.RenderLineNumbersType.Off;
  const source = {};
  const untyped = editor.createDecorationsCollection();
  const caret = new Caret(editor);
  /** The change that the caret is in, and the new lines that aren't there yet. */
  let current: number | undefined;
  let hidden: { from: number; to: number }[] = [];
  let frame = 0;
  let stopped = false;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    if (editor.getModel() === model) {
      untyped.clear();
      editor.setHiddenAreas([], source);
    }
    editor.removeContentWidget(caret);
    if (numbered) editor.updateOptions({ lineNumbers: 'on' });
  };

  /** Numbers the lines as if the rest of the change didn't exist yet, so they count up while code is added above them. */
  const numberOf = (number: number): string => {
    let shift = 0;
    changes.forEach(({ from, to, removed }, index) => {
      const missing = hidden.reduce((sum, one) => sum + Math.max(0, Math.min(one.to, to, number - 1) - Math.max(one.from, from) + 1), 0);
      // Until the caret gets to a change, its old lines still have their numbers.
      if (to < number && index >= current! && (missing > 0 || index > current!)) shift += Math.max(to - from + 1 - missing, removed) - (to - from + 1);
      else if (from <= number && number <= to) shift -= missing;
    });
    return String(number + shift);
  };

  /** Shows the lines of a change up to this one, and any others that the caret left room above. */
  const goTo = (line: number, change: number, below: Place[]) => {
    const there = new Set(below.map((place) => place.line));
    const next: typeof hidden = [];
    for (const { from, to } of changes) {
      for (let one = Math.max(from, line + 1); one <= to; one++) {
        if (there.has(one)) continue;
        if (next.at(-1)?.to === one - 1) next.at(-1)!.to = one;
        else next.push({ from: one, to: one });
      }
    }
    const same = next.length === hidden.length && next.every(({ from, to }, i) => from === hidden[i]!.from && to === hidden[i]!.to);
    if (same && change === current) return;
    hidden = next;
    // A new function makes the editor draw the numbers again.
    if (numbered && change !== current) editor.updateOptions({ lineNumbers: (number) => numberOf(number) });
    current = change;
    editor.setHiddenAreas(hidden.map(({ from, to }) => new monaco.Range(from, 1, to, 1)), source);
  };

  const show = ({ stretch, column, caret: at, ahead, below }: Stroke) => {
    const { line, change, whole } = stretches[stretch]!;
    goTo(column === 0 ? line - 1 : line, change, below);
    const rest = stretches.slice(stretch).flatMap((one, index) => {
      if (one.change !== change) return [];
      if (one.line === line) return column === 0 ? [] : spansBetween(index === 0 ? column : one.from, one.to, whole ? [] : ahead, line);
      const indent = one.text.length - one.text.trimStart().length;
      return below.some((place) => place.line === one.line) ? spansBetween(one.from + indent, one.to, below, one.line) : [];
    });
    untyped.set(rest.map((range) => ({ range, options: { inlineClassName: 'untyped', inlineClassNameAffectsLetterSpacing: true } })));
    caret.moveTo(at, whole ? ahead.map((place) => ({ text: letterAt(model, place), color: colorAt(model, place) })) : []);
    editor.layoutContentWidget(caret);
    onType?.(at.line, change);
  };

  const strokes = strokesFor(stretches);
  const end = (strokes.at(-1)?.at ?? 0) + AFTER_MS;
  let next = 0;
  if (strokes.length > 0) {
    editor.addContentWidget(caret);
    // The caret starts out in the first line if that can't be hidden: an editor needs at least one, and hiding a line that
    // was there before would make the rest of the file jump.
    const { from, to, removed, parts } = changes[0]!;
    if ((from === 1 && to === model.getLineCount()) || (parts && !removed)) show(strokes[next++]!);
    else goTo(0, -1, []);
  }

  let elapsed = -wait;
  let last: number | undefined;
  const tick = (now: number) => {
    elapsed += Math.min(now - (last ?? now), FRAME_MS) * (speed?.() ?? 1);
    last = now;
    const from = next;
    while (next < strokes.length && strokes[next]!.at <= elapsed) next++;
    if (next > from) show(strokes[next - 1]!);
    if (elapsed < end) return void (frame = requestAnimationFrame(tick));
    stop();
    onDone();
  };
  frame = requestAnimationFrame(tick);
  return { stop };
}

const letterAt = (model: Model, { line, column }: Place) => model.getLineContent(line).charAt(column - 1);
function colorAt(model: Model, { line, column }: Place): string {
  const tokens = model.tokenization.getLineTokens(line);
  return tokens.getClassName(tokens.findTokenIndexAtOffset(column - 1));
}

/** What is left of a part of a line without the letters in these places. */
function spansBetween(from: number, to: number, without: Place[], line: number): monaco.Range[] {
  const gaps = without.filter((place) => place.line === line && place.column >= from && place.column < to).map(({ column }) => column);
  const starts = [from, ...gaps.toSorted((a, b) => a - b).map((column) => column + 1)];
  const ends = [...gaps.toSorted((a, b) => a - b), to];
  return starts.flatMap((start, i) => (start < ends[i]! ? [new monaco.Range(line, start, line, ends[i]!)] : []));
}

function stretchesOf(model: Model, changes: Change[]): (Stretch & { change: number })[] {
  const lines = changes.map(({ from, to }) => model.getValueLengthInRange(new monaco.Range(from, 1, Math.max(from, to), Infinity)));
  if (lines.reduce((sum, length) => sum + length, 0) > MOST_LETTERS) return [];
  const near = changes.filter(({ from, to }) => from <= Math.min(to, MOST_LINES_READ));
  if (near.length > 0) void monaco.editor.colorizeModelLine(model, Math.min(near.at(-1)!.to, MOST_LINES_READ));
  return changes.flatMap((change, index) => {
    const { from, to, removed } = change;
    const spans: { line: number; from: number; to: number }[] = [];
    for (let line = from; line <= to; line++) spans.push(...newPartsOf(model, change, line));
    if (spans.length === 0) {
      // Code only goes away here. The caret still comes by, at the end of the line before it.
      const line = Math.max(1, to);
      const column = to > 0 ? model.getLineMaxColumn(line) : 1;
      spans.push({ line, from: column, to: column });
    }
    // An Enter at the end of the line before makes room for new lines, unless they take the place of old ones.
    const after = to >= from && from > 1 && !removed && !change.parts ? { line: from - 1, column: model.getLineMaxColumn(from - 1) } : undefined;
    return spans.map((span, i) => ({
      ...span,
      text: model.getLineContent(span.line).slice(span.from - 1, span.to - 1),
      marks: marksOf(model, span.line).slice(span.from - 1, span.to - 1),
      whole: to >= from && span.from === 1 && span.to === model.getLineMaxColumn(span.line),
      arrives: i === 0,
      ...(i === 0 && after ? { after } : {}),
      change: index,
    }));
  });
}

/** Where code starts or ends inside a string, as in `a ${b} c`. Colors tell it apart from the text around it. */
const HOLE = /^(\}|\}?[$#]?\{)$/;

/** A line with only the brackets in its code and the quotes around its strings, and spaces for the rest. */
function marksOf(model: Model, line: number): string {
  const text = model.getLineContent(line);
  const marks = Array.from({ length: text.length }, () => ' ');
  if (!model.tokenization.hasAccurateTokensForLine(line)) return marks.join('');
  const tokens = model.tokenization.getLineTokens(line);
  const isText = (i: number) => tokens.getStandardTokenType(i) === 2 && !HOLE.test(text.slice(tokens.getStartOffset(i), tokens.getEndOffset(i)));
  /** The quotes of strings that go on after the code inside them. */
  const within: string[] = [];
  for (let i = 0; i < tokens.getCount(); i++) {
    const start = tokens.getStartOffset(i);
    if (!isText(i)) {
      const code = tokens.getStandardTokenType(i) % 2 === 0;
      for (let at = start; code && at < tokens.getEndOffset(i); at++) if ('()[]{}'.includes(text[at]!)) marks[at] = text[at]!;
      continue;
    }
    while (i + 1 < tokens.getCount() && isText(i + 1)) i++;
    const last = tokens.getEndOffset(i) - 1;
    // A letter can come before the quote, such as in f"text". Three quotes in a row are just typed.
    const quote = /^[\w$@]{0,2}(["'`])(?!\1\1)/.exec(text.slice(start, last + 1));
    if (within.length > 0 && (!quote || text[start - 1] === '}')) {
      if (text[last] === within.at(-1)) marks[last] = within.pop()!;
    } else if (quote) {
      const first = start + quote[0].length - 1;
      marks[first] = quote[1]!;
      if (last > first && text[last] === quote[1]) marks[last] = quote[1]!;
      else within.push(quote[1]!);
    }
  }
  return marks.join('');
}

/** The parts of a line to type: just what is new when most of the line was there before, and otherwise all of it. */
function newPartsOf(model: monaco.editor.ITextModel, { parts }: Change, line: number): { line: number; from: number; to: number }[] {
  const end = model.getLineMaxColumn(line);
  const whole = [{ line, from: 1, to: end }];
  if (!parts) return whole;
  const found = parts
    .filter((part) => part.startLineNumber <= line && part.endLineNumber >= line)
    .map((part) => ({
      line,
      from: part.startLineNumber < line ? 1 : part.startColumn,
      to: part.endLineNumber > line ? end : part.endColumn,
    }));
  const letters = found.reduce((sum, { from, to }) => sum + to - from, 0);
  return found.length === 0 || letters > (end - 1) * 0.4 ? whole : found;
}

class Caret implements monaco.editor.IContentWidget {
  private position: monaco.IPosition | null = null;
  private letters: { text: string; color: string }[] = [];
  private readonly node = document.createElement('div');
  private readonly ahead = document.createElement('span');
  private readonly bar = document.createElement('div');
  private readonly blink: Animation;
  constructor(private readonly editor: monaco.editor.ICodeEditor) {
    this.node.className = 'typing-caret';
    this.node.append(this.bar, this.ahead);
    // It stands still while keys are pressed, and blinks when they rest.
    this.blink = this.bar.animate({ opacity: [1, 1, 0, 0], offset: [0, 0.5, 0.5, 1] }, { duration: 1060, iterations: Infinity });
  }
  /** Closing brackets that aren't typed yet are drawn here, right after the caret. The real ones can be lines away. */
  moveTo({ line, column }: Place, ahead: { text: string; color: string }[]): void {
    this.position = { lineNumber: line, column };
    this.letters = ahead;
    this.blink.currentTime = 0;
  }
  /** The editor draws the letters a frame later. A bracket would flicker if it went away here before it is there. */
  beforeRender(): null {
    this.editor.applyFontInfo(this.node);
    this.node.style.height = this.node.style.lineHeight;
    this.ahead.replaceChildren(
      ...this.letters.map(({ text, color }) => {
        const letter = document.createElement('span');
        letter.className = color;
        letter.textContent = text;
        return letter;
      }),
    );
    return null;
  }
  getId = () => 'aide.typing-caret';
  getDomNode = () => this.node;
  getPosition = () => ({ position: this.position, preference: [monaco.editor.ContentWidgetPositionPreference.EXACT] });
}
