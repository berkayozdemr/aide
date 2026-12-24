import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { FollowState, Step, Turn } from '@shared/follow';
import { labelOf, tell, words } from '@shared/words';
import { toggleCountdown } from './actions';
import { Busy } from './Busy';
import { attachCloud, restCloud, startDrag } from './cloud';
import { Countdown } from './Countdown';
import { ask, cancelQuestion, closeStep, endingSeen, forwardRequest, forwardStep, goOn, hasBubble, lineNow, setConnected, stay, turnOf, unseenOf, waitingStep } from './follow';
import { Hex, type Pose } from './Hex';
import { Icon, KindIcon } from './icons';
import { keys } from './keys';
import { ARRIVE_MS, calm } from './motion';
import { describe, readLessons } from './note';
import { Prose } from './Prose';
import { useStore, type Asked, type State } from './store';
import { StatusMark } from './StatusMark';
import { ReadAll, Talk, talkStart } from './Talk';
import { sayingMs } from './speech';
import { useCloudSight } from './useCloudSight';

const isWorking = (state: State) => state.follow.turns.at(-1)?.state === 'working';
const endedTurn = (state: State) => state.follow.turns.find((turn) => turn.id === state.ended?.turn);

/** The cloud over the code. It says what the step on screen does and why, and holds Next. cloud.ts decides where it floats. */
export function StepCloud() {
  const connected = useStore((state) => state.connected);
  const invites = useStore((state) => !state.inviteClosed && !state.listOpen);
  const justConnected = useStore((state) => state.justConnected);
  const turn = useStore((state) => state.follow.turns.find((one) => one.steps.some((step) => step.id === state.step?.id)));
  const quiet = useStore((state) => state.follow.turns.length === 0);
  const working = useStore(isWorking);
  const waiting = useStore((state) => waitingStep(state.follow));
  const shown = useStore((state) => state.step?.id);
  const ended = useStore(endedTurn);
  const seen = useStore((state) => state.ended?.seen);
  const bubble = useStore(hasBubble);
  const typing = useStore((state) => state.step?.typing);
  const told = useStore((state) => !lineNow(state));

  const step = turn?.steps.find((one) => one.id === shown);
  const end = useStore((state) => step && endAfter(state.follow, turn!, step));
  if (step && bubble && end && !typing) return <Cloud about="claude"><Answer turn={end} step={step} /></Cloud>;
  // The next request is at work, and his last words weren't about that one.
  if (bubble && turn?.state !== 'working' && working && !typing) return <Cloud key="small" about="claude" small><Progress /></Cloud>;
  if (step && bubble) return <Cloud about="step" bubble><Talk key={step.id} step={step} count={countOf(step, turn!)} foot={told ? <ToldFoot waiting={waiting} step={step} /> : undefined} /></Cloud>;
  if (step) return <Cloud about="step"><StepNote key={step.id} step={step} turn={turn!} /><StepFoot waiting={waiting} step={step} /></Cloud>;
  if (waiting) return <Cloud about="waiting"><Elsewhere step={waiting} /><StepFoot waiting={waiting} /></Cloud>;
  if (ended?.closing && !seen) return <Cloud key="ending" about="claude"><Answer turn={ended} /></Cloud>;
  if (working) return <Cloud key="small" about="claude" small><Progress /></Cloud>;
  if (connected === false && invites) return <Cloud about="connect"><Connect onClose={() => useStore.setState({ inviteClosed: true })} /></Cloud>;
  if (connected && justConnected && quiet) return <Cloud about="claude"><Ready onClose={() => useStore.setState({ justConnected: false })} /></Cloud>;
  return null;
}

/** What a cloud can be about, and its name for a screen reader. */
const NAMES = {
  claude: () => 'Claude Code',
  step: () => words().step.one,
  waiting: () => words().step.waitingOne,
  connect: () => words().cloud.connect,
};

function Cloud({ about, small, bubble, children }: { about: keyof typeof NAMES; small?: boolean; /** Hex says it. */ bubble?: boolean; children: ReactNode }) {
  const box = useRef<HTMLElement>(null);
  const id = useStore((state) => state.step?.id);
  const hasCode = useStore((state) => !!state.step?.text);
  const arrives = useStore((state) => !!state.step?.arrives && state.step.typing);
  // He can only be in one place at a time, and the dialog has him too.
  const hex = useStore((state) => state.hex && state.picker !== 'guide');
  const pose = useStore(poseFor);
  // Each line is a new start for him, also when it is the same one again.
  const line = useStore((state) => (bubble ? (state.talks[state.step?.id ?? '']?.at ?? 0) : undefined));
  const opened = useStore((state) => state.talks[state.step?.id ?? '']?.over === 'open');

  useLayoutEffect(() => attachCloud(box.current!), []);
  useLayoutEffect(() => {
    if (!hasCode) restCloud();
  }, [id, hasCode, about]);
  // The name of a new file has the screen to itself for a moment.
  useLayoutEffect(() => {
    if (!arrives || calm()) return;
    const wait = box.current!.animate([{ opacity: 0 }, { opacity: 0, offset: 0.75 }, { opacity: 1 }], ARRIVE_MS);
    return () => wait.cancel();
  }, [id, arrives]);

  return (
    <section ref={box} className="cloud" aria-label={NAMES[about]()} data-small={small || undefined} data-talk={bubble ? '' : undefined} data-opened={opened || undefined}>
      <span className="puff" />
      <span className="puff" />
      {hex && <Hex key={line} pose={pose} talksFor={talkMs()} />}
      {children}
    </section>
  );
}

/** How long Hex talks from now on. */
function talkMs(): number {
  const line = lineNow(useStore.getState());
  return line ? sayingMs(line.text, talkStart(useStore.getState())) : 0;
}

/** What Hex does while this is on screen. */
function poseFor(state: State): Pose {
  const { follow, step: shown, asked, ended } = state;
  const turn = turnOf(follow, shown?.id);
  const step = turn?.steps.find((one) => one.id === shown?.id);
  const waiting = waitingStep(follow);
  if (step) {
    const about = lineNow(state)?.about;
    if (about === 'lesson') return 'teach';
    if (about) return about === 'check' ? 'check' : shown!.typing ? 'cast' : 'wait';
    if (shown!.typing) return turn!.forward && turn!.state === 'working' ? 'rush' : 'cast';
    if (asked.some((one) => one.stepId === step.id && !one.done)) return 'think';
    if (step === waiting) return step.check ? 'check' : 'wait';
  }
  if (waiting) return 'wave';
  const end = step ? endAfter(follow, turn!, step) : follow.turns.find((one) => one.id === ended?.turn && !ended.seen && one.closing);
  if (end) return end.state === 'done' ? 'cheer' : 'wait';
  if (follow.turns.at(-1)?.state === 'working') return currentTurn(follow)?.forward ? 'rush' : 'think';
  return step ? 'wait' : 'wave';
}

const Close = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <button className="icon-button cloud-close" aria-label={label} title={label} onClick={onClick}>
    <Icon name="close" />
  </button>
);

/* Before the first step */

export function Connect({ onClose }: { onClose?: () => void }) {
  const error = useStore((state) => state.connectError);
  return (
    <div className="cloud-page">
      {onClose && <Close label={words().guide.notNow} onClick={onClose} />}
      <p>{words().cloud.connectWhy}</p>
      <button className="primary" onClick={() => void setConnected(true)}>
        {words().cloud.connect}
      </button>
      <small>{words().cloud.connectHow}</small>
      {error && <p role="alert">{tell(error)}</p>}
    </div>
  );
}

export function Ready({ onClose }: { onClose?: () => void }) {
  const project = useStore((state) => state.project)!;
  const [before, after] = words().cloud.ready;
  return (
    <div className="cloud-page">
      {onClose && <Close label={words().cloud.close} onClick={onClose} />}
      <p>
        {before}
        <strong>{project.name}</strong>
        {after}
      </p>
      <small>{words().cloud.readyHint}</small>
    </div>
  );
}

/* A step */

function Working({ turn }: { turn: Turn | undefined }) {
  // It may be waiting itself, for an answer that someone has to give in Claude Code.
  const asking = turn?.steps.findLast((one) => one.asks && one.status === 'running');
  if (!asking && !turn?.forward) return <Busy />;
  return (
    <p className="working" data-busy="">
      {asking ? labelOf(asking) : words().cloud.forwarding}
    </p>
  );
}

/** Another conversation can start in the meantime. The one that doesn't wait still needs its Pause. */
function currentTurn({ turns }: FollowState): Turn | undefined {
  const current = turns.filter((turn) => turns.findLast((one) => one.session === turn.session) === turn);
  return current.findLast((one) => one.forward && one.state === 'working') ?? turns.at(-1);
}

function Progress() {
  const turn = useStore((state) => currentTurn(state.follow));
  return (
    <div className="cloud-progress">
      <Working turn={turn} />
      {turn?.forward && (
        <button className="quiet" title={words().cloud.pauseHint} onClick={() => window.aide.fastForward(turn.id, false)}>
          <Icon name="pause" /> {words().cloud.pause}
        </button>
      )}
    </div>
  );
}

/** The line at the top, which is also what you drag the cloud by. */
function CloudTop({ step, children }: { step: Step; children: ReactNode }) {
  return (
    <header className="cloud-top" onPointerDown={startDrag}>
      <StatusMark status={step.status} />
      {children}
      {step.path && (
        <span className="cloud-file" title={step.path}>
          <KindIcon path={step.path} />
          <span>{step.label}</span>
          {!!step.added && <small>+{step.added}</small>}
          {!!step.removed && <small>−{step.removed}</small>}
        </span>
      )}
      {/* In a small window the warning itself can be further down. */}
      {step.check && (
        <button className="check-tag" title={words().cloud.checkHint} onClick={(event) => event.currentTarget.closest('.cloud')?.querySelector('.check')?.scrollIntoView({ block: 'start', behavior: calm() ? 'auto' : 'smooth' })}>
          {words().cloud.check}
        </button>
      )}
    </header>
  );
}

/**
 * The request that ended with this step. Someone is still at the last change when the agent is done, also after a prompt
 * that changed nothing. Another conversation can be at work in the same project.
 */
function endAfter({ turns }: FollowState, turn: Turn, step: Step): Turn | undefined {
  if (step.status === 'waiting' || step.status === 'running') return undefined;
  const session = turns.filter((one) => one.session === turn.session);
  const last = session.flatMap((one) => one.steps).findLast((one) => one.kind === 'edit' || one.id === step.id);
  const latest = session.at(-1) ?? turn;
  return latest.state !== 'working' && last?.id === step.id ? latest : undefined;
}

const countOf = (step: Step, turn: Turn) => turn.steps.filter((one) => one.kind !== 'look').indexOf(step) + 1;

function StepNote({ step, turn }: { step: Step; turn: Turn }) {
  const asked = useStore((state) => state.asked);
  const typing = useStore((state) => state.step?.typing);
  const { title, more, why } = describe(step);
  const silent = step.kind !== 'other' && !step.note.trim();
  const end = useStore((state) => endAfter(state.follow, turn, step));
  const body = useRef<HTMLDivElement>(null);
  useCloudSight(step, body);
  return (
    <>
      <CloudTop step={step}>
        <span className="cloud-count">{words().step.number(countOf(step, turn))}</span>
      </CloudTop>
      {step.status !== 'waiting' && <Close label={words().cloud.closeStep} onClick={() => void closeStep()} />}
      <div className="cloud-body" ref={body}>
        <h3>{title}</h3>
        {step.status === 'sent-back' && <p className="step-aside">{words().step.tooMuch}</p>}
        {step.command && <pre>{step.command}</pre>}
        {more && <Prose text={more} />}
        {why && (
          <section>
            <h4>{words().cloud.why}</h4>
            <Prose text={why} />
          </section>
        )}
        {silent && <p className="step-aside">{words().cloud.noWhy}</p>}
        {step.check && (
          <section className="cloud-part check">
            <h4>
              <mark>{words().cloud.checkThis}</mark>
            </h4>
            <Prose text={step.check} />
          </section>
        )}
        {readLessons(step.lesson ?? '').map(({ title, body }, at) => (
          <section key={at} className="cloud-part lesson">
            <h4>
              <Icon name="book" /> {title || words().cloud.newHere}
            </h4>
            <Prose text={body} />
          </section>
        ))}
        {asked
          .filter((one) => one.stepId === step.id)
          .map((one) => (
            <QuestionView key={one.id} asked={one} />
          ))}
        {end && !typing && <Ending turn={end} />}
      </div>
    </>
  );
}

const endingOf = (turn: Turn) => (turn.state === 'done' ? words().cloud.done : words().cloud.stopped);

function Ending({ turn }: { turn: Turn }) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    box.current?.scrollIntoView({ block: 'nearest' });
    endingSeen(turn.id);
  }, [turn.id, turn.closing]);
  return (
    <section className="cloud-part" ref={box}>
      <h4>{endingOf(turn)}</h4>
      {turn.closing && <Prose text={turn.closing} />}
    </section>
  );
}

/** What the agent said at the end, when no step on screen has it. After a step that Hex explained, that one can be read again. */
function Answer({ turn, step }: { turn: Turn; step?: Step }) {
  useEffect(() => {
    if (step) endingSeen(turn.id);
  }, [turn.id, turn.closing, step]);
  return (
    <>
      <Close label={words().cloud.close} onClick={() => (step ? void closeStep() : endingSeen(turn.id))} />
      <h3 className="cloud-title">{endingOf(turn)}</h3>
      {turn.closing && (
        <div className="cloud-body">
          <Prose text={turn.closing} />
        </div>
      )}
      {step && (
        <footer className="cloud-foot">
          <ReadAll>{words().cloud.readLast}</ReadAll>
        </footer>
      )}
    </>
  );
}

/** Someone looks at something else while the agent waits. */
function Elsewhere({ step }: { step: Step }) {
  return (
    <>
      <CloudTop step={step}>
        <span className="cloud-count">{words().step.status.waiting}</span>
      </CloudTop>
      <div className="cloud-body">
        <h3>{describe(step).title}</h3>
      </div>
    </>
  );
}

function QuestionView({ asked }: { asked: Asked }) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    box.current?.scrollIntoView({ block: 'nearest' });
  }, [asked.answer, asked.done]);
  return (
    <section className="cloud-part question" ref={box}>
      <h4>
        <span>{asked.text}</span>
        {!asked.done && (
          <button className="icon-button" aria-label={words().question.stop} title={words().question.stop} onClick={() => cancelQuestion(asked.id)}>
            <Icon name="close" />
          </button>
        )}
      </h4>
      {asked.lines && <p className="step-aside">{words().question.asked(asked.lines.from, asked.lines.to)}</p>}
      {asked.answer ? <Prose text={asked.answer} /> : !asked.done && <p className="working" data-busy="">{words().question.asking}</p>}
      {asked.error && <p role="alert">{tell(asked.error)}</p>}
    </section>
  );
}

function StepFoot({ waiting, step }: { waiting: Step | undefined; step?: Step }) {
  const working = useStore(isWorking);
  const selected = useStore((state) => state.selected);
  const [draft, setDraft] = useState('');
  const here = !!waiting && waiting.id === step?.id;
  const says = words().question;
  const label = selected ? says.aboutLines(selected.from, selected.to) : says.aboutStep;

  return (
    <footer className="cloud-foot">
      {step && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            ask(draft);
            setDraft('');
          }}
        >
          <input id="step-question" type="text" value={draft} placeholder={here && !selected ? says.aboutIt : label} aria-label={label} onFocus={stay} onChange={(event) => setDraft(event.target.value)} />
        </form>
      )}
      {waiting && <Next waiting={waiting} here={here} />}
      {here && <small>{says.change}</small>}
      {!waiting && working && <Progress />}
    </footer>
  );
}

/** Under Hex's last words. */
function ToldFoot({ waiting, step }: { waiting: Step | undefined; step: Step }) {
  const working = useStore(isWorking);
  return (
    <>
      {step.status !== 'waiting' && <Close label={words().cloud.closeStep} onClick={() => void closeStep()} />}
      <footer className="talk-foot" data-told="">
        <ReadAll>{words().cloud.readAgain}</ReadAll>
        {waiting ? <Next waiting={waiting} here={waiting.id === step.id} /> : working && <Progress />}
      </footer>
    </>
  );
}

/** Next, and the other ways to let the waiting step go ahead. */
function Next({ waiting, here }: { waiting: Step; /** It is the one on screen. */ here: boolean }) {
  const typing = useStore((state) => state.step?.typing);
  const unseen = useStore((state) => state.step && unseenOf(state.step));
  // A warning is only worth something if someone sees it, and nobody reads behind a dialog.
  const says = words().next;
  const counts = useStore((state) => !!state.projectSettings.countdown && state.stay !== waiting.id && state.picker === null) && here && !waiting.check;
  return (
    <>
      <button
        className="primary next"
        onClick={(event) => {
          // After a click with the mouse, the space bar must not press what this button says next.
          if (event.detail > 0) event.currentTarget.blur();
          goOn();
        }}
        onKeyDown={(event) => event.repeat && event.preventDefault()}
      >
        {!here ? says.toWaiting : typing ? words().step.showAll : unseen ? says.more[unseen] : says.next}{' '}
        {!counts ? <kbd>{keys('↵')}</kbd> : !typing && <Countdown key={waiting.id} step={waiting} />}
      </button>
      {counts && (
        <button className="icon-button round" aria-label={says.stopCountdown} title={`${says.stopCountdown}  ${keys('.')}`} onClick={stay}>
          <Icon name="pause" />
        </button>
      )}
      {here && <FastForward />}
    </>
  );
}

function FastForward() {
  const countdown = useStore((state) => !!state.projectSettings.countdown);
  const says = words().next;
  return (
    <>
      <button className="icon-button round" aria-label={says.forward} title={says.forward} aria-haspopup="menu" popoverTarget="forward-menu">
        <Icon name="forward" />
      </button>
      <div id="forward-menu" className="menu" role="menu" aria-label={says.forward} popover="auto">
        <button role="menuitem" popoverTarget="forward-menu" popoverTargetAction="hide" onClick={forwardStep}>
          {says.onlyStep} <kbd>{keys('↵', 'shift')}</kbd>
        </button>
        <button role="menuitem" popoverTarget="forward-menu" popoverTargetAction="hide" onClick={forwardRequest}>
          {says.wholeRequest} <kbd>{keys('↵', 'alt')}</kbd>
        </button>
        <p>{says.forwardHint}</p>
        <hr />
        <button role="menuitemcheckbox" aria-checked={countdown} popoverTarget="forward-menu" popoverTargetAction="hide" onClick={toggleCountdown}>
          {says.countdown} {countdown && <Icon name="check" />}
        </button>
        <p>{says.countdownHint}</p>
      </div>
    </>
  );
}
