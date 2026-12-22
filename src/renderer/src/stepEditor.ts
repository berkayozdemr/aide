import type { StepText } from '@shared/follow';
import { createText, readerOptions, scrollTopOf, viewOptions } from './documents';
import { ensureLanguage } from './highlight';
import { languageOf } from './languages';
import { monaco } from './monaco';
import { ease } from './motion';
import { typeOut, type Change, type Typist } from './typist';

/** Shows a step's change in an editor of its own: new lines are marked, and removed lines sit in between. */

export interface StepEditor {
  /** Types the change out. `onDone` is called when all of it is on screen. */
  play(speed: () => number, onDone: () => void): void;
  /** Puts the rest of the change on screen at once. */
  showAll(): void;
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
}

/** Next approves the change, so no part of it may sit out of sight past the right edge. */
const WRAPPED = { wordWrap: 'on' } as const;
/** Comparing takes a few milliseconds. If it ever takes longer, the code shows up without its marks at first. */
const LONGEST_COMPARE_MS = 1_500;
/** The same goes for the colors, the first time a language is needed. */
const LONGEST_COLORS_MS = 500;
const FADE_MS = 180;
/** Coloring more lines than this at once could be felt. */
const MOST_LINES_COLORED = 3_000;

/** Where the last step was, so the next change in the same file continues from there. */
let last: { path: string; top: number } | undefined;
/** Steps that stay underneath until the next one has faded in. */
const leaving = new Set<() => void>();

export function openStepEditor(container: HTMLElement, change: StepText, { created, onShown, onSelect }: Options): StepEditor {
  const layer = document.createElement('div');
  layer.className = 'editor step-code';
  container.append(layer);

  const editor = monaco.editor.createDiffEditor(layer, {
    ...readerOptions,
    ...viewOptions(),
    ...WRAPPED,
    renderSideBySide: false,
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
  let play: (() => void) | undefined;
  let ready = false;
  let gone = false;
  let stopScroll = () => {};

  // Keeps the change in sight, also in a window that gets smaller, until someone starts to look around.
  const looking = new AbortController();
  for (const event of ['wheel', 'pointerdown', 'keydown']) {
    layer.addEventListener(event, () => (looking.abort(), stopScroll()), { signal: looking.signal, capture: true, passive: true });
  }
  const scrollTo = (top: number, smooth: boolean) => {
    stopScroll();
    if (looking.signal.aborted) return;
    const start = code.getScrollTop();
    if (!smooth) return code.setScrollTop(top, monaco.editor.ScrollType.Immediate);
    stopScroll = ease(420, (progress) => code.setScrollTop(start + (top - start) * progress, monaco.editor.ScrollType.Immediate));
  };
  const reveal = (smooth: boolean) => {
    const first = editor.getLineChanges()?.[0];
    if (!first) return;
    const middle = code.getTopForLineNumber(Math.max(1, first.modifiedStartLineNumber)) - code.getLayoutInfo().height / 2;
    scrollTo(Math.max(0, middle), smooth);
  };
  /** While code is typed, keeps the caret off the bottom of the window. */
  const keepUp = (line: number) => {
    const { height } = code.getLayoutInfo();
    const top = code.getTopForLineNumber(line);
    const start = code.getScrollTop();
    if (top > start + height * 0.75) scrollTo(top - height * 0.6, true);
    else if (top < start) scrollTo(Math.max(0, top - height / 2), true);
  };

  /** Typing needs to know what changed. */
  const begin = () => {
    if (ready && editor.getLineChanges()) play?.();
  };
  const appear = () => {
    if (ready) return;
    ready = true;
    clearTimeout(patience);
    if (from !== undefined) code.setScrollTop(from, monaco.editor.ScrollType.Immediate);
    begin();
    reveal(from !== undefined);
    onShown();
    layer.dataset['ready'] = '';
    const covered = [...leaving];
    setTimeout(() => covered.forEach((remove) => remove()), FADE_MS);
  };
  let patience: ReturnType<typeof setTimeout> | undefined;
  // With the colors at hand, old code has them from the start instead of a moment later.
  const colors = ensureLanguage(languageOf(change.path));
  void Promise.race([colors, new Promise((done) => setTimeout(done, LONGEST_COLORS_MS))]).then(() => {
    if (gone) return;
    const [original, modified] = [createText(created ? change.after : change.before, change.path), createText(change.after, change.path)];
    texts.push(original, modified);
    if (original.getLineCount() <= MOST_LINES_COLORED) void monaco.editor.colorizeModelLine(original, original.getLineCount());
    editor.setModel({ original, modified });
    patience = setTimeout(appear, LONGEST_COMPARE_MS);
  });
  const compared = editor.onDidUpdateDiff(() => {
    if (!ready) return appear();
    begin();
    if (!typist) reveal(false);
  });
  const resized = code.onDidLayoutChange(() => ready && !typist && reveal(false));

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
    looking.abort();
    stopScroll();
    for (const one of [compared, resized, picked, editor, ...texts]) one.dispose();
    layer.remove();
  };

  return {
    play(speed, onDone) {
      play = () => {
        play = undefined;
        const changes = created ? [allOf(code.getModel()!)] : editor.getLineChanges()!.map(toChange);
        layer.dataset['typing'] = '';
        let caretLine = 0;
        typist = typeOut(code, changes, {
          speed,
          onType: (line, index) => {
            markGone(layer, changes, index);
            if (line !== caretLine) keepUp(line);
            caretLine = line;
          },
          onDone,
        });
      };
      begin();
    },
    showAll() {
      play = undefined;
      typist?.stop();
      typist = undefined;
      delete layer.dataset['typing'];
    },
    updateOptions: () => editor.updateOptions({ ...viewOptions(), ...WRAPPED }),
    leave() {
      // Nobody saw it yet, so what is underneath can stay.
      if (!ready) return dispose();
      picked.dispose();
      last = { path: change.path, top: code.getScrollTop() };
      this.showAll();
      leaving.add(dispose);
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

/** Old code looks like any other code until the typing gets to it. The editor draws one block for each change that removes some. */
function markGone(layer: HTMLElement, changes: Change[], current: number): void {
  const removing = changes.flatMap(({ removed }, index) => (removed > 0 ? [index] : []));
  for (const blocks of ['.view-zones > .line-delete', '.margin-view-zones > .inline-deleted-margin-view-zone']) {
    layer.querySelectorAll(blocks).forEach((block, index) => block.classList.toggle('gone', removing[index]! <= current));
  }
}
