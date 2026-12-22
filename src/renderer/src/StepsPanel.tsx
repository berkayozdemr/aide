import { useEffect, useRef } from 'react';
import type { Step, Turn } from '@shared/follow';
import { showStep, waitingStep } from './follow';
import { KindIcon } from './icons';
import { calm } from './motion';
import { describe } from './note';
import { Prose } from './Prose';
import { StatusMark } from './StatusMark';
import { Connect, Ready } from './StepCloud';
import { useStore } from './store';

/** The list of all prompts and steps, to look back. It stays closed until someone asks for it: StepCloud.tsx has the step itself. */
export function StepsPanel({ open }: { open: boolean }) {
  const connected = useStore((state) => state.connected);
  const turns = useStore((state) => state.follow.turns);
  const waiting = useStore((state) => waitingStep(state.follow)?.id);
  const shown = useStore((state) => state.step?.id);
  const list = useRef<HTMLDivElement>(null);
  const count = turns.reduce((sum, turn) => sum + turn.steps.length, turns.length);
  const last = turns.at(-1);

  // Keeps up with the newest step, and stays put while someone reads an older one.
  useEffect(() => {
    if (shown) list.current?.querySelector(`[data-step="${CSS.escape(shown)}"]`)?.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' });
  }, [shown, waiting, open]);
  useEffect(() => {
    if (!waiting) list.current?.scrollTo({ top: list.current.scrollHeight, behavior: calm() ? 'auto' : 'smooth' });
  }, [count, last?.state, waiting]);

  if (connected === null) return <aside className="steps" />;
  return (
    <aside className="steps" aria-label="Steps" inert={!open}>
      <header className="steps-top">
        <h2>Steps</h2>
      </header>
      {turns.length > 0 ? (
        <div className="turns" ref={list}>
          {turns.map((turn) => (
            <TurnView key={turn.id} turn={turn} />
          ))}
        </div>
      ) : connected ? (
        <Ready />
      ) : (
        <Connect />
      )}
    </aside>
  );
}

type Row = { looks: Step[] } | { step: Step };

/** Files the agent only looked at take one line together. */
function group(steps: Step[]): Row[] {
  const rows: Row[] = [];
  for (const step of steps) {
    const last = rows.at(-1);
    if (step.kind !== 'look') rows.push({ step });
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
            <StepRow key={row.step.id} step={row.step} />
          ),
        )}
      </ol>
      {idle && <p className="working" data-busy="">Claude Code is working…</p>}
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

function StepRow({ step }: { step: Step }) {
  const shown = useStore((state) => state.step?.id === step.id);
  return (
    <li className="step" data-step={step.id} data-shown={shown || undefined}>
      <button className="step-title" aria-current={shown ? 'step' : undefined} onClick={() => void showStep(step.id)}>
        <StatusMark status={step.status} />
        <span className="step-name">{describe(step).title}</span>
        {step.check && <mark className="check-tag">Check</mark>}
      </button>
      {step.path && (
        <p className="step-file" title={step.path}>
          <KindIcon path={step.path} />
          <span>{step.label}</span>
          {step.created && <span>new</span>}
          {!!step.added && <span>+{step.added}</span>}
          {!!step.removed && <span>−{step.removed}</span>}
        </p>
      )}
      {step.status === 'sent-back' && <p className="step-aside">Too much at once. AIDE asked for smaller steps.</p>}
    </li>
  );
}
