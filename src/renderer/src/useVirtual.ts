import { useCallback, useLayoutEffect, useRef, useState } from 'react';

const OVERSCAN = 10;

/** Draws only the rows near the visible part of a long list, so 100,000 rows cost the same as 50. */
export function useVirtual(count: number, rowHeight: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [[first, last], setRange] = useState<[number, number]>([0, 0]);

  const measure = useCallback(() => {
    const element = ref.current;
    if (!element) return;
    const top = Math.max(0, Math.floor(element.scrollTop / rowHeight) - OVERSCAN);
    const bottom = Math.ceil((element.scrollTop + element.clientHeight) / rowHeight) + OVERSCAN;
    setRange((range) => (range[0] === top && range[1] === bottom ? range : [top, bottom]));
  }, [rowHeight]);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [measure, count]);

  /** Scrolls just enough to show a row. A row that was far away lands a third of the way down. */
  const scrollToRow = useCallback(
    (index: number) => {
      const element = ref.current;
      if (!element) return;
      const top = index * rowHeight;
      const { scrollTop, clientHeight } = element;
      if (top >= scrollTop && top + rowHeight <= scrollTop + clientHeight) return;
      const near = top > scrollTop - rowHeight * 2 && top < scrollTop + clientHeight + rowHeight;
      if (near) element.scrollTop = top < scrollTop ? top : top + rowHeight - clientHeight;
      else element.scrollTop = Math.max(0, top - clientHeight / 3);
    },
    [rowHeight],
  );

  return { ref, onScroll: measure, first, last: Math.min(last, count), height: count * rowHeight, scrollToRow };
}
