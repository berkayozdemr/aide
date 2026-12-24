import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { launch } from '../scripts/drive.mjs';
import type { Guide } from '../src/shared/guide';

/** Lets Hex talk someone through steps, mostly someone who is new to coding. Claude Code is a stand-in, see follow.test.ts. */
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
const readAgain = () => button('Read again');
const next = () => button(/^Next/);
const pressNext = async () => {
  if (await button(/^Show it all/).count()) await button(/^Show it all/).click();
  await next().waitFor();
  await page.waitForTimeout(1100);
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

it('says one thing at a time, and offers all of it to read again', async () => {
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
  await readAgain().waitFor();
  for (let press = 0; press < 4; press++) {
    await page.waitForTimeout(500);
    await command('next-step');
  }
  await page.waitForTimeout(300);
  expect(held.waiting()).toBe(true);
  // His last words stay. The cloud only opens for someone who wants it.
  expect(await says()).toBe(lines[3]);
  expect(await page.locator('.talk-timer').count()).toBe(0);
  await readAgain().click();
  await eventually(talks).toBe(0);
  expect(await page.locator('.cloud h3').textContent()).toBe('This creates a page');
  expect(await page.locator('.cloud .lesson h4').textContent()).toContain('What HTML is');
  await pressNext();
  expect((await held.reply).permissionDecision).toBe('allow');
}, 30_000);

it('goes on by itself, but never past his last words', async () => {
  const held = await step();
  await eventually(says).toBe(lines[0]);
  const left = async () => parseFloat(await page.locator('.talk-timer').evaluate((timer) => timer.style.getPropertyValue('--left')));
  const before = await left();
  await page.waitForTimeout(1500);
  expect(await left()).toBeLessThan(before);
  await eventually(says, 8000).toBe(lines[1]);
  // This press came a bit too late for the line before.
  await command('next-step');
  await page.waitForTimeout(SETTLED_MS);
  expect(await says()).toBe(lines[1]);
  await readAgain().waitFor({ timeout: 8000 });
  await page.waitForTimeout(1500);
  expect(held.waiting()).toBe(true);
  await pressNext();
  await held.reply;

  // The bubble stays small while Claude Code works, and makes room for what it says at the end.
  const busy = page.locator('.cloud').getByText(/^Claude is \S+ing…$/);
  const word = await busy.textContent();
  expect(await says()).toBe(lines[1]);
  await report('PostToolUse', { tool_use_id: `tool-${calls}` }).reply;
  await report('Stop', { last_assistant_message: 'Your page is ready.' }).reply;
  await page.locator('.cloud').getByText('Your page is ready.').waitFor();
  expect(await page.locator('.cloud h3').textContent()).toBe('Claude Code is done');
  // What he said last isn't about the next request.
  await report('UserPromptSubmit', { prompt: 'Make it blue', prompt_id: 'prompt-2' }).reply;
  expect(await busy.textContent()).not.toBe(word);
  expect(await talks()).toBe(0);
  await report('Stop', { prompt_id: 'prompt-2', last_assistant_message: 'It is blue already.' }).reply;
  await page.locator('.cloud').getByText('It is blue already.').waitFor();
  await button('Read the last step again').click();
  await eventually(() => page.locator('.cloud h3').textContent()).toBe('This creates a page');
}, 30_000);

it('keeps a command in sight until it goes ahead', async () => {
  await report('MessageDisplay', { message_id: `m${++calls}`, index: 0, final: true, delta: 'What: This writes a note.\nWhy: We do this because we need it later.' }).reply;
  const held = use('Bash', { command: 'echo x > a.txt' });
  await page.locator('.talk').waitFor();
  await page.waitForTimeout(SETTLED_MS);
  expect(await says()).toBe('This writes a note.echo x > a.txt');
  await goOn();
  await eventually(says).toBe('We do this because we need it later.');
  await goOn();
  await eventually(says).toBe('We do this because we need it later.echo x > a.txt');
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
  // The rest can still be read, but nothing opens by itself.
  await readAgain().waitFor();
  expect(await says()).toBe(lines[2]);
}, 30_000);

it('shows a warning before a fast-forward lets the step go', async () => {
  const held = await step({ 'check-page.md': 'The words are a guess.', 'new-html.md': LESSON }, long);
  await command('forward-step');
  await eventually(says).toBe('The words are a guess.');
  await page.waitForTimeout(SETTLED_MS);
  expect(held.waiting()).toBe(true);
  await command('forward-step');
  expect((await held.reply).permissionDecision).toBe('allow');
  expect(await says()).toBe('The words are a guess.');
}, 30_000);

it('shows every part of a long warning before a fast-forward lets the step go', async () => {
  const parts = ['format', 'key', 'price'].map((one) => `The ${one} is a guess, because nothing in this project or in your request says what it should be, so please look it up before anyone uses this page.`);
  const held = await step({ 'check-page.md': parts.join(' ') }, long);
  for (const part of parts) {
    await command('forward-step');
    await eventually(says).toBe(part);
    await page.waitForTimeout(SETTLED_MS);
    expect(held.waiting()).toBe(true);
  }
  await command('forward-step');
  expect((await held.reply).permissionDecision).toBe('allow');
}, 30_000);

it('shows all of the code at once, also right after his last words', async () => {
  const held = await step({}, long);
  await goOn();
  await goOn();
  await command('next-step');
  await eventually(() => page.locator('.step-code[data-typing]').count()).toBe(0);
  await page.waitForTimeout(SETTLED_MS);
  await command('next-step');
  await page.waitForTimeout(300);
  expect(held.waiting()).toBe(true);
  await pressNext();
  await held.reply;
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
  expect(await talks()).toBe(1);

  // Someone who reads on with the space bar must not press Next with it.
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await eventually(talks).toBe(0);
  await page.waitForTimeout(1100);
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  expect(held.waiting()).toBe(true);
  await pressNext();
  await held.reply;
}, 30_000);

it('leaves the talking out without Hex', async () => {
  const held = await step();
  await command('toggle-hex');
  await eventually(talks).toBe(0);
  expect(await page.locator('.cloud h3').textContent()).toBe('This creates a page');
  await command('toggle-hex');
  await eventually(talks).toBe(1);
  await goOn();
  await goOn();
  await readAgain().waitFor();
  await command('toggle-hex');
  await eventually(talks).toBe(0);
  await command('toggle-hex');
  await pressNext();
  await held.reply;
}, 30_000);

it('talks to everyone, and faster to someone who codes', async () => {
  await pick('keeping an eye on the AI');
  const held = await step({ 'check-page.md': 'The words are a guess.' });
  expect(await says()).toBe(lines[0]);
  expect(await topic()).toMatch(/^Step \d+Check$/);
  await eventually(says, 3500).toBe(lines[1]);
  await eventually(says, 3500).toBe('The words are a guess.');
  expect(await topic()).toBe('Check this');
  // Everyone gets the time to look at a warning.
  await page.waitForTimeout(3000);
  expect(await page.locator('.talk-timer').count()).toBe(1);
  await readAgain().waitFor({ timeout: 4000 });
  expect(await says()).toBe('The words are a guess.');
  await pressNext();
  await held.reply;

  await pick('learning a new tech');
  const lesson = await step({ 'new-html.md': LESSON });
  await goOn();
  await goOn();
  await eventually(says).toBe(lines[2]);
  expect(await pose()).toBe('teach');
  await button('Skip').click();
  expect(await page.locator('.cloud .lesson h4').textContent()).toContain('What HTML is');
  await pressNext();
  await lesson.reply;
}, 40_000);

it('logs no errors', () => expect(problems).toEqual([]));
