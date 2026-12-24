import type { Entry, ProjectInfo, ProjectSettings, SearchError, SearchMatch } from '@shared/api';
import type { FollowState, Question, StepText } from '@shared/follow';
import { readGuide, type Guide } from '@shared/guide';
import type { Language, Trouble } from '@shared/words';
import { create } from 'zustand';
import type { Target } from './documents';
import type { Unseen } from './sight';
import type { Folder } from './tree';

export type FileInfo =
  | { kind: 'text'; size: number; shown: number; lines: number }
  | { kind: 'image'; url: string; size: number }
  | { kind: 'binary'; size: number }
  | { kind: 'missing' }
  | { kind: 'forbidden' }
  | { kind: 'busy' }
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
  error: SearchError | null;
  limited: boolean;
  files: { path: string; matches: SearchMatch[] }[];
  collapsed: ReadonlySet<string>;
}

/** A question about a step, and the answer as it comes in. */
export interface Asked extends Question {
  answer: string;
  done: boolean;
  error?: Trouble;
}

export interface State {
  /** Only so that the window draws again in another one. words() knows it too. */
  language: Language;
  /** False until we know whether a project opens at launch, so the welcome screen doesn't flash. */
  started: boolean;
  project: ProjectInfo | null;
  recents: ProjectInfo[];
  projectSettings: ProjectSettings;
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
  /** The dialog on top of everything. */
  picker: 'files' | 'line' | 'projects' | 'guide' | null;
  /** What someone chose last, in any project. A new project starts from there. */
  lastGuide: Guide | null;
  search: SearchState;
  fontSize: number;
  wrap: boolean;
  /** Null until we know. */
  connected: boolean | null;
  /** Why connecting failed. */
  connectError: Trouble | null;
  follow: FollowState;
  /** Shows the list of all steps next to the code. */
  listOpen: boolean;
  /** Hex, the wizard, stands by the explanations. */
  hex: boolean;
  /** Someone closed the invitation to connect Claude Code. The list of steps still has it. */
  inviteClosed: boolean;
  /** Claude Code was connected a moment ago, and there is no step to show yet. */
  justConnected: boolean;
  /** The step on screen. Its change covers the open file until someone picks a file. */
  step: {
    id: string;
    text: StepText | null;
    /** True until all of the change is on screen. */
    typing: boolean;
    /** The agent moved on to another file with it, so the file's name comes first. */
    arrives: boolean;
    /** Where the part of it is that wasn't on screen yet, in the code and in the cloud. */
    unseen: { code: Unseen; cloud: Unseen };
    /** How many times the countdown went on to such a part. */
    looks: number;
  } | null;
  /** The new file that the agent is about to make. It has a place in the tree before it exists. */
  coming: string | null;
  /** The prompt that ended last, until the next one starts. Once its closing words were on screen, they don't come up by themselves again. */
  ended: { turn: string; seen: boolean } | null;
  /** The step that someone wants to stay at, so it doesn't go ahead by itself. */
  stay: string | null;
  /** How far Hex is with what he says about a step. It is over when he told all of it, and then someone can open the cloud to read it. */
  talks: Readonly<Record<string, { at: number; over?: 'told' | 'open' }>>;
  /** The lines selected in that change. */
  selected: Question['lines'] | null;
  asked: Asked[];
}

export const emptyFollow = {
  follow: { turns: [] } as FollowState,
  step: null,
  coming: null,
  ended: null,
  stay: null,
  talks: {},
  selected: null,
  asked: [],
};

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
  listOpen: boolean;
  hex: boolean;
  inviteClosed: boolean;
  lastGuide: Guide | null;
}

function load<T>(key: string, fallback: T): T {
  try {
    return { ...fallback, ...(JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<T>) };
  } catch {
    return fallback;
  }
}

const preferences = load<Preferences>('preferences', {
  sidebarOpen: true,
  sidebarWidth: 264,
  fontSize: 13,
  wrap: false,
  listOpen: false,
  hex: true,
  inviteClosed: false,
  lastGuide: null,
});

export const useStore = create<State>()(() => ({
  language: 'en',
  started: false,
  project: null,
  recents: [],
  projectSettings: {},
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
  connected: null,
  connectError: null,
  justConnected: false,
  ...emptyFollow,
  ...preferences,
  lastGuide: readGuide(preferences.lastGuide) ?? null,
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
    const { sidebarOpen, sidebarWidth, fontSize, wrap, listOpen, hex, inviteClosed, lastGuide, project, tabs, active, open } = state;
    const preferences: Preferences = { sidebarOpen, sidebarWidth, fontSize, wrap, listOpen, hex, inviteClosed, lastGuide };
    localStorage.setItem('preferences', JSON.stringify(preferences));
    if (project) {
      const remembered: Remembered = { tabs: tabs.map((tab) => tab.path), active, open: [...open].slice(0, 500) };
      localStorage.setItem(rememberedKey(project.root), JSON.stringify(remembered));
    }
  }, 300);
});
