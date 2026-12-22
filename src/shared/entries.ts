import type { Entry } from './api';

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** Folders first, then by name, with "file2" before "file10". */
export function sortEntries<T extends Entry>(entries: T[]): T[] {
  return entries.sort((a, b) => (a.dir === b.dir ? collator.compare(a.name, b.name) : a.dir ? -1 : 1));
}
