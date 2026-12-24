import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Step } from '@shared/follow';
import { words } from '@shared/words';
import { startDrag } from './cloud';
import { goOn, openCloud, sayAgain, sayNext, sightOf, WARNING } from './follow';
import { Icon } from './icons';
import { keys } from './keys';
import { ARRIVE_MS, calm } from './motion';
import { Prose } from './Prose';
import { lineMs } from './reading';
import { useStore, type State } from './store';
import { lastWords, linesOf, needsCode, type Line } from './speech';
import { useCloudSight } from './useCloudSight';
import { useTimeLeft } from './useTimeLeft';

/** The name of a new file has the screen to itself first, and then Hex begins. */
export const talkStart = ({ step, talks }: State) => (step?.arrives && step.typing && !talks[step.id] && !calm() ? ARRIVE_MS * 0.75 : 0);

/** Hex explains a step himself, a sentence or two at a time. His last words stay, and then there is `foot` below them. */
export function Talk({ step, count, foot }: { step: Step; count: number; foot?: ReactNode }) {
  const said = useStore((state) => state.talks[step.id]?.at ?? 0);
  const selected = useStore((state) => state.selected);
  const lines = linesOf(step);
  const at = Math.min(said, lines.length - 1);
  const line = lines[at];
  const last = lastWords(step);
  const now = useRef<HTMLDivElement>(null);
  // In a low window someone may have scrolled down in the line before.
  useLayoutEffect(() => {
    if (now.current) now.current.scrollTop = 0;
  }, [at]);
  const text = foot && at === lines.length - 1 ? last : (line?.text ?? '');
  useCloudSight(step, now, step.command && text.includes(step.command) ? `${at} ${!!foot}` : null);
  const warned = at >= lines.findLastIndex(({ about }) => about === 'check');
  useEffect(() => {
    // What doesn't fit in the bubble is still to be read in the cloud.
    const isCut = lines.some(({ about }, index) => {
      const one = now.current?.parentElement?.children[index];
      return about === 'check' && !!one && one.scrollHeight > one.clientHeight + 1;
    });
    if (step.check && warned && !isCut) sightOf(step.id).end(WARNING);
  }, [step.id, step.check, warned]);
  if (!line) return null;
  const says = words().talk;
  return (
    <div className="talk">
      <div className="talk-lines" onPointerDown={startDrag}>
        {/* The bubble has room for its longest line, so the buttons stay where they are. */}
        {lines.map((one, index) => (
          <div key={index} className="line" aria-hidden="true">
            <Topic line={one} count={count} warns={!!step.check} />
            <Prose text={index === lines.length - 1 ? last : one.text} />
          </div>
        ))}
        <div ref={now} className="line now" aria-live={foot ? 'off' : 'polite'}>
          <Topic line={line} count={count} warns={!!step.check} />
          {foot ? <Prose text={text} /> : <Said key={at} text={line.text} />}
        </div>
      </div>
      {foot ?? (
        <footer className="talk-foot">
          <Timer key={at} step={step} lines={lines} at={at} />
          {/* The numbers of the lines need the room. */}
          {!selected && (
            <small>
              {says.of(at + 1, lines.length)}
            </small>
          )}
          <button className="icon-button round" aria-label={says.back} title={says.backHint} disabled={at === 0} onClick={sayAgain}>
            <Icon name="before" />
          </button>
          <ReadAll>{says.skip}</ReadAll>
          <button className="primary next" onClick={goOn} onKeyDown={(event) => event.repeat && event.preventDefault()}>
            {says.goOn} <kbd>{keys('↵')}</kbd>
          </button>
        </footer>
      )}
    </div>
  );
}

/** Opens the cloud with all of it. With lines selected, that is to ask about them. */
export function ReadAll({ children }: { children: ReactNode }) {
  const selected = useStore((state) => state.selected);
  return (
    <button className="quiet" title={words().talk.openHint} onClick={() => openCloud(!!selected)}>
      {selected ? words().question.aboutLines(selected.from, selected.to) : children}
    </button>
  );
}

function Topic({ line, count, warns }: { line: Line; count: number; /** The step has a warning, and someone should know that from the start. */ warns: boolean }) {
  const says = words().cloud;
  return (
    <h4>
      {line.about === 'what' && words().step.number(count)}
      {line.about === 'why' && says.why}
      {line.about === 'check' && <mark>{says.checkThis}</mark>}
      {line.about === 'lesson' && (
        <>
          <Icon name="book" /> <span>{line.title || says.newHere}</span>
        </>
      )}
      {warns && line.about !== 'check' && <mark className="check-tag">{says.check}</mark>}
    </h4>
  );
}

function Said({ text }: { text: string }) {
  const [start] = useState(() => talkStart(useStore.getState()));
  return <Prose text={text} saidFrom={start} />;
}

/** A circle that runs out until he goes on. There is none while he waits for someone to press, or for the code. */
function Timer({ step, lines, at }: { step: Step; lines: Line[]; at: number }) {
  const [start] = useState(() => talkStart(useStore.getState()));
  const isDeveloper = useStore(({ projectSettings: { guide } }) => !!guide && guide.preset !== 'beginner');
  // What is new, or needs a second look, takes everyone some time.
  const total = start + lineMs(lines[at]!.text, isDeveloper && !needsCode(lines[at]));
  const stays = useStore((state) => state.stay === step.id);
  const covered = useStore((state) => state.picker !== null);
  const typing = useStore((state) => state.step?.typing);
  // He doesn't talk about code that isn't there yet.
  const early = !!typing && needsCode(lines[at + 1]);
  const left = useTimeLeft(total, () => early || sayNext(true), !stays && !covered);
  if (stays || (early && left === 0)) return null;
  return (
    <svg className="talk-timer" viewBox="0 0 20 20" aria-hidden="true" style={{ '--left': Math.min(1, Math.max(0, left - 1) / Math.ceil(total / 1000)) } as CSSProperties}>
      <circle cx="10" cy="10" r="8" />
      <circle cx="10" cy="10" r="8" pathLength="1" />
    </svg>
  );
}
