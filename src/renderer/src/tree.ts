import type { Entry } from '@shared/api';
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
}

export type Folder = Entry[] | { error: string };

/** The rows on screen, top to bottom, for the folders that are open. */
export function flattenTree(folders: ReadonlyMap<string, Folder>, open: ReadonlySet<string>): TreeRow[] {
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
      rows.push({ path, name: entry.name, depth, dir: entry.dir, open: isOpen, ignored: entry.ignored ?? false });
      if (isOpen) visit(path, depth + 1);
    }
  };
  visit('', 0);
  return rows;
}
