import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launch } from '../scripts/drive.mjs';

/** Chooses what AIDE explains, and follows a stand-in for Claude Code to see that it gets there. See follow.test.ts. */
const box = realpathSync(mkdtempSync('/tmp/aide-'));
const shop = join(box, 'shop');
const blog = join(box, 'blog');
const notes = join(box, '.aide/notes');
const profile = join(box, 'profile');

let app: ElectronApplication;
let page: Page;
let command: (name: string) => Promise<void>;
let problems: string[];

const open = async (folder?: string) => {
  await app?.close();
  ({ app, page, command, problems } = await launch({ folder, profile, guide: null, env: { HOME: box, SHELL: '/bin/sh' } }));
};
const dialog = () => page.locator('.guide');
const choice = (name: string) => dialog().getByRole('radio', { name });
const press = (name: string) => dialog().getByRole('button', { name }).click();
const current = () => page.locator('.guide-name').textContent();
const saved = () => JSON.parse(readFileSync(join(profile, 'settings.json'), 'utf8')).projects ?? {};
const eventually = (check: () => Promise<unknown>) => expect.poll(check, { timeout: 4000 });

let hook = '';
let calls = 0;
function report(event: string, fields: object = {}) {
  const child = spawn('sh', ['-c', hook], { env: { ...process.env, HOME: box } });
  let output = '';
  let settled = false;
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stdin.end(JSON.stringify({ session_id: 'session-1', prompt_id: 'prompt-1', cwd: shop, permission_mode: 'default', hook_event_name: event, ...fields }));
  const reply = new Promise<any>((done) => child.on('close', () => ((settled = true), done(output ? JSON.parse(output).hookSpecificOutput : undefined))));
  return { reply, waiting: () => !settled };
}
/** Writes a lesson or a warning, the way Claude Code would. */
async function write(file: string, content: string) {
  const call = { tool_name: 'Write', tool_input: { file_path: join(notes, file), content }, tool_use_id: `tool-${++calls}` };
  const reply = await report('PreToolUse', call).reply;
  mkdirSync(notes, { recursive: true });
  writeFileSync(join(notes, file), content);
  await report('PostToolUse', call).reply;
  return reply;
}
async function edit(what: string) {
  await report('MessageDisplay', { message_id: `m${++calls}`, index: 0, final: true, delta: `What: ${what}.\nWhy: The shop needs it.` }).reply;
  return report('PreToolUse', { tool_name: 'Edit', tool_input: { file_path: join(shop, 'cart.ts'), old_string: 'x', new_string: `x${calls}` }, tool_use_id: `tool-${++calls}` });
}
const next = () => page.getByRole('button', { name: /^Next/ });
/** Hex says it line by line first, see talk.test.ts. Skip opens the cloud with all of it. */
const ready = async () => {
  const skip = page.locator('.cloud').getByRole('button', { name: 'Skip' });
  await skip.or(next()).first().waitFor();
  if (await skip.count()) await skip.click();
  await next().waitFor();
  await page.waitForTimeout(400);
};

beforeAll(async () => {
  for (const folder of [shop, blog]) mkdirSync(folder);
  writeFileSync(join(shop, 'cart.ts'), 'let x;\n');
  await open(shop);
}, 30_000);

afterAll(async () => {
  await app?.close();
  rmSync(box, { recursive: true, force: true });
});

it('asks for each new project, and again when someone put it off', async () => {
  await dialog().waitFor();
  expect(await dialog().getByRole('heading').textContent()).toBe('What brings you to shop?');
  expect(await dialog().getByRole('button', { name: 'Start' }).isDisabled()).toBe(true);
  await press('Not now');
  expect(await current()).toBe('Choose your explanations');
  expect(saved()[shop]?.guide).toBeUndefined();

  await open(shop);
  await dialog().waitFor();
  await choice('learning a new tech').check();
  await dialog().getByLabel('I’m learning', { exact: true }).fill('SwiftUI');
  await dialog().getByLabel('I already know').fill('React');
  await press('Start');
  await eventually(current).toBe('Learning SwiftUI');
  await eventually(async () => saved()[shop]?.guide).toEqual({ preset: 'new-tech', detail: 'normal', checks: false, learning: 'SwiftUI', knows: 'React', about: '' });
}, 30_000);

it('remembers the choice per project, and starts a new one from the last', async () => {
  // The last choice is saved a moment later, which takes longer on a busy computer.
  await eventually(() => page.evaluate(() => JSON.parse(localStorage.getItem('preferences') ?? '{}').lastGuide?.preset)).toBe('new-tech');
  await open(blog);
  await dialog().waitFor();
  expect(await choice('learning a new tech').isChecked()).toBe(true);
  await choice('new to coding').check();
  await press('Start');
  await eventually(async () => saved()[blog]?.guide?.preset).toBe('beginner');

  await open(shop);
  await eventually(current).toBe('Learning SwiftUI');
  expect(await dialog().count()).toBe(0);
}, 30_000);

it('tells Claude Code, and passes a change on while a step waits', async () => {
  await page.getByRole('button', { name: 'Connect Claude Code' }).click();
  await page.locator('.cloud').getByText('Connected.').waitFor();
  hook = JSON.parse(readFileSync(join(box, '.claude/settings.json'), 'utf8')).hooks.PreToolUse[0].hooks[0].command;
  const told = await report('UserPromptSubmit', { prompt: 'Add a total' }).reply;
  expect(told.additionalContext).toContain('learning SwiftUI and already knows React');

  const step = await edit('Adds a total');
  await ready();
  await page.locator('.guide-name').click();
  await dialog().getByText('Adjust').click();
  await dialog().getByLabel('Anything else about you').fill('I like short words.');
  await choice('keeping an eye on the AI').check();
  // Nobody can see the step behind the dialog.
  for (const name of ['next-step', 'forward-step', 'forward-request']) await command(name);
  await page.waitForTimeout(300);
  expect(step.waiting()).toBe(true);
  // Selecting text can end outside the dialog, which doesn't close it.
  const field = (await dialog().locator('textarea').boundingBox())!;
  await page.mouse.move(field.x + 60, field.y + 12);
  await page.mouse.down();
  await page.mouse.move(8, field.y + 12, { steps: 3 });
  await page.mouse.up();
  await press('Save');
  await eventually(current).toBe('Keeping an eye on the AI');
  expect(await page.evaluate(() => document.activeElement?.className)).toBe('guide-name');
  await next().click();
  const first = await step.reply;
  expect(first.permissionDecision).toBe('allow');
  expect(first.additionalContext).toMatch(/^The user just changed how .+ short words\./s);

  const following = await edit('Adds a tax');
  await ready();
  await next().click();
  expect((await following.reply).additionalContext).toBeUndefined();
}, 30_000);

it('shows lessons and warnings with the change they came before, and takes their files away', async () => {
  expect((await write('new-tax.md', '# What a tax rate is\nA **part** of the price.')).permissionDecision).toBe('allow');
  await write('check-tax.md', 'The rate is a guess.');
  expect(existsSync(notes) ? readdirSync(notes) : []).toEqual([]);
  const step = await edit('Adds a tax rate');
  await ready();
  expect(await page.locator('.cloud .lesson h4').textContent()).toContain('What a tax rate is');
  expect(await page.locator('.cloud .lesson strong').textContent()).toBe('part');
  expect(await page.locator('.cloud .check').textContent()).toBe('Check thisThe rate is a guess.');
  expect(await page.locator('.cloud > .hex').getAttribute('data-pose')).toBe('check');
  await page.locator('.cloud-top').getByRole('button', { name: 'Check' }).click();
  expect(await page.locator('.step-name').filter({ hasText: 'Adds a tax rate' }).locator('..').getByText('Check', { exact: true }).count()).toBe(1);

  // It doesn't go ahead by itself, but the next step does.
  await command('toggle-countdown');
  await page.waitForTimeout(300);
  expect(await page.locator('.next .countdown').count()).toBe(0);
  await next().click();
  await step.reply;
  const plain = await edit('Adds a name');
  await ready();
  await page.locator('.next .countdown').waitFor();
  expect(await page.locator('.cloud :is(.lesson, .check)').count()).toBe(0);

  // The time stands still for someone who changes the explanations.
  await command('explanations');
  await dialog().waitFor();
  expect(await page.locator('.next .countdown').count()).toBe(0);
  await press('Cancel');
  await command('toggle-countdown');
  await ready();
  await next().click();
  await plain.reply;
}, 30_000);

it('fits in a small window', async () => {
  await command('explanations');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(640, 420));
  await choice('learning a new tech').check();
  const adjust = dialog().locator('details');
  if ((await adjust.getAttribute('open')) === null) await dialog().getByText('Adjust').click();
  const save = dialog().getByRole('button', { name: 'Save' });
  await save.scrollIntoViewIfNeeded();
  const [on, size] = [await save.boundingBox(), await page.evaluate(() => [innerWidth, innerHeight])];
  expect(on!.y + on!.height).toBeLessThan(size[1]!);
  expect(on!.x + on!.width).toBeLessThan(size[0]!);
  await page.keyboard.press('Escape');
  await eventually(() => dialog().count()).toBe(0);
  expect(await current()).toBe('Keeping an eye on the AI');
});

it('lets Hex talk at a calm pace when nobody picked anything', async () => {
  const garden = join(box, 'garden');
  mkdirSync(garden);
  await open(garden);
  await dialog().waitFor();
  await press('Not now');
  await report('UserPromptSubmit', { prompt: 'Make a page', cwd: garden }).reply;
  await report('MessageDisplay', { message_id: 'm-calm', index: 0, final: true, delta: 'What: This makes a page.\nWhy: We do this because there is none.', cwd: garden }).reply;
  const held = report('PreToolUse', { tool_name: 'Write', tool_input: { file_path: join(garden, 'a.html'), content: '<p>Hi</p>\n' }, tool_use_id: 'tool-calm', cwd: garden });
  const says = () => page.locator('.talk .now .prose').textContent();
  await eventually(says).toBe('This makes a page.');
  await page.waitForTimeout(3300);
  expect(await says()).toBe('This makes a page.');
  await ready();
  await next().click();
  await held.reply;
}, 30_000);

it('logs no errors', () => expect(problems).toEqual([]));
