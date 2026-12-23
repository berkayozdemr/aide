import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { Step } from '@shared/follow';
import { startDrag } from './cloud';
import { goOn, lineNow, sayAgain, sayNext, skipTalk } from './follow';
import { Icon } from './icons';
import { keys } from './keys';
import { ARRIVE_MS, calm } from './motion';
import { Prose } from './Prose';
import { lineMs } from './reading';
import { useStore, type State } from './store';
import { linesOf, needsCode, type Line } from './speech';
import { lineNumbers } from './text';
import { useTimeLeft } from './useTimeLeft';

/** The name of a new file has the screen to itself first, and then Hex begins. */
export const talkStart = ({ step, talks }: State) => (step?.arrives && step.typing && !talks[step.id] && !calm() ? ARRIVE_MS * 0.75 : 0);

/** Hex explains a step himself, a sentence or two at a time. After that the cloud opens with all of it. */
export function Talk({ step, count }: { step: Step; count: number }) {
  const at = useStore((state) => lineNow(state)?.at ?? 0);
  const selected = useStore((state) => state.selected);
  const lines = linesOf(step);
  const line = lines[at];
  const now = useRef<HTMLDivElement>(null);
  // In a low window someone may have scrolled down in the line before.
  useLayoutEffect(() => {
    if (now.current) now.current.scrollTop = 0;
  }, [at]);
  if (!line) return null;
  return (
    <div className="talk">
      <div className="talk-lines" onPointerDown={startDrag}>
        {/* The bubble has room for its longest line, so the buttons stay where they are. */}
        {lines.map((one, index) => (
          <div key={index} className="line" aria-hidden="true">
            <Topic line={one} count={count} />
            <Prose text={one.text} />
          </div>
        ))}
        <div ref={now} className="line now" aria-live="polite">
          <Topic line={line} count={count} />
          <Said key={at} text={line.text} />
        </div>
      </div>
      <footer className="talk-foot">
        <button className="icon-button round" aria-label="Back" title="Say the line before again" disabled={at === 0} onClick={sayAgain}>
          <Icon name="before" />
        </button>
        <Progress key={at} step={step} lines={lines} at={at} />
        <button className="quiet" title="Read all of it at once" onClick={() => skipTalk(!!selected)}>
          {selected ? `Ask about ${lineNumbers(selected)}` : 'Skip'}
        </button>
        <button className="primary next" onClick={goOn} onKeyDown={(event) => event.repeat && event.preventDefault()}>
          Go on <kbd>{keys('↵')}</kbd>
        </button>
      </footer>
    </div>
  );
}

function Topic({ line, count }: { line: Line; count: number }) {
  return (
    <h4>
      {line.about === 'what' && `Step ${count}`}
      {line.about === 'why' && 'Why'}
      {line.about === 'check' && <mark>Check this</mark>}
      {line.about === 'lesson' && (
        <>
          <Icon name="book" /> <span>{line.title || 'New here'}</span>
        </>
      )}
    </h4>
  );
}

function Said({ text }: { text: string }) {
  const [start] = useState(() => talkStart(useStore.getState()));
  return <Prose text={text} saidFrom={start} />;
}

/** One mark for each line. The one he is at fills up until he goes on. */
function Progress({ step, lines, at }: { step: Step; lines: Line[]; at: number }) {
  const [start] = useState(() => talkStart(useStore.getState()));
  const total = start + lineMs(lines[at]!.text);
  const stays = useStore((state) => state.stay === step.id);
  const covered = useStore((state) => state.picker !== null);
  const typing = useStore((state) => state.step?.typing);
  // He doesn't talk about code that isn't there yet.
  const left = useTimeLeft(total, () => (typing && needsCode(lines[at + 1])) || sayNext(true), !stays && !covered);
  return (
    <span className="talk-marks" aria-hidden="true">
      {lines.map((_, index) => (
        <span key={index} data-said={index < at || undefined}>
          {index === at && <span style={{ '--gone': stays ? 1 : 1 - Math.max(0, left - 1) / Math.ceil(total / 1000) } as CSSProperties} />}
        </span>
      ))}
    </span>
  );
}
