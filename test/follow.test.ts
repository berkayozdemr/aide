import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launch, typedText } from '../scripts/drive.mjs';
import { homeIn, hookIn, makeBox, onWindows, removeBox, runHook, type Hook } from './box';
import { fakeClaude } from './fakeClaude';

/** Follows a stand-in for Claude Code: it runs the hooks that AIDE put in the settings, the way Claude Code would. */
const box = makeBox();
const project = join(box, 'shop');
const settings = join(box, '.claude/settings.json');
const own = `${JSON.stringify({ model: 'opus', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'true' }] }] } }, null, 4)}\n`;
const cart = 'class Cart {\n  add() {}\n}\n';

let app: ElectronApplication;
let page: Page;
let command: (name: string) => Promise<void>;
let problems: string[];

type Reply = { hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string; additionalContext?: string } };
let hook: Hook;
let calls = 0;

function report(event: string, fields: object = {}, cwd = project) {
  const input = { session_id: 'session-1', prompt_id: 'prompt-1', cwd, permission_mode: 'default', hook_event_name: event, ...fields };
  const { printed, waiting, interrupt } = runHook(hook, box, input, { http_proxy: 'http://127.0.0.1:9' });
  return { reply: printed.then((output): Reply => (output ? JSON.parse(output) : {})), waiting, interrupt };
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
/** What Next says while part of the change wasn't on screen yet. */
const more = () => page.getByRole('button', { name: /^More (above|below)/ });
const showAll = () => page.locator('.cloud').getByRole('button', { name: /^Show it all/ });
const code = () => typedText(page.locator('.step-code[data-ready] .modified .view-lines').last());
const status = () => page.locator('.path-bar .facts').textContent();
/** What it says while Claude Code works. The word is picked at random. */
const BUSY = /^Claude is \S+ing…$/;
const title = () => page.locator('.cloud h3').textContent();
/** What Hex, the wizard in the cloud, is up to. */
const pose = () => page.locator('.cloud > .hex').getAttribute('data-pose');
/** The list of steps is closed, but it is there. */
const titles = () => page.locator('.step-name').allTextContents();
const row = (name: string) => page.locator('.tree-row').filter({ has: page.getByText(name, { exact: true }) });
/** Hex says a note line by line first, see talk.test.ts. Most of this is about the cloud with all of it. */
const openCloud = async () => {
  const skip = page.locator('.cloud').getByRole('button', { name: 'Skip' });
  await skip.or(next()).or(more()).or(showAll()).first().waitFor();
  if (await skip.count()) await skip.click();
};
/** Next shows up when the change is typed, and does nothing for a moment after that. */
const skipTyping = async () => {
  await openCloud();
  if (await showAll().count()) await showAll().click({ timeout: 1000 }).catch(() => {});
  await next().or(more()).waitFor();
  let looks = 0;
  for (; await more().count(); looks++) {
    await more().click({ timeout: 1000 }).catch(() => {});
    await page.waitForTimeout(600);
  }
  await page.waitForTimeout(looks ? 1000 : 400);
};
const pressNext = async () => {
  await skipTyping();
  await next().click();
};
const forward = async (what: 'Only this step' | 'The whole request') => {
  await page.getByRole('button', { name: 'Fast-forward' }).click();
  await page.waitForTimeout(400);
  await page.getByRole('menuitem', { name: what }).click();
};
/**
 * The shortcut for Next, as it comes from the keyboard. The Mac's menu doesn't listen to keys pressed by a script, so
 * there the test does what the menu would. No other window gets these keys, so AIDE's has to be in front, also while
 * someone uses the computer.
 */
const mac = process.platform === 'darwin';
const pressKeys = (...more: 'isautorepeat'[]) =>
  app.evaluate(async ({ BrowserWindow }, { mac, more }) => {
    const window = BrowserWindow.getAllWindows()[0]!;
    const { webContents } = window;
    for (let tries = 0; !window.isFocused(); tries++) {
      if (tries > 20) throw new Error('Another window keeps the keyboard. Leave the computer alone while this test runs.');
      window.focus();
      await new Promise((done) => setTimeout(done, 100));
    }
    if (mac) webContents.once('before-input-event', (event) => event.defaultPrevented || webContents.send('command', 'next-step'));
    webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter', modifiers: [mac ? 'meta' : 'control', ...more] });
  }, { mac, more });

beforeAll(async () => {
  for (const folder of [project, join(box, '.claude'), join(box, 'bin'), join(box, 'elsewhere')]) mkdirSync(folder);
  writeFileSync(settings, own);
  writeFileSync(join(project, 'cart.ts'), cart);
  writeFileSync(join(project, 'long.ts'), Array.from({ length: 300 }, (_, i) => `let line${i + 1};`).join('\n'));
  // The question must reach the "claude" that the person's own shell finds. On Windows, that is the one on the PATH.
  fakeClaude(box);
  writeFileSync(join(box, '.profile'), `export PATH="${box}/bin:$PATH"\n`);
  ({ app, page, command, problems } = await launch({ folder: project, profile: join(box, 'profile'), env: { ...homeIn(box), ...(onWindows ? { PATH: `${join(box, 'bin')};${process.env['PATH']}` } : {}) } }));
  await page.getByRole('button', { name: 'Connect Claude Code' }).waitFor();
}, 30000);

afterAll(async () => {
  await app?.close();
  removeBox(box);
});

it('connects only when asked, and keeps the other settings', async () => {
  expect(readFileSync(settings, 'utf8')).toBe(own);
  await page.getByRole('button', { name: 'Connect Claude Code' }).click();
  await page.locator('.cloud').getByText('Connected.').waitFor();
  const now = JSON.parse(readFileSync(settings, 'utf8'));
  expect(now.model).toBe('opus');
  expect(now.hooks.Stop).toHaveLength(2);
  hook = hookIn(box);
});

it('asks for small steps when a prompt comes in', async () => {
  const reply = await report('UserPromptSubmit', { prompt: 'Add a total' }).reply;
  expect(reply.hookSpecificOutput?.additionalContext).toContain('one small step');
  await eventually(() => page.locator('.turn h3').textContent()).toBe('Add a total');
});

it('says something silly while Claude Code works, and something else after a while', async () => {
  const says = () => page.locator('.cloud .working').textContent();
  const listed = () => page.locator('.turn > .working').textContent();
  const width = () => page.locator('.cloud').evaluate((cloud) => (cloud as HTMLElement).offsetWidth);
  await eventually(says).toMatch(BUSY);
  const [first, wide] = [await says(), await width()];
  expect(await listed()).toBe(first);
  await expect.poll(says, { timeout: 8000 }).not.toBe(first);
  expect(await says()).toMatch(BUSY);
  expect(await listed()).toBe(await says());
  // Or Hex would jump sideways with every word.
  expect(await width()).toBe(wide);
});

it('holds a change, shows what and why, and lets it go on Next', async () => {
  await use('Read', { file_path: join(project, 'cart.ts') }).reply;
  await finish();
  await say('What: Adds a total.\nWhy: The checkout needs it.');
  const step = edit('  add() {}\n', '  add() {}\n  total() {}\n');
  await openCloud();
  await eventually(title).toBe('Adds a total');
  expect(await status()).toBe('Not in the file yet');
  expect(await page.locator('.cloud-body').textContent()).toContain('The checkout needs it.');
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
  // Without labels, the words themselves are the title.
  await openCloud();
  await eventually(title).toBe(note.slice(0, -1));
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
  await openCloud();
  await eventually(title).toBe('Helps');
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
  await eventually(() => page.locator('.cloud-body').textContent()).toContain('didn’t say why');
  await pressNext();
  expect((await again.reply).hookSpecificOutput?.permissionDecision).toBe('allow');
});

it('shows a new file in the left panel before it exists', async () => {
  const path = 'pages/help/help.html';
  const step = use('Write', { file_path: join(project, path), content: '<p>Help</p>\n' });
  await row('help.html').waitFor();
  expect(await row('help.html').textContent()).toContain('New');
  expect(await row('help.html').getAttribute('aria-selected')).toBe('true');
  expect(await page.locator('.file-name').textContent()).toContain('help.htmlNew file');
  // There is nothing to open yet.
  await row('help.html').click();
  await row('pages').click();
  expect(await status()).toBe('Not created yet');
  expect(await page.locator('.tab').count()).toBe(0);
  await pressNext();
  await step.reply;
  mkdirSync(join(project, 'pages/help'), { recursive: true });
  writeFileSync(join(project, path), '<p>Help</p>\n');
  await finish();
  await eventually(() => page.locator('.tree-row[data-coming]').count()).toBe(0);
  expect(await row('help.html').getAttribute('aria-selected')).toBe('true');
  // Closing the step leaves the file itself.
  await page.getByRole('button', { name: 'Close this step' }).click();
  await eventually(() => page.locator('.cloud h3').count()).toBe(0);
  expect(await page.locator('.tab[data-active]').textContent()).toContain('help.html');
});

it('takes a new file out of the left panel again when it is never made', async () => {
  const step = use('Write', { file_path: join(project, 'never.ts'), content: 'let a;\n' });
  await row('never.ts').waitFor();
  step.interrupt();
  await eventually(() => row('never.ts').count()).toBe(0);
});

it('floats next to the change, never on top of it', async () => {
  const wide = 'x'.repeat(110);
  for (const [size, to] of [
    [[1500, 900], '  add() {}\n  short() {}\n'],
    [[1100, 800], `  add() {}\n  long = '${wide}';\n`],
    [[640, 760], `  add() {}\n  long = '${wide}';\n`],
  ] as const) {
    await app.evaluate(({ BrowserWindow }, [width, height]) => BrowserWindow.getAllWindows()[0]!.setContentSize(width, height), size);
    const step = edit('  add() {}\n', to);
    await showAll().waitFor();
    await skipTyping();
    const cloud = (await page.locator('.cloud').boundingBox())!;
    const stage = (await page.locator('.stage').boundingBox())!;
    expect(cloud.x).toBeGreaterThanOrEqual(stage.x);
    expect(cloud.x + cloud.width).toBeLessThanOrEqual(stage.x + stage.width);
    expect(cloud.y + cloud.height).toBeLessThanOrEqual(stage.y + stage.height);
    // What is on top in the middle of each new letter is the code.
    const covered = await page.locator('.step-code[data-ready] .modified .view-line').evaluateAll((lines) => {
      // Hex leans out of the cloud. The pointer goes through him, so he has to be measured.
      const hex = document.querySelector('.cloud > .hex')!.getBoundingClientRect();
      return lines.filter((line) => /short|long|x{9}/.test(line.textContent ?? '')).some((line) => {
        const { left, right, top, bottom } = line.querySelector('span')!.getBoundingClientRect();
        if (left < hex.right && right > hex.left && top < hex.bottom && bottom > hex.top) return true;
        return [left + 1, (left + right) / 2, right - 1].some((x) => document.elementFromPoint(x, (top + bottom) / 2)?.closest('.cloud'));
      });
    });
    expect(covered).toBe(false);
    await next().click();
    await step.reply;
  }
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1280, 820));
});

it('keeps the change in sight when a wider window wraps it less', async () => {
  const resize = (width: number, height: number) =>
    app.evaluate(({ BrowserWindow }, [width, height]) => BrowserWindow.getAllWindows()[0]!.setContentSize(width!, height!), [width, height]);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await resize(640, 760);
  const old = (i: number) => `const line${i} = 'something that is here already ${'z'.repeat((i * 13) % 50)}';`;
  writeFileSync(join(project, 'wide.ts'), Array.from({ length: 60 }, (_, i) => `${old(i)}\n`).join(''));
  const wide = Array.from({ length: 8 }, (_, i) => `const wide${i} = '${'w'.repeat(40 + (i % 5) * 17)}';`);
  await say('What: Adds wide lines.\nWhy: They wrap.');
  const step = use('Edit', { file_path: join(project, 'wide.ts'), old_string: old(59), new_string: [old(59), ...wide].join('\n') });
  const inSight = () =>
    page.locator('.step-code[data-ready] .modified .view-line').evaluateAll((lines) => {
      const stage = document.querySelector('.stage')!.getBoundingClientRect();
      return lines.some((line) => {
        const { top, bottom } = line.getBoundingClientRect();
        return /wide\d|w{12}/.test(line.textContent!) && bottom > stage.top && top < stage.bottom;
      });
    });
  await openCloud();
  await eventually(inSight).toBe(true);
  // The window is too low for all of it.
  await more().waitFor();
  await page.waitForTimeout(500);
  await resize(1000, 520);
  await page.waitForTimeout(300);
  await eventually(inSight).toBe(true);
  await resize(1280, 820);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await pressNext();
  await step.reply;
  rmSync(join(project, 'wide.ts'));
});

it('can be dragged out of the way, until the next step', async () => {
  const step = edit('  add() {}\n', '  add() {}\n  drag() {}\n');
  await next().waitFor();
  await page.waitForTimeout(500);
  const box = async () => (await page.locator('.cloud').boundingBox())!;
  const before = await box();
  await page.mouse.move(before.x + 200, before.y + 18);
  await page.mouse.down();
  await page.mouse.move(before.x + 260, before.y + 118, { steps: 4 });
  await page.mouse.up();
  const after = await box();
  expect([Math.round(after.x - before.x), Math.round(after.y - before.y)]).toEqual([60, 100]);
  await next().click();
  await step.reply;
  const following = edit('  add() {}\n', '  add() {}\n  drop() {}\n');
  await eventually(async () => Math.round((await box()).y)).toBe(Math.round(before.y));
  await pressNext();
  await following.reply;
});

it('sends a question to a copy of the conversation that can only read', async () => {
  const step = edit('  add() {}\n', '  add() {}\n  count() {}\n');
  await next().waitFor();
  await page.locator('.step-code .modified .view-line', { hasText: 'count' }).click({ clickCount: 3, position: { x: 30, y: 8 } });
  await page.getByPlaceholder('Ask about line 3').fill('What is this?');
  // The keys for Next send a question that someone is writing, and pressed twice they don't let the change go either.
  await pressKeys();
  await page.waitForTimeout(500);
  await pressKeys();
  await eventually(() => page.locator('.question .prose').textContent()).toBe('It adds things up.');
  const flags = readFileSync(join(box, 'asked-with'), 'utf8');
  for (const flag of ['--resume\nsession-1\n--fork-session', '--tools\nRead\n', '{"disableAllHooks":true}']) expect(flags).toContain(flag);
  const asked = readFileSync(join(box, 'asked'), 'utf8');
  for (const part of ['What is this?', 'count() {}', 'not in the file yet']) expect(asked).toContain(part);
  await page.waitForTimeout(1000);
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
  await eventually(status).toBe('Not created yet');
  await pressNext();
  expect((await again.reply).hookSpecificOutput?.permissionDecision).toBe('allow');
});

it('never lets a step go that is not on screen', async () => {
  const step = edit('  add() {}\n', '  add() {}\n  last() {}\n');
  await next().waitFor();
  // The list of steps is there for whoever asks.
  expect(await page.locator('.steps').isVisible()).toBe(false);
  await command('toggle-steps');
  await page.locator('.step-title').first().click();
  await page.getByRole('button', { name: /^Go to the waiting step/ }).waitFor();
  await command('toggle-steps');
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
  // An opening bracket brings its closing one along, right after the caret.
  await eventually(() => page.locator('.typing-caret').textContent()).toBe(')');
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

it('closes brackets and quotes ahead of the caret, but not those in text', async () => {
  const step = edit('  add() {}\n', "  add() {}\n  name = `(${of(\"it's\", [1])} ${`b`}(`; // (c\n");
  await page.locator('.typing-caret').waitFor();
  const seen = await page.evaluate(
    () =>
      new Promise<string[]>((done) => {
        const seen: string[] = [];
        const look = () => {
          const caret = document.querySelector('.typing-caret');
          if (!caret) return done(seen);
          if (seen.at(-1) !== caret.textContent) seen.push(caret.textContent!);
          requestAnimationFrame(look);
        };
        look();
      }),
  );
  expect(seen).toEqual(['', '`', '}`', ')}`', '")}`', ')}`', '])}`', ')}`', '}`', '`', '}`', '`}`', '}`', '`', '']);
  await pressNext();
  await step.reply;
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

it('has a wizard in the cloud who does what is going on', async () => {
  const step = edit('  add() {}\n', '  add() {}\n  magic(): void {}\n');
  await eventually(pose).toBe('cast');
  const frame = () => page.locator('.cloud > .hex').evaluate((hex: HTMLElement) => hex.style.getPropertyValue('--frame'));
  const first = await frame();
  await eventually(frame).not.toBe(first);
  await skipTyping();
  expect(await pose()).toBe('wait');
  // He calls when the step is somewhere else.
  await page.locator('.tree-row').filter({ hasText: 'long.ts' }).click();
  await eventually(pose).toBe('wave');
  await page.getByRole('button', { name: /^Go to the waiting step/ }).click();
  await eventually(pose).toBe('wait');
  // Not everyone likes company.
  await command('toggle-hex');
  await eventually(() => page.locator('.hex').count()).toBe(0);
  await command('toggle-hex');
  await eventually(pose).toBe('wait');
  await pressNext();
  await step.reply;
  await finish();
  await eventually(pose).toBe('think');
});

it('shows a change at once to someone who asked for less motion', async () => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const step = edit('  add() {}\n', '  add() {}\n  still(): void {}\n');
  await eventually(code).toContain('  still(): void {}');
  expect(await page.locator('.typing-caret').count()).toBe(0);
  const moved = await page.locator('.cloud > .hex').evaluate(async (hex) => {
    let changes = 0;
    new MutationObserver((all) => (changes += all.length)).observe(hex, { attributes: true });
    await new Promise((done) => setTimeout(done, 1700));
    return changes;
  });
  expect(moved).toBe(0);
  await pressNext();
  await step.reply;
  await page.emulateMedia({ reducedMotion: 'no-preference' });
});

it('holds shell commands that write files, without approving them', async () => {
  const quiet = await use('Bash', { command: 'ls', description: 'List files' }).reply;
  expect(quiet).toEqual({});
  const step = use('Bash', { command: 'echo x > a.txt', description: 'Write a file' });
  await next().waitFor();
  await eventually(() => page.locator('.cloud pre').textContent()).toBe('echo x > a.txt');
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

it('believes the agent when it says so, even if the line of the step is still open', async () => {
  const step = edit('  add() {}\n', '  gone() {}\n');
  await next().waitFor();
  await report('Interrupt', {}).reply;
  await eventually(() => next().count()).toBe(0);
  await eventually(status).toBe('Stopped before it was written');
  expect(((await step.reply) as Reply).hookSpecificOutput!.permissionDecision).toBe('ask');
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
  await pressNext();
  await step.reply;
});

it('fast-forwards one step, and waits again at the next', async () => {
  const step = edit('  add() {}\n', '  add() {}\n  long(first: string, second: string, third: string): void {}\n');
  await page.locator('.typing-caret').waitFor();
  // The question, Next and fast-forward share a row. The cloud would grow over the code otherwise. At 150% they differ by a part of a pixel.
  const tops = await page.locator('.cloud-foot > :is(form, button)').evaluateAll((all) => all.map((one) => one.getBoundingClientRect().top));
  expect(Math.max(...tops) - Math.min(...tops), tops.join()).toBeLessThan(2);
  await forward('Only this step');
  expect((await step.reply).hookSpecificOutput?.permissionDecision).toBe('allow');
  const following = edit('  add() {}\n', '  add() {}\n  short() {}\n');
  await next().waitFor();
  expect(following.waiting()).toBe(true);
  // From here on, nothing waits.
  await forward('The whole request');
  expect((await following.reply).hookSpecificOutput?.permissionDecision).toBe('allow');
});

it('fast-forwards a whole request, but leaves files that Claude Code guards to Claude Code', async () => {
  const { reply } = edit('  add() {}\n', '  add() {}\n  free() {}\n');
  expect((await reply).hookSpecificOutput?.permissionDecision).toBe('allow');
  expect(await use('Write', { file_path: join(project, '.mcp.json'), content: '{}' }).reply).toEqual({});
  expect(await use('Bash', { command: 'echo x > a.txt' }).reply).toEqual({});
  // Someone can change their mind.
  await page.locator('.cloud').getByRole('button', { name: 'Pause' }).click();
  const step = edit('  add() {}\n', '  add() {}\n  held() {}\n');
  await next().or(showAll()).waitFor();
  expect(step.waiting()).toBe(true);
  await forward('The whole request');
  await step.reply;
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
  // Long enough that a slow computer is still typing when the last answer is there.
  const body = Array.from({ length: 8 }, (_, line) => `    this.items.push(${line});\n`).join('');
  for (const name of ['fourth', 'fifth', 'sixth']) await edit('  add() {}\n', `  add() {}\n  ${name}() {\n${body}  }\n`).reply;
  await page.locator('.typing-caret').waitFor();
  await page.locator('.tree-row').filter({ hasText: 'cart.ts' }).click();
  await finish();
  await page.waitForTimeout(1200);
  expect(await page.locator('.step-code').count()).toBe(0);
});

it('waits at each change again after the next prompt', async () => {
  await report('UserPromptSubmit', { prompt: 'Something else', prompt_id: 'prompt-1b' }).reply;
  const step = edit('  add() {}\n', '  add() {}\n  other() {}\n');
  await next().or(showAll()).waitFor();
  expect(step.waiting()).toBe(true);
  await pressNext();
  await step.reply;
});

it('counts down when asked to, and stops for someone who wants to stay', async () => {
  const countdown = () => page.locator('.next .countdown');
  const step = edit('  add() {}\n', '  add() {}\n  timed() {}\n');
  await skipTyping();
  expect(await countdown().count()).toBe(0);
  await page.getByRole('button', { name: 'Fast-forward' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Go on after a countdown' }).click();
  await eventually(() => countdown().textContent()).toMatch(/^[1-6] s$/);
  expect(step.waiting()).toBe(true);
  expect((await step.reply).hookSpecificOutput?.permissionDecision).toBe('allow');
  const saved = join(await app.evaluate(({ app }) => app.getPath('userData')), 'settings.json');
  expect(JSON.parse(readFileSync(saved, 'utf8')).projects[project]).toMatchObject({ countdown: true });

  // Nobody said yes to this one, and Claude Code guards the file.
  expect(await use('Write', { file_path: join(project, '.mcp.json'), content: '{}' }).reply).toEqual({});

  for (const wantToStay of [
    () => page.getByRole('button', { name: 'Stop the countdown' }).click(),
    () => page.locator('#step-question').focus(),
    () => command('stay'),
  ]) {
    const staying = edit('  add() {}\n', '  add() {}\n  slow() {}\n');
    await skipTyping();
    await countdown().waitFor();
    await wantToStay();
    await eventually(() => countdown().count()).toBe(0);
    expect(staying.waiting()).toBe(true);
    await next().click();
    await staying.reply;
  }
  await command('toggle-countdown');
  const plain = edit('  add() {}\n', '  add() {}\n  plain() {}\n');
  await skipTyping();
  expect(await countdown().count()).toBe(0);
  await next().click();
  await plain.reply;
}, 40_000);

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

it('shows how each prompt ended, and goes on with the next one', async () => {
  const answer = () => page.locator('.cloud-body').textContent();
  const step = edit('  add() {}\n', '  add() {}\n  last() {}\n');
  await pressNext();
  await step.reply;
  await finish();
  // It asks something in its own window, and looks at a file next to that. Someone turns the question down, which only the log tells.
  const more = { transcript_path: join(box, 'asks.jsonl') };
  await use('AskUserQuestion', {}, undefined, more).reply;
  const question = `tool-${calls}`;
  await eventually(() => page.locator('.cloud .working').textContent()).toBe('Asks you something in Claude Code');
  writeFileSync(more.transcript_path, logged({ type: 'tool_use', id: question }));
  await use('Read', { file_path: join(project, 'cart.ts') }, undefined, more).reply;
  await page.waitForTimeout(200);
  expect(await page.locator('.cloud .working').textContent()).toBe('Asks you something in Claude Code');
  const refused = { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: question, is_error: true }] } };
  writeFileSync(more.transcript_path, `${JSON.stringify(refused)}\n${logged({ type: 'tool_use', id: `tool-${calls + 1}` })}`);
  await use('Bash', { command: 'npm test', description: 'Run the tests' }, undefined, more).reply;
  await eventually(() => page.locator('.cloud .working').textContent()).toMatch(BUSY);
  await finish();
  await report('Stop', { last_assistant_message: 'The cart has a `total` now.' }).reply;
  await eventually(answer).toContain('The cart has a total now.');
  expect(await pose()).toBe('cheer');
  expect(await page.locator('.turn > .prose').textContent()).toBe('The cart has a total now.');

  // A prompt without a single change, while the last one is still on screen, and one while it isn't.
  for (const [prompt_id, words] of [['prompt-2', 'Yes, it is.'], ['prompt-3', 'It really is.']] as const) {
    await report('UserPromptSubmit', { prompt: 'Is it done?', prompt_id }).reply;
    if (prompt_id === 'prompt-3') await page.locator('.tree-row').filter({ hasText: 'long.ts' }).click();
    await eventually(() => page.locator('.cloud .working').textContent()).toMatch(BUSY);
    expect(await page.locator('.cloud').textContent()).not.toContain('is done');
    await report('Stop', { last_assistant_message: words, prompt_id }).reply;
    await eventually(answer).toContain(words);
  }
  await page.locator('.cloud').getByRole('button', { name: 'Close' }).click();
  await eventually(() => page.locator('.cloud').count()).toBe(0);

  await report('UserPromptSubmit', { prompt: 'One more', prompt_id: 'prompt-4' }).reply;
  const following = edit('  add() {}\n', '  add() {}\n  again() {}\n', { prompt_id: 'prompt-4' });
  await pressNext();
  expect((await following.reply).hookSpecificOutput?.permissionDecision).toBe('allow');
});

it('keeps the words of two conversations apart', async () => {
  const [one, two] = [{ session_id: 'one', prompt_id: 'one-1' }, { session_id: 'two', prompt_id: 'two-1' }];
  await report('UserPromptSubmit', { prompt: 'First', ...one }).reply;
  await report('UserPromptSubmit', { prompt: 'Second', ...two }).reply;
  await report('MessageDisplay', { message_id: 'm-one', index: 0, final: true, delta: 'What: Adds one.\nWhy: It counts.', ...one }).reply;
  const step = edit('  add() {}\n', '  add() {}\n  one() {}\n', one);
  await pressNext();
  await step.reply;
  await finish();
  await report('Stop', { last_assistant_message: 'The first is done.', ...one }).reply;
  const cloud = () => page.locator('.cloud').textContent();
  await eventually(cloud).toContain('The first is done.');
  await report('Stop', { last_assistant_message: 'The second is done.', ...two }).reply;
  await page.waitForTimeout(200);
  expect(await cloud()).toContain('The first is done.');
  expect(await cloud()).not.toContain('The second is done.');
  await page.getByRole('button', { name: 'Close this step' }).click();
  await eventually(cloud).toContain('The second is done.');
});

it('keeps the Pause button of a conversation that does not wait, also when another one starts', async () => {
  const [one, two] = [{ session_id: 'one', prompt_id: 'one-2' }, { session_id: 'two', prompt_id: 'two-2' }];
  await report('UserPromptSubmit', { prompt: 'First', ...one }).reply;
  await report('MessageDisplay', { message_id: 'm-fast', index: 0, final: true, delta: 'What: Adds fast.\nWhy: It counts.', ...one }).reply;
  const step = edit('  add() {}\n', '  add() {}\n  fast() {}\n', one);
  await openCloud();
  await next().or(showAll()).waitFor();
  await forward('The whole request');
  await step.reply;
  await report('UserPromptSubmit', { prompt: 'Second', ...two }).reply;
  const working = () => page.locator('.cloud .working').textContent();
  await eventually(working).toBe('Fast-forwarding…');
  await eventually(pose).toBe('rush');
  await page.locator('.cloud').getByRole('button', { name: 'Pause' }).click();
  await eventually(working).toMatch(BUSY);
  for (const it of [one, two]) await report('Stop', { last_assistant_message: 'Done.', ...it }).reply;
});

it('puts the settings back when disconnected', async () => {
  await command('disconnect');
  await eventually(async () => readFileSync(settings, 'utf8')).toBe(own);
});

it('stays silent after it closed', async () => {
  expect(problems).toEqual([]);
  await app.close();
  expect(readdirSync(join(box, '.aide')).filter((name) => /\.(sock|line)$/.test(name))).toEqual([]);
  expect(await use('Write', { file_path: join(project, 'x.ts'), content: 'x' }).reply).toEqual({});
});
