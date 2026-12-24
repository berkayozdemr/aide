import { mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

/** Connects Claude Code to AIDE by adding hooks to the user's own Claude Code settings. */

const SOCKET = '.aide/claude.sock';
export const socketPath = () => join(homedir(), SOCKET);
const settingsPath = () => join(process.env['CLAUDE_CONFIG_DIR'] ?? join(homedir(), '.claude'), 'settings.json');

/**
 * Hands the event to AIDE and prints its reply. It always succeeds and stays silent when AIDE is closed, so Claude Code
 * then works as if this were not here. curl ignores the user's own curl settings and proxy.
 */
const SEND = `s="$HOME/${SOCKET}"; [ -S "$s" ] && curl -q -s --noproxy '*' --unix-socket "$s" -H 'Content-Type: application/json' --data-binary @- http://aide/`;

/** When AIDE stops in the middle of a step, without a word, Claude Code asks about it. These are curl's codes for a line that went dead. */
const ASK = { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: 'AIDE stopped before anyone could look at this there.' } };
const LINE_WENT_DEAD = '18|52|55|56';

/** What older versions of AIDE put in the settings. */
const OLDER: unknown[] = [`${SEND} || true`];

const commandFor = (event: string) => (event === 'PreToolUse' ? `${SEND}; case $? in ${LINE_WENT_DEAD}) echo '${JSON.stringify(ASK)}';; esac` : `${SEND} || true`);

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
const isOurs = (hook: unknown) => isObject(hook) && typeof hook['command'] === 'string' && hook['command'].includes(SOCKET);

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
    hooks[event] = [...before, { hooks: [{ type: 'command', command: commandFor(event), ...pause }] }];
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
  const settings: unknown = text.trim() ? JSON.parse(text) : {};
  if (!isObject(settings)) throw new SyntaxError('Not an object');
  return { settings, indent: /^([ \t]+)"/m.exec(text)?.[1] ?? '  ' };
}

export function isConnected(): boolean {
  try {
    const { hooks } = readSettings().settings;
    if (!isObject(hooks) || !Array.isArray(hooks['PreToolUse'])) return false;
    return hooks['PreToolUse'].some((group: unknown) => isObject(group) && Array.isArray(group['hooks']) && group['hooks'].some(isOurs));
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
  is: 'settings' | 'settingsForbidden' | 'settingsNotJson';
  file: string;
  reason: string;
}

/** Returns what went wrong, or null. */
export const setConnected = (on: boolean, waiting?: string): Problem | null => change((settings) => (on ? withHooks(settings, waiting) : withoutHooks(settings)));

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
    renameSync(draft, file);
    return null;
  } catch (error) {
    const { code, message } = error as NodeJS.ErrnoException;
    const is = error instanceof SyntaxError ? 'settingsNotJson' : code === 'EACCES' || code === 'EPERM' ? 'settingsForbidden' : 'settings';
    return { is, file: settingsPath(), reason: message };
  }
}
