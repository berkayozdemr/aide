import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launch } from '../scripts/drive.mjs';

/**
 * Follows a stand-in for Claude Code: it runs the hooks that AIDE put in the settings, the way Claude Code would.
 * The folder is short because a socket's path can't be long.
 */
const box = realpathSync(mkdtempSync('/tmp/aide-'));
const project = join(box, 'shop');
const settings = join(box, '.claude/settings.json');
const own = `${JSON.stringify({ model: 'opus', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'true' }] }] } }, null, 4)}\n`;
const cart = 'class Cart {\n  add() {}\n}\n';

let app: ElectronApplication;
let page: Page;
let command: (name: string) => Promise<void>;
let problems: string[];

type Reply = { hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string; additionalContext?: string } };
let hook = '';
let calls = 0;

function report(event: string, fields: object = {}, cwd = project) {
  const input = JSON.stringify({ session_id: 'session-1', prompt_id: 'prompt-1', cwd, permission_mode: 'default', hook_event_name: event, ...fields });
  const child = spawn('sh', ['-c', hook], { detached: true, env: { ...process.env, HOME: box, http_proxy: 'http://127.0.0.1:9' } });
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stdin.end(input);
  let settled = false;
  const reply = new Promise<Reply>((done) => child.on('close', () => ((settled = true), done(output ? JSON.parse(output) : {}))));
  return { reply, waiting: () => !settled, interrupt: () => process.kill(-child.pid!, 'SIGKILL') };
}
const say = (text: string) => report('MessageDisplay', { message_id: `m${++calls}`, index: 0, final: true, delta: text }).reply;
let tool = '';
const use = (tool_name: string, tool_input: object, cwd?: string) =>
  report('PreToolUse', { tool_name, tool_input, tool_use_id: (tool = `tool-${++calls}`) }, cwd);
const finish = () => report('PostToolUse', { tool_use_id: tool }).reply;
const edit = (from: string, to: string) => use('Edit', { file_path: join(project, 'cart.ts'), old_string: from, new_string: to });

/** A step of its own starts with a note. */
const begin = async (from: string, to: string) => {
  await finish();
  await say('What: Does one thing.');
  return edit(from, to);
};

const eventually = (check: () => Promise<unknown>) => expect.poll(check, { timeout: 4000 });
const next = () => page.getByRole('button', { name: /^Next/ });
const status = () => page.locator('.path-bar .facts').textContent();
const titles = () => page.locator('.step-name').allTextContents();
/** AIDE ignores Next for a moment after a step appears. */
const pressNext = async () => {
  await next().waitFor();
  await page.waitForTimeout(400);
  await next().click();
};

beforeAll(async () => {
  for (const folder of [project, join(box, '.claude'), join(box, 'bin'), join(box, 'elsewhere')]) mkdirSync(folder);
  writeFileSync(settings, own);
  writeFileSync(join(project, 'cart.ts'), cart);
  writeFileSync(join(project, 'long.ts'), Array.from({ length: 300 }, (_, i) => `let line${i + 1};`).join('\n'));
  // The question must reach the "claude" that the person's own shell finds.
  writeFileSync(join(box, '.profile'), `export PATH="${box}/bin:$PATH"\n`);
  writeFileSync(
    join(box, 'bin/claude'),
    `#!/bin/sh\nprintf '%s\\n' "$@" > "${box}/asked-with"\ncat > "${box}/asked"\n` +
      `echo '{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"It adds"}}}'\n` +
      `echo '{"type":"result","is_error":false,"result":"It adds things **up**."}'\n`,
  );
  chmodSync(join(box, 'bin/claude'), 0o755);
  ({ app, page, command, problems } = await launch({ folder: project, env: { HOME: box, SHELL: '/bin/sh' } }));
  await page.getByRole('button', { name: 'Connect Claude Code' }).waitFor();
}, 30000);

afterAll(async () => {
  await app?.close();
  rmSync(box, { recursive: true, force: true });
});

it('connects only when asked, and keeps the other settings', async () => {
  expect(readFileSync(settings, 'utf8')).toBe(own);
  await page.getByRole('button', { name: 'Connect Claude Code' }).click();
  await page.getByText('Connected.').waitFor();
  const now = JSON.parse(readFileSync(settings, 'utf8'));
  expect(now.model).toBe('opus');
  expect(now.hooks.Stop).toHaveLength(2);
  hook = now.hooks.PreToolUse[0].hooks[0].command;
});

it('asks for small steps when a prompt comes in', async () => {
  const reply = await report('UserPromptSubmit', { prompt: 'Add a total' }).reply;
  expect(reply.hookSpecificOutput?.additionalContext).toContain('one small idea');
  await eventually(() => page.locator('.turn h3').textContent()).toBe('Add a total');
});

it('holds a change, shows what and why, and lets it go on Next', async () => {
  await use('Read', { file_path: join(project, 'cart.ts') }).reply;
  await finish();
  await say('What: Adds a total.\nWhy: The checkout needs it.');
  const step = edit('  add() {}\n', '  add() {}\n  total() {}\n');
  await eventually(titles).toEqual(['Adds a total']);
  expect(await status()).toBe('Not in the file yet');
  expect(await page.locator('.step-details').textContent()).toContain('The checkout needs it.');
  expect(await page.locator('.looks').textContent()).toBe('Looked at cart.ts');
  await eventually(() => page.locator('.step-code .line-insert').count()).toBeGreaterThan(0);
  expect(step.waiting()).toBe(true);
  await pressNext();
  expect((await step.reply).hookSpecificOutput?.permissionDecision).toBe('allow');
  await finish();
  await eventually(status).toBe('Written');
});

it('lets the small changes that finish a step follow without a stop', async () => {
  const test = use('Write', { file_path: join(project, 'cart.test.ts'), content: 'total();\n' });
  expect((await test.reply).hookSpecificOutput?.permissionDecision).toBe('allow');
  await finish();
  expect(await titles()).toEqual(['Adds a total']);
  await eventually(() => page.locator('.step-file').allTextContents()).toEqual(['TScart.ts+1', 'TScart.test.ts+1']);
  await page.locator('.step-file').last().click();
  await eventually(() => page.locator('.path-bar .path').textContent()).toContain('cart.test.ts');
  expect(await page.locator('.step-details').textContent()).toContain('The checkout needs it.');
});

it('stops again when a step keeps growing', async () => {
  const more = use('Write', { file_path: join(project, 'more.ts'), content: 'let a;\n'.repeat(59) });
  await next().waitFor();
  expect(more.waiting()).toBe(true);
  await pressNext();
  await more.reply;
  await finish();
});

it('waits for a note that arrives late', async () => {
  const step = edit('  add() {}\n', '  add() {}\n  late() {}\n');
  await page.waitForTimeout(100);
  await say('What: Comes in late.');
  await next().waitFor();
  expect((await titles()).at(-1)).toBe('Comes in late');
  await pressNext();
  await step.reply;
});

it('sends a question to a copy of the conversation that can only read', async () => {
  const step = await begin('  add() {}\n', '  add() {}\n  count() {}\n');
  await next().waitFor();
  await page.locator('.step-code .modified .view-line', { hasText: 'count' }).click({ clickCount: 3 });
  await page.getByPlaceholder('Ask about line 3').fill('What is this?');
  await page.keyboard.press('Enter');
  await eventually(() => page.locator('.question .prose').textContent()).toBe('It adds things up.');
  const flags = readFileSync(join(box, 'asked-with'), 'utf8');
  for (const flag of ['--resume\nsession-1\n--fork-session', '--tools\nRead\n', '{"disableAllHooks":true}']) expect(flags).toContain(flag);
  const asked = readFileSync(join(box, 'asked'), 'utf8');
  for (const part of ['What is this?', 'count() {}', 'not in the file yet']) expect(asked).toContain(part);
  expect(step.waiting()).toBe(true);
  await pressNext();
  await step.reply;
});

it('sends a change back when it is too big, but only once', async () => {
  const write = { file_path: join(project, 'big.ts'), content: 'let a;\n'.repeat(100) };
  const { hookSpecificOutput: first } = await use('Write', write).reply;
  expect(first?.permissionDecision).toBe('deny');
  expect(first?.permissionDecisionReason).toContain('100 lines');
  const again = use('Write', write);
  await eventually(status).toBe('New file, not created yet');
  await pressNext();
  expect((await again.reply).hookSpecificOutput?.permissionDecision).toBe('allow');
});

it('never lets a step go that is not on screen', async () => {
  const step = await begin('  add() {}\n', '  add() {}\n  last() {}\n');
  await next().waitFor();
  await page.locator('.step-title').first().click();
  await page.getByRole('button', { name: /^Go to the waiting step/ }).waitFor();
  await page.waitForTimeout(400);
  await command('next-step');
  await next().waitFor();
  expect(step.waiting()).toBe(true);
  await page.waitForTimeout(400);
  await command('next-step');
  expect((await step.reply).hookSpecificOutput?.permissionDecision).toBe('allow');
});

it('holds shell commands that write files, without approving them', async () => {
  const quiet = await use('Bash', { command: 'ls', description: 'List files' }).reply;
  expect(quiet).toEqual({});
  const step = use('Bash', { command: 'echo x > a.txt', description: 'Write a file' });
  await next().waitFor();
  await eventually(() => page.locator('.step-details pre').textContent()).toBe('echo x > a.txt');
  await pressNext();
  expect(await step.reply).toEqual({});
});

it('notices when the agent is interrupted', async () => {
  const step = await begin('  add() {}\n', '  gone() {}\n');
  await next().waitFor();
  step.interrupt();
  await eventually(() => next().count()).toBe(0);
  await eventually(status).toBe('Stopped before it was written');
});

it('leaves other projects and planning alone', async () => {
  const file_path = join(box, 'elsewhere/a.ts');
  expect(await use('Write', { file_path, content: 'x' }, join(box, 'elsewhere')).reply).toEqual({});
  expect(await use('Write', { file_path, content: 'x' }).reply).toEqual({});
  const plan = report('PreToolUse', { tool_name: 'Write', tool_input: { file_path: join(project, 'p.md'), content: 'x' }, tool_use_id: 'plan', permission_mode: 'plan' });
  expect(await plan.reply).toEqual({});
  await report('PostToolUse', { tool_use_id: 'plan' }).reply;
});

it('goes back to the open file when someone picks one', async () => {
  const step = await begin('  add() {}\n', '  add() {}\n  more() {}\n');
  await next().waitFor();
  await page.locator('.tree-row').filter({ hasText: 'cart.ts' }).click();
  await eventually(() => page.locator('.step-code').count()).toBe(0);
  await page.getByRole('button', { name: /^Go to the waiting step/ }).click();
  await eventually(status).toBe('Not in the file yet');
  // Switching pauses off lets it go, and leaves the permission to Claude Code.
  await page.getByRole('switch').click();
  expect(await step.reply).toEqual({});
  expect(await edit('  add() {}\n', '  add() {}\n  free() {}\n').reply).toEqual({});
  await eventually(() => page.locator('.step[data-shown]').textContent()).toContain('cart.ts');
  await page.getByRole('switch').click();
});

it('comes back to the same place in a file after a step', async () => {
  const code = () => page.locator('.view-lines').first().innerText();
  await command('quick-open');
  await page.locator('.picker input').fill('long.ts:200');
  await page.keyboard.press('Enter');
  await eventually(code).toContain('line200;');
  const step = await begin('  add() {}\n', '  add() {}\n  back() {}\n');
  await pressNext();
  await step.reply;
  await page.locator('.tab-label', { hasText: 'long.ts' }).click();
  await eventually(() => page.locator('.step-code').count()).toBe(0);
  await eventually(code).toContain('line200;');
});

it('shows how the prompt ended', async () => {
  await report('Stop', { last_assistant_message: 'The cart has a `total` now.' }).reply;
  await eventually(() => page.locator('.turn > .prose').textContent()).toBe('The cart has a total now.');
});

it('puts the settings back when disconnected', async () => {
  await command('disconnect');
  await eventually(async () => readFileSync(settings, 'utf8')).toBe(own);
});

it('releases a waiting step when AIDE closes, and stays silent afterwards', async () => {
  const step = await begin('  add() {}\n', '  add() {}\n  bye() {}\n');
  await next().waitFor();
  expect(problems).toEqual([]);
  await app.close();
  expect(await step.reply).toEqual({});
  expect(existsSync(join(box, '.aide/claude.sock'))).toBe(false);
  expect(await use('Write', { file_path: join(project, 'x.ts'), content: 'x' }).reply).toEqual({});
});
