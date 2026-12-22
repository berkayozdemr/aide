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

export interface Step {
  id: string;
  kind: 'edit' | 'command' | 'look' | 'other';
  status: StepStatus;
  /** What it is, in a few words: a file name, a command, a search. */
  label: string;
  /** What the agent said just before it, as Markdown. */
  note: string;
  /** Edits only. Relative to the project root, with "/". */
  path?: string;
  created?: boolean;
  added?: number;
  removed?: number;
  /** Commands only. */
  command?: string;
  /** Set on an edit that only finishes an earlier one, such as an import for a new function. The id of that step. */
  finishes?: string;
}

export interface Turn {
  id: string;
  /** Null when AIDE joined after the prompt was sent. */
  prompt: string | null;
  steps: Step[];
  state: 'working' | 'done' | 'stopped';
  /** What the agent said at the end, as Markdown. */
  closing: string;
}

export interface FollowState {
  /** Hold each change until someone presses Next. */
  pausing: boolean;
  turns: Turn[];
}

/** The file before and after a step. Only the changed part when the whole file could not be worked out. */
export interface StepText {
  path: string;
  before: string;
  after: string;
  partial: boolean;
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
  error?: string;
}
