import { words } from '@shared/words';
import { ensureLanguage, isLoaded } from './highlight';
import { languageOf } from './languages';
import { monaco } from './monaco';
import { calm } from './motion';
import { changedSpan, newLetters } from './text';
import { typeOut, type Typist } from './typist';

/** Owns the one editor on screen and the text of every open tab. */

export interface Target {
  line: number;
  column?: number;
  endColumn?: number;
}

const FONT = '"JetBrains Mono Variable"';

const models = new Map<string, monaco.editor.ITextModel>();
const views = new Map<string, monaco.editor.ICodeEditorViewState>();
let editor: monaco.editor.IStandaloneCodeEditor | undefined;
let shown: string | null = null;
/** Highlights the search match someone just jumped to. */
let mark: monaco.editor.IEditorDecorationsCollection | undefined;
/** Types what just changed in the open file. */
let typist: Typist | undefined;
let options = { fontSize: 13, wrap: false };

/** How any code on screen looks and behaves, whether it is a file or a step. */
export const readerOptions = {
  fontFamily: `${FONT}, ui-monospace, "SF Mono", Menlo, "Lucida Console", monospace`,
  fontLigatures: false,
  readOnly: true,
  automaticLayout: true,
  minimap: { enabled: false },
  contextmenu: false,
  padding: { top: 10, bottom: 10 },
  glyphMargin: false,
  lineNumbersMinChars: 4,
  lineDecorationsWidth: 18,
  renderWhitespace: 'none',
  cursorBlinking: 'solid',
  guides: { indentation: true, bracketPairs: false },
  // Accented letters and other scripts are normal in comments. Only warn about characters nobody can see.
  unicodeHighlight: { ambiguousCharacters: false },
  wrappingIndent: 'indent',
  overviewRulerBorder: false,
  hideCursorInOverviewRuler: true,
  fixedOverflowWidgets: true,
  // Otherwise it takes a theme of its own as soon as Windows changes to one with more contrast, and doesn't find the way back.
  autoDetectHighContrast: false,
  scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
} satisfies monaco.editor.IStandaloneEditorConstructionOptions;

export const viewOptions = (): monaco.editor.IEditorOptions => ({
  fontSize: options.fontSize,
  lineHeight: Math.round(options.fontSize * 1.62),
  wordWrap: options.wrap ? 'on' : 'off',
  readOnlyMessage: { value: words().file.readOnly },
});

export function attachEditor(container: HTMLElement): () => void {
  const created = monaco.editor.create(container, {
    ...readerOptions,
    ...viewOptions(),
    model: null,
    showFoldingControls: 'mouseover',
    renderLineHighlight: 'line',
    smoothScrolling: !calm(),
    find: { addExtraSpaceOnTop: false },
  });
  editor = created;
  mark = created.createDecorationsCollection();
  void document.fonts.load(`13px ${FONT}`).then(() => monaco.editor.remeasureFonts());
  return () => {
    stopTyping();
    const view = created.saveViewState();
    if (shown && view) views.set(shown, view);
    editor = undefined;
    shown = null;
    created.dispose();
  };
}

export function setViewOptions(next: typeof options): void {
  options = next;
  editor?.updateOptions(viewOptions());
}

/** Lines end the same way everywhere here, whatever a file does. Otherwise all of it looks new when only that changes. */
const evenLines = (text: string) => text.replace(/\r\n?/g, '\n');

export function createText(text: string, path: string, uri?: monaco.Uri): monaco.editor.ITextModel {
  const language = languageOf(path);
  const model = monaco.editor.createModel(evenLines(text), isLoaded(language) ? language : 'plaintext', uri);
  // Without a line end to go by, it takes the one of the system.
  model.setEOL(monaco.editor.EndOfLineSequence.LF);
  model.updateOptions({ bracketColorizationOptions: { enabled: false, independentColorPoolPerBracketType: false } });
  // Text appears at once; colors follow when the grammar is ready.
  if (!isLoaded(language)) {
    void ensureLanguage(language).then(() => {
      if (!model.isDisposed()) monaco.editor.setModelLanguage(model, language);
    });
  }
  return model;
}

/**
 * Loads text into a tab, or updates it in place so the scroll position and folds survive. Types the change when someone is
 * watching. Returns the line count.
 */
export function putDocument(path: string, raw: string, watched = false): number {
  const text = evenLines(raw);
  const model = models.get(path);
  if (!model) {
    const created = createText(text, path, monaco.Uri.from({ scheme: 'project', path: `/${path}` }));
    models.set(path, created);
    return countLines(created);
  }
  const span = changedSpan(model.getValue(), text);
  if (span) {
    if (shown === path) stopTyping();
    const old = model.getValue().slice(span.start, span.oldEnd);
    const from = model.getPositionAt(span.start);
    model.applyEdits([
      { range: monaco.Range.fromPositions(from, model.getPositionAt(span.oldEnd)), text: text.slice(span.start, span.newEnd) },
    ]);
    if (span.newEnd > span.start) {
      const to = model.getPositionAt(span.newEnd - 1).lineNumber;
      if (watched && shown === path && editor && !calm()) typeLines(editor, model, from.lineNumber, to, old);
      else flash(model, from.lineNumber, to);
    }
  }
  return countLines(model);
}

/** A line break at the end of a file finishes the last line; it doesn't start another one. */
function countLines(model: monaco.editor.ITextModel): number {
  const lines = model.getLineCount();
  return lines > 1 && model.getLineLength(lines) === 0 ? lines - 1 : lines;
}

/** The first line of a block stays pinned while you scroll through it. That only helps when it isn't a lone "{". */
function pinsUsefulLines(model: monaco.editor.ITextModel): boolean {
  for (let line = 1; line <= Math.min(model.getLineCount(), 2000); line++) {
    if (model.getLineLength(line) < 80 && model.getLineContent(line).trim() === '{') return false;
  }
  return true;
}

/** Longer changes come from things like switching branches. */
const MOST_LINES_TYPED = 200;

/** Types lines that just changed on disk, when they are in sight. It never scrolls away from what someone is reading. */
function typeLines(editor: monaco.editor.ICodeEditor, model: monaco.editor.ITextModel, from: number, to: number, old: string): void {
  const inSight = editor.getVisibleRanges().some((range) => range.startLineNumber <= from && from <= range.endLineNumber);
  if (!inSight || to - from >= MOST_LINES_TYPED) return flash(model, from, to);
  const marks = editor.createDecorationsCollection([
    { range: new monaco.Range(from, 1, to, 1), options: { isWholeLine: true, className: 'being-typed' } },
  ]);
  const end = () => {
    marks.clear();
    flash(model, from, to);
  };
  // A line that was there before stays, and only its new letters are typed.
  const { start, end: until } = newLetters(old.replace(/\n$/, ''), model.getLineContent(from));
  const parts = from === to && old ? [new monaco.Range(from, start + 1, from, until + 1)] : undefined;
  const running = typeOut(editor, [{ from, to, removed: 0, ...(parts ? { parts } : {}) }], {
    onDone: () => {
      typist = undefined;
      end();
    },
  });
  typist = {
    stop() {
      running.stop();
      end();
    },
  };
}

function stopTyping(): void {
  typist?.stop();
  typist = undefined;
}

/** Marks lines that just changed on disk, then lets the mark fade. */
function flash(model: monaco.editor.ITextModel, startLine: number, endLine: number): void {
  const marks = model.deltaDecorations(
    [],
    [
      {
        range: new monaco.Range(startLine, 1, endLine, 1),
        options: { isWholeLine: true, className: 'just-changed' },
      },
    ],
  );
  setTimeout(() => {
    if (!model.isDisposed()) model.deltaDecorations(marks, []);
  }, 6000);
}

export function dropDocument(path: string): void {
  if (shown === path) {
    stopTyping();
    shown = null;
    editor?.setModel(null);
  }
  models.get(path)?.dispose();
  models.delete(path);
  views.delete(path);
}

export function dropAllDocuments(): void {
  for (const path of [...models.keys()]) dropDocument(path);
}

export function showDocument(path: string | null, target?: Target): void {
  if (!editor) return;
  const jump = path === shown;
  if (!jump || target) stopTyping();
  if (path !== shown) {
    const view = shown ? editor.saveViewState() : null;
    if (shown && view) views.set(shown, view);
    const model = path ? (models.get(path) ?? null) : null;
    editor.setModel(model);
    if (model) editor.updateOptions({ stickyScroll: { enabled: pinsUsefulLines(model), maxLineCount: 3 } });
    shown = path;
    const saved = path ? views.get(path) : undefined;
    if (saved) editor.restoreViewState(saved);
  }
  mark?.clear();
  if (target) {
    const column = target.column ?? 1;
    editor.setPosition({ lineNumber: target.line, column });
    if (target.endColumn) {
      const range = new monaco.Range(target.line, column, target.line, target.endColumn);
      mark?.set([{ range, options: { inlineClassName: 'target-mark' } }]);
    }
    editor.revealLineInCenter(target.line, jump ? monaco.editor.ScrollType.Smooth : monaco.editor.ScrollType.Immediate);
  }
}

export const focusEditor = () => editor?.focus();

/** How far the open file is scrolled, when it is this one. */
export const scrollTopOf = (path: string) => (shown === path ? editor?.getScrollTop() : undefined);

export function findInDocument(): void {
  if (!shown) return;
  stopTyping();
  editor?.focus();
  void editor?.getAction('actions.find')?.run();
}
