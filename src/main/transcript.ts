import { type FileHandle, open } from 'node:fs/promises';
import type { HookEvent } from './hookServer';

/**
 * Finds the note for a step in Claude Code's own log of the conversation. Newer models send a note of more than a
 * sentence or two as a "progress update", which is stored as thinking and never reported as a message:
 * https://platform.claude.com/docs/en/build-with-claude/thinking
 */

/** The step is among the last things in the log, and a log can grow very long. */
const TAIL = 4 * 1024 * 1024;

/** The log is written in the background, so the step, or the whole file, can take a moment to show up. */
const WAITS_MS = [0, 50, 100, 200, 400];

interface Block {
  type: string;
  id?: string;
  text?: string;
  thinking?: string;
}

/** What the agent wrote between its previous step and this one, or null when this one isn't in the log. */
export function noteBefore(log: string, step: string): string | null {
  const texts: string[] = [];
  let update = '';
  let found = false;
  read: for (const line of log.split('\n').reverse()) {
    const entry = parse(line);
    if (found && entry?.type === 'user') break;
    if (entry?.type !== 'assistant' || !Array.isArray(entry.message?.content)) continue;
    for (const block of entry.message.content.toReversed()) {
      if (!found) found = block.type === 'tool_use' && block.id === step;
      else if (block.type === 'tool_use') break read;
      else if (block.type === 'text' && block.text?.trim()) texts.unshift(block.text.trim());
      // Only the last one is about this step. Private thinking has no text here.
      else if (block.type === 'thinking') update ||= block.thinking?.trim() ?? '';
    }
  }
  return found ? texts.join('\n') || update : null;
}

/** A helper writes a log of its own, next to the main one. */
const logOf = ({ transcript_path: path, agent_id: helper }: HookEvent) => (helper ? path?.replace(/\.jsonl$/, `/subagents/agent-${helper}.jsonl`) : path);

/** Whether a call got its answer, also when someone turned it down. */
export async function isAnswered(event: HookEvent, call: string): Promise<boolean> {
  const file = logOf(event);
  return !!file && (await readEnd(file)).includes(`"tool_use_id":${JSON.stringify(call)}`);
}

export async function noteInLog(event: HookEvent): Promise<string> {
  const { tool_use_id: step } = event;
  const file = logOf(event);
  if (!file || !step) return '';
  for (const wait of WAITS_MS) {
    await new Promise((done) => setTimeout(done, wait));
    const note = noteBefore(await readEnd(file), step);
    if (note !== null) return note;
  }
  return '';
}

function parse(line: string): { type?: string; message?: { content?: Block[] | string } } | null {
  try {
    return JSON.parse(line);
  } catch {
    // Cut off at the start of the part that was read, or still being written.
    return null;
  }
}

async function readEnd(path: string): Promise<string> {
  let file: FileHandle | undefined;
  try {
    file = await open(path);
    const { size } = await file.stat();
    const length = Math.min(size, TAIL);
    const { buffer, bytesRead } = await file.read(Buffer.alloc(length), 0, length, size - length);
    return buffer.toString('utf8', 0, bytesRead);
  } catch {
    // A new conversation has no log yet.
    return '';
  } finally {
    await file?.close();
  }
}
