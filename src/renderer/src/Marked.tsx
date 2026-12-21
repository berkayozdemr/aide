/** Text with some parts highlighted. Ranges are [start, end) and may touch or arrive out of order. */
export function Marked({ text, ranges }: { text: string; ranges: [number, number][] }) {
  const parts = [];
  let at = 0;
  for (const [start, end] of [...ranges].sort((a, b) => a[0] - b[0])) {
    if (end <= at) continue;
    const from = Math.max(start, at);
    if (from > at) parts.push(text.slice(at, from));
    parts.push(<mark key={from}>{text.slice(from, end)}</mark>);
    at = end;
  }
  parts.push(text.slice(at));
  return <span className="marked">{parts}</span>;
}

/** Joins single positions into ranges: [1, 2, 3, 7] gives [[1, 4], [7, 8]]. */
export function toRanges(marks: number[]): [number, number][] {
  const ranges: [number, number][] = [];
  for (const mark of [...marks].sort((a, b) => a - b)) {
    const last = ranges.at(-1);
    if (last && mark <= last[1]) last[1] = Math.max(last[1], mark + 1);
    else ranges.push([mark, mark + 1]);
  }
  return ranges;
}
