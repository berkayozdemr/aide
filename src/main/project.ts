import { execFile } from 'node:child_process';
import { existsSync, watch, type FSWatcher } from 'node:fs';
import { open, readdir, stat } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import type { ChangedPaths, Entry, FileContent, ProjectInfo } from '@shared/api';
import { sortEntries } from '@shared/entries';
import { decodeText } from './decode';
import { findProgram } from './find';
import { describeProject, resolveInside, toPosix } from './paths';

export const IMAGE_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
};

/** Files past this size show their first part only. */
export const MAX_TEXT_BYTES = 20 * 1024 * 1024;

/** The last two are what Windows keeps about a folder. Its own file windows hide them too. */
const HIDDEN = new Set(['.git', '.DS_Store', 'desktop.ini', 'Thumbs.db']);

/** One open folder: lists it, reads from it and reports what changes in it. */
export class Project {
  readonly info: ProjectInfo;
  private readonly watchers = new Map<string, FSWatcher>();
  private readonly pending = new Set<string>();
  private flushTimer: NodeJS.Timeout | undefined;
  /** macOS and Windows can watch a whole tree with one handle. On Linux we watch the folders on screen. */
  private readonly watchesTree = process.platform === 'darwin' || process.platform === 'win32';

  constructor(
    readonly id: string,
    readonly root: string,
    private readonly onChanged: (paths: ChangedPaths) => void,
  ) {
    this.info = describeProject(root);
    if (this.watchesTree) this.watchFolder('');
  }

  async list(dir: string): Promise<Entry[]> {
    const absolute = resolveInside(this.root, dir);
    const found = (await readdir(absolute, { withFileTypes: true })).filter((entry) => !HIDDEN.has(entry.name));
    const entries = await Promise.all(
      found.map(async (entry): Promise<Entry> => {
        if (!entry.isSymbolicLink()) return { name: entry.name, dir: entry.isDirectory() };
        const target = await stat(join(absolute, entry.name)).catch(() => null);
        return { name: entry.name, dir: target?.isDirectory() ?? false };
      }),
    );
    const ignored = await gitIgnored(absolute, entries);
    for (const entry of entries) if (ignored.has(entry.name)) entry.ignored = true;
    if (!this.watchesTree) this.watchFolder(dir);
    return sortEntries(entries);
  }

  async read(path: string): Promise<FileContent> {
    try {
      const absolute = resolveInside(this.root, path);
      const info = await stat(absolute);
      // Pipes and devices can block forever, so only regular files are opened.
      if (!info.isFile()) return { kind: 'binary', size: info.size };
      if (!this.watchesTree) this.watchFolder(toPosix(dirname(path)) === '.' ? '' : toPosix(dirname(path)));

      if (extname(path).toLowerCase() in IMAGE_TYPES) {
        const encoded = path.split('/').map(encodeURIComponent).join('/');
        return { kind: 'image', url: `aide-file://${this.id}/${encoded}?v=${info.mtimeMs}`, size: info.size };
      }

      const length = Math.min(info.size, MAX_TEXT_BYTES);
      const bytes = Buffer.allocUnsafe(length);
      const handle = await open(absolute, 'r');
      let filled = 0;
      try {
        while (filled < length) {
          const { bytesRead } = await handle.read(bytes, filled, length - filled, filled);
          if (bytesRead === 0) break;
          filled += bytesRead;
        }
      } finally {
        await handle.close();
      }
      const text = decodeText(bytes.subarray(0, filled), info.size > MAX_TEXT_BYTES);
      if (text === null) return { kind: 'binary', size: info.size };
      return { kind: 'text', text, size: info.size, shown: info.size > MAX_TEXT_BYTES ? filled : info.size };
    } catch (error) {
      const { code, message } = error as NodeJS.ErrnoException;
      if (code === 'ENOENT' || code === 'ENOTDIR') return { kind: 'missing' };
      if (code === 'EACCES' || code === 'EPERM') return { kind: 'forbidden' };
      if (code === 'EBUSY') return { kind: 'busy' };
      return { kind: 'error', message };
    }
  }

  close(): void {
    clearTimeout(this.flushTimer);
    for (const watcher of this.watchers.values()) watcher.close();
    this.watchers.clear();
  }

  private watchFolder(dir: string): void {
    if (this.watchers.has(dir)) return;
    try {
      const watcher = watch(join(this.root, dir), { recursive: this.watchesTree }, (_event, name) => {
        const path = name === null ? null : toPosix(join(dir, name.toString()));
        this.reportChange(path);
      });
      const drop = () => {
        watcher.close();
        this.watchers.delete(dir);
      };
      watcher.on('error', drop);
      this.watchers.set(dir, watcher);
    } catch {
      // A folder that can't be watched still opens; it just won't refresh by itself.
    }
  }

  private reportChange(path: string | null): void {
    if (path !== null && (path === '.git' || path.startsWith('.git/'))) return;
    this.pending.add(path ?? '');
    this.flushTimer ??= setTimeout(() => {
      this.flushTimer = undefined;
      const paths = [...this.pending];
      this.pending.clear();
      this.onChanged(paths.length > 2000 || paths.includes('') ? null : paths);
    }, 120);
  }
}

let git: string | null = null;

/** The names in `dir` that git ignores. Empty when the folder is not in a git repository. */
function gitIgnored(dir: string, entries: Entry[]): Promise<Set<string>> {
  if (entries.length === 0 || !isInRepository(dir)) return Promise.resolve(new Set());
  git ??= findProgram('git');
  if (!git) return Promise.resolve(new Set());
  const program = git;
  return new Promise((done) => {
    // The repository may be untrusted, so its config must not be able to start a program.
    const child = execFile(
      program,
      ['-c', 'core.fsmonitor=false', 'check-ignore', '-z', '--stdin'],
      { cwd: dir, maxBuffer: 64 * 1024 * 1024, timeout: 5000, windowsHide: true },
      (_error, stdout) => done(new Set(stdout.split('\0').filter(Boolean))),
    );
    child.stdin?.on('error', () => {});
    child.stdin?.end(entries.map((entry) => entry.name).join('\0'));
  });
}

function isInRepository(dir: string): boolean {
  for (let at = dir; ; at = dirname(at)) {
    if (existsSync(join(at, '.git'))) return true;
    if (dirname(at) === at) return false;
  }
}
