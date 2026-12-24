import type { ChangedPaths, Command, FileContent, ProjectInfo, ProjectSettings, SearchBatch } from '@shared/api';
import type { Guide } from '@shared/guide';
import {
  dropAllDocuments,
  dropDocument,
  findInDocument,
  putDocument,
  setViewOptions,
  type Target,
} from './documents';
import { markIndexStale, refreshIndex, resetIndex } from './fileIndex';
import { forgetSteps, forwardRequest, forwardStep, goOn, leaveStep, lineNow, loadFollow, setConnected, stay } from './follow';
import { changePage } from './motion';
import { emptyFollow, emptySearch, recall, useStore, type FileInfo, type SearchState } from './store';
import { ancestorsOf, parentOf } from './text';
import type { Folder } from './tree';

const { aide } = window;
const get = useStore.getState;
const set = useStore.setState;

/* Projects */

/** Counts project switches, so a slow answer for the previous project is dropped. */
let generation = 0;

export async function start(): Promise<void> {
  const [project, recents] = await Promise.all([aide.initialProject(), aide.recents()]);
  set({ recents });
  if (project) await enterProject(project);
  set({ started: true });
}

export async function pickFolder(): Promise<void> {
  const project = await aide.pickFolder();
  if (project) await enterProject(project);
}

export async function openFolder(path: string): Promise<void> {
  const project = await aide.openFolder(path);
  if (project) await enterProject(project);
  else set({ recents: await aide.recents() });
}

export async function closeProject(): Promise<void> {
  if (!(await aide.closeProject())) return;
  const mine = ++generation;
  const recents = await aide.recents();
  if (mine !== generation) return;
  await changePage(() => {
    dropAllDocuments();
    forgetSteps();
    set({ ...blank, project: null, recents });
  });
}

export async function forgetRecent(root: string): Promise<void> {
  localStorage.removeItem(`project:${root}`);
  set({ recents: await aide.forgetRecent(root) });
}

export function changeProjectSettings(change: ProjectSettings): void {
  set({ projectSettings: { ...get().projectSettings, ...change } });
  aide.changeProjectSettings(change);
}

export function chooseGuide(guide: Guide): void {
  const talked = !!lineNow(get());
  changeProjectSettings({ guide });
  set({ lastGuide: guide });
  // The step only stayed for the dialog.
  if (!talked && lineNow(get())) set({ stay: null });
}

export const toggleCountdown = () => changeProjectSettings({ countdown: !get().projectSettings.countdown });

const blank = {
  projectSettings: {},
  folders: new Map<string, Folder>(),
  open: new Set<string>(),
  cursor: null,
  tabs: [],
  active: null,
  files: new Map<string, FileInfo>(),
  target: null,
  sidebar: 'files' as const,
  picker: null,
  search: emptySearch,
  ...emptyFollow,
};

async function enterProject(project: ProjectInfo): Promise<void> {
  const mine = ++generation;
  const before = recall(project.root);
  const enter = () => {
    dropAllDocuments();
    resetIndex();
    forgetSteps();
    set({ ...blank, project });
  };
  if (get().started) await changePage(enter);
  else enter();
  const [root, projectSettings] = await Promise.all([readFolder(''), aide.projectSettings()]);
  if (mine !== generation) return;
  // Whoever opens a project for the first time says who the explanations are for.
  set({ folders: new Map([['', root]]), projectSettings, ...(projectSettings.guide ? {} : { picker: 'guide' }) });
  void aide.recents().then((recents) => set({ recents }));
  void refreshIndex();
  void loadFollow();

  // Parents come before children, so a folder that is gone takes its children with it.
  const wanted = before.open.filter((path) => ancestorsOf(path).every((parent) => before.open.includes(parent)));
  const listed = await Promise.all(wanted.map(async (path) => [path, await readFolder(path)] as const));
  if (mine !== generation) return;
  const found = listed.filter(([, folder]) => Array.isArray(folder));
  set((state) => ({
    folders: new Map([...state.folders, ...found]),
    open: new Set([...state.open, ...found.map(([path]) => path)]),
  }));

  const tabs: string[] = [];
  const files = new Map<string, FileInfo>();
  for (const [path, content] of await Promise.all(
    before.tabs.slice(0, 20).map(async (path) => [path, await aide.read(path)] as const),
  )) {
    if (mine !== generation) return;
    if (content.kind === 'missing') continue;
    files.set(path, receive(path, content));
    tabs.push(path);
  }
  if (get().tabs.length > 0) return;
  const active = before.active && tabs.includes(before.active) ? before.active : (tabs[0] ?? null);
  set({ files, tabs: tabs.map((path) => ({ path, preview: false })), active, cursor: active });
}

/* Folders */

async function readFolder(path: string): Promise<Folder> {
  try {
    return await aide.list(path);
  } catch (error) {
    return { error: String(error) };
  }
}

export async function openInTree(path: string): Promise<void> {
  const mine = generation;
  let at = path;
  const loaded: [string, Folder][] = [];
  // A folder that holds nothing but one folder opens straight through, like src/main/java.
  for (;;) {
    const folder = await readFolder(at);
    loaded.push([at, folder]);
    const only = Array.isArray(folder) && folder.length === 1 ? folder[0] : undefined;
    if (!only?.dir || loaded.length > 20) break;
    at = `${at}/${only.name}`;
  }
  if (mine !== generation) return;
  set((state) => ({
    folders: new Map([...state.folders, ...loaded]),
    open: new Set([...state.open, ...loaded.map(([dir]) => dir)]),
  }));
}

export function closeInTree(path: string): void {
  set((state) => {
    const open = new Set(state.open);
    open.delete(path);
    return { open };
  });
}

export function toggleInTree(path: string): void {
  if (get().open.has(path)) closeInTree(path);
  else void openInTree(path);
}

export function collapseTree(): void {
  set({ open: new Set() });
}

/** Opens the folders above a file, so its row can be seen. `fresh` also reads the ones that are open, for a file that was just made. */
export async function revealInTree(path: string, fresh = false): Promise<void> {
  const mine = generation;
  // By the time the folders are read, someone can be somewhere else.
  if (!fresh) set({ cursor: path });
  const folders = ['', ...ancestorsOf(path)].filter((dir) => fresh || (dir !== '' && !get().open.has(dir)));
  const listed = await Promise.all(folders.map(async (dir) => [dir, await readFolder(dir)] as const));
  if (mine !== generation) return;
  // The folders of a new file may not be there yet.
  const found = listed.filter(([, folder]) => Array.isArray(folder));
  set((state) => ({
    folders: new Map([...state.folders, ...found]),
    open: new Set([...state.open, ...found.flatMap(([dir]) => (dir === '' ? [] : [dir]))]),
  }));
}

/* Files */

function receive(path: string, content: FileContent): FileInfo {
  if (content.kind !== 'text') return content;
  const { size, shown } = content;
  const { active, step } = get();
  // Someone who is looking at the file sees the change being typed.
  const watched = path === active && !step?.text;
  return { kind: 'text', size, shown, lines: putDocument(path, content.text, watched) };
}

let latestOpen = 0;

export async function openFile(path: string, how: { preview?: boolean; target?: Target } = {}): Promise<void> {
  const mine = generation;
  const ticket = ++latestOpen;
  const target = how.target ?? null;
  set({ cursor: path });

  // One that couldn't be read may be fine by now.
  if (!get().tabs.some((tab) => tab.path === path) || /^(busy|forbidden|error)$/.test(get().files.get(path)?.kind ?? '')) {
    const content = await aide.read(path);
    // Someone may have clicked on to another file while this one was loading.
    if (mine !== generation || ticket !== latestOpen) return;
    const info = receive(path, content);
    set((state) => ({ files: new Map(state.files).set(path, info) }));
  }

  const { tabs, active } = get();
  const existing = tabs.find((tab) => tab.path === path);
  let next = tabs;
  if (existing) {
    if (existing.preview && !how.preview) next = tabs.map((tab) => (tab === existing ? { path, preview: false } : tab));
  } else {
    const tab = { path, preview: how.preview ?? false };
    const reused = tab.preview ? tabs.findIndex((other) => other.preview) : -1;
    if (reused !== -1) {
      forget(tabs[reused]!.path);
      next = tabs.with(reused, tab);
    } else {
      const after = tabs.findIndex((other) => other.path === active);
      next = tabs.toSpliced(after === -1 ? tabs.length : after + 1, 0, tab);
    }
  }
  leaveStep();
  set({ tabs: next, active: path, target });
  await revealInTree(path);
}

function forget(path: string): void {
  dropDocument(path);
  set((state) => {
    const files = new Map(state.files);
    files.delete(path);
    return { files };
  });
}

export function keepTab(path: string): void {
  set((state) => ({ tabs: state.tabs.map((tab) => (tab.path === path ? { path, preview: false } : tab)) }));
}

export function selectTab(path: string): void {
  void openFile(path, { preview: get().tabs.find((tab) => tab.path === path)?.preview ?? false });
}

export function closeTab(path: string): void {
  const { tabs, active } = get();
  const index = tabs.findIndex((tab) => tab.path === path);
  if (index === -1) return;
  latestOpen++;
  const rest = tabs.toSpliced(index, 1);
  const next = active === path ? ((rest[index] ?? rest[index - 1])?.path ?? null) : active;
  set({ tabs: rest, active: next, target: null, ...(next ? { cursor: next } : {}) });
  forget(path);
}

function stepTab(by: number): void {
  const { tabs, active, step } = get();
  if (tabs.length < 2) return;
  const at = (path: string | null) => tabs.findIndex((tab) => tab.path === path);
  // Counts from the tab that is marked, which is the one of the step on screen when it has one.
  const covering = at(step?.text?.path ?? null);
  const index = covering === -1 ? at(active) : covering;
  selectTab(tabs[(index + by + tabs.length) % tabs.length]!.path);
}

/* Changes on disk */

export async function applyChanges(paths: ChangedPaths): Promise<void> {
  const mine = generation;
  markIndexStale();
  const { folders, tabs } = get();
  // macOS can report "é" as two characters where the folder listing has one.
  const files = paths && new Set(paths.map((path) => path.normalize()));
  const parents = paths && new Set(paths.map((path) => parentOf(path).normalize()));
  const touched = (path: string) => !files || files.has(path.normalize());
  const dirs = [...folders.keys()].filter((dir) => touched(dir) || parents!.has(dir.normalize()));
  const opened = tabs.map((tab) => tab.path).filter(touched);

  const [listed, contents] = await Promise.all([
    Promise.all(dirs.map(async (dir) => [dir, await readFolder(dir)] as const)),
    Promise.all(opened.map(async (path) => [path, await aide.read(path)] as const)),
  ]);
  if (mine !== generation) return;
  set((state) => {
    const nextFolders = new Map(state.folders);
    const open = new Set(state.open);
    for (const [dir, folder] of listed) {
      if (dir !== '' && !Array.isArray(folder)) {
        nextFolders.delete(dir);
        open.delete(dir);
      } else {
        nextFolders.set(dir, folder);
      }
    }
    const nextFiles = new Map(state.files);
    for (const [path, content] of contents) {
      if (state.tabs.some((tab) => tab.path === path)) nextFiles.set(path, receive(path, content));
    }
    return { folders: nextFolders, open, files: nextFiles };
  });
}

/* Search */

let searchId = 0;

export function setSearch(change: Partial<Pick<SearchState, 'query' | 'regex' | 'matchCase'>>): void {
  const search = { ...get().search, ...change };
  const id = ++searchId;
  if (!search.query) {
    aide.cancelSearch();
    set({ search: { ...emptySearch, regex: search.regex, matchCase: search.matchCase } });
    return;
  }
  // The last results stay up until the first new ones arrive, so the list doesn't blink on every letter.
  set({ search: { ...search, status: 'running', error: null } });
  aide.search(id, { query: search.query, regex: search.regex, matchCase: search.matchCase });
}

let answered = 0;

export function receiveSearch(batch: SearchBatch): void {
  if (batch.id !== searchId) return;
  const { search } = get();
  const first = answered !== batch.id;
  answered = batch.id;
  const files = [...(first ? [] : search.files), ...batch.files];
  if (batch.files.length > 0) files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  set({
    search: {
      ...search,
      files: mergeByPath(files),
      collapsed: first ? new Set() : search.collapsed,
      ...(batch.done ? { status: 'done', limited: batch.done.limited, error: batch.done.error ?? null } : { limited: false }),
    },
  });
}

function mergeByPath(files: SearchState['files']): SearchState['files'] {
  const merged: SearchState['files'] = [];
  for (const file of files) {
    const last = merged.at(-1);
    if (last?.path === file.path) merged[merged.length - 1] = { path: file.path, matches: [...last.matches, ...file.matches] };
    else merged.push(file);
  }
  return merged;
}

export function toggleSearchFile(path: string): void {
  set(({ search }) => {
    const collapsed = new Set(search.collapsed);
    if (!collapsed.delete(path)) collapsed.add(path);
    return { search: { ...search, collapsed } };
  });
}

/* View */

export function openGuide(): void {
  // Someone who changes the explanations isn't reading them. Hex waits for the dialog anyway.
  if (!lineNow(get())) stay();
  set({ picker: 'guide' });
}

const DEFAULT_FONT_SIZE = 13;

function setView(change: { fontSize?: number; wrap?: boolean }): void {
  set(change);
  const { fontSize, wrap } = get();
  setViewOptions({ fontSize, wrap });
}
setView({});

// The editor says why it can't be changed, so it needs to hear about another language.
useStore.subscribe(({ language }, before) => {
  if (language !== before.language) setView({});
});

const resize = (by: number) => setView({ fontSize: Math.min(28, Math.max(9, get().fontSize + by)) });

const LETS_GO: ReadonlySet<Command> = new Set(['next-step', 'forward-step', 'forward-request']);

export function runCommand(command: Command): void {
  const { project, active, files, sidebar, sidebarOpen } = get();
  if (command === 'open-folder') return void pickFolder();
  if (command === 'close-tab') {
    if (get().step?.text) leaveStep();
    else if (active) closeTab(active);
    else aide.closeWindow();
    return;
  }
  if (command === 'toggle-hex') return set({ hex: !get().hex });
  if (!project) return;
  if (LETS_GO.has(command)) {
    // The dialog is in front of the step.
    if (get().picker) return;
    // Someone who writes a question wants to send that.
    const { activeElement: input } = document;
    if (input instanceof HTMLInputElement && input.id === 'step-question' && input.value.trim()) return input.form!.requestSubmit();
  }
  switch (command) {
    case 'close-project':
      return void closeProject();
    case 'quick-open':
      return set((state) => ({ picker: state.picker === 'files' ? null : 'files' }));
    case 'next-tab':
      return stepTab(1);
    case 'previous-tab':
      return stepTab(-1);
    case 'find':
      // The file can't be seen while a step covers it.
      return get().step?.text ? undefined : findInDocument();
    case 'go-to-line':
      return active && files.get(active)?.kind === 'text' ? set({ picker: 'line' }) : undefined;
    case 'search':
      set({ sidebar: 'search', sidebarOpen: true, picker: null });
      return void requestAnimationFrame(() => document.querySelector<HTMLInputElement>('#search-query')?.select());
    case 'show-files':
      return set({ sidebar: 'files', sidebarOpen: !(sidebarOpen && sidebar === 'files') });
    case 'toggle-sidebar':
      return set({ sidebarOpen: !sidebarOpen });
    case 'toggle-steps':
      return set({ listOpen: !get().listOpen });
    case 'next-step':
      return goOn();
    case 'forward-step':
      return forwardStep();
    case 'forward-request':
      return forwardRequest();
    case 'stay':
      return stay();
    case 'toggle-countdown':
      return toggleCountdown();
    case 'explanations':
      return openGuide();
    case 'disconnect':
      return void setConnected(false);
    case 'toggle-wrap':
      return setView({ wrap: !get().wrap });
    case 'text-larger':
      return resize(1);
    case 'text-smaller':
      return resize(-1);
    case 'text-reset':
      return setView({ fontSize: DEFAULT_FONT_SIZE });
  }
}
