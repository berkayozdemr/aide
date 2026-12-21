/** Everything the window can ask the main process for. Paths are always relative to the project root, with "/". */

export interface ProjectInfo {
  root: string;
  name: string;
  /** Where the project lives, shortened for display, e.g. "~/Projects". */
  location: string;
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

export interface SearchBatch {
  id: number;
  files: { path: string; matches: SearchMatch[] }[];
  done?: { error?: string; limited: boolean };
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
  | 'text-reset';

export interface AideApi {
  platform: string;
  initialProject(): Promise<ProjectInfo | null>;
  pickFolder(): Promise<ProjectInfo | null>;
  openFolder(path: string): Promise<ProjectInfo | null>;
  closeProject(): Promise<void>;
  recents(): Promise<ProjectInfo[]>;
  forgetRecent(root: string): Promise<ProjectInfo[]>;
  list(dir: string): Promise<Entry[]>;
  read(path: string): Promise<FileContent>;
  /** Every file that is not git-ignored, joined with "\0". */
  fileIndex(): Promise<string>;
  search(id: number, options: SearchOptions): void;
  cancelSearch(): void;
  showMenu(path: string, dir: boolean): void;
  closeWindow(): void;
  pathOfDroppedFile(file: File): string;
  onChanged(listener: (paths: ChangedPaths) => void): () => void;
  onSearch(listener: (batch: SearchBatch) => void): () => void;
  onCommand(listener: (command: Command) => void): () => void;
}
