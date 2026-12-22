import type { Entry } from '@shared/api';
import { sortEntries } from '@shared/entries';
import { join } from './text';

export interface TreeRow {
  path: string;
  name: string;
  depth: number;
  dir: boolean;
  open: boolean;
  ignored: boolean;
  /** Stands in for a folder's contents: it is empty or can't be read. */
  note?: true;
  /** The agent is about to create it, so there is nothing to open yet. */
  coming?: true;
}

export type Folder = (Entry & { coming?: true })[] | { error: string };

type Folders = ReadonlyMap<string, Folder>;
type Open = ReadonlySet<string>;

/** Adds a file that doesn't exist yet to the tree, in the place where it is going to be, with the folders it needs. */
export function withComing(folders: Folders, open: Open, path: string | null): [Folders, Open] {
  if (!path) return [folders, open];
  const [nextFolders, nextOpen] = [new Map(folders), new Set(open)];
  let dir = '';
  let missing = false;
  const names = path.split('/');
  for (const [index, name] of names.entries()) {
    const isDir = index < names.length - 1;
    const here = missing ? [] : folders.get(dir);
    // Nothing shows in a folder that was never opened or can't be read.
    if (!Array.isArray(here)) break;
    if (!here.some((entry) => entry.name === name)) {
      nextFolders.set(dir, sortEntries([...here, { name, dir: isDir, coming: true }]));
      missing = true;
    }
    dir = join(dir, name);
    // A folder that is there may be closed. One that isn't has only this to show.
    if (isDir && missing) nextOpen.add(dir);
  }
  return [nextFolders, nextOpen];
}

/** The rows on screen, top to bottom, for the folders that are open. */
export function flattenTree(folders: Folders, open: Open): TreeRow[] {
  const rows: TreeRow[] = [];
  const visit = (dir: string, depth: number) => {
    const folder = folders.get(dir);
    if (!folder) return;
    if (!Array.isArray(folder) || folder.length === 0) {
      const name = Array.isArray(folder) ? 'Empty' : 'Can’t read this folder';
      rows.push({ path: join(dir, '\0'), name, depth, dir: false, open: false, ignored: false, note: true });
      return;
    }
    for (const entry of folder) {
      const path = join(dir, entry.name);
      const isOpen = entry.dir && open.has(path);
      const row: TreeRow = { path, name: entry.name, depth, dir: entry.dir, open: isOpen, ignored: entry.ignored ?? false };
      if (entry.coming) row.coming = true;
      rows.push(row);
      if (isOpen) visit(path, depth + 1);
    }
  };
  visit('', 0);
  return rows;
}
