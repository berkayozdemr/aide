import { readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Step, StepText } from '@shared/follow';
import { NOTE } from './guide';
import { insideProject } from './paths';
import { changesFiles } from './shell';

/** Turns what the agent is about to do into something a person can read. */

type Input = Record<string, unknown>;
const text = (value: unknown) => (typeof value === 'string' ? value : '');
const lastPart = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
export const isEdit = (tool: string) => EDIT_TOOLS.has(tool);
export const editedFile = (input: Input) => text(input['file_path']) || text(input['notebook_path']);

/** A step that isn't an edit. */
export function describeTool(tool: string, input: Input): Pick<Step, 'kind' | 'label' | 'command' | 'asks'> {
  const look = (label: string) => ({ kind: 'look' as const, label });
  const other = (label: string) => ({ kind: 'other' as const, label });
  switch (tool) {
    case 'Bash':
    case 'PowerShell':
    case 'Monitor':
      return { kind: 'command', label: text(input['description']) || 'Runs a command', command: text(input['command']) };
    case 'Read':
      return look(lastPart(text(input['file_path'])));
    case 'Glob':
    case 'Grep':
      return look(`“${text(input['pattern'])}”`);
    case 'WebFetch':
      return look(text(input['url']));
    case 'WebSearch':
      return look(`“${text(input['query'])}”`);
    case 'Agent':
    case 'Task':
      return other(`Hands work to a helper: ${text(input['description'])}`);
    case 'AskUserQuestion':
      return { ...other('Asks you something in Claude Code'), asks: true };
    case 'ExitPlanMode':
      return { ...other('Shows you a plan in Claude Code'), asks: true };
    case 'TodoWrite':
    case 'TaskCreate':
    case 'TaskUpdate':
      return other('Updates its to-do list');
    default: {
      if (!tool.startsWith('mcp__')) return other(`Uses ${tool}`);
      const label = `Uses ${tool.split('__').slice(1).join(': ')}`;
      return pathsToChange(tool, input).length > 0 ? { kind: 'command', label, command: writeOut(input) } : other(label);
    }
  }
}

/** Whether a command, or a tool of a server that someone added to Claude Code, changes files. */
export function changesProject(tool: string, input: Input, root: string, cwd: string): boolean {
  if (tool.startsWith('mcp__')) return pathsToChange(tool, input).some((path) => insideProject(root, resolve(root, path)) !== null);
  const inside = insideProject(root, cwd);
  return changesFiles(text(input['command']), { root, cwd: inside === null ? cwd : join(root, inside), read: readScript });
}

const LARGEST_SCRIPT = 200_000;
function readScript(path: string): string | null {
  try {
    const info = statSync(path);
    return info.isFile() && info.size <= LARGEST_SCRIPT ? readFileSync(path, 'utf8') : null;
  } catch {
    return null;
  }
}

const CHANGES = /_(multi)?(write|edit|create|update|delete|remove|move|rename|replace|append|insert|patch|modify|copy|save|apply|format|reformat|refactor)(_|$)/;
const PATHS = /(path|file|filename|dir|directory|folder|source|destination|uri)s?$/i;

/** The files that a server's tool is asked to change, going by its name and by what it is given. */
function pathsToChange(tool: string, input: Input): string[] {
  const name = `_${tool.split('__').slice(2).join('_')}`.replace(/([a-z])([A-Z])/g, '$1_$2').replaceAll('-', '_').toLowerCase();
  // Files in a repository on a website are something else.
  if (!CHANGES.test(name) || 'owner' in input || 'repo' in input) return [];
  const find = (key: string, value: unknown): string[] => {
    if (Array.isArray(value)) return value.flatMap((one) => find(key, one));
    if (typeof value === 'object' && value) return Object.entries(value).flatMap(([inner, one]) => find(inner, one));
    if (typeof value !== 'string' || !PATHS.test(key) || !value || value.includes('\n')) return [];
    if (value.startsWith('file://')) return [fileURLToPath(value)];
    return value.includes('://') ? [] : [value];
  };
  return find('', input);
}

const writeOut = (input: Input) =>
  Object.entries(input)
    .map(([key, value]) => {
      const written = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
      return `${key}:${written.includes('\n') ? '\n' : ' '}${written}`;
    })
    .join('\n');

/**
 * Files that change how Claude Code, git or other tools behave, most of them hidden. Claude Code guards these itself:
 * https://code.claude.com/docs/en/permission-modes#protected-paths
 */
export const isGuarded = (path: string) =>
  /(^|\/)(\.|(bunfig\.toml|lefthook\.ya?ml|(gradle|maven)-wrapper\.properties|pyrightconfig\.json)$)/i.test(path);

const unix = (value: string) => value.replaceAll('\r\n', '\n');

/** Works out the file as it will be. `current` is null for a file that does not exist or can't be read as text. */
export function previewEdit(tool: string, input: Input, path: string, current: string | null): StepText {
  const before = unix(current ?? '');
  if (tool === 'Write') return { path, before, after: unix(text(input['content'])), partial: false };
  if (tool === 'NotebookEdit') return { path, before: '', after: unix(text(input['new_source'])), partial: true };

  const edits = tool === 'MultiEdit' && Array.isArray(input['edits']) ? (input['edits'] as Input[]) : [input];
  let after = before;
  for (const edit of edits) {
    const [from, to] = [unix(text(edit['old_string'])), unix(text(edit['new_string']))];
    if (from === '' && after === '') after = to;
    else if (from !== '' && after.includes(from)) {
      after = edit['replace_all'] ? after.replaceAll(from, () => to) : after.replace(from, () => to);
    } else {
      // The agent's text differs slightly from the file, such as in its quotes. Show just the part it named.
      return {
        path,
        before: edits.map((one) => unix(text(one['old_string']))).join('\n\n'),
        after: edits.map((one) => unix(text(one['new_string']))).join('\n\n'),
        partial: true,
      };
    }
  }
  return { path, before, after, partial: false };
}

/** Longest texts compared line by line. Past this, every line between the first and last change counts. */
const MOST_COMPARED = 4_000_000;

export function countChanges(before: string, after: string): { added: number; removed: number } {
  const lines = (value: string) => (value === '' ? [] : value.replace(/\n$/, '').split('\n'));
  let [a, b] = [lines(before), lines(after)];
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  a = a.slice(start, a.length - end);
  b = b.slice(start, b.length - end);
  if (a.length * b.length > MOST_COMPARED) return { added: b.length, removed: a.length };

  // The longest run of lines both sides share, one row of the table at a time.
  let row = new Uint32Array(b.length + 1);
  for (const line of a) {
    const next = new Uint32Array(b.length + 1);
    for (let j = 0; j < b.length; j++) next[j + 1] = line === b[j] ? row[j]! + 1 : Math.max(row[j + 1]!, next[j]!);
    row = next;
  }
  const same = row[b.length]!;
  return { added: b.length - same, removed: a.length - same };
}

/** More changed lines than this is hard to take in at once. */
export const MOST_LINES_PER_STEP = 60;

export const askForSmaller = (lines: number) =>
  `AIDE held this change back because it touches ${lines} lines at once, and the user reads every change before it is made. Split it into steps of one function, component or block each, about 40 lines at most, starting with the smallest piece that makes sense by itself. Say What and Why before each one. If it can't sensibly be split, send the same change again and it will be shown as it is.`;

/** Sent back with a change that came without a note. */
export const ASK_FOR_NOTE = `AIDE held this change back because no note came with it, and the user reads what each change does and why before it is made. Write the note as ordinary text in your reply, in the user's language with the two labels in English, and then send the same change again:
${NOTE}`;
