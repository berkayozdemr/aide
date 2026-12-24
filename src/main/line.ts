import { randomBytes, timingSafeEqual } from 'node:crypto';
import { closeSync, constants, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, RequestOptions, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * The line on which Claude Code's hooks, and other copies of AIDE, reach the one that is open. Web pages can't use it, and
 * neither can other users of the computer.
 *
 * On a Mac and on Linux it is a socket file in a private folder. On Windows, Node and curl have no kind of file in common for
 * this. So there it is a port that only this computer can reach, and a small file in the user's own folder tells its number,
 * together with a secret that every call has to bring. Each run of AIDE makes a file with a name of its own.
 */

export interface Line {
  /** Whether a call may come in. */
  knows(call: IncomingMessage): boolean;
  close(): void;
}

const windows = process.platform === 'win32';
/** Makes Windows delete a file by itself when the program that has it open is gone, whatever happened to it. */
const GOES_WITH_US = 0x40;
export const SOCKET = '.aide/claude.sock';
const folder = () => join(homedir(), '.aide');
const inFolder = (name: string) => join(folder(), name);

export function openLine(server: Server): Line {
  mkdirSync(folder(), { recursive: true, mode: 0o700 });
  return windows ? openPort(server) : openSocket(server);
}

/** How to call the copy that is open, or null when there can't be one. */
export function reach(): RequestOptions | null {
  if (!windows) return { socketPath: inFolder('claude.sock') };
  // After a crash, the line is still there but not its sign, see below.
  const file = lines().findLast((name) => existsSync(inFolder(name.replace(/line$/, 'open'))));
  try {
    const [, port, secret] = /127\.0\.0\.1:(\d+)[^]*Bearer (\w+)/.exec(readFileSync(inFolder(file ?? ''), 'utf8'))!;
    return { host: '127.0.0.1', port: Number(port), headers: { authorization: `Bearer ${secret}` } };
  } catch {
    return null;
  }
}

/** An older copy of AIDE can still run. The newest takes over in one move, and neither removes the other's socket. */
function openSocket(server: Server): Line {
  const path = inFolder('claude.sock');
  const own = `${path}.${process.pid}`;
  let inode: number | undefined;
  rmSync(own, { force: true });
  server.listen(own, () => {
    inode = statSync(own).ino;
    renameSync(own, path);
  });
  return {
    knows: () => true,
    close: () => {
      try {
        if (statSync(path).ino === inode) rmSync(path);
      } catch {
        // Already gone.
      }
    },
  };
}

const lines = () => {
  try {
    return readdirSync(folder()).filter((name) => name.endsWith('.line'));
  } catch {
    return [];
  }
};

/** A file that a hook reads at this moment can't be deleted on Windows. That hook does it, once nobody answers there any more. */
const remove = (name: string) => {
  try {
    rmSync(inFolder(name), { force: true });
  } catch {
    // See above.
  }
};

function openPort(server: Server): Line {
  writeFileSync(inFolder('hook.cmd'), HOOK);
  writeFileSync(inFolder('ask.json'), JSON.stringify(ASK));
  const secret = randomBytes(32).toString('hex');
  const word = Buffer.from(`Bearer ${secret}`);
  const name = secret.slice(0, 8);
  const own = `${name}.line`;
  // The hook only calls while this one is there. After a crash, some other program can have the port. Not the line itself,
  // because Windows then keeps others from reading it.
  const sign = openSync(inFolder(`${name}.open`), constants.O_CREAT | constants.O_RDWR | GOES_WITH_US);
  let closed = false;
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address() as AddressInfo;
    // curl reads this as its settings, so the secret doesn't show up in a list of processes.
    const draft = inFolder(`${own}.draft`);
    writeFileSync(draft, `url = "http://127.0.0.1:${port}/"\nheader = "Authorization: Bearer ${secret}"\nheader = "Content-Type: application/json"\nnoproxy = "*"\nsilent\nfail\n`);
    const before = lines();
    renameSync(draft, inFolder(own));
    before.forEach(remove);
  });
  return {
    knows: ({ headers: { authorization = '' } }) => {
      const given = Buffer.from(authorization);
      return given.length === word.length && timingSafeEqual(given, word);
    },
    // Each window says so when Windows shuts down.
    close: () => {
      if (closed) return;
      closed = true;
      remove(own);
      closeSync(sign);
    },
  };
}

/** What Claude Code hears when AIDE stops in the middle of a step, without a word. It then asks about that step itself. */
export const ASK = { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: 'AIDE stopped before anyone could look at this there.' } };
/** curl's codes for a line that went dead. */
export const LINE_WENT_DEAD = [18, 52, 55, 56];

/** ~/.aide/hook.cmd, which the hooks run on Windows. Written new at every start. curl has come with Windows since 2018. */
const HOOK = `@echo off
rem Hands an event of Claude Code to AIDE and prints the reply. When AIDE is closed, nothing happens.
set "line="
for %%f in (*.line) do if exist "%%~nf.open" set "line=%%f"
if not defined line exit /b 0
"%SystemRoot%\\System32\\curl.exe" -q -K "%line%" --data-binary @-
set "code=%errorlevel%"
rem Nobody is there, as after a power cut. To find that out takes two seconds, so the next hook shouldn't have to.
if "%code%"=="7" del "%line%" 2>nul
rem AIDE stopped in the middle of a step, so Claude Code asks about it.
if "%~1"=="PreToolUse" for %%c in (${LINE_WENT_DEAD.join(' ')}) do if "%code%"=="%%c" type ask.json
exit /b 0
`.replaceAll('\n', '\r\n');
