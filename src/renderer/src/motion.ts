import { useLayoutEffect, useRef, type RefObject } from 'react';
import { flushSync } from 'react-dom';

/** Movement that CSS can't do alone. Everything here stands still for people who asked their computer for less motion. */

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
export const calm = () => reduced.matches;

/** How long most things take to move, and how they slow down. styles.css uses the same numbers. */
export const MOVE_MS = 280;
const SMOOTH = 'cubic-bezier(0.32, 0.72, 0, 1)';

/** Swaps one page for another with a cross-fade. styles.css says how each part of the window moves. */
export async function changePage(update: () => void): Promise<void> {
  if (calm() || document.hidden) return update();
  const change = document.startViewTransition(() => flushSync(update));
  // It only fails to animate, such as when another one starts. The page itself has changed.
  change.ready.catch(() => {});
  change.finished.catch(() => {});
  await change.updateCallbackDone;
}

/** Slides something in from where it comes from: 1 is the right, -1 the left, 0 below. */
export function slideIn(element: Element, from: number): void {
  if (calm()) return;
  const translate = from === 0 ? '0 8px' : `${from * 24}px 0`;
  element.animate([{ opacity: 0, translate }, { opacity: 1, translate: '0 0' }], { duration: MOVE_MS, easing: SMOOTH });
}

/** Moves something from where it was to where it is now. */
export function glideFrom(element: Element, before: DOMRect): void {
  const { left, top } = element.getBoundingClientRect();
  const [x, y] = [before.left - left, before.top - top];
  if (calm() || Math.hypot(x, y) < 2) return;
  element.animate([{ translate: `${x}px ${y}px` }, { translate: '0 0' }], { duration: 340, easing: SMOOTH });
}

/** How long a name takes to show up large and fly to its place. */
export const ARRIVE_MS = 1050;

/** Shows something large in the middle of a place, and then lets it fly to where it belongs. Returns a function that ends it early. */
export function flyIn(element: HTMLElement, place: Element): () => void {
  if (calm()) return () => {};
  const [to, from] = [element.getBoundingClientRect(), place.getBoundingClientRect()];
  const size = Math.min(2.4, (from.width - 48) / to.width);
  const x = from.left + from.width / 2 - (to.left + to.width / 2);
  const y = from.top + from.height * 0.4 - (to.top + to.height / 2);
  const translate = `${x}px ${y}px`;
  element.dataset['flying'] = '';
  const flight = element.animate(
    [
      { offset: 0, opacity: 0, translate, scale: size * 0.9, easing: SMOOTH },
      { offset: 0.2, opacity: 1, translate, scale: size },
      { offset: 0.6, opacity: 1, translate, scale: size, easing: SMOOTH },
      { offset: 1, opacity: 1, translate: '0 0', scale: 1 },
    ],
    { duration: ARRIVE_MS },
  );
  const land = () => {
    delete element.dataset['flying'];
    flight.cancel();
  };
  flight.onfinish = land;
  return land;
}

/** Lets the children marked with `data-glide` move to their new places when the list changes, instead of jumping there. */
export function useGlide(list: RefObject<HTMLElement | null>, items: unknown): void {
  const places = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const before = places.current;
    places.current = new Map();
    for (const element of list.current?.querySelectorAll<HTMLElement>('[data-glide]') ?? []) {
      const key = element.dataset['glide']!;
      const from = before.get(key);
      const to = element.offsetLeft;
      places.current.set(key, to);
      if (calm() || from === to) continue;
      const start = from === undefined ? { opacity: 0 } : { translate: `${from - to}px 0` };
      element.animate([start, { opacity: 1, translate: '0 0' }], { duration: MOVE_MS, easing: SMOOTH });
    }
  }, [list, items]);
}

/** Runs `step` with a number that eases from 0 to 1. Returns a function that stops it. */
export function ease(duration: number, step: (progress: number) => void): () => void {
  if (calm()) {
    step(1);
    return () => {};
  }
  const started = performance.now();
  let frame = requestAnimationFrame(function next(now) {
    const progress = Math.min(1, Math.max(0, now - started) / duration);
    step(1 - (1 - progress) ** 4);
    if (progress < 1) frame = requestAnimationFrame(next);
  });
  return () => cancelAnimationFrame(frame);
}
