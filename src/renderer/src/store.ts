import type { Entry, ProjectInfo, SearchMatch } from '@shared/api';
import { create } from 'zustand';
import type { Target } from './documents';
import type { Folder } from './tree';

export type FileInfo =
  | { kind: 'text'; size: number; shown: number; lines: number }
  | { kind: 'image'; url: string; size: number }
  | { kind: 'binary'; size: number }
  | { kind: 'missing' }
  | { kind: 'error'; message: string };

export interface Tab {
  path: string;
  /** Opened by a single click. The next single click reuses it. */
  preview: boolean;
}

export interface SearchState {
  query: string;
  regex: boolean;
  matchCase: boolean;
  status: 'idle' | 'running' | 'done';
  error: string | null;
  limited: boolean;
  files: { path: string; matches: SearchMatch[] }[];
  collapsed: ReadonlySet<string>;
}

export interface State {
  /** False until we know whether a project opens at launch, so the welcome screen doesn't flash. */
  started: boolean;
  project: ProjectInfo | null;
  recents: ProjectInfo[];
  folders: ReadonlyMap<string, Folder>;
  open: ReadonlySet<string>;
  /** The row the keyboard is on. */
  cursor: string | null;
  tabs: Tab[];
  active: string | null;
  files: ReadonlyMap<string, FileInfo>;
  /** Where to jump in the active file. A new object each time, so the same spot can be revisited. */
  target: Target | null;
  sidebar: 'files' | 'search';
  sidebarOpen: boolean;
  sidebarWidth: number;
  picker: 'files' | 'line' | 'projects' | null;
  search: SearchState;
  fontSize: number;
  wrap: boolean;
}

export const emptySearch: SearchState = {
  query: '',
  regex: false,
  matchCase: false,
  status: 'idle',
  error: null,
  limited: false,
  files: [],
  collapsed: new Set(),
};

interface Preferences {
  sidebarOpen: boolean;
  sidebarWidth: number;
  fontSize: number;
  wrap: boolean;
}

function load<T>(key: string, fallback: T): T {
  try {
    return { ...fallback, ...(JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<T>) };
  } catch {
    return fallback;
  }
}

const preferences = load<Preferences>('preferences', { sidebarOpen: true, sidebarWidth: 264, fontSize: 13, wrap: false });

export const useStore = create<State>()(() => ({
  started: false,
  project: null,
  recents: [],
  folders: new Map<string, Entry[]>(),
  open: new Set<string>(),
  cursor: null,
  tabs: [],
  active: null,
  files: new Map(),
  target: null,
  sidebar: 'files',
  picker: null,
  search: emptySearch,
  ...preferences,
}));

/** What to bring back when a project is opened again. */
export interface Remembered {
  tabs: string[];
  active: string | null;
  open: string[];
}
const rememberedKey = (root: string) => `project:${root}`;
export const recall = (root: string) => load<Remembered>(rememberedKey(root), { tabs: [], active: null, open: [] });

let saveTimer: ReturnType<typeof setTimeout> | undefined;
useStore.subscribe((state) => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const { sidebarOpen, sidebarWidth, fontSize, wrap, project, tabs, active, open } = state;
    localStorage.setItem('preferences', JSON.stringify({ sidebarOpen, sidebarWidth, fontSize, wrap } satisfies Preferences));
    if (project) {
      const remembered: Remembered = { tabs: tabs.map((tab) => tab.path), active, open: [...open].slice(0, 500) };
      localStorage.setItem(rememberedKey(project.root), JSON.stringify(remembered));
    }
  }, 300);
});
