/** Small pure helpers for paths and text. */

export const parentOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
export const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);
export const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);

/** "a/b/c" gives ["a", "a/b"]. */
export function ancestorsOf(path: string): string[] {
  const parts = path.split('/');
  return parts.slice(0, -1).map((_, index) => parts.slice(0, index + 1).join('/'));
}

/** Names for tabs. Files that share a name also get as much of their folder as it takes to tell them apart. */
export function tabHints(paths: string[]): Map<string, string> {
  const hints = new Map<string, string>();
  const groups = Map.groupBy(paths, nameOf);
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    for (const path of group) {
      const folders = path.split('/').slice(0, -1);
      let depth = 1;
      const tail = (of: string[], count: number) => of.slice(-count).join('/');
      while (
        depth < folders.length &&
        group.some((other) => other !== path && tail(other.split('/').slice(0, -1), depth) === tail(folders, depth))
      ) {
        depth++;
      }
      hints.set(path, tail(folders, depth) || '/');
    }
  }
  return hints;
}

export interface Span {
  /** Character offsets of the part that differs, widened to whole lines. */
  start: number;
  oldEnd: number;
  newEnd: number;
}

/** How many lines on each side tell a line from others with the same text. */
const MOST_AROUND = 20;

/** Where a line is after a change to the text. */
export function movedLine(line: number, before: string, after: string): number {
  const [old, now] = [before.split('\n'), after.split('\n')];
  const shortest = Math.min(old.length, now.length);
  let top = 0;
  while (top < shortest && old[top] === now[top]) top++;
  let tail = 0;
  while (tail < shortest - top && old.at(-1 - tail) === now.at(-1 - tail)) tail++;
  if (line <= top) return line;
  if (line > old.length - tail) return line + now.length - old.length;
  // More than one part changed, and the line can be anywhere in between. It is where most of the lines around it are the same.
  const last = now.length - tail;
  const near = Math.max(top + 1, Math.min(line, last));
  let [best, most] = [near, 0];
  const same = (index: number, step: 1 | -1) => {
    let count = 0;
    while (count < MOST_AROUND && old[line - 1 + count * step] !== undefined && old[line - 1 + count * step] === now[index + count * step]) count++;
    return count;
  };
  for (let index = top; index < last; index++) {
    const alike = same(index, 1) && same(index, 1) + same(index, -1);
    if (alike > most || (alike === most && alike > 0 && Math.abs(index + 1 - near) < Math.abs(best - near))) [best, most] = [index + 1, alike];
  }
  return best;
}

/** The smallest run of whole lines that turns one text into the other, or null when they are equal. */
export function changedSpan(before: string, after: string): Span | null {
  if (before === after) return null;
  const shortest = Math.min(before.length, after.length);
  let start = 0;
  while (start < shortest && before.charCodeAt(start) === after.charCodeAt(start)) start++;
  start = start === 0 ? 0 : before.lastIndexOf('\n', start - 1) + 1;

  let tail = 0;
  while (
    tail < shortest - start &&
    before.charCodeAt(before.length - 1 - tail) === after.charCodeAt(after.length - 1 - tail)
  ) {
    tail++;
  }
  // Keep only whole lines in the shared ending.
  const startsLine = (text: string) => tail === text.length || text[text.length - tail - 1] === '\n';
  if (tail > 0 && !(startsLine(before) && startsLine(after))) {
    const lineBreak = before.indexOf('\n', before.length - tail);
    tail = lineBreak === -1 ? 0 : before.length - lineBreak - 1;
  }
  return { start, oldEnd: before.length - tail, newEnd: after.length - tail };
}

/** The part of a line that wasn't in the line it replaces. */
export function newLetters(before: string, after: string): { start: number; end: number } {
  const shortest = Math.min(before.length, after.length);
  let start = 0;
  while (start < shortest && before[start] === after[start]) start++;
  let tail = 0;
  while (tail < shortest - start && before.at(-1 - tail) === after.at(-1 - tail)) tail++;
  return { start, end: after.length - tail };
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

export const lineNumbers = ({ from, to }: { from: number; to: number }) => (from === to ? `line ${from}` : `lines ${from}–${to}`);
