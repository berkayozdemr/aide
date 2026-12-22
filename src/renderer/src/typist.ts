import { monaco } from './monaco';
import { strokesFor, type Stretch } from './rhythm';

/**
 * Types code out in an editor, letter by letter.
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

type Editor = monaco.editor.ICodeEditor & {
  /** What folding uses to hide lines. The editor has it, but its types leave it out. */
  setHiddenAreas(ranges: monaco.IRange[], source: object): void;
};

/** More letters than this is a generated file, and nobody would watch that. It shows up at once. */
const MOST_LETTERS = 40_000;
const WAIT_MS = 350;
/** A moment for the caret to rest after the last letter. */
const AFTER_MS = 350;
/** The longest a frame counts for. A window nobody sees gets no frames, and the typing waits for someone to look. */
const FRAME_MS = 50;

export function typeOut(code: monaco.editor.ICodeEditor, changes: Change[], { wait = WAIT_MS, speed, onType, onDone }: Options): Typist {
  const editor = code as Editor;
  const model = editor.getModel()!;
  const stretches = stretchesOf(model, changes);
  const numbered = editor.getOption(monaco.editor.EditorOption.lineNumbers).renderType !== monaco.editor.RenderLineNumbersType.Off;
  const source = {};
  const untyped = editor.createDecorationsCollection();
  const caret = new Caret(editor.getOption(monaco.editor.EditorOption.lineHeight));
  // The caret's line, and the change it belongs to. Lines of a change past this one are hidden.
  let line = 0;
  let current: number | undefined;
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
      if (to >= number || index < current! || (index === current && line >= to)) return;
      const typed = index === current ? line - from + 1 : 0;
      shift += Math.max(typed, removed) - (to - from + 1);
    });
    return String(number + shift);
  };

  const goTo = (nextLine: number, change: number) => {
    line = nextLine;
    // A new function makes the editor draw the numbers again.
    if (numbered && change !== current) editor.updateOptions({ lineNumbers: (number) => numberOf(number) });
    current = change;
    const ahead = changes.filter(({ from, to }) => to >= from && to > line);
    editor.setHiddenAreas(ahead.map(({ from, to }) => new monaco.Range(Math.max(from, line + 1), 1, to, 1)), source);
  };

  const show = ({ stretch, column }: { stretch: number; column: number }) => {
    const at = stretches[stretch]!;
    if (at.line !== line || at.change !== current) goTo(at.line, at.change);
    const rest = stretches.slice(stretch).filter((one, index) => one.line === at.line && one.change === at.change && (index > 0 || column < one.to));
    untyped.set(
      rest.map((one) => ({
        range: new monaco.Range(one.line, one === at ? column : one.from, one.line, one.to),
        options: { inlineClassName: 'untyped', inlineClassNameAffectsLetterSpacing: true },
      })),
    );
    caret.moveTo({ lineNumber: at.line, column });
    editor.layoutContentWidget(caret);
    onType?.(at.line, at.change);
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
    else goTo(0, -1);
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

function stretchesOf(model: monaco.editor.ITextModel, changes: Change[]): (Stretch & { change: number })[] {
  const lines = changes.map(({ from, to }) => model.getValueLengthInRange(new monaco.Range(from, 1, Math.max(from, to), Infinity)));
  if (lines.reduce((sum, length) => sum + length, 0) > MOST_LETTERS) return [];
  return changes.flatMap((change, index) => {
    const { from, to } = change;
    const spans: { line: number; from: number; to: number }[] = [];
    for (let line = from; line <= to; line++) spans.push(...newPartsOf(model, change, line));
    if (spans.length === 0) {
      // Code only goes away here. The caret still comes by, at the end of the line before it.
      const line = Math.max(1, to);
      const column = to > 0 ? model.getLineMaxColumn(line) : 1;
      spans.push({ line, from: column, to: column });
    }
    return spans.map((span, i) => ({
      ...span,
      text: model.getLineContent(span.line).slice(span.from - 1, span.to - 1),
      arrives: i === 0,
      change: index,
    }));
  });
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
  private readonly node = document.createElement('div');
  constructor(height: number) {
    this.node.className = 'typing-caret';
    this.node.style.height = `${height}px`;
  }
  /** Glides along a line, and jumps to another one. */
  moveTo(position: monaco.IPosition): void {
    this.node.style.transition = this.position?.lineNumber === position.lineNumber ? '' : 'none';
    this.position = position;
  }
  getId = () => 'aide.typing-caret';
  getDomNode = () => this.node;
  getPosition = () => ({ position: this.position, preference: [monaco.editor.ContentWidgetPositionPreference.EXACT] });
}
