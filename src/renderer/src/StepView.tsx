import { useEffect, useLayoutEffect, useRef } from 'react';
import type { StepStatus, StepText } from '@shared/follow';
import { FileTitle } from './FileTitle';
import { allSteps, codeShown, finishTyping, pace, setUnseen, sightOf, stay, typeAgain, watch } from './follow';
import { Icon } from './icons';
import { openStepEditor, type StepEditor } from './stepEditor';
import { useStore } from './store';

const FACTS: Record<StepStatus, string> = {
  waiting: 'Not in the file yet',
  running: 'Being written',
  done: 'Written',
  failed: 'Not written, Claude Code hit an error',
  'sent-back': 'Not written, sent back for smaller steps',
  stopped: 'Stopped before it was written',
};

const useShownStep = () => useStore((state) => allSteps(state.follow).find((one) => one.id === state.step?.id));

/** The file as it will be after a step. The change is typed in first, and then stays marked. */
export function StepView({ id, change }: { id: string; change: StepText }) {
  const step = useShownStep();
  const typing = useStore((state) => state.step?.typing ?? false);
  const fontSize = useStore((state) => state.fontSize);
  const container = useRef<HTMLDivElement>(null);
  const editor = useRef<StepEditor>(undefined);
  const created = step?.created ?? false;
  const arrives = useStore((state) => state.step?.arrives ?? false);

  useLayoutEffect(() => {
    const opened = openStepEditor(container.current!, change, {
      created,
      onShown: codeShown,
      onSelect: (selected) => {
        useStore.setState({ selected });
        if (selected) stay();
      },
      sight: sightOf(id),
      onLook: (unseen) => setUnseen(id, 'code', unseen),
    });
    editor.current = opened;
    const unwatch = watch('code', opened.showMore);
    return () => {
      unwatch();
      opened.leave();
    };
  }, [id, change, created]);
  useEffect(() => {
    if (typing) editor.current?.play({ speed: pace, arrives, onDone: finishTyping });
    else editor.current?.showAll();
  }, [typing, arrives, change, created]);
  useEffect(() => editor.current?.updateOptions(), [fontSize]);

  return <div ref={container} className="step-layers" />;
}

/** The line above a step's code. */
export function StepBar({ change }: { change: StepText }) {
  const step = useShownStep();
  const typing = useStore((state) => state.step?.typing ?? false);
  const arrives = useStore((state) => state.step?.arrives ?? false);
  const fact = step ? (step.created && step.status === 'waiting' ? 'Not created yet' : FACTS[step.status]) : '';
  const label = typing ? 'Show it all' : 'Type it again';
  return (
    <div className="path-bar">
      <FileTitle key={change.path} path={change.path} created={step?.created} arrives={arrives && typing} />
      <span className="facts">
        {[change.hides && 'Something goes away that can’t be shown', change.partial && 'Only the changed part', fact].filter(Boolean).join('   ')}
      </span>
      <button className="icon-button" aria-label={label} title={label} onClick={typing ? finishTyping : typeAgain}>
        <Icon name={typing ? 'skip' : 'again'} />
      </button>
    </div>
  );
}
