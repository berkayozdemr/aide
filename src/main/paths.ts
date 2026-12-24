import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { ProjectInfo } from '@shared/api';

/** Turns a project-relative path into an absolute one, and refuses anything outside the project. */
export function resolveInside(root: string, relative: string): string {
  const absolute = resolve(root, relative);
  const prefix = root.endsWith(sep) ? root : root + sep;
  if (absolute !== root && !absolute.startsWith(prefix)) {
    throw new Error(`Path is outside the project: ${relative}`);
  }
  return absolute;
}

/** Whether a relative path goes to somewhere else. On Windows there is none to another drive, so that one comes back whole. */
const leadsOut = (path: string) => path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path);

export function describeProject(root: string, home = homedir()): ProjectInfo {
  const parent = dirname(root);
  const inHome = relative(home, parent);
  const location = leadsOut(inHome) ? parent : `~${inHome && sep}${inHome}`;
  return { root, name: basename(root) || root, location };
}

export const toPosix = (path: string) => (sep === '/' ? path : path.split(sep).join('/'));

const hostOf = (path: string) => (sep === '/' ? undefined : /^[\\/]{2}(?:[?.][\\/]UNC[\\/])?([^\\/?.][^\\/]*)/i.exec(path)?.[1]?.toLowerCase());
/**
 * Whether a path such as \\server\share lies on another computer than the project. Just looking there takes seconds, and it tells
 * that computer who is asking. So AIDE doesn't, before anyone agreed to it.
 */
export const isElsewhere = (root: string, path: string) => (hostOf(path) ?? hostOf(root)) !== hostOf(root);

/**
 * The path relative to the project, or null when it lies outside. Follows links in the folders that exist. Only the system's
 * own way to do that also knows Windows' short names, such as BERKAY~1, and how a name is really written.
 */
export function insideProject(root: string, path: string): string | null {
  if (!path || isElsewhere(root, path)) return null;
  let folder = path;
  const missing: string[] = [];
  for (;;) {
    try {
      folder = realpathSync.native(folder);
      break;
    } catch {
      if (dirname(folder) === folder) break;
      missing.unshift(basename(folder));
      folder = dirname(folder);
    }
  }
  const inside = relative(root, join(folder, ...missing));
  return leadsOut(inside) ? null : toPosix(inside);
}
