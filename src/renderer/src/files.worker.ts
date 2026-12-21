import { rankFiles, type FileHit } from './fuzzy';

/** Keeps the list of files off the main thread, so typing stays smooth in very large projects. */

export type ToWorker = { type: 'index'; files: string } | { type: 'find'; id: number; query: string };
export interface FromWorker {
  id: number;
  hits: FileHit[];
  total: number;
}

let paths: string[] = [];
let lowers: string[] = [];
let latest: { id: number; query: string } | undefined;

function answer(): void {
  if (!latest) return;
  const { id, query } = latest;
  latest = undefined;
  const reply: FromWorker = { id, hits: rankFiles(query, paths, lowers, 60), total: paths.length };
  self.postMessage(reply);
}

self.onmessage = ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'index') {
    paths = data.files ? data.files.split('\0') : [];
    lowers = paths.map((path) => path.toLowerCase());
  } else {
    // Letters typed faster than we can search share one answer, for the newest query.
    if (!latest) setTimeout(answer);
    latest = data;
  }
};
