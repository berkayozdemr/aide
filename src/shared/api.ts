import type { Answer, FollowState, Question, StepText } from './follow';
import type { Guide } from './guide';
import type { Language, Trouble } from './words';

/** Everything the window can ask the main process for. Paths are always relative to the project root, with "/". */

export interface ProjectInfo {
  root: string;
  name: string;
  /** Where the project lives, shortened for display, e.g. "~/Projects". */
  location: string;
}

/** What someone chose for one project. A field that isn't there was never chosen. */
export interface ProjectSettings {
  /** Each step goes ahead by itself after some time to read it. */
  countdown?: boolean;
  /** Who the explanations are for. AIDE asks for it when a project is opened for the first time. */
  guide?: Guide;
}

export interface Entry {
  name: string;
  dir: boolean;
  /** Left out of version control by .gitignore. */
  ignored?: boolean;
}

export type FileContent =
  | {
      kind: 'text';
      text: string;
      size: number;
      /** Bytes that were read. Less than `size` when the file is too large to show whole. */
      shown: number;
    }
  | { kind: 'image'; url: string; size: number }
  | { kind: 'binary'; size: number }
  | { kind: 'missing' }
  /** The computer doesn't let AIDE read it. */
  | { kind: 'forbidden' }
  /** Another program holds it, which Windows allows. */
  | { kind: 'busy' }
  | { kind: 'error'; message: string };

export interface SearchOptions {
  query: string;
  regex: boolean;
  matchCase: boolean;
}

export interface SearchMatch {
  /** 1-based. */
  line: number;
  /** 1-based columns of the first match on the line. */
  column: number;
  endColumn: number;
  /** The line, trimmed to fit, and where the matches sit inside it. */
  preview: string;
  ranges: [number, number][];
}

export type SearchError = 'badRegex' | 'failed';

export interface SearchBatch {
  id: number;
  files: { path: string; matches: SearchMatch[] }[];
  done?: { error?: SearchError; limited: boolean };
}

/** `null` means too much changed to list, so refresh everything that is on screen. */
export type ChangedPaths = string[] | null;

export type Appearance = 'system' | 'light' | 'dark';

export type Command =
  | 'open-folder'
  | 'close-project'
  | 'quick-open'
  | 'close-tab'
  | 'next-tab'
  | 'previous-tab'
  | 'find'
  | 'search'
  | 'show-files'
  | 'go-to-line'
  | 'toggle-sidebar'
  | 'toggle-wrap'
  | 'text-larger'
  | 'text-smaller'
  | 'text-reset'
  | 'toggle-steps'
  | 'toggle-hex'
  | 'next-step'
  | 'forward-step'
  | 'forward-request'
  | 'stay'
  | 'toggle-countdown'
  | 'explanations'
  | 'disconnect';

export interface AideApi {
  platform: string;
  /** The window has something to show. */
  drawn(): void;
  /** The language that AIDE speaks. */
  language(): Promise<Language>;
  setLanguage(language: Language): void;
  initialProject(): Promise<ProjectInfo | null>;
  pickFolder(): Promise<ProjectInfo | null>;
  openFolder(path: string): Promise<ProjectInfo | null>;
  /** False when someone would rather stay, because a change still waits there. */
  closeProject(): Promise<boolean>;
  recents(): Promise<ProjectInfo[]>;
  forgetRecent(root: string): Promise<ProjectInfo[]>;
  projectSettings(): Promise<ProjectSettings>;
  changeProjectSettings(change: ProjectSettings): void;
  list(dir: string): Promise<Entry[]>;
  read(path: string): Promise<FileContent>;
  /** Every file that is not git-ignored, joined with "\0". */
  fileIndex(): Promise<string>;
  search(id: number, options: SearchOptions): void;
  cancelSearch(): void;
  showMenu(path: string, dir: boolean, place?: { x: number; y: number }): void;
  closeWindow(): void;
  followState(): Promise<FollowState>;
  /** Whether Claude Code is set up to report to AIDE. */
  isConnected(): Promise<boolean>;
  /** Adds AIDE to Claude Code's settings, or takes it out. Returns what went wrong, if anything did. */
  setConnected(on: boolean): Promise<Trouble | null>;
  stepText(id: string): Promise<StepText | null>;
  /** Lets a waiting step go ahead. `read` means that someone saw it and pressed Next, so Claude Code doesn't have to ask again. */
  nextStep(id: string, read: boolean): void;
  /** Bounces the icon in the dock once. */
  callBack(): void;
  /** Lets all changes of a request go ahead without waiting, or makes them wait again. One that waits with a warning still does. */
  fastForward(turn: string, on: boolean): void;
  ask(question: Question): void;
  cancelQuestion(id: number): void;
  pathOfDroppedFile(file: File): string;
  onChanged(listener: (paths: ChangedPaths) => void): () => void;
  onSearch(listener: (batch: SearchBatch) => void): () => void;
  onFollow(listener: (state: FollowState) => void): () => void;
  onAnswer(listener: (answer: Answer) => void): () => void;
  onCommand(listener: (command: Command) => void): () => void;
  onLanguage(listener: (language: Language) => void): () => void;
}
