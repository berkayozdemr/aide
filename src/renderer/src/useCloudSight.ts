import { useEffect, type RefObject } from 'react';
import type { Step } from '@shared/follow';
import { setUnseen, sightOf, watch, WARNING } from './follow';
import { calm } from './motion';

/** The end of a text that scrolls fades out, as styles.css has it. */
const FADE = { most: 36, share: 0.3 };
/** What stays in sight from before. */
const CONTEXT = 24;
/** Nobody reads a text that scrolls by at more pixels than this in a millisecond. */
const FAST = 1.5;

/**
 * A long command scrolls inside the cloud, and a warning can be further down. Like the code of a change, both have to be on
 * screen before Next lets the step go. `line` is what Hex says now, or null when the command isn't part of that.
 */
export function useCloudSight({ id, command, check }: Step, box: RefObject<HTMLElement | null>, line: string | null = ''): void {
  useEffect(() => {
    const body = box.current;
    if (!body) return;
    const code = command && line !== null ? (body.querySelector(':scope > pre') ?? [...body.querySelectorAll('pre')].at(-1)) : undefined;
    const warning = body.querySelector(`:scope > .${WARNING}`);
    const things = [...(code ? [['command', code] as const] : []), ...(warning ? [[WARNING, warning] as const] : [])];
    if (things.length === 0) return;
    const sight = sightOf(id);
    /** It scrolls by itself, too fast to read it. */
    let moving = false;
    const now = () => {
      const all = body.getBoundingClientRect();
      const rest = body.scrollHeight - body.clientHeight - body.scrollTop;
      const fade = rest > 1 ? Math.min(FADE.most, body.clientHeight * FADE.share) : 0;
      const parts = things.map(([key, element]) => ({ key, top: element.getBoundingClientRect().top, bottom: element.getBoundingClientRect().bottom }));
      return { parts, from: all.top, to: all.bottom - fade, rest };
    };
    const look = () => {
      const { parts, from, to } = now();
      if (!moving) sight.look(parts, from, to);
      const next = sight.next(parts);
      setUnseen(id, 'cloud', next === undefined ? null : next < from ? 'above' : 'below');
    };
    let last = { top: body.scrollTop, at: performance.now() };
    /** The Check button and the End key rush past everything in between, and what comes to rest is looked at anyway. */
    const pass = () => {
      const now = { top: body.scrollTop, at: performance.now() };
      const isFast = Math.abs(now.top - last.top) > (now.at - last.at) * FAST;
      last = now;
      if (!isFast) look();
    };
    const settle = () => {
      moving = false;
      look();
    };
    const unwatch = watch('cloud', (only) => {
      const { parts, from, to, rest } = now();
      const wanted = parts.filter(({ key }) => !only || key === only);
      const next = sight.next(wanted);
      if (next === undefined) return look();
      const by = Math.max(-body.scrollTop, Math.min(next - from - Math.min(CONTEXT, body.clientHeight / 4), rest));
      // Nobody should be stuck when there is nowhere left to scroll.
      if (Math.abs(by) < 1) sight.look(wanted, next, next + to - from);
      moving = Math.abs(by) >= 1 && !calm();
      body.scrollBy({ top: by, behavior: moving ? 'smooth' : 'auto' });
      look();
    });
    const resized = new ResizeObserver(look);
    for (const one of [body, ...things.map(([, element]) => element)]) resized.observe(one);
    body.addEventListener('scroll', pass, { passive: true });
    body.addEventListener('scrollend', settle);
    look();
    return () => {
      unwatch();
      resized.disconnect();
      body.removeEventListener('scroll', pass);
      body.removeEventListener('scrollend', settle);
    };
  }, [id, command, check, box, line]);
}
