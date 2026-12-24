import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer, request, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { withHooks } from '../src/main/claudeSettings';
import { openLine, reach, type Line } from '../src/main/line';
import { makeBox, onWindows, removeBox, runHook, type Hook } from './box';

/** The line on Windows, with the real hook and the real curl. On a Mac it is one command, see steps.test.ts. */
describe.runIf(onWindows)('the line on Windows', () => {
  let box: string;
  let home: string;
  let folder: string;
  let answer: (response: ServerResponse) => void;
  let line: Line;
  const heard: string[] = [];
  const server = createServer((call, response) => {
    if (!line.knows(call)) return void response.writeHead(403).end();
    let text = '';
    call.setEncoding('utf8').on('data', (part) => (text += part)).on('end', () => (heard.push(text), answer(response)));
  });
  const files = () => readdirSync(folder).filter((name) => name.endsWith('.line'));
  const run = (event: string, input: object = {}) => {
    const { hooks } = withHooks({}) as { hooks: Record<string, { hooks: Hook[] }[]> };
    return runHook(hooks[event]![0]!.hooks[0]!, home, input).printed;
  };

  beforeAll(async () => {
    box = makeBox();
    home = join(box, 'Ada & Löve (100%) ^!');
    folder = join(home, '.aide');
    mkdirSync(home);
    vi.stubEnv('USERPROFILE', home);
    line = openLine(server);
    await vi.waitUntil(() => files().length === 1);
  });
  afterAll(() => {
    server.close();
    removeBox(box);
  });

  it('brings what Claude Code says, and the reply', async () => {
    answer = (response) => response.end('{"reply":"schön → 你好"}');
    const said = { text: 'schön → 你好 "%PATH%" ^& | x'.repeat(5_000) };
    expect(await run('PreToolUse', said)).toBe('{"reply":"schön → 你好"}');
    expect(JSON.parse(heard.at(-1)!)).toEqual(said);
  });

  it('lets in only who read the secret', async () => {
    const call = (options: object) => new Promise((done) => request({ ...reach(), ...options }, (response) => done(response.resume().statusCode)).end());
    answer = (response) => response.end();
    expect(await call({})).toBe(200);
    expect(await call({ headers: {} })).toBe(403);
    expect(await call({ headers: { authorization: 'Bearer x' } })).toBe(403);
  });

  it('lets Claude Code ask when the line goes dead, and only then', async () => {
    const asks = { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask' } };
    answer = (response) => response.destroy();
    expect(JSON.parse(await run('PreToolUse'))).toMatchObject(asks);
    expect(await run('Stop')).toBe('');
    answer = (response) => (response.writeHead(200, { 'content-length': 9 }).flushHeaders(), setTimeout(() => response.destroy(), 100));
    expect(JSON.parse(await run('PreToolUse'))).toMatchObject(asks);
    answer = (response) => response.writeHead(500).end('no');
    expect(await run('PreToolUse')).toBe('');
  });

  it('stays quiet while AIDE is closed, also when a copy went without a goodbye', async () => {
    const left = 'url = "http://127.0.0.1:9/"\nnoproxy = "*"\nsilent\nfail\n';
    line.close();
    // The second window says so too.
    line.close();
    expect(readdirSync(folder).sort()).toEqual(['ask.json', 'hook.cmd']);
    expect(await run('PreToolUse')).toBe('');
    // After a crash, Windows took the sign away that the copy is there. Nobody even tries to call.
    writeFileSync(join(folder, 'crashed.line'), left);
    expect(reach()).toBeNull();
    const start = performance.now();
    expect(await run('PreToolUse')).toBe('');
    expect(performance.now() - start).toBeLessThan(1000);
    // After a power cut, it is still there.
    writeFileSync(join(folder, 'crashed.open'), '');
    expect(await run('PreToolUse')).toBe('');
    expect(files()).toEqual([]);
  });
});
