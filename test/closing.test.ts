import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launch } from '../scripts/drive.mjs';

/** What happens to a change that waits when its window closes, or when another copy of AIDE starts. */
const box = realpathSync(mkdtempSync('/tmp/aide-'));
const [shop, blog] = [join(box, 'shop'), join(box, 'blog')];
const profile = join(box, 'profile');

let app: ElectronApplication;
let page: Page;
let command: (name: string) => Promise<void>;
let ended: Promise<unknown>;
let hook = '';
let calls = 0;

const report = (event: string, fields: object = {}) => {
  const child = spawn('sh', ['-c', hook], { env: { ...process.env, HOME: box } });
  let output = '';
  let settled = false;
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stdin.on('error', () => {});
  child.stdin.end(JSON.stringify({ session_id: 's', prompt_id: 'p', cwd: shop, permission_mode: 'acceptEdits', hook_event_name: event, ...fields }));
  const reply = new Promise<any>((done) => child.on('close', () => ((settled = true), done(output ? JSON.parse(output) : {}))));
  return { reply, waiting: () => !settled };
};
/** Asks for a change, which then waits for Next. */
const change = async () => {
  await report('MessageDisplay', { message_id: `m${++calls}`, index: 0, delta: 'What: This adds a line.\nWhy: We do this because it is missing.' }).reply;
  const step = report('PreToolUse', { tool_name: 'Write', tool_input: { file_path: join(shop, 'a.ts'), content: `let a = ${calls};\n` }, tool_use_id: `t${calls}` });
  await page.locator('.step-code').waitFor();
  return step;
};

const start = async (more: object = {}) => {
  ({ app, page, command } = await launch({ folder: shop, profile, env: { HOME: box, SHELL: '/bin/sh', ...more } }));
  ended = new Promise((done) => app.process().once('exit', done));
  await page.locator('.tree-row').first().waitFor();
};
/** Answers the question about a change that still waits, and counts how often it comes up. */
const answer = (button: 'Keep Reading' | 'Leave Anyway') =>
  app.evaluate(({ dialog }, button) => {
    const state = globalThis as unknown as { asked: string[] };
    state.asked = [];
    dialog.showMessageBox = (async (_window: unknown, { buttons, detail }: { buttons: string[]; detail: string }) => {
      state.asked.push(detail);
      await new Promise((done) => setTimeout(done, 100));
      return { response: buttons.indexOf(button), checkboxChecked: false };
    }) as typeof dialog.showMessageBox;
  }, button);
const asked = () => app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked);
const windows = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((window) => window.getTitle()).sort());
const quit = () => app.evaluate(({ app }) => void setTimeout(() => app.quit())).catch(() => {});
/** What Claude Code is told when nobody pressed Next: ask, whatever its own settings say. */
const ASKS = { hookSpecificOutput: { permissionDecision: 'ask' } };

beforeAll(async () => {
  for (const folder of [shop, blog, profile]) mkdirSync(folder);
  for (const folder of [shop, blog]) writeFileSync(join(folder, 'README.md'), 'Hello\n');
  const guide = { preset: 'reviewer', detail: 'brief', checks: false, learning: '', knows: '', about: '' };
  writeFileSync(join(profile, 'settings.json'), JSON.stringify({ projects: { [shop]: { guide }, [blog]: { guide } } }));
  await start();
  await page.getByRole('button', { name: 'Connect Claude Code' }).click();
  await page.locator('.cloud').getByText('Connected.').waitFor();
  hook = JSON.parse(readFileSync(join(box, '.claude/settings.json'), 'utf8')).hooks.PreToolUse[0].hooks[0].command;
}, 30_000);

afterAll(async () => {
  await answer('Leave Anyway').catch(() => {});
  await app?.close();
  rmSync(box, { recursive: true, force: true });
});

it('asks before a window, a project or the app closes while a change waits', async () => {
  await report('UserPromptSubmit', { prompt: 'Add a line' }).reply;
  const step = await change();
  await answer('Keep Reading');
  const open = (folder: string) => page.evaluate((folder) => (window as any).aide.openFolder(folder), folder);
  for (const [times, leave] of [
    () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close()),
    quit,
    () => command('close-project'),
    () => open(blog),
    // This one is already open.
    async () => expect(await open(shop)).toMatchObject({ root: shop }),
  ].entries()) {
    await leave();
    await expect.poll(asked).toHaveLength(Math.min(times + 1, 4));
    await page.waitForTimeout(200);
    expect(step.waiting()).toBe(true);
    expect(await windows()).toEqual(['shop']);
    expect(await page.locator('.step-code').count()).toBe(1);
  }
});

it('leaves the decision to Claude Code when someone closes anyway', async () => {
  await answer('Leave Anyway');
  const step = report('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'rm README.md' }, tool_use_id: 'command' });
  await page.waitForTimeout(200);
  await command('close-project');
  expect(await step.reply).toMatchObject(ASKS);
  expect(await asked()).toHaveLength(1);
  await expect.poll(windows).toEqual(['AIDE']);
  // Nothing waits here, so nobody is asked.
  await page.evaluate((folder) => (window as any).aide.openFolder(folder), blog);
  await quit();
  await ended;
});

it('quits after one question, and tells Claude Code', async () => {
  await start();
  await report('UserPromptSubmit', { prompt: 'Add a line' }).reply;
  const step = await change();
  await answer('Leave Anyway');
  await quit();
  expect(await step.reply).toMatchObject(ASKS);
  await ended;
}, 20_000);

it('opens a folder in the copy that is already there', async () => {
  await start();
  const second = spawn(createRequire(import.meta.url)('electron') as string, [resolve(import.meta.dirname, '..'), blog, `--user-data-dir=${profile}`, '--no-sandbox'], { env: { ...process.env, HOME: box }, stdio: 'ignore' });
  await new Promise((done) => second.once('exit', done));
  await expect.poll(windows).toEqual(['blog', 'shop']);
}, 20_000);

it('makes room for another version, once nothing waits any more', async () => {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((window) => window.getTitle() === 'blog')!.close());
  await report('UserPromptSubmit', { prompt: 'Add a line' }).reply;
  const step = await change();
  await answer('Keep Reading');
  // A copy in development never counts as the same one.
  const other = { ELECTRON_RENDERER_URL: 'aide://app/index.html' };
  const second = spawn(createRequire(import.meta.url)('electron') as string, [resolve(import.meta.dirname, '..'), shop, `--user-data-dir=${profile}`, '--no-sandbox'], { env: { ...process.env, HOME: box, ...other }, stdio: 'ignore' });
  await new Promise((done) => second.once('exit', done));
  expect(await asked()).toEqual([expect.stringMatching(/^Another version of AIDE just started/)]);
  expect(step.waiting()).toBe(true);

  await answer('Leave Anyway');
  const first = ended;
  await page.evaluate(() => localStorage.setItem('kept', 'yes'));
  await start(other);
  await first;
  expect(await step.reply).toMatchObject(ASKS);
  // The settings of both are the same ones.
  expect(await page.evaluate(() => localStorage.getItem('kept'))).toBe('yes');
  // Claude Code is heard by the one that is left.
  await report('UserPromptSubmit', { prompt: 'Something else', prompt_id: 'p2' }).reply;
  await expect.poll(() => page.locator('.turn h3').first().textContent()).toBe('Something else');
}, 30_000);
