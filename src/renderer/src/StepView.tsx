import { useEffect, useLayoutEffect, useRef } from 'react';
import type { StepStatus, StepText } from '@shared/follow';
import { Path } from './CodePane';
import { createText, readerOptions, viewOptions } from './documents';
import { allSteps } from './follow';
import { monaco } from './monaco';
import { useStore } from './store';

const FACTS: Record<StepStatus, string> = {
  waiting: 'Not in the file yet',
  running: 'Being written',
  done: 'Written',
  failed: 'Not written, Claude Code hit an error',
  'sent-back': 'Not written, sent back for smaller steps',
  stopped: 'Stopped before it was written',
};

/** The file as it will be after a step, with new lines marked and removed lines in between. */
export function StepView({ change }: { change: StepText }) {
  const step = useStore((state) => allSteps(state.follow).find((one) => one.id === state.step?.id));
  const container = useRef<HTMLDivElement>(null);
  const fontSize = useStore((state) => state.fontSize);
  const wrap = useStore((state) => state.wrap);
  const editor = useRef<monaco.editor.IStandaloneDiffEditor>(undefined);
  // Everything in a new file is new. Marking all of it would say nothing.
  const before = step?.created ? change.after : change.before;

  useLayoutEffect(() => {
    const created = monaco.editor.createDiffEditor(container.current!, {
      ...readerOptions,
      ...viewOptions(),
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
    editor.current = created;
    const original = createText(before, change.path);
    const modified = createText(change.after, change.path);
    created.setModel({ original, modified });

    let revealed = false;
    const compared = created.onDidUpdateDiff(() => {
      const first = created.getLineChanges()?.[0];
      if (revealed || !first) return;
      revealed = true;
      created.getModifiedEditor().revealLineInCenter(Math.max(1, first.modifiedStartLineNumber), monaco.editor.ScrollType.Immediate);
    });
    const code = created.getModifiedEditor();
    const picked = code.onDidChangeCursorSelection(({ selection }) => {
      if (selection.isEmpty()) return useStore.setState({ selected: null });
      const from = selection.startLineNumber;
      // Dragging to the start of a line doesn't mean that line.
      const to = selection.endColumn === 1 && selection.endLineNumber > from ? selection.endLineNumber - 1 : selection.endLineNumber;
      const range = new monaco.Range(from, 1, to, modified.getLineMaxColumn(to));
      useStore.setState({ selected: { from, to, code: modified.getValueInRange(range) } });
    });
    return () => {
      editor.current = undefined;
      compared.dispose();
      picked.dispose();
      created.dispose();
      original.dispose();
      modified.dispose();
    };
  }, [change, before]);

  useEffect(() => {
    editor.current?.updateOptions(viewOptions());
  }, [fontSize, wrap]);

  const fact = step ? (step.created && step.status === 'waiting' ? 'New file, not created yet' : FACTS[step.status]) : '';
  return (
    <>
      <div className="path-bar">
        <Path path={change.path} />
        <span className="facts" data-waiting={step?.status === 'waiting' || undefined}>
          {change.partial ? `Only the changed part   ${fact}` : fact}
        </span>
      </div>
      <div className="stage">
        <div ref={container} className="editor step-code" />
      </div>
    </>
  );
}
