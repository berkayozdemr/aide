import { request } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';

/**
 * Claude Code reports to one copy of AIDE, so only one should run. A new copy says hello to the one that is open, over
 * the same socket. Electron has a lock for this, but it always keeps the old copy, and someone who starts a newer build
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
}

/** To answer at all. A question to the reader comes after that, and can take as long as it needs. */
const ANSWER_MS = 3_000;
const LEAVE_MS = 10_000;

/** Whether this copy should run. If so, the other one is gone by now, unless it is too old to know about this. */
export async function mayRun(path: string, hello: Hello): Promise<boolean> {
  const { stays, leaves } = await greet(path, hello);
  for (const start = Date.now(); leaves && isRunning(leaves) && Date.now() - start < LEAVE_MS; ) await sleep(50);
  return !stays;
}

function greet(path: string, hello: Hello): Promise<Welcome> {
  return new Promise((done) => {
    const nobody = () => {
      clearTimeout(slow);
      done({});
    };
    const call = request({ socketPath: path, path: '/hello', method: 'POST', headers: { 'content-type': 'application/json' } }, (response) => {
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
    const slow = setTimeout(() => call.destroy(), ANSWER_MS);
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
