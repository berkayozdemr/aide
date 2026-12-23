import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { launch } from '../scripts/drive.mjs';
import type { Guide } from '../src/shared/guide';

/** Lets Hex talk someone through steps who is new to coding. Claude Code is a stand-in, see follow.test.ts. */
const box = realpathSync(mkdtempSync('/tmp/aide-'));
const project = join(box, 'site');
const BEGINNER: Guide = { preset: 'beginner', detail: 'deep', checks: true, learning: '', knows: '', about: '' };

let app: ElectronApplication;
let page: Page;
let command: (name: string) => Promise<void>;
let problems: string[];
let hook = '';
let calls = 0;

function report(event: string, fields: object = {}) {
  const child = spawn('sh', ['-c', hook], { env: { ...process.env, HOME: box } });
  let output = '';
  let settled = false;
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stdin.end(JSON.stringify({ session_id: 'session-1', prompt_id: 'prompt-1', cwd: project, permission_mode: 'default', hook_event_name: event, ...fields }));
  const reply = new Promise<any>((done) => child.on('close', () => ((settled = true), done(output ? JSON.parse(output).hookSpecificOutput : undefined))));
  return { reply, waiting: () => !settled };
}
const use = (tool_name: string, tool_input: object) => report('PreToolUse', { tool_name, tool_input, tool_use_id: `tool-${++calls}` });

/** A press right after something new comes up was meant for what was there before. */
const SETTLED_MS = 400;
const LESSON = '# What HTML is\nHTML is the language of web pages. It says what is on them.\n\nA block sits between two tags:\n```html\n<h1>Hi</h1>\n```';
const lines = ['This creates a page.', 'We do this because a website needs one.', 'HTML is the language of web pages. It says what is on them.', 'A block sits between two tags:<h1>Hi</h1>'];
/** A change as Claude Code makes it: a lesson or a warning first, and then a note. */
async function step(extras: Record<string, string> = {}, code = '<p>Hi</p>\n') {
  for (const [name, content] of Object.entries(extras)) await use('Write', { file_path: join(box, '.aide/notes', name), content }).reply;
  await report('MessageDisplay', { message_id: `m${++calls}`, index: 0, final: true, delta: 'What: This creates a page.\nWhy: We do this because a website needs one.' }).reply;
  const held = use('Write', { file_path: join(project, `page${calls}.html`), content: code });
  await page.locator('.talk').waitFor();
  await page.waitForTimeout(SETTLED_MS);
  return held;
}

const eventually = (check: () => Promise<unknown>, timeout = 4000) => expect.poll(check, { timeout });
const says = () => page.locator('.talk .now .prose').textContent({ timeout: 1000 });
const topic = () => page.locator('.talk .now h4').textContent();
const talks = () => page.locator('.talk').count();
const pose = () => page.locator('.cloud > .hex').getAttribute('data-pose');
const button = (name: string | RegExp) => page.locator('.cloud').getByRole('button', { name });
const goOn = () => button(/^Go on/).click();
const next = () => button(/^Next/);
const pressNext = async () => {
  if (await button(/^Show it all/).count()) await button(/^Show it all/).click();
  await next().waitFor();
  await page.waitForTimeout(1000);
  await next().click();
};
const long = Array.from({ length: 30 }, (_, i) => `<p>This is paragraph number ${i}, with some words in it.</p>\n`).join('');

/** Changes who the explanations are for. */
const pick = async (title: string) => {
  await page.locator('.guide-name').click();
  await page.locator('.guide').getByRole('radio', { name: title }).check();
  await page.locator('.guide').getByRole('button', { name: 'Save' }).click();
};

beforeAll(async () => {
  mkdirSync(project);
  ({ app, page, command, problems } = await launch({ folder: project, guide: BEGINNER, env: { HOME: box, SHELL: '/bin/sh' } }));
  await page.getByRole('button', { name: 'Connect Claude Code' }).click();
  await page.locator('.cloud').getByText('Connected.').waitFor();
  hook = JSON.parse(readFileSync(join(box, '.claude/settings.json'), 'utf8')).hooks.PreToolUse[0].hooks[0].command;
}, 30_000);
beforeEach(() => report('UserPromptSubmit', { prompt: 'Make a website' }).reply);

afterAll(async () => {
  await app?.close();
  rmSync(box, { recursive: true, force: true });
});

it('says one thing at a time, and then opens the cloud with all of it', async () => {
  const held = await step({ 'new-html.md': LESSON }, long);
  await eventually(says).toBe(lines[0]);
  expect(await topic()).toMatch(/^Step \d+$/);
  await goOn();
  await eventually(says).toBe(lines[1]);
  expect(await topic()).toBe('Why');
  expect(await page.locator('.step-code[data-typing]').count()).toBe(1);

  // A lesson is about the code, so all of that comes first.
  await goOn();
  await eventually(says).toBe(lines[2]);
  expect(await topic()).toContain('What HTML is');
  expect(await page.locator('.step-code[data-typing]').count()).toBe(0);
  expect(await pose()).toBe('teach');
  expect(await page.locator('#step-question').count()).toBe(0);

  // One press too many is not meant for Next.
  await command('next-step');
  await eventually(says).toBe(lines[3]);
  await command('next-step');
  await command('next-step');
  await eventually(talks).toBe(0);
  await page.waitForTimeout(300);
  await command('next-step');
  await page.waitForTimeout(300);
  expect(held.waiting()).toBe(true);
  expect(await page.locator('.cloud h3').textContent()).toBe('This creates a page');
  expect(await page.locator('.cloud .lesson h4').textContent()).toContain('What HTML is');
  await pressNext();
  expect((await held.reply).permissionDecision).toBe('allow');
}, 30_000);

it('goes on by itself, but never past the cloud', async () => {
  const held = await step();
  await eventually(says).toBe(lines[0]);
  await eventually(says, 8000).toBe(lines[1]);
  // This press came a bit too late for the line before.
  await command('next-step');
  await page.waitForTimeout(SETTLED_MS);
  expect(await says()).toBe(lines[1]);
  await eventually(talks, 8000).toBe(0);
  await page.waitForTimeout(1500);
  expect(held.waiting()).toBe(true);
  await pressNext();
  await held.reply;
}, 30_000);

it('waits with a lesson until the code is there', async () => {
  const held = await step({ 'new-html.md': LESSON }, long.repeat(2));
  await eventually(says, 9000).toBe(lines[1]);
  await page.waitForTimeout(6500);
  expect(await page.locator('.step-code[data-typing]').count()).toBe(1);
  expect(await says()).toBe(lines[1]);
  await page.locator('.path-bar').getByRole('button', { name: 'Show it all' }).click();
  await eventually(says, 7000).toBe(lines[2]);
  await command('forward-step');
  expect((await held.reply).permissionDecision).toBe('allow');
}, 30_000);

it('says a line again for someone who goes back, and then waits for them', async () => {
  const held = await step();
  expect(await button('Back').count()).toBe(0);
  await goOn();
  await eventually(says).toBe(lines[1]);
  await button('Back').click();
  await eventually(says).toBe(lines[0]);
  await page.waitForTimeout(5500);
  expect(await says()).toBe(lines[0]);
  await goOn();
  await goOn();
  await pressNext();
  await held.reply;
}, 30_000);

it('can be skipped, also to ask about a line', async () => {
  const held = await step({ 'check-page.md': 'The words are a guess.', 'new-html.md': LESSON });
  await goOn();
  await goOn();
  await eventually(says).toBe('The words are a guess.');
  expect(await pose()).toBe('check');
  await page.locator('.step-code .modified .view-line').first().click({ clickCount: 3, position: { x: 30, y: 8 } });
  await button('Ask about line 1').click();
  await eventually(() => page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Ask about line 1');
  expect(await talks()).toBe(0);
  await pressNext();
  await held.reply;

  const plain = await step();
  await button('Skip').click();
  await eventually(talks).toBe(0);
  // Someone who starts to type a question too early doesn't press Next with it.
  await page.waitForTimeout(1500);
  await page.keyboard.type('What is this?');
  await page.waitForTimeout(300);
  expect(plain.waiting()).toBe(true);
  await pressNext();
  await plain.reply;
}, 30_000);

it('keeps the countdown for after the talk', async () => {
  await command('toggle-countdown');
  const held = await step({ 'new-html.md': LESSON });
  expect(await page.locator('.countdown').count()).toBe(0);
  for (let at = 0; at < 4; at++) await goOn();
  // All of it was read already.
  await eventually(() => page.locator('.next .countdown').textContent()).toMatch(/^[56] s$/);
  await eventually(async () => held.waiting(), 9000).toBe(false);

  const skipped = await step({ 'new-html.md': LESSON });
  await button('Skip').click();
  await eventually(async () => parseInt((await page.locator('.next .countdown').textContent())!)).toBeGreaterThan(12);
  await command('toggle-countdown');
  await pressNext();
  await skipped.reply;
}, 40_000);

it('works with the keyboard', async () => {
  const held = await step();
  const focused = () => page.evaluate(() => document.activeElement?.textContent);
  await button(/^Go on/).focus();
  await page.keyboard.press('Enter');
  await eventually(says).toBe(lines[1]);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await eventually(says).toBe(lines[0]);
  await eventually(focused).toMatch(/^Go on/);
  await page.keyboard.press('Enter');
  await eventually(says).toBe(lines[1]);
  await page.keyboard.press('Enter');
  await eventually(focused).toMatch(/^(Next|Show it all)/);
  await pressNext();
  await held.reply;
}, 30_000);

it('leaves the talking out without Hex, and for the other presets', async () => {
  const held = await step();
  await command('toggle-hex');
  await eventually(talks).toBe(0);
  expect(await page.locator('.cloud h3').textContent()).toBe('This creates a page');
  await command('toggle-hex');
  await eventually(talks).toBe(1);
  await pick('learning a new tech');
  await eventually(talks).toBe(0);
  await pressNext();
  await held.reply;
}, 30_000);

it('begins as soon as someone turns into a beginner', async () => {
  await report('MessageDisplay', { message_id: `m${++calls}`, index: 0, final: true, delta: 'What: This creates a page.\nWhy: We do this because a website needs one.' }).reply;
  const held = use('Write', { file_path: join(project, 'late.html'), content: '<p>Hi</p>\n' });
  await next().or(button(/^Show it all/)).waitFor();
  await pick('new to coding');
  await eventually(says).toBe(lines[0]);
  await eventually(says, 9000).toBe(lines[1]);
  await button('Skip').click();
  await pressNext();
  await held.reply;
}, 30_000);

it('logs no errors', () => expect(problems).toEqual([]));
