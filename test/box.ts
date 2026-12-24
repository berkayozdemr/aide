import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** What the tests need to be on their own, away from your Claude Code and your AIDE. */

export const onWindows = process.platform === 'win32';

/** A folder that is a home of its own. Its path is short because a socket's can't be long. Windows has no /tmp, and no sockets. */
export const makeBox = () => realpathSync.native(mkdtempSync(onWindows ? join(tmpdir(), 'aide-') : '/tmp/aide-'));
/** On Windows a file can't go as long as someone still looks at it, such as a process that is just ending. */
export const removeBox = (box: string) => rmSync(box, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
/** Windows looks for the home folder under the second name. */
export const homeIn = (box: string) => ({ HOME: box, USERPROFILE: box, SHELL: '/bin/sh' });

export interface Hook {
  command: string;
  args?: string[];
}
/** The hook that AIDE put in the settings. */
export const hookIn = (box: string): Hook => JSON.parse(readFileSync(join(box, '.claude/settings.json'), 'utf8')).hooks.PreToolUse[0].hooks[0];

/** Runs a hook the way Claude Code would, and tells what it prints. */
export function runHook({ command, args }: Hook, box: string, input: object, more: NodeJS.ProcessEnv = {}) {
  const options = { env: { ...process.env, ...homeIn(box), ...more }, detached: !onWindows, windowsHide: true };
  const child = args ? spawn(command, args, options) : spawn('sh', ['-c', command], options);
  let output = '';
  let settled = false;
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => (output += chunk));
  // Without AIDE, the hook ends before it has read this.
  child.stdin.on('error', () => {});
  child.stdin.end(JSON.stringify(input));
  const printed = new Promise<string>((done) => child.on('close', () => ((settled = true), done(output))));
  return {
    printed,
    waiting: () => !settled,
    /** Someone pressed Esc in Claude Code. */
    interrupt: () => void (onWindows ? spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f']) : process.kill(-child.pid!, 'SIGKILL')),
  };
}
