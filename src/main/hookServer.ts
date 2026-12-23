import { mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname } from 'node:path';
import type { Hello, Welcome } from './oneCopy';

/** One report from Claude Code. The fields depend on the event: https://code.claude.com/docs/en/hooks */
export interface HookEvent {
  hook_event_name: string;
  session_id: string;
  transcript_path?: string;
  /** Set when a helper does this, not the agent itself. */
  agent_id?: string;
  cwd: string;
  prompt_id?: string;
  permission_mode?: string;
  prompt?: string;
  message_id?: string;
  index?: number;
  delta?: string;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
  tool_use_id?: string;
  last_assistant_message?: string;
}

/** `gone` fires when Claude Code stops waiting for the reply, for example because someone pressed Esc. */
export type HookHandler = (event: HookEvent, gone: AbortSignal) => Promise<object> | object;

/**
 * Listens for Claude Code's reports on a socket file. Web pages can't reach it, and neither can other users of the
 * computer, because its folder is private. Another copy of AIDE says hello here too.
 */
export function listenForHooks(path: string, handle: HookHandler, welcome: (hello: Hello) => Promise<Welcome> | Welcome): () => void {
  const server = createServer((request, response) => {
    const gone = new AbortController();
    response.on('close', () => {
      if (!response.writableFinished) gone.abort();
    });
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', async () => {
      let reply: object = {};
      response.setHeader('content-type', 'application/json');
      try {
        const report: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (request.url === '/hello') {
          // This says that someone is here, before the reader is asked anything.
          response.flushHeaders();
          reply = await welcome(report as Hello);
        } else reply = await handle(report as HookEvent, gone.signal);
      } catch (error) {
        // A mistake here must never hold up the agent.
        console.error('Could not handle a report from Claude Code', error);
      }
      response.end(JSON.stringify(reply));
    });
  });
  // A pause lasts as long as the reader needs.
  server.requestTimeout = 0;
  server.timeout = 0;

  // An older copy of AIDE can still run. The newest takes over in one move, and neither removes the other's socket.
  const own = `${path}.${process.pid}`;
  let inode: number | undefined;
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  rmSync(own, { force: true });
  server.on('error', (error) => console.error('Could not listen for Claude Code', error));
  server.listen(own, () => {
    inode = statSync(own).ino;
    renameSync(own, path);
  });

  return () => {
    server.close();
    server.closeAllConnections();
    try {
      if (statSync(path).ino === inode) rmSync(path);
    } catch {
      // Already gone.
    }
  };
}
