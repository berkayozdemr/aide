import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { Answer, Question, Step, StepText } from '@shared/follow';
import type { Guide } from '@shared/guide';
import { labelOf, wordsIn, type Language, type Trouble } from '@shared/words';
import { findProgram } from './find';
import { howToAnswer } from './guide';

/** Sends a reader's question to a copy of the Claude Code conversation. The original never sees it. */

type Environment = NodeJS.ProcessEnv;
let environment: Promise<Environment> | undefined;

/** An app opened from the Dock doesn't get the PATH that a terminal has, so ask the person's own shell for it. On Windows it does. */
function shellEnvironment(): Promise<Environment> {
  if (process.platform === 'win32') return Promise.resolve({ ...process.env });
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

/** Where it can be without being on the PATH. The first one is where its own installer puts it. */
function findClaude(env: Environment): string | null {
  const inHome = (path: string) => join(homedir(), path);
  return findProgram(
    'claude',
    env,
    process.platform === 'win32'
      ? [inHome('.local/bin'), inHome('AppData/Local/Microsoft/WinGet/Links'), inHome('AppData/Roaming/npm')]
      : [inHome('.local/bin'), inHome('.claude/local'), '/opt/homebrew/bin', '/usr/local/bin'],
  );
}

const LONGEST_EXCERPT = 8000;
const fence = (code: string) => `\`\`\`\n${code.length > LONGEST_EXCERPT ? `${code.slice(0, LONGEST_EXCERPT)}\n… (cut)` : code}\n\`\`\``;

export function writePrompt(question: Question, step: Step, preview: StepText | null, guide?: Guide, language?: Language): string {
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
    parts.push(`The step is: ${labelOf(step, wordsIn('en'))}`, ...(step.command ? [fence(step.command)] : []));
  }
  parts.push(`My question: ${question.text}`, howToAnswer(guide, language));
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
    const finish = (text: string, error?: Trouble) => {
      if (!current()) return;
      this.running = undefined;
      this.onAnswer({ id, text, done: true, ...(error ? { error } : {}) });
    };

    const env = await shellEnvironment();
    const claude = findClaude(env);
    if (!current()) return;
    if (!claude) return finish('', { is: 'noCommand' });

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
      { cwd: conversation.cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true },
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
        finish(text, message.is_error ? whyNot(problem) : undefined);
      }
    });
    child.on('error', (error) => finish(text, { is: 'noStart', reason: error.message }));
    child.on('close', () => finish(text, { is: 'noEnd', reason: problem.trim() }));
  }
}

/** Claude Code says what is wrong in English, or only with a code such as "error_during_execution", which helps nobody. */
const whyNot = (problem: string): Trouble =>
  /\/login\b/.test(problem) ? { is: 'notSignedIn' } : { is: 'noAnswer', ...(/^\w*$/.test(problem) ? {} : { reason: problem }) };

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
