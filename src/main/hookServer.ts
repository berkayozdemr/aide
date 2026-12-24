import { createServer } from 'node:http';
import { openLine } from './line';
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

/** Listens for Claude Code's reports. Another copy of AIDE says hello here too. */
export function listenForHooks(handle: HookHandler, welcome: (hello: Hello) => Promise<Welcome> | Welcome): () => void {
  const server = createServer((request, response) => {
    if (!line.knows(request)) {
      response.writeHead(403, { connection: 'close' }).end();
      return;
    }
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
        } else if (request.url !== '/there') reply = await handle(report as HookEvent, gone.signal);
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

  server.on('error', (error) => console.error('Could not listen for Claude Code', error));
  const line = openLine(server);

  return () => {
    server.close();
    server.closeAllConnections();
    line.close();
  };
}
