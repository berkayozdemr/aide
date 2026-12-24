import { request } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { reach } from './line';

/**
 * Claude Code reports to one copy of AIDE, so only one should run. A new copy says hello to the one that is open, over
 * the same line. Electron has a lock for this, but it always keeps the old copy, and someone who starts a newer build
 * wants that one.
 */

export interface Hello {
  /** Which build it is. */
  build: string;
  /** The folders that it was asked to open. */
  folders: string[];
}

export interface Welcome {
  /** The copy that was open has it from here, or its reader wants to stay there. */
  stays?: boolean;
  /** It makes room. This is its process. */
  leaves?: number;
  /** It is there but doesn't answer. */
  hangs?: boolean;
}

/** To answer at all. A question to the reader comes after that, and can take as long as it needs. */
const ANSWER_MS = 3_000;
const LEAVE_MS = 10_000;
/** For a copy that started at the same moment to answer. */
const START_MS = 5_000;

/**
 * Whether this copy should run. If so, the other one is gone by now, unless it is too old to know about this. Two copies
 * that start at the same moment can't say hello yet, so `lock` lets only one of them go on.
 */
export async function mayRun(hello: Hello, lock: () => boolean): Promise<boolean> {
  if (process.platform === 'win32') {
    // Electron would wait long for a copy that hangs.
    if ((await greet({}, '/there')).hangs) return true;
    // This also lets the copy that is open bring its window to the front, which it can't do on its own.
    lock();
  }
  for (let locked: number | undefined; ; await sleep(100)) {
    const { stays, leaves, hangs } = await greet(hello);
    if (stays) return false;
    // Electron would wait long for that copy before it tells about the lock.
    if (hangs) return true;
    for (const start = Date.now(); leaves && isRunning(leaves) && Date.now() - start < LEAVE_MS; ) await sleep(50);
    if (lock()) return true;
    locked ??= Date.now();
    if (Date.now() - locked > START_MS) return true;
  }
}

function greet(hello: Partial<Hello>, path = '/hello'): Promise<Welcome> {
  const there = reach();
  if (!there) return Promise.resolve({});
  return new Promise((done) => {
    const nobody = () => {
      clearTimeout(slow);
      done({});
    };
    const call = request({ ...there, path, method: 'POST', headers: { ...there.headers, 'content-type': 'application/json' } }, (response) => {
      clearTimeout(slow);
      let text = '';
      response.setEncoding('utf8');
      response.on('data', (part: string) => (text += part));
      response.on('error', nobody);
      response.on('end', () => {
        try {
          done(JSON.parse(text) as Welcome);
        } catch {
          nobody();
        }
      });
    });
    const slow = setTimeout(() => {
      done({ hangs: true });
      call.destroy();
    }, ANSWER_MS);
    call.on('error', nobody);
    call.end(JSON.stringify(hello));
  });
}

function isRunning(id: number): boolean {
  try {
    process.kill(id, 0);
    return true;
  } catch {
    return false;
  }
}
