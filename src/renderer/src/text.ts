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

/** Where a line is after a change to the text. */
export function movedLine(line: number, before: string, after: string): number {
  const span = changedSpan(before, after);
  if (!span) return line;
  const lineAt = (text: string, end: number) => text.slice(0, end).split('\n').length;
  const next = lineAt(before, span.oldEnd);
  return line < next ? line : line + lineAt(after, span.newEnd) - next;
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
