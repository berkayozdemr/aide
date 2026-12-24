import { mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { ASK, LINE_WENT_DEAD, SOCKET } from './line';

/** Connects Claude Code to AIDE by adding hooks to the user's own Claude Code settings. */

const settingsPath = () => join(process.env['CLAUDE_CONFIG_DIR'] ?? join(homedir(), '.claude'), 'settings.json');

/**
 * Hands the event to AIDE and prints its reply. It always succeeds and stays silent when AIDE is closed, so Claude Code
 * then works as if this were not here. curl ignores the user's own curl settings and proxy.
 */
const SEND = `s="$HOME/${SOCKET}"; [ -S "$s" ] && curl -q -s --noproxy '*' --unix-socket "$s" -H 'Content-Type: application/json' --data-binary @- http://aide/`;

/** What older versions of AIDE put in the settings. */
const OLDER: unknown[] = [`${SEND} || true`];

const commandFor = (event: string) => (event === 'PreToolUse' ? `${SEND}; case $? in ${LINE_WENT_DEAD.join('|')}) echo '${JSON.stringify(ASK)}';; esac` : `${SEND} || true`);

/**
 * The same on Windows. With `args`, Claude Code starts the program itself, and not in Git Bash or PowerShell, whichever of
 * them it has. That is also much quicker. With /v:on, !USERPROFILE! can hold spaces and signs such as "&", without quotes that
 * would need quotes of their own here.
 */
const ON_WINDOWS = 'cd /d !USERPROFILE!\\.aide 2>nul && .\\hook.cmd';
const hookFor = (event: string): Json =>
  process.platform === 'win32'
    ? { type: 'command', command: join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'cmd.exe'), args: ['/d', '/v:on', '/c', `${ON_WINDOWS} ${event} || exit 0`] }
    : { type: 'command', command: commandFor(event) };

/** Someone may take a long break in the middle of a step. */
const LONGEST_PAUSE_SECONDS = 24 * 60 * 60;

const EVENTS = [
  'UserPromptSubmit',
  'MessageDisplay',
  'PreToolUse',
  'PostToolUse',
  'PostToolUseFailure',
  'Stop',
  'StopFailure',
  'Interrupt',
  'SessionEnd',
];

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const says = (hook: unknown, ...parts: string[]) =>
  isObject(hook) && [hook['command'], hook['args']].flat().some((text) => typeof text === 'string' && parts.every((part) => text.includes(part)));
const isForWindows = (hook: unknown) => says(hook, '.aide', 'hook.cmd');
/** Settings can also come along from a computer with another system. Those hooks do nothing here, or worse. */
const isOurs = (hook: unknown) => says(hook, SOCKET) || isForWindows(hook);
const worksHere = (hook: unknown) => (process.platform === 'win32' ? isForWindows(hook) : says(hook, SOCKET));

/** Takes AIDE's hooks out and leaves everything else as it was. */
export function withoutHooks(settings: Json): Json {
  if (!isObject(settings['hooks'])) return settings;
  const hooks: Json = {};
  for (const [event, groups] of Object.entries(settings['hooks'])) {
    if (!Array.isArray(groups)) {
      hooks[event] = groups;
      continue;
    }
    const kept = groups.flatMap((group: unknown) => {
      if (!isObject(group) || !Array.isArray(group['hooks']) || !group['hooks'].some(isOurs)) return [group];
      const others = group['hooks'].filter((hook) => !isOurs(hook));
      return others.length > 0 ? [{ ...group, hooks: others }] : [];
    });
    if (kept.length > 0 || groups.length === 0) hooks[event] = kept;
  }
  const { hooks: _, ...rest } = settings;
  return Object.keys(hooks).length > 0 ? { ...settings, hooks } : rest;
}

/** `waiting` is what Claude Code shows while a step waits in AIDE. */
export function withHooks(settings: Json, waiting = 'Waiting for Next in AIDE'): Json {
  const clean = withoutHooks(settings);
  const hooks: Json = isObject(clean['hooks']) ? { ...clean['hooks'] } : {};
  for (const event of EVENTS) {
    const pause = event === 'PreToolUse' ? { timeout: LONGEST_PAUSE_SECONDS, statusMessage: waiting } : {};
    const before = Array.isArray(hooks[event]) ? hooks[event] : [];
    hooks[event] = [...before, { hooks: [{ ...hookFor(event), ...pause }] }];
  }
  return { ...clean, hooks };
}

function readSettings(): { settings: Json; indent: string } {
  let text: string;
  try {
    text = readFileSync(settingsPath(), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { settings: {}, indent: '  ' };
    throw error;
  }
  // Some editors on Windows put a mark in front that JSON doesn't know.
  text = text.replace(/^\uFEFF/, '');
  const settings: unknown = text.trim() ? JSON.parse(text) : {};
  if (!isObject(settings)) throw new SyntaxError('Not an object');
  return { settings, indent: /^([ \t]+)"/m.exec(text)?.[1] ?? '  ' };
}

export function isConnected(): boolean {
  try {
    const { hooks } = readSettings().settings;
    if (!isObject(hooks) || !Array.isArray(hooks['PreToolUse'])) return false;
    return hooks['PreToolUse'].some((group: unknown) => isObject(group) && Array.isArray(group['hooks']) && group['hooks'].some(worksHere));
  } catch {
    return false;
  }
}

/**
 * Someone who connected an older AIDE gets the hooks of this one, in the same places. A hook that someone changed by hand stays
 * as it is. `waiting` is what it says from now on, in place of any of `saidBefore`, which are the same in other languages.
 */
export function renewHooks(settings: Json, waiting?: string, saidBefore: string[] = []): Json {
  if (!isObject(settings['hooks'])) return settings;
  const renewed = (hook: Json, event: string): Json => ({
    ...hook,
    ...(OLDER.includes(hook['command']) ? { command: commandFor(event) } : {}),
    ...(waiting && isOurs(hook) && saidBefore.includes(hook['statusMessage'] as string) ? { statusMessage: waiting } : {}),
  });
  const renew = (event: string, groups: unknown) => {
    if (!Array.isArray(groups) || !EVENTS.includes(event)) return groups;
    return groups.map((group: unknown) =>
      isObject(group) && Array.isArray(group['hooks']) ? { ...group, hooks: group['hooks'].map((hook) => (isObject(hook) ? renewed(hook, event) : hook)) } : group,
    );
  };
  return { ...settings, hooks: Object.fromEntries(Object.entries(settings['hooks']).map(([event, groups]) => [event, renew(event, groups)])) };
}

export function refreshHooks(waiting: string, saidBefore: string[]): void {
  if (isConnected()) change((settings) => renewHooks(settings, waiting, saidBefore));
}

interface Problem {
  is: 'settings' | 'settingsForbidden' | 'settingsNotJson' | 'homeElsewhere';
  file: string;
  reason: string;
}

/** Returns what went wrong, or null. */
export function setConnected(on: boolean, waiting?: string): Problem | null {
  // Windows' command prompt can't work in a folder such as \\server\ada, and the hook runs in it.
  if (on && process.platform === 'win32' && homedir().startsWith('\\\\')) return { is: 'homeElsewhere', file: homedir(), reason: '' };
  return change((settings) => (on ? withHooks(settings, waiting) : withoutHooks(settings)));
}

/** A file that can't be understood is left alone. */
function change(how: (settings: Json) => Json): Problem | null {
  try {
    const { settings, indent } = readSettings();
    const changed = how(settings);
    if (JSON.stringify(changed) === JSON.stringify(settings)) return null;
    let file = settingsPath();
    let mode = 0o600;
    try {
      // Some people keep their settings elsewhere and link to them. Write through the link.
      file = realpathSync(file);
      mode = statSync(file).mode & 0o777;
    } catch {
      mkdirSync(dirname(file), { recursive: true });
    }
    const draft = `${file}.aide-${process.pid}`;
    writeFileSync(draft, JSON.stringify(changed, null, indent) + '\n', { mode });
    replace(draft, file);
    return null;
  } catch (error) {
    const { code, message } = error as NodeJS.ErrnoException;
    const is = error instanceof SyntaxError ? 'settingsNotJson' : code === 'EACCES' || code === 'EPERM' ? 'settingsForbidden' : 'settings';
    return { is, file: settingsPath(), reason: message };
  }
}

/** Windows refuses this for as long as another program has the old file open, and Claude Code reads it now and then. */
function replace(draft: string, file: string): void {
  for (let tries = 1; ; tries++) {
    try {
      return renameSync(draft, file);
    } catch (error) {
      if (process.platform !== 'win32' || tries === 20) {
        rmSync(draft, { force: true });
        throw error;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}
