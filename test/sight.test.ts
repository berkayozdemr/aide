import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { launch } from '../scripts/drive.mjs';
import { Sight } from '../src/renderer/src/sight';
import { standIn } from './standIn';

describe('what was on screen', () => {
  const parts = [
    { key: 'a', top: 0, bottom: 20 },
    { key: 'b', top: 20, bottom: 220 },
    { key: 'c', top: 500, bottom: 520 },
  ];
  it('adds up while someone scrolls', () => {
    const sight = new Sight();
    expect(sight.next(parts)).toBe(0);
    sight.look(parts, 0, 100);
    expect(sight.next(parts)).toBe(100);
    sight.look(parts, 90, 220);
    expect(sight.next(parts)).toBe(500);
    sight.look(parts, 400, 519.5);
    expect(sight.next(parts)).toBeUndefined();
  });
  it('knows what someone jumped over', () => {
    const sight = new Sight();
    sight.look(parts, 0, 60);
    sight.look(parts, 120, 220);
    expect(sight.next(parts)).toBe(60);
    sight.look(parts, 180, 200);
    sight.look(parts, 60, 100);
    expect(sight.next(parts)).toBe(100);
    sight.look(parts, 99, 121);
    expect(sight.next(parts)).toBe(500);
  });
  it('stays when the text wraps in another way', () => {
    const sight = new Sight();
    sight.look(parts, 0, 220);
    const wrapped = parts.map((part) => ({ ...part, top: part.top * 2, bottom: part.bottom * 2 }));
    expect(sight.next(wrapped)).toBe(1000);
    expect(sight.saw('c')).toBe(false);
    sight.end('c');
    expect(sight.next(parts)).toBeUndefined();
  });
});

/** In the window: Next only lets a change go when all of it was there. */
const box = realpathSync(mkdtempSync('/tmp/aide-'));
const project = join(box, 'shop');
const claude = standIn(box, project);
const values = (count: number) => Array.from({ length: count }, (_, i) => `export const value${i + 1} = ${i + 1};`);

let app: ElectronApplication;
let page: Page;
let command: (name: string) => Promise<void>;

const button = (name: RegExp | string) => page.locator('.cloud').getByRole('button', { name });
const next = () => button(/^Next/);
const more = () => button(/^More (above|below)/);
const showAll = () => button(/^Show it all/);
const skip = () => button('Skip');
/** Whether a line with this text is in the window. */
const isOnScreen = (text: string) =>
  page.locator('.step-code[data-ready] .modified .view-line').evaluateAll((lines, text) => {
    const stage = document.querySelector('.stage')!.getBoundingClientRect();
    return lines.some((line) => {
      const { top, bottom } = line.getBoundingClientRect();
      return line.textContent!.replaceAll('\u00a0', ' ').includes(text) && top > stage.top - 1 && bottom < stage.bottom + 1;
    });
  }, text);
/** The lines that go away and that can be read now, clear of the cloud. */
const oldLinesOnScreen = () =>
  page.locator('.step-code[data-ready] .modified .view-zones .line-delete .view-line').evaluateAll((lines) => {
    const [stage, cloud] = ['.stage', '.cloud'].map((one) => document.querySelector(one)!.getBoundingClientRect());
    const isThere = ({ top, bottom, right }: DOMRect) => top > stage!.top - 1 && bottom < stage!.bottom + 1 && (right < cloud!.left || bottom < cloud!.top + 1 || top > cloud!.bottom - 1);
    return lines.filter((line) => isThere(line.firstElementChild!.getBoundingClientRect())).map((line) => line.textContent!.replaceAll('\u00a0', ' '));
  });
/** Long enough that a press isn't taken for one that was meant for something else. */
const settle = () => page.waitForTimeout(1100);
/** Presses until Next is what comes next, and counts. */
const lookOn = async () => {
  let presses = 0;
  for (; (await more().count()) && presses < 20; presses++) {
    await command('next-step');
    await page.waitForTimeout(550);
  }
  await next().waitFor();
  return presses;
};

beforeAll(async () => {
  mkdirSync(project);
  writeFileSync(join(project, 'values.ts'), `${values(500).join('\n')}\n`);
  ({ app, page, command } = await launch({ folder: project, env: { HOME: box, SHELL: '/bin/sh' } }));
  await page.getByRole('button', { name: 'Connect Claude Code' }).click();
  await page.locator('.cloud').getByText('Connected.').waitFor();
}, 30_000);
beforeEach(async (context) => {
  if (page) await claude.prompt(context.task.name);
});
afterEach(() => claude.stop());
afterAll(async () => {
  await app?.close();
  rmSync(box, { recursive: true, force: true });
});

it('goes on to the rest of a tall change when the typing was cut short', async () => {
  const step = await claude.write('tall.ts', `${values(58).join('\n')}\n`);
  await skip().click();
  await showAll().click();
  await more().waitFor();
  expect(await isOnScreen('value58')).toBe(false);
  // Pressed in a rhythm, it only shows more.
  await settle();
  expect(await lookOn()).toBeGreaterThan(0);
  expect(await isOnScreen('value58')).toBe(true);
  await command('next-step');
  await page.waitForTimeout(200);
  expect(step.waiting()).toBe(true);
  await settle();
  await command('next-step');
  expect(await step.decision).toBe('allow');
}, 20_000);

it('offers Next at once when all of it was typed out', async () => {
  const step = await claude.write('typed.ts', `${values(30).map((line, i) => (i % 6 ? '' : line)).join('\n')}\n${'\n'.repeat(12)}export const end = 0;\n`);
  await skip().click();
  await next().or(more()).waitFor({ timeout: 20_000 });
  expect(await more().count()).toBe(0);
  await settle();
  await command('next-step');
  expect(await step.decision).toBe('allow');
}, 30_000);

it('finds a second place far down in the file, also when someone scrolls there', async () => {
  const change = (tag: string, far: number) => {
    const [old, now] = [values(500), values(500)];
    [now[4], now[far]] = [`export const first${tag} = 5;`, `export const second${tag} = 6;`];
    return claude.use('MultiEdit', { file_path: join(project, 'values.ts'), edits: [4, far].map((at) => ({ old_string: `${old[at]}\n`, new_string: `${now[at]}\n` })) });
  };
  const step = await change('A', 450);
  await skip().click();
  await showAll().click();
  await more().waitFor();
  expect(await isOnScreen('secondA')).toBe(false);
  expect(await lookOn()).toBe(1);
  expect(await isOnScreen('secondA')).toBe(true);
  await settle();
  // Someone who looks at another file in between doesn't have to start again.
  await page.locator('.tree-row', { hasText: 'values.ts' }).click();
  await button(/^Go to the waiting step/).click();
  await next().waitFor();
  await settle();
  await next().click();
  expect(await step.decision).toBe('allow');

  const again = await change('B', 120);
  await skip().click();
  await showAll().click();
  await more().waitFor();
  // The first place has to come to rest before it counts.
  await settle();
  const stage = (await page.locator('.stage').boundingBox())!;
  await page.mouse.move(stage.x + 80, stage.y + 100);
  for (let i = 0; i < 80 && !(await next().count()); i++) {
    await page.mouse.wheel(0, 100);
    // Whatever goes by between two frames was never on screen.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  }
  await settle();
  await next().click();
  expect(await again.decision).toBe('allow');
}, 30_000);

it('stops at each page of old code that goes away', async () => {
  for (const [kept, file] of [[0, 'gone.ts'], [30, 'less.ts']] as const) {
    writeFileSync(join(project, file), `${values(130).join('\n')}\n`);
    // The first time, a change this long is sent back for smaller steps.
    expect(await (await claude.write(file, values(kept).join('\n'))).decision).toBe('deny');
    const step = await claude.write(file, values(kept).join('\n'));
    await skip().click();
    await page.locator('.step-code[data-typing]').waitFor();
    await page.locator('.step-code:not([data-typing])').waitFor({ timeout: 15_000 });
    const seen = new Set<string>();
    let pages = 0;
    for (const line of await oldLinesOnScreen()) seen.add(line);
    for (; (await more().count()) && pages < 20; pages++) {
      await command('next-step');
      await page.waitForTimeout(550);
      for (const line of await oldLinesOnScreen()) seen.add(line);
    }
    expect(pages).toBeGreaterThan(2);
    expect([...values(130).slice(kept)].filter((line) => !seen.has(line))).toEqual([]);
    await settle();
    await next().click();
    expect(await step.decision).toBe('allow');
  }
}, 60_000);

it('shows a change that is too long to be typed', async () => {
  const wide = (count: number) => values(count).map((line) => `${line} // ${'word '.repeat(12)}`);
  expect(await (await claude.write('wide.ts', wide(600).join('\n'))).decision).toBe('deny');
  const step = await claude.write('wide.ts', wide(600).join('\n'));
  await skip().click();
  await page.locator('.step-code:not([data-typing])').waitFor();
  await more().waitFor();
  await settle();
  await command('next-step');
  await page.waitForTimeout(600);
  expect(step.waiting()).toBe(true);
  expect(await more().count()).toBe(1);
  await command('forward-step');
  expect(await step.decision).toBe('allow');
}, 30_000);

it('keeps what is under the cloud for later, also after a click on it that slips or a look at another file', async () => {
  const step = await claude.write('wide-lines.ts', `${Array.from({ length: 30 }, (_, i) => `export const text${i + 1} = '${'a word '.repeat(12)}';`).join('\n')}\n`);
  await skip().click();
  await showAll().click();
  await more().waitFor();
  const top = (await page.locator('.cloud-top').boundingBox())!;
  await page.mouse.move(top.x + 100, top.y + 12);
  await page.mouse.down();
  await page.mouse.move(top.x + 101, top.y + 12);
  await page.mouse.up();
  await page.waitForTimeout(200);
  expect(await more().count()).toBe(1);
  await page.locator('.tree-row', { hasText: 'values.ts' }).click();
  await button(/^Go to the waiting step/).click();
  await next().or(more()).waitFor();
  expect(await more().count()).toBe(1);
  expect(await lookOn()).toBeGreaterThan(0);

  // Moved over code that can't get out from under it, the cloud goes back to its own place.
  const stage = (await page.locator('.stage').boundingBox())!;
  await command('forward-step');
  await step.decision;
  const short = await claude.write('short-lines.ts', `${Array.from({ length: 6 }, (_, i) => `export const short${i + 1} = '${'a word '.repeat(12)}';`).join('\n')}\n`);
  await skip().click();
  const now = (await page.locator('.cloud-top').boundingBox())!;
  await page.mouse.move(now.x + 100, now.y + 12);
  await page.mouse.down();
  await page.mouse.move(stage.x + 120, stage.y + 14, { steps: 4 });
  await page.mouse.up();
  await showAll().or(more()).first().waitFor();
  if (await showAll().count()) await showAll().click();
  await more().waitFor();
  await command('next-step');
  await next().waitFor();
  const [cloud, code] = await Promise.all([page.locator('.cloud').boundingBox(), page.locator('.step-code .modified .view-line').last().boundingBox()]);
  expect(cloud!.y).toBeGreaterThan(code!.y);
  await command('forward-step');
  await short.decision;
}, 40_000);

it('shows all of a long command first', async () => {
  const step = await claude.run(`cat > notes.md <<'EOF'\n${Array.from({ length: 80 }, (_, i) => `Line ${i + 1} of the notes`).join('\n')}\nEOF\nrm -rf src`);
  await skip().click();
  await more().waitFor();
  expect(await lookOn()).toBeGreaterThan(0);
  const [end, body] = await Promise.all(['.cloud-body > pre', '.cloud-body'].map(async (one) => (await page.locator(one).boundingBox())!));
  expect(end!.y + end!.height).toBeLessThanOrEqual(body!.y + body!.height);
  await settle();
  await command('next-step');
  // Next never approves a command. Claude Code still asks by its own rules.
  expect(await step.decision).toBeUndefined();
}, 20_000);

it('shows all of a command that has code of its own in it, also after a click on it in the list', async () => {
  const text = Array.from({ length: 90 }, (_, i) => (i % 30 === 10 ? '```bash' : i % 30 === 20 ? '```' : `Line ${i + 1}`));
  const step = await claude.run(`cat > guide.md <<'EOF'\n${text.join('\n')}\nEOF\nrm -rf old`);
  // Hex has more than one line about it.
  for (let i = 0; i < 6 && !(await more().count()); i++) {
    await command('next-step');
    await page.waitForTimeout(500);
  }
  await command('toggle-steps');
  await page.locator('.steps .step-title').last().click();
  await settle();
  expect(await more().count()).toBe(1);
  await command('toggle-steps');
  expect(await lookOn()).toBeGreaterThan(2);
  const [end, body] = await Promise.all(['.line.now pre', '.line.now'].map(async (one) => (await page.locator(one).last().boundingBox())!));
  expect(end!.y + end!.height).toBeLessThanOrEqual(body!.y + body!.height + 1);
  await settle();
  await command('next-step');
  expect(await step.decision).toBeUndefined();
}, 40_000);

it('lets the countdown go on to the rest too', async () => {
  await command('toggle-countdown');
  const step = await claude.write('timed.ts', `${values(50).join('\n')}\n`);
  await skip().click();
  await showAll().click();
  await more().waitFor();
  // Reading 50 lines takes 23 seconds, so this clock runs faster.
  await page.evaluate(() => {
    const now = performance.now.bind(performance);
    performance.now = () => now() * 8;
    const nextFrame = requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (paint) => nextFrame((time) => paint(time * 8));
  });
  // Nobody reads behind a dialog, so it doesn't run then.
  await command('quick-open');
  await page.waitForTimeout(4000);
  expect(await isOnScreen('value50')).toBe(false);
  await command('quick-open');
  await expect.poll(() => isOnScreen('value50'), { timeout: 15_000 }).toBe(true);
  expect(step.waiting()).toBe(true);
  expect(await step.decision).toBe('allow');
  await page.reload();
  await page.locator('.tree-row').first().waitFor();
  await command('toggle-countdown');
}, 30_000);

it('shows a warning before a fast-forward lets the change go', async () => {
  for (const [how, first] of [['forward-step', 'yes'], ['forward-request', 'no']] as const) {
    await claude.extra('check-sum.md', `This was not asked for (${first}).`);
    const step = await claude.write('sum.ts', `export const sum${first} = 1;\n`);
    await skip().waitFor();
    await page.waitForTimeout(500);
    await command(how);
    await page.locator('.line.now', { hasText: 'This was not asked for' }).waitFor();
    // A second press right after that came too early to have read it.
    await command(how);
    await page.waitForTimeout(500);
    expect(step.waiting()).toBe(true);
    await command(how);
    expect(await step.decision).toBe('allow');
  }
  expect(await (await claude.write('sum.ts', 'export const last = 1;\n')).decision).toBe('allow');
}, 20_000);

it('shows all of a long warning in the cloud too', async () => {
  const [first, last] = ['The rate is a guess.', 'And nobody asked for the log.'];
  await claude.extra('check-tax.md', [first, ...Array.from({ length: 24 }, (_, i) => `- Line ${i + 1} rounds in a way that the shop may not want.`), '', last].join('\n'));
  const step = await claude.write('tax.ts', 'export const tax = 0.19;\n');
  await skip().click();
  const inCloud = (text: string) =>
    page.locator('.cloud-body').evaluate((body, text) => {
      const [room, line] = [body.getBoundingClientRect(), [...body.querySelectorAll('.check *')].findLast((one) => one.textContent === text)!.getBoundingClientRect()];
      return line.top > room.top - 1 && line.bottom < room.bottom + 1;
    }, text);
  expect(await inCloud(last)).toBe(false);
  const seen = new Set<string>();
  for (let i = 0; i < 12 && step.waiting(); i++) {
    for (const text of [first, last]) if (await inCloud(text)) seen.add(text);
    if (!seen.has(last)) expect(step.waiting()).toBe(true);
    await command('forward-step');
    await page.waitForTimeout(700);
  }
  expect([...seen]).toEqual([first, last]);
  expect(await step.decision).toBe('allow');
}, 20_000);

it('shows all of a long command that comes with a warning', async () => {
  await claude.extra('check-old.md', 'This deletes the old code.');
  const step = await claude.run(`cat > notes.md <<'EOF'\n${Array.from({ length: 60 }, (_, i) => `Line ${i + 1} of the notes`).join('\n')}\nEOF\nrm -rf src`);
  await skip().click();
  await more().waitFor();
  // This goes to the warning, past everything in between.
  await page.locator('.cloud .check-tag').click();
  await settle();
  expect(await more().count()).toBe(1);
  expect(await lookOn()).toBeGreaterThan(0);
  expect(step.waiting()).toBe(true);
}, 20_000);

it('shows the code in a warning that is too long for the bubble', async () => {
  await claude.extra('check-tables.md', `These tables go away.\n\`\`\`sql\n${Array.from({ length: 30 }, (_, i) => `DROP TABLE old_${i + 1};`).join('\n')}\n\`\`\``);
  const step = await claude.write('drop.ts', 'export const drop = true;\n');
  const code = page.locator('.cloud-body > .check pre');
  for (let i = 0; i < 12 && !(await code.count()); i++) {
    await command('next-step');
    await page.waitForTimeout(1200);
  }
  expect(step.waiting()).toBe(true);
  expect(await more().count()).toBe(1);
  await lookOn();
  const [end, body] = await Promise.all(['.cloud-body > .check pre', '.cloud-body'].map(async (one) => (await page.locator(one).boundingBox())!));
  expect(end!.y + end!.height).toBeLessThanOrEqual(body!.y + body!.height + 1);
  await settle();
  await command('next-step');
  expect(await step.decision).toBe('allow');
}, 30_000);

it('leaves a file that Claude Code guards to Claude Code when nobody read the change', async () => {
  const step = await claude.write('.mcp.json', '{}\n');
  await skip().waitFor();
  await page.waitForTimeout(500);
  await command('forward-step');
  expect(await step.decision).toBeUndefined();
});

it('only fast-forwards the request of a step that is on screen', async () => {
  const step = await claude.write('hidden.ts', 'export const hidden = 1;\n');
  await skip().waitFor();
  await page.locator('.tree-row', { hasText: 'values.ts' }).click();
  await button(/^Go to the waiting step/).waitFor();
  await command('forward-request');
  await page.locator('.step-code').waitFor();
  await page.waitForTimeout(500);
  expect(step.waiting()).toBe(true);
  await command('forward-request');
  expect(await step.decision).toBe('allow');
});

it('says when something goes away that it cannot show', async () => {
  writeFileSync(join(project, 'logo.png'), Buffer.from([0x89, 0x50, 0, 0, 1]));
  const step = await claude.write('logo.png', 'A picture\n');
  await page.locator('.path-bar').getByText('Something goes away that can’t be shown').waitFor();
  await skip().click();
  await lookOn();
  await settle();
  await next().click();
  expect(await step.decision).toBe('allow');
});

it('shows a notebook cell that goes away', async () => {
  const cells = [{ id: 'load', source: ['import pandas\n', 'data = 1'] }, { id: 'plot', source: 'data.plot()' }];
  writeFileSync(join(project, 'sales.ipynb'), JSON.stringify({ cells: cells.map((cell) => ({ ...cell, cell_type: 'code' })) }));
  const step = await claude.use('NotebookEdit', { notebook_path: join(project, 'sales.ipynb'), cell_id: 'load', edit_mode: 'delete', new_source: '' });
  await skip().click();
  await next().or(showAll()).first().waitFor();
  if (await showAll().count()) await showAll().click();
  await lookOn();
  expect(await oldLinesOnScreen()).toEqual(['import pandas', 'data = 1']);
  await settle();
  await next().click();
  expect(await step.decision).toBe('allow');
});
