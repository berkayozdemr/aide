import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Step } from '@shared/follow';
import { timeIsUp } from './follow';
import { readingMs } from './reading';

const TICK_MS = 100;
/** Someone who scrolls is still reading, so at least this much is left after that. */
const LOOKING_MS = 5_000;

/** How long the step still stays before it goes ahead by itself. It sits in the Next button, which empties along with it. */
export function Countdown({ step }: { step: Step }) {
  const total = readingMs(step);
  const spent = useRef(0);
  const [seconds, setSeconds] = useState(Math.ceil(total / 1000));

  useEffect(() => {
    let before = performance.now();
    const tick = () => {
      const now = performance.now();
      // No time goes by while nobody can see the window, or while the computer sleeps.
      if (!document.hidden) spent.current += Math.min(now - before, 5 * TICK_MS);
      before = now;
      const left = Math.max(0, total - spent.current);
      setSeconds(Math.ceil(left / 1000));
      if (left === 0) timeIsUp(step.id);
    };
    const lookAround = () => {
      spent.current = Math.min(spent.current, total - LOOKING_MS);
    };
    const timer = setInterval(tick, TICK_MS);
    for (const event of ['wheel', 'keydown', 'pointerdown']) document.addEventListener(event, lookAround, { capture: true, passive: true });
    return () => {
      clearInterval(timer);
      for (const event of ['wheel', 'keydown', 'pointerdown']) document.removeEventListener(event, lookAround, { capture: true });
    };
  }, [total, step.id]);

  return (
    <span className="countdown" role="timer" style={{ '--left': Math.max(0, seconds - 1) / Math.ceil(total / 1000) } as CSSProperties}>
      {seconds} s
    </span>
  );
}
