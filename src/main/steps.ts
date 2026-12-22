import type { Step, StepText } from '@shared/follow';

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
    default:
      return other(tool.startsWith('mcp__') ? `Uses ${tool.split('__').slice(1).join(': ')}` : `Uses ${tool}`);
  }
}

/** Shell commands that look like they write to a file. A wrong guess only costs one extra Next. */
export function writesFiles(command: string): boolean {
  const bare = command.replace(/\d*>&\d|&?\d*>>?\s*\/dev\/\w+/g, '');
  const unquoted = bare.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, '""');
  return (
    />/.test(unquoted) ||
    /\b(sed|perl)\b[^|;&]*\s-\w*i/.test(unquoted) ||
    /\b(tee|patch|git\s+apply|truncate)\b/.test(unquoted) ||
    /\b(writeFile|write_text|open\([^)]*,\s*['"][wa])/.test(bare)
  );
}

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

const NOTE = `What: one short sentence on what this piece does.
Why: one short sentence on why it is needed now.`;

/** Told to the agent with each prompt. */
export const HOW_TO_WORK = `The user is following this session in AIDE, an app that shows each change before it is made and waits until they have read it. They want to learn from every step. While they follow along:
- File changes are made with the Edit and Write tools. Changes made through shell commands can't be shown before they happen.
- Each change is one small step: a single function, component or block, about 40 lines at most. A new file starts with its smallest useful piece and grows through later edits.
- Right before each change, also when several follow each other, comes a note in this form. It is in plain words a learner knows and in the user's language, with the two labels in English:
${NOTE}
- The note is these two sentences and nothing else, because a longer one reaches the user shortened and reworded.
- The user presses Next in AIDE to let a change go ahead, so there is no need to ask for confirmation in the conversation.`;

export const askForSmaller = (lines: number) =>
  `AIDE held this change back because it touches ${lines} lines at once, and the user reads every change before it is made. Split it into steps of one function, component or block each, about 40 lines at most, starting with the smallest piece that makes sense by itself. Say What and Why before each one. If it can't sensibly be split, send the same change again and it will be shown as it is.`;

/** Sent back with a change that came without a note. */
export const ASK_FOR_NOTE = `AIDE held this change back because no note came with it, and the user reads what each change does and why before it is made. Write the note as ordinary text in your reply, in the user's language with the two labels in English, and then send the same change again:
${NOTE}`;
