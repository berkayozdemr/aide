import { readFile, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { FollowState, Step, StepText, Turn } from '@shared/follow';
import type { Guide } from '@shared/guide';
import { words, type Language } from '@shared/words';
import { decodeText } from './decode';
import { howToWork } from './guide';
import type { HookEvent } from './hookServer';
import { addExtras, extraIn, lessonsFolder, removeExtra, type Extra } from './lessons';
import { insideProject } from './paths';
import { askForNote, askForSmaller, changesProject, countChanges, describeTool, editedFile, isEdit, isGuarded, MOST_LINES_PER_STEP, previewEdit } from './steps';
import { isAnswered, noteInLog } from './transcript';

const MOST_TURNS = 30;
const LARGEST_FILE = 2 * 1024 * 1024;
/** Only a cell of it is shown, and the pictures in it take most of the room. */
const LARGEST_NOTEBOOK = 50 * 1024 * 1024;

interface Reply {
  hookSpecificOutput?: { hookEventName: string; permissionDecision?: 'allow' | 'deny' | 'ask'; permissionDecisionReason?: string; additionalContext?: string };
}

const GO_AHEAD: Reply = { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow' } };
/** Claude Code then asks about it in its own window, also when it would normally go ahead. */
const letClaudeCodeAsk = (): Reply => ({
  hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: words().inClaudeCode.closed },
});
const refuse = (permissionDecisionReason: string): Reply => ({
  hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason },
});

/** The reply for a change that nobody approved one by one. Claude Code still asks about files that it guards, and about commands. */
const unseen = (step: Step): Reply => (step.kind === 'edit' && !isGuarded(step.path!) ? GO_AHEAD : {});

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
  /** Lessons and warnings for the next change, by who wrote them and by file. */
  extras: Map<string, Map<string, Extra>>;
  /** A note that came before those, when only the log has it. */
  noted: Map<string, string>;
  /** What the agent and its helpers were told last about how to work, by project and by who it is. */
  told: Map<string, string>;
}

interface Details {
  text?: StepText;
  /** What the note is made of. */
  said: Said[];
  conversation: Conversation;
  /** Which helper took the step. Empty for the agent itself. */
  helper: string;
  /** Set while the agent waits for Next. */
  release?: (reply: Reply) => void;
}

/** Follows the agent's work in one open project. */
export class Follower {
  private readonly turns: Turn[] = [];
  private added = 0;
  private readonly details = new Map<string, Details>();
  private closed = false;
  /** Files that were already sent back once, so an edit that can't be split still gets through. */
  private readonly sentBack = new Set<string>();

  constructor(
    readonly root: string,
    private readonly onChange: () => void,
    private readonly onWaiting: (step: Step) => void,
    private readonly guide: () => Guide | undefined = () => undefined,
    /** The language of the notes, when someone chose one for AIDE. */
    private readonly language: () => Language | undefined = () => undefined,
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
    // A helper can wait with a warning that nobody saw yet.
    if (on) for (const step of turn.steps) if (!step.check) this.release(step, unseen(step));
    this.onChange();
  }

  /** Whether a change waits for Next. */
  get waits(): boolean {
    return this.steps().some((step) => step.status === 'waiting');
  }

  /** Lets go of everything, when the project closes. Nobody pressed Next, so nothing is approved. */
  close(): void {
    this.closed = true;
    for (const step of this.steps()) this.release(step, letClaudeCodeAsk());
  }

  prompted(conversation: Conversation): Reply {
    this.turnOf(conversation);
    this.onChange();
    const additionalContext = this.news(conversation, '') ?? this.howToWork();
    return { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext } };
  }

  private howToWork = () => howToWork(this.guide(), lessonsFolder(), this.language());

  /** What someone at work has to be told about how to work, or nothing when they know already. */
  private news(conversation: Conversation, helper: string): string | undefined {
    const who = `${this.root}\n${helper}`;
    const before = conversation.told.get(who);
    const now = this.howToWork();
    if (before === now) return undefined;
    conversation.told.set(who, now);
    return before ? `The user just changed how they want things explained. From the next change on, this replaces what they asked for before:\n${now}` : now;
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

  async starting(event: HookEvent, conversation: Conversation, gone: AbortSignal): Promise<Reply> {
    const reply = await this.decide(event, conversation, gone);
    // Prompts only reach the agent itself, so a helper hears it at its first change. Many helpers never make one.
    if (gone.aborted || (event.agent_id && !isEdit(event.tool_name ?? ''))) return reply;
    // Someone may have changed how AIDE explains things while this step waited, or opened the project after the prompt.
    const additionalContext = this.news(conversation, event.agent_id ?? '');
    return additionalContext ? { hookSpecificOutput: { hookEventName: 'PreToolUse', ...reply.hookSpecificOutput, additionalContext } } : reply;
  }

  private async decide(event: HookEvent, conversation: Conversation, gone: AbortSignal): Promise<Reply> {
    const tool = event.tool_name ?? '';
    const input = event.tool_input ?? {};
    const id = event.tool_use_id ?? crypto.randomUUID();
    const helper = event.agent_id ?? '';
    const file = isEdit(tool) ? insideProject(this.root, editedFile(input)) : null;
    const turn = this.turnOf(conversation);

    let step: Step;
    let preview: StepText | undefined;
    if (file !== null) {
      const absolute = join(this.root, file);
      const cell = tool === 'NotebookEdit';
      const deletes = cell && input['edit_mode'] === 'delete';
      const current = await readText(absolute, cell ? LARGEST_NOTEBOOK : LARGEST_FILE);
      preview = previewEdit(tool, input, file, current.text);
      if (deletes ? !preview.before : tool === 'Write' && current.exists && current.text === null) preview.hides = true;
      const { added, removed } = countChanges(preview.before, preview.after);
      step = { id, kind: 'edit', status: 'running', label: basename(file), note: '', path: file, created: !current.exists, added, removed };
      if (!turn.forward && !deletes && added + removed > MOST_LINES_PER_STEP && !this.sentBack.has(`${conversation.promptId}:${file}`)) {
        this.sentBack.add(`${conversation.promptId}:${file}`);
        conversation.asked.add(helper);
        step.status = 'sent-back';
        this.add(step, conversation, helper, preview);
        return refuse(askForSmaller(added + removed));
      }
    } else {
      const what = isEdit(tool)
        ? { kind: 'other' as const, label: basename(editedFile(input)), does: 'writes-outside' as const }
        : describeTool(tool, input);
      step = { id, status: 'running', note: '', ...what };
    }

    // Only the agent itself reports what it says. A helper can be at work at the same time.
    const said = () => (helper ? '' : inOrder(conversation.said));
    if (step.kind !== 'look') step.note = said() || (await noteInLog(event)) || conversation.noted.get(helper) || said();

    // No report tells when someone turns a question or a plan down, but the log does.
    for (const one of this.steps()) {
      const from = one.asks && one.status === 'running' ? this.details.get(one.id) : undefined;
      if (from?.conversation !== conversation || from.helper !== helper || !(await isAnswered(event, one.id))) continue;
      // The report of an answer can come in while the log is read.
      if (one.status === 'running') one.status = 'stopped';
    }

    // A command that comes with a lesson or a warning is worth a look, whatever it does. While the agent only plans, it can't change the project.
    const extras = conversation.extras.get(helper);
    const changes = step.kind === 'edit' || (step.kind === 'command' && (!!extras?.size || changesProject(tool, input, this.root, event.cwd)));
    const { forward } = turn;
    const pauses = !forward && changes && event.permission_mode !== 'plan' && !gone.aborted;
    // The project closed while the note was looked up, so nobody can press Next any more. Or the agent was stopped, and nobody waits.
    if ((pauses && this.closed) || (!helper && turn.state !== 'working')) return letClaudeCodeAsk();
    if (step.kind === 'edit') {
      if (step.note) conversation.asked.delete(helper);
      else if (pauses && !conversation.asked.has(helper)) {
        // The same change comes right back, so this one doesn't become a step.
        conversation.asked.add(helper);
        return refuse(askForNote(this.language()));
      }
    }
    if (pauses) step.status = 'waiting';
    if (changes || isEdit(tool)) {
      addExtras(step, extras?.values() ?? []);
      conversation.extras.delete(helper);
      conversation.noted.delete(helper);
    }
    this.add(step, conversation, helper, preview);
    if (!pauses) return forward && event.permission_mode !== 'plan' ? unseen(step) : {};

    this.onWaiting(step);
    return new Promise((release) => {
      this.details.get(id)!.release = release;
      gone.addEventListener('abort', () => this.giveUp(step, {}));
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
    for (const step of turn.steps) {
      if (step.status === 'running') step.status = 'stopped';
      // The agent itself doesn't wait any more, even if its line is still open, as it can be on Windows. A helper in the
      // background may still be waiting for Next, so that step stays.
      const details = this.details.get(step.id);
      if (step.status === 'waiting' && details?.helper === '' && details.conversation === conversation) this.giveUp(step, letClaudeCodeAsk());
    }
    this.onChange();
  }

  /** Nobody waits for the reply to this step any more. */
  private giveUp(step: Step, reply: Reply): void {
    this.release(step, reply);
    step.status = 'stopped';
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

  private release(step: Step, reply: Reply): void {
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
      case 'PreToolUse': {
        const extra = extraIn(event);
        if (extra) return this.keep(extra, event, conversation);
        return follower?.starting(event, conversation, gone) ?? {};
      }
      case 'PostToolUse':
      case 'PostToolUseFailure': {
        const extra = extraIn(event);
        if (extra) await removeExtra(extra);
        for (const one of this.followers()) one.finished(event, event.hook_event_name === 'PostToolUse');
        return {};
      }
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

  /** Holds on to a lesson or a warning until its change comes, whichever project that is in. */
  private async keep(extra: Extra, event: HookEvent, { extras, noted, said }: Conversation): Promise<Reply> {
    const helper = event.agent_id ?? '';
    extras.set(helper, (extras.get(helper) ?? new Map<string, Extra>()).set(extra.file, extra));
    if (helper || said.length === 0) noted.set(helper, (await noteInLog(event)) || (noted.get(helper) ?? ''));
    return GO_AHEAD;
  }

  private conversationOf(event: HookEvent): Conversation {
    let conversation = this.conversations.get(event.session_id);
    if (!conversation) {
      conversation = { id: event.session_id, cwd: event.cwd, prompt: null, promptId: event.prompt_id ?? event.session_id, said: [], asked: new Set(), extras: new Map(), noted: new Map(), told: new Map() };
      this.conversations.set(event.session_id, conversation);
    }
    conversation.cwd = event.cwd;
    if (event.hook_event_name === 'UserPromptSubmit') {
      // Work that finished in the background also arrives as a prompt. The person didn't write that one.
      const typed = !/^\s*<task-notification/.test(event.prompt ?? '');
      conversation.prompt = typed ? (event.prompt ?? '') : null;
      conversation.promptId = event.prompt_id ?? crypto.randomUUID();
      conversation.said = [];
      // A helper can be in the middle of its work.
      conversation.extras.delete('');
      conversation.noted.delete('');
    }
    return conversation;
  }

  /**
   * The project that holds the file, or else the folder the agent runs in. The deepest one wins. An agent can also run
   * next to a project or in a folder above it, and then a command counts for the project that it changes.
   */
  private followerFor(event: HookEvent): Follower | undefined {
    const { tool_name: tool = '', tool_input: input = {}, cwd } = event;
    const byDepth = this.followers().toSorted((a, b) => b.root.length - a.root.length);
    const file = isEdit(tool) ? editedFile(input) : '';
    const isCommand = event.hook_event_name === 'PreToolUse' && !file;
    return (
      (file ? byDepth.find((one) => insideProject(one.root, file) !== null) : undefined) ??
      byDepth.find((one) => insideProject(one.root, cwd) !== null) ??
      (isCommand ? byDepth.find((one) => changesProject(tool, input, one.root, cwd, true)) : undefined)
    );
  }
}

async function readText(path: string, largest: number): Promise<{ exists: boolean; text: string | null }> {
  try {
    const info = await stat(path);
    if (!info.isFile() || info.size > largest) return { exists: true, text: null };
    return { exists: true, text: decodeText(await readFile(path), false) };
  } catch {
    return { exists: false, text: null };
  }
}
