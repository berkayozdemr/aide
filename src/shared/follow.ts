import type { Trouble } from './words';

/** What AIDE knows about the agent's work: prompts, and the steps taken for each. */

export type StepStatus =
  /** The agent is paused here until someone presses Next. */
  | 'waiting'
  | 'running'
  | 'done'
  | 'failed'
  /** Too much at once, so AIDE asked the agent for smaller steps. */
  | 'sent-back'
  /** Interrupted before it finished. */
  | 'stopped';

/** What the agent does in a step, when its label is only the name of something. The words for it are in shared/words. */
export type Doing = 'runs' | 'looks-for' | 'delegates' | 'asks' | 'plans' | 'lists' | 'uses' | 'writes-outside';

export interface Step {
  id: string;
  kind: 'edit' | 'command' | 'look' | 'other';
  status: StepStatus;
  /** What it is, in a few words: a file name, a command, a search. */
  label: string;
  does?: Doing;
  /** What the agent said just before it, as Markdown. */
  note: string;
  /** What is new to the reader in it, as Markdown. The first line is its title. */
  lesson?: string;
  /** What the reader should have a close look at, as Markdown. */
  check?: string;
  /** Edits only. Relative to the project root, with "/". */
  path?: string;
  created?: boolean;
  added?: number;
  removed?: number;
  /** Commands only. */
  command?: string;
  /** The agent waits for an answer that has to be given in its own window. */
  asks?: true;
  /** Counts up over all conversations, which the order of the turns doesn't. */
  at?: number;
}

export interface Turn {
  id: string;
  /** Null when AIDE joined after the prompt was sent. */
  prompt: string | null;
  steps: Step[];
  /** The conversation it belongs to. */
  session: string;
  /** Someone fast-forwarded this request, so its changes don't wait for Next. */
  forward: boolean;
  state: 'working' | 'done' | 'stopped';
  /** What the agent said at the end, as Markdown. */
  closing: string;
}

export interface FollowState {
  turns: Turn[];
}

/** The file before and after a step. Only the changed part when the whole file could not be worked out. */
export interface StepText {
  path: string;
  before: string;
  after: string;
  partial: boolean;
  /** Something goes away that can't be shown, such as a picture. */
  hides?: boolean;
}

export interface Question {
  id: number;
  stepId: string;
  text: string;
  /** The lines someone selected, 1-based. */
  lines?: { from: number; to: number; code: string };
}

export interface Answer {
  id: number;
  /** The whole answer so far, as Markdown. */
  text: string;
  done: boolean;
  error?: Trouble;
}
