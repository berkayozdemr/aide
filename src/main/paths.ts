import { homedir } from 'node:os';
import { basename, dirname, resolve, sep } from 'node:path';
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

export function describeProject(root: string, home = homedir()): ProjectInfo {
  const parent = dirname(root);
  const location = parent === home || parent.startsWith(home + sep) ? '~' + parent.slice(home.length) : parent;
  return { root, name: basename(root) || root, location };
}

export const toPosix = (path: string) => (sep === '/' ? path : path.split(sep).join('/'));
