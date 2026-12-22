import { useEffect, useRef, useState } from 'react';
import type { Step, Turn } from '@shared/follow';
import { headline, readNote } from '@shared/note';
import { ask, cancelQuestion, goOn, setConnected, showStep, waitingStep } from './follow';
import { Icon, KindIcon } from './icons';
import { keys } from './keys';
import { Prose } from './Prose';
import { useStore, type Asked } from './store';

export function StepsPanel() {
  const connected = useStore((state) => state.connected);
  const turns = useStore((state) => state.follow.turns);
  const pausing = useStore((state) => state.follow.pausing);
  const waiting = useStore((state) => waitingStep(state.follow)?.id);
  const shown = useStore((state) => state.step?.id);
  const list = useRef<HTMLDivElement>(null);
  const count = turns.reduce((sum, turn) => sum + turn.steps.length, turns.length);
  const last = turns.at(-1);

  // Keeps up with the newest step, and stays put while someone reads an older one.
  useEffect(() => {
    const target = shown && list.current?.querySelector(`[data-step="${CSS.escape(shown)}"]`);
    if (!target) return;
    // Reports once at the start, and again when the window changes size.
    const size = new ResizeObserver(() => target.scrollIntoView({ block: 'nearest' }));
    size.observe(list.current!);
    return () => size.disconnect();
  }, [shown, waiting]);
  useEffect(() => {
    if (!waiting) list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [count, last?.state, waiting]);

  if (connected === null) return <aside className="steps" />;
  return (
    <aside className="steps" aria-label="Steps">
      <header className="steps-top">
        <h2>Claude Code</h2>
        {(connected || turns.length > 0) && (
          <label className="switch" title="Hold each step until you press Next">
            Pause at each step
            <input type="checkbox" role="switch" checked={pausing} onChange={(event) => window.aide.setPausing(event.target.checked)} />
          </label>
        )}
      </header>
      {turns.length > 0 ? (
        <>
          <div className="turns" ref={list}>
            {turns.map((turn) => (
              <TurnView key={turn.id} turn={turn} />
            ))}
          </div>
          <Footer />
        </>
      ) : connected ? (
        <Ready />
      ) : (
        <Connect />
      )}
    </aside>
  );
}

function Connect() {
  const error = useStore((state) => state.connectError);
  return (
    <div className="steps-empty">
      <p>Follow Claude Code one function or part at a time, with a short note on what it does and why.</p>
      <button className="primary" onClick={() => void setConnected(true)}>
        Connect Claude Code
      </button>
      <small>
        This adds AIDE to your Claude Code settings, for all your projects. It only does something while AIDE has the project open. To
        undo it, choose File, then Disconnect Claude Code.
      </small>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function Ready() {
  const project = useStore((state) => state.project)!;
  return (
    <div className="steps-empty">
      <p>
        Connected. Give Claude Code a prompt in <strong>{project.name}</strong>, and its steps show up here.
      </p>
      <small>If a session was already open and nothing shows up, start a new one.</small>
    </div>
  );
}

type Row = { looks: Step[] } | { step: Step; rest: Step[] };

/** Files the agent only looked at take one line together. Edits that finish a step stay with that step. */
function group(steps: Step[]): Row[] {
  const rows: Row[] = [];
  for (const step of steps) {
    const last = rows.at(-1);
    const finished = step.finishes && rows.find((row) => 'step' in row && row.step.id === step.finishes);
    if (finished && 'step' in finished) finished.rest.push(step);
    else if (step.kind !== 'look') rows.push({ step, rest: [] });
    else if (last && 'looks' in last) last.looks.push(step);
    else rows.push({ looks: [step] });
  }
  return rows;
}

function TurnView({ turn }: { turn: Turn }) {
  const idle = turn.state === 'working' && !turn.steps.some((step) => step.status === 'waiting');
  return (
    <section className="turn">
      <h3 title={turn.prompt ?? undefined}>{turn.prompt ?? 'Work that was already under way'}</h3>
      <ol>
        {group(turn.steps).map((row) =>
          'looks' in row ? (
            <li key={row.looks[0]!.id} className="looks">
              Looked at {listNames(row.looks.map((step) => step.label))}
            </li>
          ) : (
            <StepRow key={row.step.id} step={row.step} rest={row.rest} />
          ),
        )}
      </ol>
      {idle && <p className="working">Claude Code is working…</p>}
      {turn.state === 'stopped' && <p className="working">Stopped.</p>}
      {turn.closing && <Prose text={turn.closing} />}
    </section>
  );
}

function listNames(names: string[]): string {
  const unique = [...new Set(names)];
  if (unique.length === 1) return unique[0]!;
  if (unique.length <= 3) return `${unique.slice(0, -1).join(', ')} and ${unique.at(-1)}`;
  return `${unique.slice(0, 2).join(', ')} and ${unique.length - 2} more`;
}

const STATUS = {
  waiting: 'Waiting for you',
  running: 'In progress',
  done: 'Done',
  failed: 'Failed',
  'sent-back': 'Sent back for smaller steps',
  stopped: 'Stopped',
};

function StepRow({ step, rest }: { step: Step; rest: Step[] }) {
  const edits = [step, ...rest];
  const shown = useStore((state) => edits.find((one) => one.id === state.step?.id)?.id);
  const status = edits.find((one) => one.status === 'running')?.status ?? edits.at(-1)!.status;
  const note = readNote(step.note);
  const title =
    headline(note.what).title || (step.kind === 'edit' ? `${step.created ? 'Creates' : 'Changes'} ${step.label}` : step.label);
  return (
    <li className="step" data-step={step.id} data-status={status} data-shown={!!shown || undefined}>
      <button className="step-title" aria-expanded={!!shown} onClick={() => void showStep(step.id)}>
        <span className="mark" role="img" aria-label={STATUS[status]} title={STATUS[status]}>
          {status === 'done' && <Icon name="check" />}
          {status === 'sent-back' && <Icon name="back" />}
          {(status === 'failed' || status === 'stopped') && <Icon name="close" />}
        </span>
        <span className="step-name">{title}</span>
      </button>
      {step.path && (
        <ul className="step-files">
          {edits.map((edit) => (
            <li key={edit.id}>
              <button
                className="step-file"
                data-step={edit === step ? undefined : edit.id}
                aria-current={(rest.length > 0 && edit.id === shown) || undefined}
                title={edit.path}
                onClick={() => void showStep(edit.id)}
              >
                <KindIcon path={edit.path!} />
                <span>{edit.label}</span>
                {!!edit.added && <span>+{edit.added}</span>}
                {!!edit.removed && <span>−{edit.removed}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {step.status === 'sent-back' && <p className="step-aside">Too much at once. AIDE asked for smaller steps.</p>}
      {shown && <StepDetails step={step} edits={edits.map((one) => one.id)} />}
    </li>
  );
}

function StepDetails({ step, edits }: { step: Step; edits: string[] }) {
  const asked = useStore((state) => state.asked);
  const { what, why, rest } = readNote(step.note);
  const { more } = headline(what);
  const silent = step.kind !== 'other' && !what && !why && !rest;
  return (
    <div className="step-details">
      {step.command && <pre>{step.command}</pre>}
      {more && <Prose text={more} />}
      {why && (
        <section>
          <h4>Why</h4>
          <Prose text={why} />
        </section>
      )}
      {!what && !why && rest && <Prose text={rest} />}
      {silent && <p className="step-aside">Claude Code didn’t say why. You can ask below.</p>}
      {asked
        .filter((one) => edits.includes(one.stepId))
        .map((one) => (
          <QuestionView key={one.id} asked={one} />
        ))}
    </div>
  );
}

const linesOf = ({ from, to }: { from: number; to: number }) => (from === to ? `line ${from}` : `lines ${from}–${to}`);

function QuestionView({ asked }: { asked: Asked }) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    box.current?.scrollIntoView({ block: 'nearest' });
  }, [asked.answer, asked.done]);
  return (
    <section className="question" ref={box}>
      <h4>
        <span>{asked.text}</span>
        {!asked.done && (
          <button className="icon-button" aria-label="Stop asking" title="Stop asking" onClick={() => cancelQuestion(asked.id)}>
            <Icon name="close" />
          </button>
        )}
      </h4>
      {asked.lines && <p className="step-aside">About {linesOf(asked.lines)}</p>}
      {asked.answer ? <Prose text={asked.answer} /> : !asked.done && <p className="working">Asking a copy of this conversation…</p>}
      {asked.error && <p role="alert">{asked.error}</p>}
    </section>
  );
}

function Footer() {
  const waiting = useStore((state) => waitingStep(state.follow));
  const shown = useStore((state) => state.step?.id);
  const selected = useStore((state) => state.selected);
  const [draft, setDraft] = useState('');
  if (!waiting && !shown) return null;
  const here = waiting?.id === shown;

  return (
    <footer className="steps-foot">
      {shown && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            ask(draft);
            setDraft('');
          }}
        >
          <input
            id="step-question"
            type="text"
            value={draft}
            placeholder={selected ? `Ask about ${linesOf(selected)}` : 'Ask about this step'}
            aria-label={selected ? `Ask about ${linesOf(selected)}` : 'Ask about this step'}
            onChange={(event) => setDraft(event.target.value)}
          />
        </form>
      )}
      {waiting && (
        <>
          <button className="primary next" onClick={goOn}>
            {here ? 'Next' : 'Go to the waiting step'} <kbd>{keys('↵')}</kbd>
          </button>
          {here && (
            <small>
              {waiting.kind === 'edit' && 'Next also lets through the small changes that finish this step. '}
              Want it done differently? Press Esc in Claude Code and tell it there.
            </small>
          )}
        </>
      )}
    </footer>
  );
}
