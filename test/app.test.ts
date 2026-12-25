import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { launch, typedText } from '../scripts/drive.mjs';
import { makeBox, removeBox } from './box';

/** Drives the built app on a small project. Needs `npm run build` first. */

const box = makeBox();
const project = join(box, 'shop');
const profile = join(box, 'profile');
const put = (path: string, text: string) => writeFileSync(join(project, path), text);

let app: ElectronApplication;
let page: Page;
let command: (name: string) => Promise<void>;
let problems: string[];

const row = (name: string) => page.locator('.tree-row').filter({ has: page.getByText(name, { exact: true }) }).first();
const tabs = () => page.locator('.tab-label span').allTextContents();
const activeTab = () => page.locator('.tab[data-active] .tab-label span').textContent();
const code = () => typedText(page.locator('.view-lines'));
const openPicker = async (name: string) => {
  await command(name);
  await page.locator('.picker input').waitFor();
};
const eventually = (check: () => Promise<unknown>) => expect.poll(check, { timeout: 4000 });

beforeAll(async () => {
  mkdirSync(join(project, 'src/main/java/shop'), { recursive: true });
  mkdirSync(join(project, 'web'));
  put('src/main/java/shop/Cart.java', 'class Cart {\n  int total() {\n    return 42;\n  }\n}\n');
  put('src/main/java/shop/Item.java', 'class Item {}\n');
  put('web/index.ts', 'export const greeting = "hello";\n');
  put('web/data.bin', 'a\0b');
  put('index.ts', Array.from({ length: 200 }, (_, i) => `export const line${i + 1} = ${i + 1};`).join('\n'));
  put('README.md', '# Shop\n');
  put('shop.json', '{}\n');
  // Only this kind needs no special rights on Windows. Elsewhere the word means nothing.
  symlinkSync(box, join(project, 'web/up'), 'junction');
  ({ app, page, command, problems } = await launch({ folder: project, profile }));
  await row('web').waitFor();
}, 30000);

afterAll(async () => {
  await app?.close();
  removeBox(box);
});

it('opens a chain of single folders in one click', async () => {
  await row('src').click();
  await row('Cart.java').waitFor();
});

it('reuses one tab for single clicks and keeps a tab on double click', async () => {
  await row('Cart.java').click();
  await eventually(activeTab).toBe('Cart.java');
  await eventually(code).toContain('return 42;');
  await row('Item.java').click();
  await eventually(tabs).toEqual(['Item.java']);
  await row('Item.java').dblclick();
  await row('README.md').click();
  await eventually(tabs).toEqual(['Item.java', 'README.md']);
});

it('colors code', async () => {
  await row('Cart.java').click();
  const colors = () => page.locator('.view-line span span').evaluateAll((spans) => new Set(spans.map((span) => getComputedStyle(span).color)).size);
  await eventually(colors).toBeGreaterThan(2);
});

it('gives folders, TypeScript and JSON icons a color each', async () => {
  const color = (name: string) => row(name).locator('.kind').evaluate((icon) => getComputedStyle(icon).color);
  expect(new Set(await Promise.all(['web', 'index.ts', 'shop.json'].map(color))).size).toBe(3);
});

it('goes to a file and line, even when Enter comes before the results', async () => {
  await openPicker('quick-open');
  await page.keyboard.type('index.ts:150');
  await page.keyboard.press('Enter');
  await eventually(activeTab).toBe('index.ts');
  await eventually(code).toContain('line150');
  expect(await page.locator('.picker').count()).toBe(0);
});

it('goes to a line in the open file', async () => {
  await openPicker('go-to-line');
  await page.keyboard.type('12');
  await page.keyboard.press('Enter');
  await eventually(code).toContain('line12 =');
  expect(await page.locator('.active-line-number').textContent()).toBe('12');
});

it('tells same-named tabs apart', async () => {
  await openPicker('quick-open');
  await page.keyboard.type('web/index');
  await page.keyboard.press('Enter');
  await eventually(() => page.locator('.tab-label small').allTextContents()).toEqual(expect.arrayContaining(['web', '/']));
});

it('searches the project and jumps to the match', async () => {
  await command('search');
  await page.fill('#search-query', 'RETURN 42');
  await eventually(() => page.locator('.search-status').textContent()).toBe('1 line in 1 file');
  await page.locator('.result-match').click();
  await eventually(activeTab).toBe('Cart.java');
  const marked = async () => (await page.locator('.target-mark').allTextContents()).join('').replaceAll('\u00a0', ' ');
  await eventually(marked).toBe('return 42');
  // It takes the keyboard again when the sidebar was closed in the meantime.
  await command('toggle-sidebar');
  await page.waitForTimeout(400);
  await command('search');
  await eventually(() => page.evaluate(() => document.activeElement?.id)).toBe('search-query');
  await command('show-files');
});

it('refuses to edit', async () => {
  const before = await code();
  await page.locator('.view-line').first().click();
  await page.keyboard.type('zzz');
  expect(await code()).toBe(before);
});

it('follows edits, new files and deletions made by another program', async () => {
  put('src/main/java/shop/Cart.java', 'class Cart {\n  int total() {\n    return 42;\n  }\n  int count() {\n    return 7;\n  }\n}\n');
  // The open file is being watched, so the new lines are typed.
  await page.locator('.typing-caret').waitFor();
  expect(await code()).not.toContain('return 7;');
  await eventually(code).toContain('return 7;');
  await eventually(() => page.locator('.just-changed').count()).toBe(3);
  expect(await page.locator('.typing-caret').count()).toBe(0);
  // In a line that was there before, only the new letters are typed. The rest of the file stays where it is.
  put('src/main/java/shop/Cart.java', 'class Cart {\n  int total() {\n    return 42 + 1;\n  }\n  int count() {\n    return 7;\n  }\n}\n');
  await page.locator('.typing-caret').waitFor();
  expect(await code()).toMatch(/total\(\) \{\n {4}return 42.*;\n/);
  await eventually(code).toContain('return 42 + 1;');
  put('src/main/java/shop/New.java', 'class New {}\n');
  await row('New.java').click();
  await eventually(activeTab).toBe('New.java');
  rmSync(join(project, 'src/main/java/shop/New.java'));
  await eventually(() => page.locator('.no-preview').textContent()).toContain('no file here');
  await eventually(() => row('New.java').count()).toBe(0);
  await command('close-tab');
});

it('moves through the tree with the keyboard', async () => {
  await page.locator('.tree').focus();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowLeft');
  await eventually(() => row('Cart.java').count()).toBe(0);
  await page.keyboard.type('read');
  await page.keyboard.press('Enter');
  await eventually(activeTab).toBe('README.md');
  await page.locator('.tree').focus();
  await page.keyboard.type('web');
  await page.keyboard.press('ArrowRight');
  await row('data.bin').click();
  await eventually(() => page.locator('.no-preview').textContent()).toContain('isn’t text');
});

// A Mac has no key for this.
it.skipIf(process.platform === 'darwin')('opens the menu of a file with the keyboard, right below it', async () => {
  const asked = app.evaluate(({ ipcMain }) => {
    const [show] = ipcMain.listeners('show-menu') as Parameters<typeof ipcMain.on>[1][];
    ipcMain.removeAllListeners('show-menu');
    return new Promise((done) => ipcMain.once('show-menu', (_event, ...asked) => (ipcMain.on('show-menu', show!), done(asked))));
  });
  await page.locator('.tree').focus();
  await page.keyboard.press('Shift+F10');
  const { x, y, height } = (await row('data.bin').boundingBox())!;
  expect(await asked).toEqual(['web/data.bin', false, { x: x + 40, y: y + height }]);
});

it('keeps the page away from the rest of the computer', async () => {
  const read = (path: string) => page.evaluate((path) => (window as any).aide.read(path).then((file: { kind: string }) => file.kind), path);
  expect(await read('../../../../etc/passwd')).toBe('error');
  expect(await read('/etc/passwd')).toBe('error');
  expect(await page.evaluate(() => typeof (window as any).require)).toBe('undefined');
  const status = await page.evaluate(() => fetch('aide://app/..%2f..%2fpackage.json').then((reply) => reply.status));
  expect(status).toBe(404);
});

it('comes back where you left off', async () => {
  const before = await tabs();
  await command('toggle-hex');
  await page.waitForTimeout(500);
  await app.close();
  ({ app, page, command, problems } = await launch({ profile }));
  await eventually(tabs).toEqual(before);
  await row('data.bin').waitFor();
}, 20000);

it('closes and reopens the project from the start screen', async () => {
  await command('close-project');
  await page.getByRole('button', { name: 'Open folder' }).waitFor();
  expect(await page.locator('.hex').count()).toBe(0);
  await command('toggle-hex');
  await page.locator('.hex').waitFor();
  await page.locator('.recent').click();
  await row('web').waitFor();
});

it('gets nothing from the internet', async () => {
  // Such as the dictionary that Chromium would want.
  expect(await app.evaluate(({ net }) => net.fetch('https://github.com').then(() => 'something', () => 'nothing'))).toBe('nothing');
});

it('logs no errors', () => expect(problems).toEqual([]));
