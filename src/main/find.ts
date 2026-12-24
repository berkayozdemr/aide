import { accessSync, constants, readFileSync, statSync } from 'node:fs';
import { delimiter, isAbsolute, join, resolve } from 'node:path';

const windows = process.platform === 'win32';

/** The folders in which a terminal looks for programs. On Windows the name of the variable can be written in any way. */
const searched = (env: NodeJS.ProcessEnv) => (Object.entries(env).find(([name, value]) => value && (windows ? name.toUpperCase() : name) === 'PATH')?.[1] ?? '').split(delimiter);

function runs(file: string): boolean {
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

/**
 * Finds a program by its name, as a whole path. On its own, Windows would first look in the folder that the program is to run
 * in. A project that someone only wants to read could then bring a git.exe along.
 */
export function findProgram(name: string, env: NodeJS.ProcessEnv = process.env, more: string[] = []): string | null {
  for (const folder of [...searched(env), ...more]) {
    if (!isAbsolute(folder)) continue;
    const file = join(folder, windows ? `${name}.exe` : name);
    if (runs(file)) return file;
    const behind = windows && programBehind(join(folder, `${name}.cmd`), name);
    if (behind) return behind;
  }
  return null;
}

/** npm puts a small script on the PATH that starts the program itself. Node doesn't run scripts, so this looks up what it starts. */
function programBehind(script: string, name: string): string | null {
  try {
    const [, path] = new RegExp(`"%(?:~dp0|dp0%)\\\\?([^"%]*\\\\${name}\\.exe)"`, 'i').exec(readFileSync(script, 'utf8')) ?? [];
    const file = path && resolve(script, '..', path);
    return file && runs(file) ? file : null;
  } catch {
    return null;
  }
}
