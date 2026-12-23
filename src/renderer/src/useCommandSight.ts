import { useEffect, type RefObject } from 'react';
import type { Step } from '@shared/follow';
import { setUnseen, sightOf, watch } from './follow';
import { calm } from './motion';

/** The end of a text that scrolls fades out, as styles.css has it. */
const FADE = { most: 36, share: 0.3 };
/** What stays in sight from before. */
const CONTEXT = 24;

/**
 * A long command scrolls inside the cloud. Like the code of a change, all of it has to be on screen before Next lets it go.
 * `line` is what Hex says now, or null when the command isn't part of that.
 */
export function useCommandSight({ id, command }: Step, box: RefObject<HTMLElement | null>, line: string | null = ''): void {
  useEffect(() => {
    const body = box.current;
    const code = command && line !== null && (body?.querySelector(':scope > pre') ?? [...(body?.querySelectorAll('pre') ?? [])].at(-1));
    if (!body || !code) return;
    const sight = sightOf(id);
    const now = () => {
      const [{ top, bottom }, all] = [code.getBoundingClientRect(), body.getBoundingClientRect()];
      const rest = body.scrollHeight - body.clientHeight - body.scrollTop;
      const fade = rest > 1 ? Math.min(FADE.most, body.clientHeight * FADE.share) : 0;
      return { parts: [{ key: 'command', top, bottom }], from: all.top, to: all.bottom - fade, rest };
    };
    const look = () => {
      const { parts, from, to } = now();
      sight.look(parts, from, to);
      const next = sight.next(parts);
      setUnseen(id, next === undefined ? null : next < from ? 'above' : 'below');
    };
    const unwatch = watch(() => {
      const { parts, from, rest } = now();
      const by = (sight.next(parts) ?? from) - from - CONTEXT;
      // Nobody should be stuck when there is nowhere left to scroll.
      if (by > 0 ? rest <= 1 : body.scrollTop < 1) sight.end(parts);
      else body.scrollBy({ top: by, behavior: calm() ? 'auto' : 'smooth' });
      look();
    });
    const resized = new ResizeObserver(look);
    for (const one of [body, code]) resized.observe(one);
    body.addEventListener('scroll', look, { passive: true });
    look();
    return () => {
      unwatch();
      resized.disconnect();
      body.removeEventListener('scroll', look);
    };
  }, [id, command, box, line]);
}
