import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launch } from '../scripts/drive.mjs';
import { homeIn, hookIn, makeBox, onWindows, removeBox, runHook } from './box';
import { standIn } from './standIn';

/** What happens to a change that waits when its window closes, or when another copy of AIDE starts. */
const box = makeBox();
const [shop, blog] = [join(box, 'shop'), join(box, 'blog')];
const profile = join(box, 'profile');

let app: ElectronApplication;
let page: Page;
let command: (name: string) => Promise<void>;
let ended: Promise<unknown>;
let changes = 0;
// In this mode, Claude Code doesn't ask about changes by itself.
const claude = standIn(box, shop, 'acceptEdits');

/** Asks for a change, which then waits for Next. */
const change = async () => {
  const step = await claude.write('a.ts', `let a = ${++changes};\n`);
  await page.locator('.step-code').waitFor();
  return step;
};

const start = async (more: object = {}) => {
  ({ app, page, command } = await launch({ folder: shop, profile, env: { ...homeIn(box), ...more } }));
  ended = new Promise((done) => app.process().once('exit', done));
  await page.locator('.tree-row').first().waitFor();
};
/** Starts AIDE once more, the way someone does who forgot that it is open. */
const startAgain = (folder: string, more: object = {}) => {
  const copy = spawn(createRequire(import.meta.url)('electron') as string, [resolve(import.meta.dirname, '..'), folder, `--user-data-dir=${profile}`, '--no-sandbox'], {
    env: { ...process.env, ...homeIn(box), ...more },
    stdio: 'ignore',
  });
  return Object.assign(copy, { over: new Promise((done) => copy.once('exit', done)) });
};
const runs = ({ exitCode, signalCode }: ChildProcess) => exitCode === null && signalCode === null;

type Button = 'Keep Reading' | 'Leave Anyway';
/** Answers the question about a change that still waits, for all windows or by project, and counts how often it comes up. Without an answer, it stays open until this is called again, and then someone keeps reading. */
const answer = (button: Button | Record<string, Button> | null, after = 100) =>
  app.evaluate(({ dialog }, [button, after]) => {
    const state = globalThis as unknown as { asked: string[]; open?: (() => void)[] };
    state.open?.forEach((done) => done());
    [state.asked, state.open] = [[], []];
    dialog.showMessageBox = (async (window: { getTitle(): string }, { buttons, detail }: { buttons: string[]; detail: string }) => {
      state.asked.push(detail);
      await new Promise<void>((done) => (button ? setTimeout(done, after) : state.open!.push(done)));
      const pressed = typeof button === 'string' ? button : button?.[window.getTitle()];
      return { response: buttons.indexOf(pressed ?? 'Keep Reading'), checkboxChecked: false };
    }) as unknown as typeof dialog.showMessageBox;
  }, [button, after] as const);
const asked = () => app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked);
/** Closes a window the way its red button does. */
const closeWindow = (title: string) => app.evaluate(({ BrowserWindow }, title) => BrowserWindow.getAllWindows().find((window) => window.getTitle() === title)!.close(), title);
const windows = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((window) => window.getTitle()).sort());
/** On Windows a script can't press these keys for another program, and what the test started there is only a shell around AIDE. */
const pressCtrlC = () => (onWindows ? app.evaluate(() => void process.emit('SIGINT')) : app.process().kill('SIGINT'));
const quit = () => app.evaluate(({ app }) => void setTimeout(() => app.quit())).catch(() => {});

beforeAll(async () => {
  for (const folder of [shop, blog, profile]) mkdirSync(folder);
  for (const folder of [shop, blog]) writeFileSync(join(folder, 'README.md'), 'Hello\n');
  const guide = { preset: 'reviewer', detail: 'brief', checks: false, learning: '', knows: '', about: '' };
  writeFileSync(join(profile, 'settings.json'), JSON.stringify({ language: 'en', projects: { [shop]: { guide }, [blog]: { guide } } }));
  await start();
  await page.getByRole('button', { name: 'Connect Claude Code' }).click();
  await page.locator('.cloud').getByText('Connected.').waitFor();
}, 30_000);

afterAll(async () => {
  await answer('Leave Anyway').catch(() => {});
  await app?.close();
  removeBox(box);
});

it('asks before a window, a project or the app closes while a change waits', async () => {
  await claude.prompt('Add a line');
  await command('toggle-countdown');
  const step = await change();
  const countdown = page.getByRole('button', { name: 'Stop the countdown' });
  await countdown.waitFor();
  await answer('Keep Reading');
  const open = (folder: string) => page.evaluate((folder) => (window as any).aide.openFolder(folder), folder);
  for (const [times, leave] of [
    () => closeWindow('shop'),
    quit,
    // Ctrl+C in a terminal can come twice.
    pressCtrlC,
    pressCtrlC,
    () => command('close-project'),
    () => open(blog),
    // This one is already open.
    async () => expect(await open(shop)).toMatchObject({ root: shop }),
  ].entries()) {
    await leave();
    await expect.poll(asked).toHaveLength(Math.min(times + 1, 6));
    await page.waitForTimeout(200);
    expect(step.waiting()).toBe(true);
    expect(await windows()).toEqual(['shop']);
    expect(await page.locator('.step-code').count()).toBe(1);
    // Nobody reads behind the question.
    expect(await countdown.count()).toBe(0);
  }

  // Another change can come in while the question stays open.
  await answer(null);
  await quit();
  await expect.poll(asked).toHaveLength(1);
  step.interrupt();
  const second = await change();
  await countdown.waitFor();
  await countdown.waitFor({ state: 'detached', timeout: 20_000 });
  expect(second.waiting()).toBe(true);
  second.interrupt();
  await command('toggle-countdown');
}, 40_000);

/** A change that AIDE has to look up the reason of. It isn't a step yet then. */
const lateChange = async () => {
  const file = { file_path: join(shop, 'late.ts'), content: 'let late;\n' };
  const step = claude.report('PreToolUse', { tool_name: 'Write', tool_input: file, tool_use_id: `late${++changes}`, transcript_path: join(box, 'log.jsonl') });
  await page.waitForTimeout(300);
  return step;
};

it('leaves the decision to Claude Code when someone closes anyway', async () => {
  await answer('Leave Anyway');
  const step = await claude.run('rm README.md');
  await page.waitForTimeout(200);
  await command('close-project');
  expect(await step.decision).toBe('ask');
  expect(await asked()).toHaveLength(1);
  await expect.poll(windows).toEqual(['AIDE']);

  for (const leave of [() => page.evaluate(() => (window as any).aide.closeProject()), quit]) {
    await page.evaluate((folder) => (window as any).aide.openFolder(folder), shop);
    const late = await lateChange();
    await leave();
    expect(await late.decision).toBe('ask');
  }
  await ended;
}, 20_000);

it('quits after one question, and tells Claude Code', async () => {
  await start();
  await claude.prompt('Add a line');
  const step = await change();
  await answer('Leave Anyway');
  await quit();
  expect(await step.decision).toBe('ask');
  await ended;
}, 20_000);

it('lets Claude Code ask when AIDE crashes', async () => {
  await start();
  await claude.prompt('Add a line');
  const step = await change();
  process.kill(await app.evaluate(() => process.pid), 'SIGKILL');
  expect(await step.decision).toBe('ask');
  await ended;
  // From then on it works as if AIDE were not there, and doesn't look for it for seconds.
  const since = performance.now();
  expect(await runHook(hookIn(box), box, { hook_event_name: 'PreToolUse' }).printed).toBe('');
  expect(performance.now() - since).toBeLessThan(1500);
}, 20_000);

it('keeps one of two copies that start at the same moment', async () => {
  const copies = [startAgain(shop), startAgain(shop)];
  await Promise.race(copies.map((copy) => copy.over));
  await new Promise((done) => setTimeout(done, 1000));
  const left = copies.filter(runs);
  expect(left).toHaveLength(1);
  left[0]!.kill();
  await left[0]!.over;
}, 20_000);

it('opens a folder in the copy that is already there, once', async () => {
  await start();
  for (const folder of [blog, blog, shop]) await startAgain(folder).over;
  await expect.poll(windows).toEqual(['blog', 'shop']);
  expect(await page.evaluate((folder) => (window as any).aide.openFolder(folder), blog)).toBeNull();
  expect(await windows()).toEqual(['blog', 'shop']);
}, 20_000);

it('asks about each window when AIDE quits, also when a change came in meanwhile', async () => {
  await answer({ shop: 'Leave Anyway', blog: 'Keep Reading' }, 1500);
  await claude.prompt('Add a line');
  const step = await change();
  await quit();
  await expect.poll(asked).toHaveLength(1);
  const other = await standIn(box, blog).write('b.ts', 'let b;\n');
  await expect.poll(asked, { timeout: 5000 }).toHaveLength(2);
  await page.waitForTimeout(1700);
  expect([step.waiting(), other.waiting()]).toEqual([true, true]);
  for (const one of [step, other]) one.interrupt();
  await expect.poll(() => page.getByText('Waiting for you').count()).toBe(0);
  await answer('Leave Anyway');
  await closeWindow('blog');
}, 20_000);

it('makes room for another version, once nothing waits any more', async () => {
  await claude.prompt('Add a line');
  const step = await change();
  await answer('Keep Reading');
  // A copy in development never counts as the same one.
  const other = { ELECTRON_RENDERER_URL: 'aide://app/index.html' };
  await startAgain(shop, other).over;
  expect(await asked()).toEqual([expect.stringMatching(/^Another version of AIDE just started/)]);
  expect(step.waiting()).toBe(true);

  await answer('Leave Anyway');
  const first = ended;
  await page.evaluate(() => localStorage.setItem('kept', 'yes'));
  await start(other);
  await first;
  expect(await step.decision).toBe('ask');
  // The settings of both are the same ones.
  expect(await page.evaluate(() => localStorage.getItem('kept'))).toBe('yes');
  // Claude Code is heard by the one that is left.
  await claude.prompt('Something else');
  await expect.poll(() => page.locator('.turn h3').first().textContent()).toBe('Something else');
}, 30_000);

it('also makes room when the question about a window never gets an answer', async () => {
  await answer(null);
  const step = await change();
  await closeWindow('shop');
  await expect.poll(asked).toHaveLength(1);
  // The other copy waits for the same answer.
  const next = startAgain(shop, { ELECTRON_RENDERER_URL: 'aide://app/' });
  await page.waitForTimeout(1500);
  expect([runs(next), await asked()]).toEqual([true, [expect.any(String)]]);
  step.interrupt();
  await page.waitForTimeout(300);
  await closeWindow('shop');
  await ended;
  await page.context().browser()?.close().catch(() => {});
  await new Promise((done) => setTimeout(done, 1500));
  expect(runs(next)).toBe(true);
  next.kill();
  await next.over;
}, 20_000);
