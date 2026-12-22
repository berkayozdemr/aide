import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { createInterface } from 'node:readline';
import type { Answer, Question, Step, StepText } from '@shared/follow';

/** Sends a reader's question to a copy of the Claude Code conversation. The original never sees it. */

type Environment = NodeJS.ProcessEnv;
let environment: Promise<Environment> | undefined;

/** An app opened from the Dock doesn't get the PATH that a terminal has, so ask the person's own shell for it. */
function shellEnvironment(): Promise<Environment> {
  environment ??= new Promise((done) => {
    const mark = '__AIDE_ENV__';
    const print = `ELECTRON_RUN_AS_NODE=1 '${process.execPath.replaceAll("'", `'\\''`)}' -p '"${mark}"+JSON.stringify(process.env)+"${mark}"'`;
    const shell = execFile(process.env['SHELL'] ?? '/bin/zsh', ['-ilc', print], { timeout: 10_000, maxBuffer: 8 * 1024 * 1024 }, (_error, stdout) => {
      try {
        const found = JSON.parse(stdout.split(mark)[1]!) as Environment;
        delete found['ELECTRON_RUN_AS_NODE'];
        done(found);
      } catch {
        done({ ...process.env });
      }
    });
    shell.stdin?.end();
  });
  return environment;
}

function findClaude(env: Environment): string | null {
  const home = homedir();
  const folders = [...(env['PATH'] ?? '').split(delimiter), join(home, '.local/bin'), join(home, '.claude/local'), '/opt/homebrew/bin', '/usr/local/bin'];
  for (const folder of folders.filter(Boolean)) {
    const file = join(folder, 'claude');
    try {
      accessSync(file, constants.X_OK);
      return file;
    } catch {
      // Not in this folder.
    }
  }
  return null;
}

const NO_COMMAND =
  'Questions need the “claude” command, and this computer doesn’t have it. It is separate from the Claude desktop app. Install it from code.claude.com, run “claude” once in Terminal to sign in, then ask again.';

const LONGEST_EXCERPT = 8000;
const fence = (code: string) => `\`\`\`\n${code.length > LONGEST_EXCERPT ? `${code.slice(0, LONGEST_EXCERPT)}\n… (cut)` : code}\n\`\`\``;

export function writePrompt(question: Question, step: Step, preview: StepText | null): string {
  const parts = ['I am following your work in AIDE, one step at a time, to learn from it. This is a question about a step, not a new task.'];
  if (step.kind === 'edit' && step.path) {
    parts.push(
      step.status === 'waiting'
        ? `The step is your change to ${step.path}. It was not interrupted: it is on hold until I have read it, so it is not in the file yet.`
        : `The step is your change to ${step.path}.`,
    );
    if (question.lines) {
      const { from, to, code } = question.lines;
      parts.push(`I selected ${from === to ? `line ${from}` : `lines ${from} to ${to}`} of the file as it is after the change:`, fence(code));
    } else if (preview?.partial) {
      parts.push('The new code:', fence(preview.after));
    }
  } else {
    parts.push(`The step is: ${step.label}`, ...(step.command ? [fence(step.command)] : []));
  }
  parts.push(
    `My question: ${question.text}`,
    'Answer in the language of my question, in plain words for someone who is learning, in about 120 words or less. Explain any term a beginner may not know. Only explain: do not continue the task or offer to change anything.',
  );
  return parts.join('\n\n');
}

export class Asker {
  private running: { id: number; child?: ChildProcess } | undefined;

  constructor(private readonly onAnswer: (answer: Answer) => void) {}

  cancel(id?: number): void {
    if (!this.running || (id !== undefined && this.running.id !== id)) return;
    this.running.child?.kill();
    this.running = undefined;
  }

  async ask(id: number, prompt: string, conversation: { id: string; cwd: string }): Promise<void> {
    this.cancel();
    const mine: { id: number; child?: ChildProcess } = { id };
    this.running = mine;
    const current = () => this.running === mine;
    const finish = (text: string, error?: string) => {
      if (!current()) return;
      this.running = undefined;
      this.onAnswer({ id, text, done: true, ...(error ? { error } : {}) });
    };

    const env = await shellEnvironment();
    const claude = findClaude(env);
    if (!current()) return;
    if (!claude) return finish('', NO_COMMAND);

    const child = spawn(
      claude,
      [
        '--print',
        ...['--resume', conversation.id, '--fork-session', '--no-session-persistence'],
        // The copy can read files and nothing else, whatever the person's own settings allow.
        ...['--tools', 'Read', '--permission-mode', 'dontAsk', '--strict-mcp-config'],
        // Without this, the copy would report to AIDE as if it were the agent.
        ...['--settings', '{"disableAllHooks":true}'],
        ...['--output-format', 'stream-json', '--include-partial-messages', '--verbose'],
      ],
      { cwd: conversation.cwd, env, stdio: ['pipe', 'pipe', 'pipe'] },
    );
    mine.child = child;
    child.stdin.on('error', () => {});
    child.stdin.end(prompt);

    let text = '';
    let problem = '';
    child.stderr.on('data', (chunk: Buffer) => (problem = (problem + chunk.toString()).slice(-2000)));
    createInterface({ input: child.stdout }).on('line', (line) => {
      const message = parse(line);
      if (!message || !current()) return;
      if (message.type === 'stream_event') {
        const { event } = message;
        if (event?.type === 'message_start') text = '';
        if (event?.delta?.type !== 'text_delta') return;
        text += event.delta.text ?? '';
        this.onAnswer({ id, text, done: false });
      } else if (message.type === 'result') {
        if (message.is_error) problem = message.result ?? message.subtype ?? '';
        else text = message.result ?? text;
        finish(text, message.is_error ? `Claude Code couldn’t answer. ${problem}`.trim() : undefined);
      }
    });
    child.on('error', (error) => finish(text, `AIDE couldn’t start Claude Code. ${error.message}`));
    child.on('close', () => finish(text, `Claude Code stopped before it answered. ${problem}`.trim()));
  }
}

interface Message {
  type: string;
  subtype?: string;
  is_error?: boolean;
  result?: string;
  event?: { type: string; delta?: { type: string; text?: string } };
}

function parse(line: string): Message | null {
  try {
    return JSON.parse(line) as Message;
  } catch {
    return null;
  }
}
