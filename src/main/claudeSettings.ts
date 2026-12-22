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
const COMMAND = `s="$HOME/${SOCKET}"; [ -S "$s" ] && curl -q -s --noproxy '*' --unix-socket "$s" -H 'Content-Type: application/json' --data-binary @- http://aide/ || true`;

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

export function withHooks(settings: Json): Json {
  const clean = withoutHooks(settings);
  const hooks: Json = isObject(clean['hooks']) ? { ...clean['hooks'] } : {};
  for (const event of EVENTS) {
    const pause = event === 'PreToolUse' ? { timeout: LONGEST_PAUSE_SECONDS, statusMessage: 'Waiting for Next in AIDE' } : {};
    const before = Array.isArray(hooks[event]) ? hooks[event] : [];
    hooks[event] = [...before, { hooks: [{ type: 'command', command: COMMAND, ...pause }] }];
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
  if (!isObject(settings)) throw new Error('it does not hold a JSON object');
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

/** Returns what went wrong, or null. A file that can't be understood is left alone. */
export function setConnected(on: boolean): string | null {
  try {
    const { settings, indent } = readSettings();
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
    writeFileSync(draft, JSON.stringify(on ? withHooks(settings) : withoutHooks(settings), null, indent) + '\n', { mode });
    renameSync(draft, file);
    return null;
  } catch (error) {
    return `AIDE couldn’t change ${settingsPath()}: ${(error as Error).message}`;
  }
}
