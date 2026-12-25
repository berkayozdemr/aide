// Shows how your own Claude Code behaves with AIDE: how small its steps are and what it says about them.
// Works in a throwaway project and presses Next by itself. It uses some of your Claude usage. AIDE speaks the language of your
// computer here. Your settings stay as they are, except that Claude Code may say in that language that it waits for AIDE.
// Usage: npm run build && node scripts/real-run.mjs ["a prompt"]
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { runnerImport } from 'vite';
import { makeBox } from '../test/box.ts';
import { launch } from './drive.mjs';

const load = async (name) => (await runnerImport(join(import.meta.dirname, '../src/main', name))).module;
const { withHooks } = await load('claudeSettings.ts');
const { findProgram } = await load('find.ts');

const prompt = process.argv[2] ?? 'Add discount codes to the cart: a code takes a percentage off and can expire. Add a small checkout summary that uses it.';
const program = findProgram('claude');
if (!program) {
  console.error('This needs the "claude" command, and it is not on your PATH.');
  process.exit(1);
}
console.log(`Claude Code ${execFileSync(program, ['--version'], { encoding: 'utf8' }).trim()}`);
const box = makeBox();
const project = join(box, 'shop');
mkdirSync(join(project, 'src'), { recursive: true });
writeFileSync(join(project, 'package.json'), '{ "name": "shop", "type": "module" }\n');
writeFileSync(
  join(project, 'src/cart.ts'),
  `export interface Item {\n  name: string;\n  price: number;\n  quantity: number;\n}\n\nexport class Cart {\n  private items: Item[] = [];\n\n  add(item: Item): void {\n    this.items.push(item);\n  }\n}\n`,
);
execFileSync('git', ['init', '-q', project]);

const { app, page, problems, command } = await launch({ folder: project, profile: join(box, 'profile'), language: null, env: { HOME: homedir() } });
await page.getByRole('treeitem').first().waitFor();
const state = () => page.evaluate(() => window.aide.followState());
const waitingStep = async () => (await state()).turns.flatMap((turn) => turn.steps).find((step) => step.status === 'waiting');
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const started = Date.now();
const seconds = () => ((Date.now() - started) / 1000).toFixed(0).padStart(4);

const claude = spawn(program, ['--print', '--settings', JSON.stringify(withHooks({})), prompt], { cwd: project, stdio: ['ignore', 'inherit', 'inherit'] });
let running = true;
const ended = new Promise((done) => claude.on('close', done)).finally(() => (running = false));
const limit = setTimeout(() => claude.kill(), 8 * 60_000);

let held = 0;
let asked = false;
while (running) {
  await pause(300);
  const waiting = await waitingStep();
  if (!waiting) continue;
  // Hex says it line by line first. Skip opens the cloud with all of it.
  const skip = page.locator('.talk-foot:not([data-told]) .quiet');
  const next = page.locator('.cloud .next');
  await skip.or(next).first().waitFor();
  if (await skip.count()) {
    await skip.click();
    await skip.waitFor({ state: 'detached' });
  }
  await next.waitFor();
  await pause(600);
  held++;
  await page.screenshot({ path: join(box, `step-${held}.png`) });
  if (!asked && waiting.kind === 'edit') {
    asked = true;
    const before = Date.now();
    await page.locator('#step-question').fill('Why is this needed, in one sentence?');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.question') && !document.querySelector('.question .icon-button'), null, { timeout: 90_000 });
    console.log(`${seconds()}s  question answered in ${((Date.now() - before) / 1000).toFixed(1)}s: ${await page.locator('.question').innerText()}`);
    await page.screenshot({ path: join(box, 'question.png') });
  }
  // One press can also scroll on to a part that wasn't on screen yet.
  while (running && (await waitingStep())?.id === waiting.id) {
    await command('next-step');
    await pause(700);
  }
}
await ended;
clearTimeout(limit);

for (const turn of (await state()).turns) {
  for (const step of turn.steps) {
    const size = step.kind === 'edit' ? ` +${step.added} -${step.removed}` : '';
    console.log(`\n[${step.kind}, ${step.status}] ${step.path ?? [step.does, step.label].filter(Boolean).join(': ')}${size}\n${step.note.replace(/^/gm, '    ')}`);
  }
}
console.log(`\nHeld ${held} steps in ${seconds().trim()}s. Problems: ${JSON.stringify(problems)}. Pictures and the project are in ${box}`);
await app.close();
