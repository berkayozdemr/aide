import { realpathSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { basename, dirname, join, relative, sep } from 'node:path';
import type { FollowState, Step, StepText, Turn } from '@shared/follow';
import { decodeText } from './decode';
import type { HookEvent } from './hookServer';
import { toPosix } from './paths';
import { ASK_FOR_NOTE, askForSmaller, countChanges, describeTool, editedFile, HOW_TO_WORK, isEdit, isGuarded, MOST_LINES_PER_STEP, previewEdit, writesFiles } from './steps';
import { isAnswered, noteInLog } from './transcript';

const MOST_TURNS = 30;
const LARGEST_FILE = 2 * 1024 * 1024;

const GO_AHEAD = { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow' } };
const context = (additionalContext: string) => ({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext } });
const refuse = (permissionDecisionReason: string) => ({
  hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason },
});

/** The reply for a change that nobody approved one by one. Claude Code still asks about files that it guards, and about commands. */
const unseen = (step: Step) => (step.kind === 'edit' && !isGuarded(step.path!) ? GO_AHEAD : {});

/** Some lines the agent said. Each batch comes in a request of its own, so they can arrive in any order. */
export interface Said {
  message: string;
  index: number;
  text: string;
}

export function inOrder(parts: Said[]): string {
  const messages = Map.groupBy(parts, (part) => part.message);
  return [...messages.values()]
    .map((batches) => batches.sort((a, b) => a.index - b.index).map((batch) => batch.text).join(''))
    .join('\n')
    .trim();
}

/** One conversation with the agent. */
interface Conversation {
  id: string;
  cwd: string;
  prompt: string | null;
  promptId: string;
  /** What the agent said since its last step. */
  said: Said[];
  /** Who was asked for a note and hasn't given one since: the agent itself (''), or a helper. Asking twice in a row is no use. */
  asked: Set<string>;
}

interface Details {
  text?: StepText;
  /** What the note is made of. */
  said: Said[];
  conversation: Conversation;
  /** Which helper took the step. Empty for the agent itself. */
  helper: string;
  /** Set while the agent waits for Next. */
  release?: (reply: object) => void;
}

/** Follows the agent's work in one open project. */
export class Follower {
  private readonly turns: Turn[] = [];
  private added = 0;
  private readonly details = new Map<string, Details>();
  /** Files that were already sent back once, so an edit that can't be split still gets through. */
  private readonly sentBack = new Set<string>();

  constructor(
    readonly root: string,
    private readonly onChange: () => void,
    private readonly onWaiting: () => void,
  ) {}

  get state(): FollowState {
    return { turns: this.turns };
  }

  text(id: string): StepText | null {
    return this.details.get(id)?.text ?? null;
  }

  conversationOf(id: string): Conversation | undefined {
    return this.details.get(id)?.conversation;
  }

  next(id: string, read: boolean): void {
    const step = this.steps().find((one) => one.id === id);
    // The person has just read this exact change, so Claude Code doesn't need to ask about it again.
    if (step) this.release(step, !read ? unseen(step) : step.kind === 'edit' ? GO_AHEAD : {});
  }

  fastForward(id: string, on: boolean): void {
    const turn = this.turns.find((one) => one.id === id);
    if (!turn) return;
    turn.forward = on;
    if (on) for (const step of turn.steps) this.release(step, unseen(step));
    this.onChange();
  }

  /** Lets go of everything, when the project closes. */
  close(): void {
    for (const step of this.steps()) this.release(step, {});
  }

  prompted(conversation: Conversation): object {
    this.turnOf(conversation);
    this.onChange();
    return context(HOW_TO_WORK);
  }

  /** Some lines of a note can arrive just after the step they belong to. */
  said(part: Said, conversation: Conversation): void {
    const step = this.turnOf(conversation).steps.findLast((one) => !this.details.get(one.id)?.helper);
    const details = step && this.details.get(step.id);
    // The step already has these words from the log.
    if (step && details?.said.length === 0 && step.note.includes(part.text.trim())) return;
    const active = step?.status === 'waiting' || step?.status === 'running';
    if (!step || !details || !(details.said.some((one) => one.message === part.message) || (active && !step.note))) {
      conversation.said.push(part);
      return;
    }
    details.said.push(part);
    step.note = inOrder(details.said);
    this.onChange();
  }

  async starting(event: HookEvent, conversation: Conversation, gone: AbortSignal): Promise<object> {
    const tool = event.tool_name ?? '';
    const input = event.tool_input ?? {};
    const id = event.tool_use_id ?? crypto.randomUUID();
    const helper = event.agent_id ?? '';
    const file = isEdit(tool) ? insideProject(this.root, editedFile(input)) : null;

    let step: Step;
    let preview: StepText | undefined;
    if (file !== null) {
      const absolute = join(this.root, file);
      const current = await readText(absolute);
      preview = previewEdit(tool, input, file, current.text);
      const { added, removed } = countChanges(preview.before, preview.after);
      step = { id, kind: 'edit', status: 'running', label: basename(file), note: '', path: file, created: !current.exists, added, removed };
      if (!this.turnOf(conversation).forward && added + removed > MOST_LINES_PER_STEP && !this.sentBack.has(`${conversation.promptId}:${file}`)) {
        this.sentBack.add(`${conversation.promptId}:${file}`);
        conversation.asked.add(helper);
        step.status = 'sent-back';
        this.add(step, conversation, helper, preview);
        return refuse(askForSmaller(added + removed));
      }
    } else {
      const what = isEdit(tool)
        ? { kind: 'other' as const, label: `Writes ${basename(editedFile(input))}, outside this project` }
        : describeTool(tool, input);
      step = { id, status: 'running', note: '', ...what };
    }

    // Only the agent itself reports what it says. A helper can be at work at the same time.
    const said = () => (helper ? '' : inOrder(conversation.said));
    if (step.kind !== 'look') step.note = said() || (await noteInLog(event)) || said();

    // No report tells when someone turns a question or a plan down, but the log does.
    for (const one of this.steps()) {
      const from = one.asks && one.status === 'running' ? this.details.get(one.id) : undefined;
      if (from?.conversation !== conversation || from.helper !== helper || !(await isAnswered(event, one.id))) continue;
      // The report of an answer can come in while the log is read.
      if (one.status === 'running') one.status = 'stopped';
    }

    // While the agent only plans, it can't change the project.
    const changes = step.kind === 'edit' || (step.kind === 'command' && writesFiles(step.command ?? ''));
    const { forward } = this.turnOf(conversation);
    const pauses = !forward && changes && event.permission_mode !== 'plan' && !gone.aborted;
    if (step.kind === 'edit') {
      if (step.note) conversation.asked.delete(helper);
      else if (pauses && !conversation.asked.has(helper)) {
        // The same change comes right back, so this one doesn't become a step.
        conversation.asked.add(helper);
        return refuse(ASK_FOR_NOTE);
      }
    }
    if (pauses) step.status = 'waiting';
    this.add(step, conversation, helper, preview);
    if (!pauses) return forward && event.permission_mode !== 'plan' ? unseen(step) : {};

    this.onWaiting();
    return new Promise((release) => {
      this.details.get(id)!.release = release;
      gone.addEventListener('abort', () => {
        this.release(step, {});
        step.status = 'stopped';
        this.onChange();
      });
    });
  }

  finished(event: HookEvent, worked: boolean): void {
    const step = this.steps().find((one) => one.id === event.tool_use_id);
    if (!step) return;
    step.status = worked ? 'done' : 'failed';
    this.onChange();
  }

  ended(conversation: Conversation, state: 'done' | 'stopped', closing: string): void {
    const turn = this.turns.find((one) => one.id === conversation.promptId);
    conversation.said = [];
    if (!turn || turn.state !== 'working') return;
    turn.state = state;
    turn.closing = closing;
    // A helper in the background may still be waiting for Next. That step stays.
    for (const step of turn.steps) if (step.status === 'running') step.status = 'stopped';
    this.onChange();
  }

  private steps(): Step[] {
    return this.turns.flatMap((turn) => turn.steps);
  }

  private add(step: Step, conversation: Conversation, helper: string, text?: StepText): void {
    const said = helper ? [] : conversation.said;
    if (!helper) conversation.said = [];
    step.note ||= inOrder(said);
    step.at = ++this.added;
    this.details.set(step.id, { conversation, helper, said, ...(text ? { text } : {}) });
    this.turnOf(conversation).steps.push(step);
    this.onChange();
  }

  private release(step: Step, reply: object): void {
    const details = this.details.get(step.id);
    if (!details?.release) return;
    const { release } = details;
    delete details.release;
    step.status = 'running';
    this.onChange();
    release(reply);
  }

  private turnOf(conversation: Conversation): Turn {
    let turn = this.turns.find((one) => one.id === conversation.promptId);
    if (!turn) {
      // Work that finished in the background belongs to the request before it.
      const forward = conversation.prompt === null && !!this.turns.findLast((one) => one.session === conversation.id)?.forward;
      turn = { id: conversation.promptId, prompt: conversation.prompt, steps: [], session: conversation.id, forward, state: 'working', closing: '' };
      this.turns.push(turn);
      const old = this.turns.length > MOST_TURNS ? this.turns.findIndex((one) => one.state !== 'working') : -1;
      if (old !== -1) for (const step of this.turns.splice(old, 1)[0]!.steps) this.details.delete(step.id);
    }
    // A helper can report back after the agent finished, which starts it again.
    if (turn.state !== 'working') turn.state = 'working';
    return turn;
  }
}

/** Sends each report to the project it belongs to. */
export class FollowHub {
  private readonly conversations = new Map<string, Conversation>();

  constructor(private readonly followers: () => Follower[]) {}

  async handle(event: HookEvent, gone: AbortSignal): Promise<object> {
    const conversation = this.conversationOf(event);
    const follower = this.followerFor(event);
    switch (event.hook_event_name) {
      case 'UserPromptSubmit':
        return follower?.prompted(conversation) ?? {};
      case 'MessageDisplay':
        if (!event.agent_id) {
          follower?.said({ message: event.message_id ?? '', index: event.index ?? 0, text: event.delta ?? '' }, conversation);
        }
        return {};
      case 'PreToolUse':
        return follower?.starting(event, conversation, gone) ?? {};
      case 'PostToolUse':
      case 'PostToolUseFailure':
        for (const one of this.followers()) one.finished(event, event.hook_event_name === 'PostToolUse');
        return {};
      case 'Stop':
      case 'StopFailure':
      case 'Interrupt':
      case 'SessionEnd': {
        const done = event.hook_event_name === 'Stop';
        for (const one of this.followers()) one.ended(conversation, done ? 'done' : 'stopped', event.last_assistant_message ?? '');
        if (event.hook_event_name === 'SessionEnd') this.conversations.delete(event.session_id);
        return {};
      }
      default:
        return {};
    }
  }

  private conversationOf(event: HookEvent): Conversation {
    let conversation = this.conversations.get(event.session_id);
    if (!conversation) {
      conversation = { id: event.session_id, cwd: event.cwd, prompt: null, promptId: event.prompt_id ?? event.session_id, said: [], asked: new Set() };
      this.conversations.set(event.session_id, conversation);
    }
    conversation.cwd = event.cwd;
    if (event.hook_event_name === 'UserPromptSubmit') {
      // Work that finished in the background also arrives as a prompt. The person didn't write that one.
      const typed = !/^\s*<task-notification/.test(event.prompt ?? '');
      conversation.prompt = typed ? (event.prompt ?? '') : null;
      conversation.promptId = event.prompt_id ?? crypto.randomUUID();
      conversation.said = [];
    }
    return conversation;
  }

  /** The project that holds the file, or else the folder the agent runs in. The deepest one wins. */
  private followerFor(event: HookEvent): Follower | undefined {
    const byDepth = this.followers().toSorted((a, b) => b.root.length - a.root.length);
    const file = isEdit(event.tool_name ?? '') ? editedFile(event.tool_input ?? {}) : '';
    return (
      (file ? byDepth.find((one) => insideProject(one.root, file) !== null) : undefined) ??
      byDepth.find((one) => insideProject(one.root, event.cwd) !== null)
    );
  }
}

/** The path relative to the project, or null when it lies outside. Follows links in the folders that exist. */
export function insideProject(root: string, path: string): string | null {
  if (!path) return null;
  let folder = path;
  const missing: string[] = [];
  for (;;) {
    try {
      folder = realpathSync(folder);
      break;
    } catch {
      if (dirname(folder) === folder) break;
      missing.unshift(basename(folder));
      folder = dirname(folder);
    }
  }
  const inside = relative(root, join(folder, ...missing));
  return inside === '..' || inside.startsWith('..' + sep) || inside.startsWith(sep) ? null : toPosix(inside);
}

async function readText(path: string): Promise<{ exists: boolean; text: string | null }> {
  try {
    const info = await stat(path);
    if (!info.isFile() || info.size > LARGEST_FILE) return { exists: true, text: null };
    return { exists: true, text: decodeText(await readFile(path), false) };
  } catch {
    return { exists: false, text: null };
  }
}
