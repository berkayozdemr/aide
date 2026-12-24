import { realpathSync, statSync } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, resolve } from 'node:path';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  protocol,
  screen,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron';
import type { ProjectInfo, ProjectSettings, SearchOptions } from '@shared/api';
import type { Question } from '@shared/follow';
import { ALL_LANGUAGES, readLanguage, spoken, words, wordsIn, type Language } from '@shared/words';
import { Asker, writePrompt } from './ask';
import { isConnected, refreshHooks, setConnected } from './claudeSettings';
import { Follower, FollowHub } from './follower';
import { listenForHooks } from './hookServer';
import { chooseLanguage, languageOfNotes, speakChosen } from './language';
import { removeAllExtras } from './lessons';
import { buildMenu } from './menu';
import { mayRun, type Hello, type Welcome } from './oneCopy';
import { describeProject, resolveInside } from './paths';
import { IMAGE_TYPES, Project } from './project';
import { listFiles, Searcher } from './ripgrep';
import { forgetProject, projectSettings, saveProjectSettings, saveSettings, settings } from './settings';

const RENDERER = join(import.meta.dirname, '../renderer');
const DEV_URL = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL'];

const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: aide-file:",
  "font-src 'self' data:",
  "connect-src 'self' data:",
  "worker-src 'self'",
].join('; ');

const MIME: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
};

protocol.registerSchemesAsPrivileged([
  { scheme: 'aide', privileges: { standard: true, secure: true, supportFetchAPI: true } },
  { scheme: 'aide-file', privileges: { standard: true, secure: true } },
]);

// The window shows nothing from the internet. Outside a Mac, Chromium would still get a dictionary from Google at the first start.
if (!DEV_URL) app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND');

/** Another build can be put where the last one was. Inside a package, Electron makes up when files changed, so this asks about the package itself. */
const packedAt = () => (createRequire(import.meta.url)('original-fs') as typeof import('node:fs')).statSync(app.getAppPath()).mtimeMs;
/** The path that started it can be written in many ways on Windows, such as with other capitals. */
function programPath(): string {
  try {
    return realpathSync.native(process.execPath);
  } catch {
    return process.execPath;
  }
}
/** A build in development is always a new one. */
const BUILD = app.isPackaged ? `${packedAt()} ${programPath()}` : `${DEV_URL ? process.pid : statSync(import.meta.filename).mtimeMs} ${import.meta.filename}`;

/** What each window has open, by its web contents id. */
const sessions = new Map<number, { project: Project; searcher: Searcher; follower: Follower; asker: Asker }>();
/** Folders passed on the command line or dropped on the dock icon, waiting for a window. */
const queued = new Map<number, string>();
let nextProjectId = 1;

function sessionOf(event: IpcMainEvent | IpcMainInvokeEvent) {
  const session = sessions.get(event.sender.id);
  if (!session) throw new Error('No project is open');
  return session;
}

function closeSession(id: number): void {
  const session = sessions.get(id);
  session?.searcher.cancel();
  session?.project.close();
  session?.follower.close();
  session?.asker.cancel();
  sessions.delete(id);
}

const waitsIn = (window: BrowserWindow) => !window.isDestroyed() && !!sessions.get(window.webContents.id)?.follower.waits;
/** Questions without an answer yet. Whoever wants to know in the meantime waits for the same one. */
const questions = new Map<BrowserWindow, Promise<boolean>>();
/** Everyone was asked, so windows close without another word. */
let leaving = false;
/** Stops listening to Claude Code. */
let hangUp: (() => void) | undefined;

/** Whether a window can let go of its project. Asks when a change there still waits for Next. */
async function mayLeave(window: BrowserWindow, reason = ''): Promise<boolean> {
  if (leaving || !waitsIn(window)) return true;
  if (!questions.has(window)) questions.set(window, askToLeave(window, reason).finally(() => questions.delete(window)));
  return questions.get(window)!;
}

async function askToLeave(window: BrowserWindow, reason: string): Promise<boolean> {
  bringUp(window);
  // Nobody reads behind a dialog, so the countdown doesn't let the change go in the meantime.
  window.webContents.send('command', 'stay');
  // Once nothing waits there any more, the window can close under its question. Then nobody is left to answer it.
  const closed = new Promise<boolean>((done) => window.once('closed', () => done(true)));
  const answer = dialog.showMessageBox(window, {
    type: 'warning',
    message: words().dialog.waits,
    detail: [reason, words().dialog.waitsHint].filter(Boolean).join(' '),
    buttons: [words().dialog.stay, words().dialog.leave],
    defaultId: 0,
    cancelId: 0,
    // Two buttons on Windows too, and not two large links.
    noLink: true,
  });
  return Promise.race([answer.then(({ response }) => response === 1), closed]);
}

async function mayQuit(reason?: string): Promise<boolean> {
  const asked = new Set<BrowserWindow>();
  // A change can come in for another window while someone thinks about the first.
  const next = () => BrowserWindow.getAllWindows().find((window) => waitsIn(window) && !asked.has(window));
  for (let window = next(); window; window = next()) {
    if (!(await mayLeave(window, reason))) return false;
    asked.add(window);
  }
  return (leaving = true);
}

function bringUp(window: BrowserWindow): void {
  if (window.isMinimized()) window.restore();
  window.show();
}

/** Claude Code's steps only show up in one window of a project, so an open one comes to the front instead of getting a second. */
const windowWith = (root: string) =>
  BrowserWindow.getAllWindows().find((window) => !window.isDestroyed() && root === (sessions.get(window.webContents.id)?.project.root ?? queued.get(window.webContents.id)));

/** Some virtual drives on Windows can't tell where a path really leads. */
const realFolder = (path: string) => realpath(path).catch(() => resolve(path));

async function openProject(window: BrowserWindow, path: string): Promise<ProjectInfo | null> {
  // Something dropped here can come from another program and not be a file at all.
  if (!path) return null;
  const root = await realFolder(path);
  if (!(await stat(root).catch(() => null))?.isDirectory()) return null;
  const contents = window.webContents;
  const open = sessions.get(contents.id);
  if (open?.project.root === root) return open.project.info;
  const other = windowWith(root);
  if (other) {
    bringUp(other);
    return null;
  }
  if (!(await mayLeave(window)) || window.isDestroyed()) return null;
  closeSession(contents.id);
  const send = (channel: string, payload: unknown) => {
    if (!contents.isDestroyed()) contents.send(channel, payload);
  };
  const project = new Project(`p${nextProjectId++}`, root, (paths) => send('changed', paths));
  const follower = new Follower(
    root,
    () => {
      send('follow', follower.state);
      // Windows keeps the button in the taskbar lit until someone comes.
      if (!follower.waits && !window.isDestroyed()) window.flashFrame(false);
    },
    ({ check }) => {
      // Bounces the dock icon once, for someone who is looking at another app. With a countdown only a warning needs them.
      if (!window.isDestroyed() && !window.isFocused() && (check || !projectSettings(root).countdown)) window.flashFrame(true);
    },
    () => projectSettings(root).guide,
    languageOfNotes,
  );
  sessions.set(contents.id, {
    project,
    searcher: new Searcher(root, (batch) => send('search', batch)),
    follower,
    asker: new Asker((answer) => send('answer', answer)),
  });
  saveSettings({
    recents: [root, ...settings().recents.filter((recent) => recent !== root)].slice(0, 12),
    lastProject: root,
  });
  window.setTitle(project.info.name);
  if (process.platform === 'darwin') window.setRepresentedFilename(root);
  return project.info;
}

/**
 * A folder on a computer that is out of reach can take very long to say so. It stays in the list. They are looked up one after
 * another, because Node only looks up four things at a time, and a project that is there shouldn't have to wait.
 */
const RECENTS_MS = 1_000;
const there = new Map<string, boolean>();
let lookingUp: Promise<void> | undefined;
async function lookUpRecents(): Promise<void> {
  for (const root of settings().recents) there.set(root, await stat(root).then((info) => info.isDirectory(), () => false));
}
async function listRecents(): Promise<ProjectInfo[]> {
  lookingUp ??= lookUpRecents().finally(() => (lookingUp = undefined));
  await Promise.race([lookingUp, new Promise((done) => setTimeout(done, RECENTS_MS))]);
  return settings().recents.filter((root) => there.get(root) ?? true).map((root) => describeProject(root));
}

/** Where the last window was, unless nobody could take hold of it there, because a screen is gone. */
function lastPlace(): { x?: number; y?: number } {
  const { bounds } = settings();
  if (!bounds) return {};
  const { workArea } = screen.getDisplayMatching(bounds);
  const across = Math.min(bounds.x + bounds.width, workArea.x + workArea.width) - Math.max(bounds.x, workArea.x);
  const down = bounds.y - workArea.y;
  return across > 100 && down > -10 && down < workArea.height - 100 ? { x: bounds.x, y: bounds.y } : {};
}

function createWindow(folder?: string): void {
  const others = BrowserWindow.getAllWindows().length;
  const saved = settings().bounds;
  const window = new BrowserWindow({
    width: saved?.width ?? 1280,
    height: saved?.height ?? 820,
    ...(others === 0 ? lastPlace() : {}),
    minWidth: 640,
    minHeight: 400,
    show: false,
    title: 'AIDE',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 14, y: 14 },
    // Nobody on Windows would think of pressing Alt to see it.
    autoHideMenuBar: process.platform !== 'win32',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#17191c' : '#ffffff',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  const contents = window.webContents;
  const { id } = contents;
  if (folder) queued.set(id, folder);

  // "ready-to-show" comes too early: the page is there, but the code that draws in it is still loading.
  const show = () => {
    clearTimeout(late);
    contents.ipc.removeListener('drawn', show);
    if (!window.isDestroyed()) window.show();
  };
  const late = setTimeout(show, 5000);
  contents.ipc.on('drawn', show);
  let sure = false;
  window.on('close', (event) => {
    saveSettings({ bounds: window.getNormalBounds() });
    if (sure || leaving || !waitsIn(window)) return;
    event.preventDefault();
    void mayLeave(window).then((yes) => {
      sure = yes;
      if (yes && !window.isDestroyed()) window.close();
    });
  });
  window.on('closed', () => closeSession(id));
  // Nothing else comes when Windows shuts down.
  window.on('session-end', () => {
    saveSettings({ bounds: window.getNormalBounds() });
    hangUp?.();
  });

  // The window only ever shows our own page. Links found in code open in the browser.
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event) => event.preventDefault());
  // Holding the shortcut for Next down sends it over and over. Only a press of its own may let a change go.
  contents.on('before-input-event', (event, { type, isAutoRepeat, key, meta, control, alt }) => {
    if (isAutoRepeat && key === 'Enter' && (meta || control)) event.preventDefault();
    // Outside a Mac, the menu only finds these two signs where an American keyboard has them.
    const size = process.platform !== 'darwin' && type === 'keyDown' && control && !alt && ({ '+': 'text-larger', '=': 'text-larger', '-': 'text-smaller' } as const)[key];
    if (!size) return;
    event.preventDefault();
    contents.send('command', size);
  });
  contents.on('context-menu', (_event, params) => {
    if (params.selectionText.trim() || params.isEditable) {
      Menu.buildFromTemplate([
        { role: 'copy', label: words().menu.copy },
        ...(params.isEditable ? [{ role: 'paste', label: words().menu.paste } as const] : []),
      ]).popup({ window });
    }
  });

  void window.loadURL(DEV_URL ?? 'aide://app/index.html');
}

const isFolder = (path: string) => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

/** Claude Code shows a few words of AIDE's in its own window. */
const renewClaudeCode = () => refreshHooks(words().inClaudeCode.waiting, ALL_LANGUAGES.map((one) => wordsIn(one).inClaudeCode.waiting));

/** Changes the language everywhere at once. Without one, AIDE goes by the computer's. Claude Code hears about it at its next step. */
function pickLanguage(language: Language | undefined): void {
  chooseLanguage(language);
  buildMenu(() => createWindow(), pickLanguage);
  renewClaudeCode();
  for (const window of BrowserWindow.getAllWindows()) if (!window.isDestroyed()) window.webContents.send('language', spoken());
}

function registerIpc(): void {
  const windowOf = (event: IpcMainEvent | IpcMainInvokeEvent) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window) throw new Error('The window is gone');
    return window;
  };

  ipcMain.handle('language', () => spoken());
  ipcMain.on('set-language', (_event, language: Language) => pickLanguage(readLanguage(language)));
  ipcMain.handle('initial-project', (event) => {
    // Reloading the page must bring back the same project.
    const open = sessions.get(event.sender.id);
    if (open) return open.project.info;
    const folder = queued.get(event.sender.id);
    queued.delete(event.sender.id);
    return folder ? openProject(windowOf(event), folder) : null;
  });
  ipcMain.handle('pick-folder', async (event) => {
    const window = windowOf(event);
    const { filePaths } = await dialog.showOpenDialog(window, {
      properties: ['openDirectory'],
      buttonLabel: words().dialog.open,
      // A Mac shows the one and Windows the other.
      message: words().dialog.chooseFolder,
      title: words().dialog.chooseFolder,
    });
    return filePaths[0] ? openProject(window, filePaths[0]) : null;
  });
  ipcMain.handle('open-folder', (event, path: string) => openProject(windowOf(event), path));
  ipcMain.handle('close-project', async (event) => {
    if (!(await mayLeave(windowOf(event)))) return false;
    closeSession(event.sender.id);
    saveSettings({ lastProject: null });
    windowOf(event).setTitle('AIDE');
    return true;
  });
  ipcMain.handle('recents', listRecents);
  ipcMain.handle('forget-recent', (_event, root: string) => {
    forgetProject(root);
    return listRecents();
  });
  ipcMain.handle('project-settings', (event) => projectSettings(sessionOf(event).project.root));
  ipcMain.on('change-project-settings', (event, change: ProjectSettings) => saveProjectSettings(sessionOf(event).project.root, change));
  ipcMain.handle('list', (event, dir: string) => sessionOf(event).project.list(dir));
  ipcMain.handle('read', (event, path: string) => sessionOf(event).project.read(path));
  ipcMain.handle('file-index', (event) => listFiles(sessionOf(event).project.root));
  ipcMain.on('search', (event, id: number, options: SearchOptions) => sessionOf(event).searcher.start(id, options));
  ipcMain.on('cancel-search', (event) => sessions.get(event.sender.id)?.searcher.cancel());
  ipcMain.handle('follow-state', (event) => sessionOf(event).follower.state);
  ipcMain.handle('is-connected', () => isConnected());
  ipcMain.handle('set-connected', (_event, on: boolean) => setConnected(on, words().inClaudeCode.waiting));
  ipcMain.handle('step-text', (event, id: string) => sessionOf(event).follower.text(id));
  ipcMain.on('next-step', (event, id: string, read: boolean) => {
    // Another change can come in behind an open question, and the countdown starts over for that one.
    if (!read && questions.has(windowOf(event))) event.sender.send('command', 'stay');
    else sessionOf(event).follower.next(id, read);
  });
  ipcMain.on('call-back', (event) => windowOf(event).flashFrame(true));
  ipcMain.on('fast-forward', (event, turn: string, on: boolean) => sessionOf(event).follower.fastForward(turn, on));
  ipcMain.on('ask', (event, question: Question) => {
    const { follower, asker } = sessionOf(event);
    const step = follower.state.turns.flatMap((turn) => turn.steps).find((one) => one.id === question.stepId);
    const conversation = follower.conversationOf(question.stepId);
    if (step && conversation) void asker.ask(question.id, writePrompt(question, step, follower.text(step.id), projectSettings(follower.root).guide, languageOfNotes()), conversation);
  });
  ipcMain.on('cancel-question', (event, id: number) => sessions.get(event.sender.id)?.asker.cancel(id));
  ipcMain.on('close-window', (event) => windowOf(event).close());
  ipcMain.on('show-menu', (event, path: string, dir: boolean, place?: { x: number; y: number }) => {
    const absolute = resolveInside(sessionOf(event).project.root, path);
    Menu.buildFromTemplate([
      {
        label: process.platform === 'darwin' ? words().menu.showInFinder : words().menu.showInFolder,
        click: () => (dir ? void shell.openPath(absolute) : shell.showItemInFolder(absolute)),
      },
      { type: 'separator' },
      { label: words().menu.copyPath, click: () => clipboard.writeText(absolute) },
      { label: words().menu.copyRelativePath, click: () => clipboard.writeText(path) },
    ]).popup({ window: windowOf(event), ...(place && { x: Math.round(place.x), y: Math.round(place.y) }) });
  });
}

function registerProtocols(): void {
  const notFound = () => new Response('Not found', { status: 404 });

  protocol.handle('aide', async (request) => {
    try {
      const file = resolveInside(RENDERER, '.' + decodeURIComponent(new URL(request.url).pathname));
      return new Response(new Uint8Array(await readFile(file)), {
        headers: {
          'content-type': MIME[extname(file)] ?? 'application/octet-stream',
          'content-security-policy': CONTENT_SECURITY_POLICY,
        },
      });
    } catch {
      return notFound();
    }
  });

  protocol.handle('aide-file', async (request) => {
    try {
      const url = new URL(request.url);
      const session = [...sessions.values()].find(({ project }) => project.id === url.hostname);
      const type = IMAGE_TYPES[extname(url.pathname).toLowerCase()];
      if (!session || !type) return notFound();
      const file = resolveInside(session.project.root, '.' + decodeURIComponent(url.pathname));
      return new Response(new Uint8Array(await readFile(file)), { headers: { 'content-type': type } });
    } catch {
      return notFound();
    }
  });
}

/** Folders dropped on the dock icon before the app is ready. */
const early: string[] = [];
let started = false;
app.on('open-file', (event, path) => {
  event.preventDefault();
  if (!isFolder(path)) return;
  if (started) void showFolder(path);
  else early.push(path);
});

async function showFolder(path: string): Promise<void> {
  const root = await realFolder(path);
  const window = windowWith(root);
  if (window) bringUp(window);
  else createWindow(root);
}

/** Another copy just started. The same build can do what it was asked for here, and any other build takes over. */
async function welcome({ build, folders }: Hello): Promise<Welcome> {
  app.focus({ steal: true });
  if (build === BUILD) {
    const [window] = BrowserWindow.getAllWindows();
    if (folders.length > 0) for (const folder of folders) await showFolder(folder);
    else if (window) bringUp(window);
    else createWindow(settings().lastProject ?? undefined);
    return { stays: true };
  }
  if (!(await mayQuit(words().dialog.otherVersion))) return { stays: true };
  // After the answer is out.
  setTimeout(() => app.quit(), 100);
  return { leaves: process.pid };
}

app.on('before-quit', (event) => {
  if (leaving || !BrowserWindow.getAllWindows().some(waitsIn)) return;
  event.preventDefault();
  void mayQuit().then((yes) => yes && app.quit());
});

void app.whenReady().then(async () => {
  const requested = process.argv
    .slice(app.isPackaged ? 1 : 2)
    .filter((argument) => !argument.startsWith('-'))
    .map((argument) => resolve(argument))
    .filter(isFolder);
  // The other copy saves its settings when it closes, so this comes before they are read.
  if (!(await mayRun({ build: BUILD, folders: [...early, ...requested] }, () => app.requestSingleInstanceLock()))) return app.quit();
  // Ctrl+C in the terminal that started it gets the same question as closing a window. Electron sets its own answer to these until it is ready.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => app.quit());

  nativeTheme.themeSource = settings().appearance;
  registerProtocols();
  registerIpc();
  speakChosen();
  buildMenu(() => createWindow(), pickLanguage);
  const hub = new FollowHub(() => [...sessions.values()].map(({ follower }) => follower));
  void removeAllExtras();
  renewClaudeCode();
  hangUp = listenForHooks((event, gone) => hub.handle(event, gone), welcome);
  app.on('will-quit', hangUp);

  const folders = [...early, ...requested];
  started = true;
  if (folders.length > 0) folders.forEach((folder) => createWindow(folder));
  else createWindow(settings().lastProject ?? undefined);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(settings().lastProject ?? undefined);
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
