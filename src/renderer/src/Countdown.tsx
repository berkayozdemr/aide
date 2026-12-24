import type { CSSProperties } from 'react';
import type { Step } from '@shared/follow';
import { words } from '@shared/words';
import { timeIsUp } from './follow';
import { LOOK_ON_MS, readingMs } from './reading';
import { useStore } from './store';
import { useTimeLeft } from './useTimeLeft';

/** How long the step still stays before it goes ahead by itself. It sits in the Next button, which empties along with it. */
export function Countdown({ step }: { step: Step }) {
  const told = useStore((state) => state.talks[step.id]?.over === 'told');
  const looks = useStore((state) => state.step?.looks ?? 0);
  const total = readingMs(step, told) + looks * LOOK_ON_MS;
  const seconds = useTimeLeft(total, () => timeIsUp(step.id));
  return (
    <span className="countdown" role="timer" style={{ '--left': Math.max(0, seconds - 1) / Math.ceil(total / 1000) } as CSSProperties}>
      {words().next.seconds(seconds)}
    </span>
  );
}
