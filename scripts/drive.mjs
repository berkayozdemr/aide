// Starts the built app for a check by script. Usage: import { launch } from './drive.mjs'
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';

export async function launch({ folder, profile = mkdtempSync(join(tmpdir(), 'aide-')), dark = false, size = [1280, 820], app: executable } = {}) {
  const root = resolve(import.meta.dirname, '..');
  const args = [...(executable ? [] : [root]), ...(folder ? [folder] : []), `--user-data-dir=${profile}`, '--no-sandbox'];
  const started = performance.now();
  const app = await _electron.launch({ args, cwd: root, ...(executable ? { executablePath: executable } : {}) });
  const page = await app.firstWindow();
  const problems = [];
  page.on('console', (message) => ['error', 'warning'].includes(message.type()) && problems.push(message.text()));
  page.on('pageerror', (error) => problems.push(String(error)));
  await app.evaluate(({ BrowserWindow, nativeTheme }, [dark, [width, height]]) => {
    nativeTheme.themeSource = dark ? 'dark' : 'light';
    BrowserWindow.getAllWindows()[0].setContentSize(width, height);
  }, [dark, size]);
  await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' });
  const command = (name) =>
    app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0].webContents.send('command', name), name);
  return { app, page, problems, profile, command, started };
}
