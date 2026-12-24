import type { StepText } from '@shared/follow';
import { clearRoom, fit, followChange, lowestCaret, place, putBack } from './cloud';
import { createText, readerOptions, scrollTopOf, viewOptions } from './documents';
import { ensureLanguage } from './highlight';
import { languageOf } from './languages';
import { monaco } from './monaco';
import { ARRIVE_MS, ease } from './motion';
import { CONTEXT, REACH, type Spot } from './placing';
import type { Part, Sight, Unseen } from './sight';
import { typeOut, type Change, type Typist } from './typist';

/** Shows a step's change in an editor of its own: new lines are marked, and removed lines sit in between. */

export interface StepEditor {
  /** Types the change out. `onDone` is called when all of it is on screen. */
  play(how: { speed: () => number; arrives: boolean; onDone: () => void }): void;
  /** Puts the rest of the change on screen at once. */
  showAll(): void;
  /** Scrolls to the next part of the change that wasn't on screen yet. */
  showMore(): void;
  /** The size of the text changed. */
  updateOptions(): void;
  /** Takes it away, as soon as the next one covers it. */
  leave(): void;
}

interface Options {
  /** Everything in a new file is new. Marking all of it would say nothing. */
  created: boolean;
  /** Called when the code is on screen. */
  onShown: () => void;
  onSelect: (lines: { from: number; to: number; code: string } | null) => void;
  /** What was on screen so far. It outlasts the editor, for someone who looks at another file in between. */
  sight: Sight;
  /** Called with where the rest of the change is that wasn't on screen yet. */
  onLook: (unseen: Unseen) => void;
}

/** Next approves the change, so no part of it may sit out of sight past the right edge. */
const WRAPPED = { wordWrap: 'on' } as const;
/** Comparing takes a few milliseconds. If it ever takes longer, the code shows up without its marks at first. */
const LONGEST_COMPARE_MS = 1_500;
/** After this, all of the file counts as changed. */
const MOST_COMPARE_MS = 10_000;
/** The same goes for the colors, the first time a language is needed. */
const LONGEST_COLORS_MS = 500;
const FADE_MS = 180;
/** Coloring more lines than this at once could be felt. */
const MOST_LINES_COLORED = 3_000;
/** Whether something was on screen is known line by line, and in groups of lines for more than this. */
const MOST_PARTS = 1_000;

/** Where the last step was, so the next change in the same file continues from there. */
let last: { path: string; top: number } | undefined;
/** Steps that stay underneath until the next one has faded in. */
const leaving = new Set<() => void>();

export function openStepEditor(container: HTMLElement, change: StepText, { created, onShown, onSelect, sight, onLook }: Options): StepEditor {
  const layer = document.createElement('div');
  layer.className = 'editor step-code';
  container.append(layer);

  const editor = monaco.editor.createDiffEditor(layer, {
    ...readerOptions,
    ...viewOptions(),
    ...WRAPPED,
    renderSideBySide: false,
    // Moving code in or out can change what it does.
    ignoreTrimWhitespace: false,
    // Leaves out the old line numbers.
    compactMode: true,
    originalEditable: false,
    renderMarginRevertIcon: false,
    renderGutterMenu: false,
    renderOverviewRuler: false,
    renderLineHighlight: 'none',
    stickyScroll: { enabled: false },
    folding: false,
    lineNumbers: change.partial ? 'off' : 'on',
  });
  const code = editor.getModifiedEditor();
  const texts: monaco.editor.ITextModel[] = [];
  const from = last?.path === change.path ? last.top : scrollTopOf(change.path);

  let typist: Typist | undefined;
  /** Untyped lines are hidden and take no room then. */
  let typing = false;
  let caretLine = 0;
  let caretChange = 0;
  let play: (() => void) | undefined;
  let ready = false;
  let gone = false;
  let stopScroll = () => {};
  /** The code scrolls by itself, too fast to read it. */
  let moving = false;
  let overdue = false;
  /** Nobody knows yet what changed. */
  const isComparing = () => !created && !overdue && !editor.getLineChanges();

  // Keeps the change in sight, also in a window that gets smaller, until someone starts to look around. Picking a line to ask about isn't that.
  let looking = false;
  const scrolls = (event: Event) => {
    if (event.type === 'wheel' || (event.target as Element).closest('.find-widget')) return true;
    if (event instanceof KeyboardEvent) return /^(Arrow|Page|Home|End|F3)/.test(event.key);
    const { type, buttons, clientY } = event as PointerEvent;
    if (type === 'pointerdown') return !!(event.target as Element).closest('.scrollbar');
    // Selecting past the edge scrolls too.
    const { top, bottom } = layer.getBoundingClientRect();
    return buttons > 0 && (clientY < top || clientY > bottom);
  };
  const lookAround = (event: Event) => {
    if (!scrolls(event)) return;
    looking = true;
    stopScroll();
  };
  for (const event of ['wheel', 'pointerdown', 'pointermove', 'keydown']) layer.addEventListener(event, lookAround, { capture: true, passive: true });
  const scrollTo = (top: number, smooth: boolean) => {
    stopScroll();
    if (looking) return;
    const start = code.getScrollTop();
    if (!smooth) return code.setScrollTop(top, monaco.editor.ScrollType.Immediate);
    moving = true;
    const stop = ease(420, (progress) => {
      moving = progress < 1;
      code.setScrollTop(start + (top - start) * progress, monaco.editor.ScrollType.Immediate);
      if (!moving) look();
    });
    stopScroll = () => {
      stop();
      moving = false;
    };
  };
  /** While code is typed, keeps the caret in sight and out from under the cloud. */
  const keepUp = (line: number) => {
    const lowest = Math.min(lowestCaret(), code.getLayoutInfo().height);
    // A long line takes more than one row, and old lines that go away sit right below the caret.
    const [top, bottom] = [code.getTopForLineNumber(line), bottomOf(code, line)];
    const start = code.getScrollTop();
    if (bottom > start + lowest && top > start) scrollTo(Math.min(top, Math.max(top - lowest * 0.8, bottom - lowest)), true);
    else if (top < start) scrollTo(Math.max(0, top - lowest / 2), true);
  };

  const changes = (): Change[] => {
    const found = created ? null : editor.getLineChanges();
    return found?.map(toChange) ?? (created || overdue ? [allOf(code.getModel()!)] : []);
  };
  /** Notices what is on screen now, of the change or of what is typed so far. */
  const look = () => {
    // Before the typing starts, the code is there but nobody sees it.
    if (!ready || gone || play || leaving.has(dispose)) return;
    if (isComparing()) return onLook('below');
    const parts = changes().flatMap((one, index) => partsOf(code, one, index));
    const [top, bottom] = room();
    if (typing) {
      // Someone watches the new lines appear, also while the code scrolls, but the old ones just rush by then.
      const isThere = ({ change, last }: ChangePart) => (change < caretChange || (change === caretChange && last < caretLine)) && !(moving && last === 0);
      return sight.look(parts.filter(isThere), top, bottom);
    }
    if (!moving) sight.look(parts, top, bottom);
    const next = sight.next(parts);
    onLook(next === undefined ? null : next < top ? 'above' : 'below');
  };
  /** The part of the code that is in sight now, clear of the cloud. */
  const room = (): [top: number, bottom: number] => {
    const [from, to] = clearRoom();
    const top = code.getScrollTop();
    return [top + from, top + Math.min(to, code.getLayoutInfo().height)];
  };
  let spot: Spot | null = null;
  let first = 1;
  const following = {
    spot(cloudHeight: number) {
      const all = changes();
      first = all[0]?.from ?? 1;
      const now = all.length > 0 ? spotOf(editor, all, cloudHeight) : null;
      spot = now && spot && typing ? { ...now, height: spot.height } : now;
      return spot;
    },
    top: () => topOf(code, first) - code.getScrollTop(),
    moveTo(top: number) {
      scrollTo(Math.max(0, topOf(code, first) - top), smoothly);
      if (typing && caretLine) keepUp(caretLine);
    },
    moved: look,
  };
  /** The first time, the code just is where it should be, unless it was on screen before. */
  let smoothly = from !== undefined;
  let letGo = () => {};

  /** Typing needs to know what changed. */
  const begin = () => {
    if (ready && editor.getLineChanges()) play?.();
  };
  const appear = () => {
    if (ready) return;
    ready = true;
    clearTimeout(patience);
    if (from !== undefined) code.setScrollTop(from, monaco.editor.ScrollType.Immediate);
    // The cloud has to know how much room the change takes before the typing hides it.
    letGo = followChange(following);
    begin();
    place();
    onShown();
    layer.dataset['ready'] = '';
    const covered = [...leaving];
    setTimeout(() => covered.forEach((remove) => remove()), FADE_MS);
  };
  let patience: ReturnType<typeof setTimeout> | undefined;
  let giveUp: ReturnType<typeof setTimeout> | undefined;
  // With the colors at hand, old code has them from the start instead of a moment later.
  const colors = ensureLanguage(languageOf(change.path));
  void Promise.race([colors, new Promise((done) => setTimeout(done, LONGEST_COLORS_MS))]).then(() => {
    if (gone) return;
    const [original, modified] = [createText(created ? change.after : change.before, change.path), createText(change.after, change.path)];
    texts.push(original, modified);
    if (original.getLineCount() <= MOST_LINES_COLORED) void monaco.editor.colorizeModelLine(original, original.getLineCount());
    editor.setModel({ original, modified });
    patience = setTimeout(appear, LONGEST_COMPARE_MS);
    giveUp = setTimeout(() => {
      overdue = true;
      look();
    }, MOST_COMPARE_MS);
  });
  const compared = editor.onDidUpdateDiff(() => {
    if (!ready) return appear();
    smoothly = false;
    // It took long to find out what changed, or the text wraps in another way now.
    if (!typing) fit(!spot);
    begin();
  });
  const refit = () => {
    if (!ready) return;
    smoothly = false;
    fit();
    if (typing && caretLine) keepUp(caretLine);
  };
  const resized = code.onDidLayoutChange(refit);
  // Old lines wrap again a moment after the rest does. The editor puts its scroll position back right after telling, so this waits for that.
  const grown = code.onDidContentSizeChange(({ contentHeightChanged }) => ready && contentHeightChanged && !typing && queueMicrotask(() => gone || refit()));
  const scrolled = code.onDidScrollChange(({ scrollTopChanged }) => ready && !gone && scrollTopChanged && place());

  const picked = code.onDidChangeCursorSelection(({ selection }) => {
    if (selection.isEmpty()) return onSelect(null);
    const start = selection.startLineNumber;
    // Dragging to the start of a line doesn't mean that line.
    const end = selection.endColumn === 1 && selection.endLineNumber > start ? selection.endLineNumber - 1 : selection.endLineNumber;
    const text = code.getModel()!;
    onSelect({ from: start, to: end, code: text.getValueInRange(new monaco.Range(start, 1, end, text.getLineMaxColumn(end))) });
  });

  const dispose = () => {
    gone = true;
    leaving.delete(dispose);
    clearTimeout(patience);
    clearTimeout(giveUp);
    stopScroll();
    letGo();
    for (const one of [compared, resized, grown, scrolled, picked, editor, ...texts]) one.dispose();
    layer.remove();
  };

  return {
    play({ speed, arrives, onDone }) {
      looking = false;
      play = () => {
        play = undefined;
        const typed = changes();
        layer.dataset['typing'] = '';
        caretLine = caretChange = 0;
        typing = true;
        typist = typeOut(code, typed, {
          // The name of a file that just came up flies over the code first.
          ...(arrives ? { wait: ARRIVE_MS } : {}),
          speed,
          onType: (line, index) => {
            markGone(layer, typed, index);
            if (line !== caretLine) keepUp(line);
            [caretLine, caretChange] = [line, index];
            look();
          },
          onDone,
        });
      };
      begin();
    },
    showAll() {
      play = undefined;
      delete layer.dataset['typing'];
      if (!typist) return look();
      // When lines show up again, the editor keeps the first line in place and not the old ones above it.
      const top = code.getScrollTop();
      typist.stop();
      code.setScrollTop(top, monaco.editor.ScrollType.Immediate);
      typist = undefined;
      typing = false;
      fit();
    },
    showMore() {
      const parts = changes().flatMap((one, index) => partsOf(code, one, index));
      const next = sight.next(parts);
      if (next === undefined || isComparing()) return look();
      const [now, height] = [code.getScrollTop(), room()[1] - room()[0]];
      const wanted = now + next - room()[0] - Math.min(CONTEXT, height / 4);
      const top = Math.max(0, Math.min(wanted, code.getScrollHeight() - code.getLayoutInfo().height));
      // There is no way to get there, and nobody should be stuck.
      if (Math.abs(top - now) < 1) {
        if (putBack()) return look();
        sight.look(parts, next, next + height);
        return look();
      }
      looking = false;
      scrollTo(top, true);
      // The first part of the change can be out of sight now, and that is fine.
      looking = true;
    },
    updateOptions() {
      editor.updateOptions({ ...viewOptions(), ...WRAPPED });
      refit();
    },
    leave() {
      // Nobody saw it yet, so what is underneath can stay.
      if (!ready) return dispose();
      picked.dispose();
      scrolled.dispose();
      resized.dispose();
      grown.dispose();
      letGo();
      last = { path: change.path, top: code.getScrollTop() };
      leaving.add(dispose);
      this.showAll();
      // Nothing comes to cover it when the whole view goes away.
      setTimeout(() => layer.isConnected || dispose());
    },
  };
}

const allOf = (model: monaco.editor.ITextModel): Change => ({ from: 1, to: model.getLineCount(), removed: 0 });

function toChange(change: monaco.editor.ILineChange): Change {
  const { originalStartLineNumber, originalEndLineNumber, modifiedStartLineNumber, modifiedEndLineNumber, charChanges } = change;
  // An end of 0 means that side has no lines, and the start is then the line before.
  const removed = originalEndLineNumber === 0 ? 0 : originalEndLineNumber - originalStartLineNumber + 1;
  if (modifiedEndLineNumber === 0) return { from: modifiedStartLineNumber + 1, to: modifiedStartLineNumber, removed };
  const parts = charChanges
    ?.filter((part) => part.modifiedEndLineNumber > 0)
    .map((part) => new monaco.Range(part.modifiedStartLineNumber, part.modifiedStartColumn, part.modifiedEndLineNumber, part.modifiedEndColumn));
  return { from: modifiedStartLineNumber, to: modifiedEndLineNumber, removed, ...(removed > 0 && parts ? { parts } : {}) };
}

/** Where a change starts. The line itself may still be hidden, so this goes by the one before. */
const topOf = (code: monaco.editor.ICodeEditor, line: number) =>
  line > 1 ? code.getBottomForLineNumber(line - 1) : code.getTopForLineNumber(1, true);

/** Where a line ends, with the old lines that are drawn below it. The editor can tell, but its types leave that out. */
const bottomOf = (code: monaco.editor.ICodeEditor & { getBottomForLineNumber(line: number, withOldLines?: boolean): number }, line: number) =>
  code.getBottomForLineNumber(line, true);

interface ChangePart extends Part {
  /** Which change it belongs to. */
  change: number;
  /** Its last line, or 0 for old lines. */
  last: number;
}

/** The old lines of a change, and each of its new ones. */
function partsOf(code: monaco.editor.ICodeEditor, { from, to, removed }: Change, change: number): ChangePart[] {
  const parts: ChangePart[] = [];
  // Old lines are drawn right above the line that comes next.
  const next = from <= code.getModel()!.getLineCount() ? code.getTopForLineNumber(from) : code.getContentHeight();
  if (removed > 0) parts.push({ key: `old ${change}`, change, top: topOf(code, from), bottom: next, last: 0 });
  const size = Math.ceil((to - from + 1) / MOST_PARTS);
  for (let line = from; line <= to; line += size) {
    const last = Math.min(to, line + size - 1);
    parts.push({ key: `${line}`, change, top: code.getTopForLineNumber(line), bottom: code.getBottomForLineNumber(last), last });
  }
  return parts;
}

function spotOf(editor: monaco.editor.IStandaloneDiffEditor, changes: Change[], cloudHeight: number): Spot {
  const code = editor.getModifiedEditor();
  const old = editor.getOriginalEditor();
  const text = code.getModel()!;
  const { contentLeft, contentWidth } = code.getLayoutInfo();
  const letter = code.getOption(monaco.editor.EditorOption.fontInfo).typicalHalfwidthCharacterWidth;
  /** Every letter takes one column or two, so there is no need to measure lines that aren't on screen. */
  const endOf = (side: monaco.editor.ICodeEditor, from: number, to: number) => {
    const model = side.getModel()!;
    let longest = 0;
    for (let line = Math.max(1, from); line <= Math.min(to, model.getLineCount()); line++) {
      longest = Math.max(longest, side.getVisibleColumnFromPosition({ lineNumber: line, column: model.getLineMaxColumn(line) }));
    }
    return contentLeft + Math.min(contentWidth, longest * letter);
  };
  const [first, last] = [changes[0]!, changes.at(-1)!];
  const top = topOf(code, first.from);
  // When code only goes away, its old lines are drawn right above the line that comes next.
  const bottom =
    last.to >= last.from
      ? code.getBottomForLineNumber(last.to)
      : last.from <= text.getLineCount()
        ? code.getTopForLineNumber(last.from)
        : code.getContentHeight();
  const removed = (editor.getLineChanges() ?? [])
    .filter((change) => change.originalEndLineNumber > 0)
    .map((change) => endOf(old, change.originalStartLineNumber, change.originalEndLineNumber));
  const right = Math.max(...changes.map(({ from, to }) => endOf(code, from, to)), ...removed);
  const lineHeight = code.getOption(monaco.editor.EditorOption.lineHeight);
  const after = Math.max(last.to + 1, last.from);
  return {
    height: bottom - top,
    left: contentLeft,
    right,
    around: Math.max(right, endOf(code, first.from - Math.ceil(REACH / lineHeight), first.from + Math.ceil(cloudHeight / lineHeight))),
    under: endOf(code, after, after + 1),
  };
}

/** Old code looks like any other code until the typing gets to it. The editor draws one block for each change that removes some. */
function markGone(layer: HTMLElement, changes: Change[], current: number): void {
  const removing = changes.flatMap(({ removed }, index) => (removed > 0 ? [index] : []));
  for (const blocks of ['.view-zones > .line-delete', '.margin-view-zones > .inline-deleted-margin-view-zone']) {
    layer.querySelectorAll(blocks).forEach((block, index) => block.classList.toggle('gone', removing[index]! <= current));
  }
}
