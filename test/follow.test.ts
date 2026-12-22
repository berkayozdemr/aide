import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launch, typedText } from '../scripts/drive.mjs';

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
const use = (tool_name: string, tool_input: object, cwd?: string, more?: object) =>
  report('PreToolUse', { tool_name, tool_input, tool_use_id: `tool-${++calls}`, ...more }, cwd);
const finish = () => report('PostToolUse', { tool_use_id: `tool-${calls}` }).reply;
const edit = (from: string, to: string, more?: object) =>
  use('Edit', { file_path: join(project, 'cart.ts'), old_string: from, new_string: to }, undefined, more);

const logged = (...blocks: object[]) => `${JSON.stringify({ type: 'assistant', message: { content: blocks } })}\n`;

const eventually = (check: () => Promise<unknown>) => expect.poll(check, { timeout: 4000 });
const next = () => page.getByRole('button', { name: /^Next/ });
const showAll = () => page.locator('.steps').getByRole('button', { name: /^Show it all/ });
const code = () => typedText(page.locator('.step-code[data-ready] .modified .view-lines').last());
const status = () => page.locator('.path-bar .facts').textContent();
const titles = () => page.locator('.step-name').allTextContents();
/** Next shows up when the change is typed, and does nothing for a moment after that. */
const pressNext = async () => {
  if (await showAll().count()) await showAll().click({ timeout: 1000 }).catch(() => {});
  await next().waitFor();
  await page.waitForTimeout(400);
  await next().click();
};
/**
 * The shortcut for Next, as it comes from the keyboard. The Mac's menu doesn't listen to keys pressed by a script, so
 * there the test does what the menu would.
 */
const mac = process.platform === 'darwin';
const pressKeys = (...more: 'isautorepeat'[]) =>
  app.evaluate(({ BrowserWindow }, { mac, more }) => {
    const { webContents } = BrowserWindow.getAllWindows()[0]!;
    if (mac) webContents.once('before-input-event', (event) => event.defaultPrevented || webContents.send('command', 'next-step'));
    webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter', modifiers: [mac ? 'meta' : 'control', ...more] });
  }, { mac, more });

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
  expect(reply.hookSpecificOutput?.additionalContext).toContain('one small step');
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

it('finds a note that Claude Code only wrote in its log', async () => {
  const log = join(box, 'log.jsonl');
  const note = 'Counts the items, because the badge shows that number.';
  const step = edit('  add() {}\n', '  add() {}\n  size() {}\n', { tool_use_id: 'in-log', transcript_path: log });
  // The log can be a little behind.
  await page.waitForTimeout(150);
  writeFileSync(log, logged({ type: 'thinking', thinking: note }, { type: 'tool_use', id: 'in-log' }));
  await eventually(() => page.locator('.step-details').textContent()).toContain(note);
  // The next step must not get this note too.
  await say(note);
  await pressNext();
  expect((await step.reply).hookSpecificOutput?.permissionDecision).toBe('allow');
});

it('keeps the note of a helper apart from what the agent says', async () => {
  mkdirSync(join(box, 'log/subagents'), { recursive: true });
  writeFileSync(join(box, 'log/subagents/agent-h1.jsonl'), logged({ type: 'text', text: 'What: Helps.\nWhy: It is asked to.' }, { type: 'tool_use', id: 'helped' }));
  await say('What: Waits.\nWhy: A helper is at work.');
  const step = edit('  add() {}\n', '  add() {}\n  help() {}\n', { tool_use_id: 'helped', agent_id: 'h1', transcript_path: join(box, 'log.jsonl') });
  await eventually(titles).toContain('Helps');
  await pressNext();
  await step.reply;
  await use('Task', { description: 'help' }).reply;
  await eventually(titles).toContain('Waits');
});

it('asks for a note when a change has none, but not twice in a row', async () => {
  const before = await titles();
  const { hookSpecificOutput: first } = await edit('  add() {}\n', '  add() {}\n  quiet() {}\n').reply;
  expect(first?.permissionDecision).toBe('deny');
  expect(first?.permissionDecisionReason).toContain('Why:');
  expect(await titles()).toEqual(before);
  const again = edit('  add() {}\n', '  add() {}\n  quiet() {}\n');
  await eventually(() => page.locator('.step-details').textContent()).toContain('didn’t say why');
  await pressNext();
  expect((await again.reply).hookSpecificOutput?.permissionDecision).toBe('allow');
});

it('sends a question to a copy of the conversation that can only read', async () => {
  const step = edit('  add() {}\n', '  add() {}\n  count() {}\n');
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
  const step = edit('  add() {}\n', '  add() {}\n  last() {}\n');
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

it('types a change letter by letter, and only lets it go when all of it is there', async () => {
  const step = edit('  add() {}\n', '  add() {}\n  remove(item: string): void {}\n');
  await page.locator('.typing-caret').waitFor();
  expect(await next().count()).toBe(0);
  const seen = new Set<string>();
  while (seen.size < 5) seen.add(/^ {2}rem.*$/m.exec(await code())?.[0] ?? '');
  for (const line of seen) expect('  remove(item: string): void {}'.startsWith(line)).toBe(true);
  // The first press puts the rest on screen. Holding the keys down must not approve it, however slowly they repeat.
  await pressKeys();
  for (let repeat = 0; repeat < 3; repeat++) {
    await page.waitForTimeout(450);
    await pressKeys('isautorepeat');
  }
  expect(await code()).toContain('  remove(item: string): void {}');
  expect(await page.locator('.typing-caret').count()).toBe(0);
  expect(step.waiting()).toBe(true);
  await pressKeys();
  expect((await step.reply).hookSpecificOutput?.permissionDecision).toBe('allow');
});

it('types only the new part of a line, and can type it again', async () => {
  const step = edit('class Cart {', 'export class Cart {');
  await page.locator('.typing-caret').waitFor();
  await eventually(code).toMatch(/^e\w* ?class Cart {/m);
  await next().waitFor();
  await page.getByRole('button', { name: 'Type it again' }).click();
  await showAll().waitFor();
  await pressNext();
  await step.reply;
});

it('types nothing when a file is written again as it was', async () => {
  const step = use('Write', { file_path: join(project, 'cart.ts'), content: cart });
  await next().waitFor({ timeout: 2000 });
  expect(await code()).toContain('add() {}');
  expect(await page.locator('.step-code .line-insert').count()).toBe(0);
  await pressNext();
  await step.reply;
});

it('shows a change at once to someone who asked for less motion', async () => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const step = edit('  add() {}\n', '  add() {}\n  still(): void {}\n');
  await eventually(code).toContain('  still(): void {}');
  expect(await page.locator('.typing-caret').count()).toBe(0);
  await pressNext();
  await step.reply;
  await page.emulateMedia({ reducedMotion: 'no-preference' });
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
  const step = edit('  add() {}\n', '  gone() {}\n');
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
});

it('goes back to the open file when someone picks one', async () => {
  const step = edit('  add() {}\n', '  add() {}\n  more() {}\n');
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
  // The reasons are still wanted.
  const { hookSpecificOutput: told } = await report('UserPromptSubmit', { prompt: 'Add a total' }).reply;
  expect(told?.additionalContext).toContain('Why:');
  expect(told?.additionalContext).not.toContain('Next');
});

it('types every change in turn when the agent does not wait', async () => {
  await eventually(() => page.locator('.typing-caret').count()).toBe(0);
  const names = ['first', 'second', 'third'];
  for (const name of names) await edit('  add() {}\n', `  add() {}\n  ${name}() {}\n`).reply;
  const order: string[] = [];
  await expect
    .poll(async () => {
      const typed = names.find((name) => order.at(-1) !== name && !order.includes(name));
      if (typed && (await code()).includes(`${typed}() {}`)) order.push(typed);
      return order;
    }, { timeout: 9000, interval: 50 })
    .toHaveLength(3);
});

it('leaves someone alone who looks at a file while the agent goes on', async () => {
  await eventually(() => page.locator('.typing-caret').count()).toBe(0);
  for (const name of ['fourth', 'fifth', 'sixth']) await edit('  add() {}\n', `  add() {}\n  ${name}() {}\n`).reply;
  await page.locator('.typing-caret').waitFor();
  await page.locator('.tree-row').filter({ hasText: 'cart.ts' }).click();
  await finish();
  await page.waitForTimeout(1200);
  expect(await page.locator('.step-code').count()).toBe(0);
  await page.getByRole('switch').click();
});

it('comes back to the same place in a file after a step', async () => {
  const code = () => page.locator('.view-lines').first().innerText();
  await command('quick-open');
  await page.locator('.picker input').fill('long.ts:200');
  await page.keyboard.press('Enter');
  await eventually(code).toContain('line200;');
  const step = edit('  add() {}\n', '  add() {}\n  back() {}\n');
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
  const step = edit('  add() {}\n', '  add() {}\n  bye() {}\n');
  await next().waitFor();
  expect(problems).toEqual([]);
  await app.close();
  expect(await step.reply).toEqual({});
  expect(existsSync(join(box, '.aide/claude.sock'))).toBe(false);
  expect(await use('Write', { file_path: join(project, 'x.ts'), content: 'x' }).reply).toEqual({});
});
