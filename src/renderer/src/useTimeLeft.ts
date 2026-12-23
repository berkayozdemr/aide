import { useEffect, useRef, useState } from 'react';

const TICK_MS = 100;
/** Someone who scrolls is still reading, so at least this much is left after that. */
const LOOKING_MS = 5_000;

/** Counts down the time that someone gets to read something, and returns the seconds that are left. `onEnd` is called again and again until it leads somewhere. */
export function useTimeLeft(total: number, onEnd: () => void, runs = true): number {
  const spent = useRef(0);
  const end = useRef(onEnd);
  const [seconds, setSeconds] = useState(Math.ceil(total / 1000));

  useEffect(() => {
    end.current = onEnd;
  });
  useEffect(() => {
    if (!runs) return;
    let before = performance.now();
    const tick = () => {
      const now = performance.now();
      // No time goes by while nobody can see the window, or while the computer sleeps.
      if (!document.hidden) spent.current += Math.min(now - before, 5 * TICK_MS);
      before = now;
      const left = Math.max(0, total - spent.current);
      setSeconds(Math.ceil(left / 1000));
      if (left === 0) end.current();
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
  }, [total, runs]);

  return seconds;
}
