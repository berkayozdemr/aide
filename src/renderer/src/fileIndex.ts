import type { FileHit } from './fuzzy';
import type { FromWorker, ToWorker } from './files.worker';
import FilesWorker from './files.worker?worker';

/** The list of every file in the project, for "Go to file". Read when first needed and again after changes. */

const worker = new FilesWorker();
const post = (message: ToWorker) => worker.postMessage(message);

let stale = true;
let refreshing: Promise<void> | undefined;
let nextId = 0;
const waiting = new Map<number, (reply: FromWorker) => void>();

worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
  waiting.get(data.id)?.(data);
  for (const id of waiting.keys()) if (id <= data.id) waiting.delete(id);
};

export function markIndexStale(): void {
  stale = true;
}

/** Counts projects, so a list that arrives after switching is thrown away. */
let epoch = 0;

export function resetIndex(): void {
  epoch++;
  stale = true;
  refreshing = undefined;
  post({ type: 'index', files: '' });
}

/** Brings the list up to date. Resolves at once when nothing changed. */
export function refreshIndex(): Promise<void> {
  if (refreshing) return refreshing;
  if (!stale) return Promise.resolve();
  stale = false;
  const mine = epoch;
  const run = window.aide
    .fileIndex()
    .then((files) => {
      if (mine === epoch) post({ type: 'index', files });
    })
    .catch(() => {
      if (mine === epoch) stale = true;
    })
    .finally(() => {
      if (refreshing === run) refreshing = undefined;
    });
  refreshing = run;
  return run;
}

/** Resolves with the best matches, or never when a newer query replaces this one. */
export function findFiles(query: string): Promise<{ hits: FileHit[]; total: number }> {
  const id = ++nextId;
  return new Promise((done) => {
    waiting.set(id, done);
    post({ type: 'find', id, query });
  });
}
