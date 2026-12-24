import { readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Doing, Step, StepText } from '@shared/follow';
import type { Language } from '@shared/words';
import { inLanguage, noteForm } from './guide';
import { insideProject, isElsewhere } from './paths';
import { changesFiles, codeChangesFiles, type ShellLanguage } from './shell';

/** Turns what the agent is about to do into something a person can read. */

type Input = Record<string, unknown>;
const text = (value: unknown) => (typeof value === 'string' ? value : '');
const lastPart = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
export const isEdit = (tool: string) => EDIT_TOOLS.has(tool);
export const editedFile = (input: Input) => text(input['file_path']) || text(input['notebook_path']);

/** A step that isn't an edit. */
export function describeTool(tool: string, input: Input): Pick<Step, 'kind' | 'label' | 'does' | 'command' | 'asks'> {
  const look = (label: string) => ({ kind: 'look' as const, label });
  const search = (label: string) => ({ ...look(label), does: 'looks-for' as const });
  const other = (does: Doing, label = '') => ({ kind: 'other' as const, label, does });
  switch (tool) {
    case 'Bash':
    case 'PowerShell':
    case 'Monitor':
      return { kind: 'command', label: text(input['description']), ...(text(input['description']) ? {} : { does: 'runs' }), command: text(input['command']) };
    case 'Read':
      return look(lastPart(text(input['file_path'])));
    case 'Glob':
    case 'Grep':
      return search(text(input['pattern']));
    case 'WebFetch':
      return look(text(input['url']));
    case 'WebSearch':
      return search(text(input['query']));
    case 'Agent':
    case 'Task':
      return other('delegates', text(input['description']));
    case 'AskUserQuestion':
      return { ...other('asks'), asks: true };
    case 'ExitPlanMode':
      return { ...other('plans'), asks: true };
    case 'TodoWrite':
    case 'TaskCreate':
    case 'TaskUpdate':
      return other('lists');
    default: {
      if (!tool.startsWith('mcp__')) return other('uses', tool);
      const label = tool.split('__').slice(1).join(': ');
      const changes = pathsToChange(tool, input).length > 0 || commandOf(input) || codeOf(tool, input);
      return changes ? { ...other('uses', label), kind: 'command', command: writeOut(input) } : other('uses', label);
    }
  }
}

/**
 * Whether a command, or a tool of a server that someone added to Claude Code, changes files. `near` is for an agent that runs outside the
 * project: then only the project and the folders that it lies in count, not every path that isn't temporary.
 */
export function changesProject(tool: string, input: Input, root: string, cwd: string, near = false): boolean {
  const inside = insideProject(root, cwd);
  const place = { root, cwd: inside === null ? cwd : join(root, inside), read: (path: string) => (isElsewhere(root, path) ? null : readScript(path)), near };
  if (!tool.startsWith('mcp__')) return changesFiles(text(input['command']), place, tool === 'PowerShell' ? 'powershell' : 'sh');
  const from = near ? cwd : root;
  if (text(input['cwd'])) place.cwd = resolve(from, text(input['cwd']));
  return (
    pathsToChange(tool, input).some((path) => insideProject(root, resolve(from, path)) !== null || insideProject(resolve(from, path), root) !== null) ||
    languagesOf(tool, input).some((language) => changesFiles(commandOf(input), place, language)) ||
    codeChangesFiles(codeOf(tool, input), place)
  );
}

/** The shell that a server runs a command in. On Windows it can be either, unless something says which. */
function languagesOf(tool: string, input: Input): ShellLanguage[] {
  const shell = `${tool} ${text(input['shell'])}`;
  if (/powershell|pwsh/i.test(shell)) return ['powershell'];
  return process.platform === 'win32' && !/bash|\bzsh\b/i.test(shell) ? ['sh', 'powershell'] : ['sh'];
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

const inWords = (name: string) => name.replace(/([a-z])([A-Z])/g, '$1_$2').replaceAll('-', '_').toLowerCase();
/** The name of a server's tool without the server, such as _create_file. */
const toolName = (tool: string) => `_${inWords(tool.split('__').slice(2).join('_'))}`;

/** What a server's tool runs in a shell, and the code that it runs. */
function commandOf(input: Input): string {
  const command = input['command'] || input['cmd'] || input['script'];
  const quoted = (words: unknown) => [words].flat().filter((one) => typeof one === 'string').map((one) => `'${one.replaceAll("'", `'\\''`)}'`);
  if (Array.isArray(command)) return quoted(command).join(' ');
  return text(command) && [text(command), ...quoted(input['args'])].join(' ');
}
const codeOf = (tool: string, input: Input) => (/_(execute|run)(_|$)/.test(toolName(tool)) ? text(input['code']) : '');

const CHANGES =
  /_(multi)?(write|edit|create|update|delete|remove|rm|move|mv|rename|replace|append|insert|patch|modify|copy|save|apply|format|reformat|refactor|refactoring|mkdir|make|put|set|add|checkout|reset|restore|download|scaffold|generate|fix|manage|stash|merge|pull|clean|rebase|revert|undo|cherry_pick|clone|discard|trash)(_|$)/;
const PATHS = /path|director(y|ies)|(dir|root)s?(_|$)|(?<!pro)file(_?name)?s?$|(folder|source|destination|uri)s?$/;
/** Names that say themselves that something is written there. */
const WRITTEN = /^output_|_writes?$/;

/** The files that a server's tool is asked to change, going by its name and by what it is given. */
function pathsToChange(tool: string, input: Input): string[] {
  const name = toolName(tool);
  // Files in a repository on a website are something else, and so are git's own records.
  if (['owner', 'repo', 'project_id', 'repository_id'].some((key) => key in input) || /_git_+add(_|$)/.test(tool)) return [];
  const onlyRecords = /_(branch|tag|commit)(_|$)/.test(name) && !/_checkout(_|$)/.test(name);
  const find = (key: string, value: unknown): [key: string, path: string][] => {
    if (Array.isArray(value)) return value.flatMap((one) => find(key, one));
    if (typeof value === 'object' && value) return Object.entries(value).flatMap(([inner, one]) => find(inWords(inner), one));
    if (typeof value !== 'string' || !PATHS.test(key) || !(CHANGES.test(name) || WRITTEN.test(key)) || !value || value.includes('\n')) return [];
    if (onlyRecords && key === 'repo_path') return [];
    if (value.startsWith('file://')) return [[key, pathOfAddress(value)]];
    return value.includes('://') ? [] : [[key, value]];
  };
  const found = find('', input);
  // On its own, a source is mostly where something comes from, such as "web".
  return found.every(([key]) => key === 'source') ? [] : found.map(([, path]) => path);
}

function pathOfAddress(address: string): string {
  try {
    if (!new URL(address).host) return fileURLToPath(address);
  } catch {
    // See below.
  }
  // Some servers don't write their addresses the way they should be.
  return address.slice('file://'.length);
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
  if (tool === 'NotebookEdit') {
    const cell = input['edit_mode'] === 'insert' ? null : cellOf(current, text(input['cell_id']));
    return { path, before: unix(cell ?? ''), after: cell !== null && input['edit_mode'] === 'delete' ? '' : unix(text(input['new_source'])), partial: true };
  }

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

/** The text of a cell in a notebook, or null when it can't be found. Cells without an id go by their place, such as cell-3. */
function cellOf(notebook: string | null, id: string): string | null {
  try {
    const { cells } = JSON.parse(notebook ?? '') as { cells: { id?: string; source: string | string[] }[] };
    const cell = cells.find((one) => one.id === id) ?? cells[Number(/^cell-(\d+)$/.exec(id)?.[1])];
    return cell ? [cell.source].flat().join('') : null;
  } catch {
    return null;
  }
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
export const askForNote = (language?: Language) =>
  `AIDE held this change back because no note came with it, and the user reads what each change does and why before it is made. Write the note as ordinary text in your reply, ${inLanguage(language)} with the two labels in English, and then send the same change again:
${noteForm(language)}`;
