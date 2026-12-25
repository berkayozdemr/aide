// Starts the built app for a check by script. Usage: import { launch } from './drive.mjs'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';

/** The one who gets the plainest steps, so a check doesn't have to answer AIDE's question first. */
const REVIEWER = { preset: 'reviewer', detail: 'brief', checks: false, learning: '', knows: '', about: '' };

/** More switches for Chromium, such as --force-device-scale-factor=1.5 for a screen at 150%. */
const MORE = process.env['AIDE_SWITCHES']?.split(' ').filter(Boolean) ?? [];

export async function launch({ folder, guide = REVIEWER, language = 'en', profile = mkdtempSync(join(tmpdir(), 'aide-')), dark = false, size = [1280, 820], env = {}, app: executable } = {}) {
  const root = resolve(import.meta.dirname, '..');
  // A home folder of its own keeps this copy away from your Claude Code and from an AIDE that is already open.
  const args = [...(executable ? [] : [root]), ...(folder ? [folder] : []), `--user-data-dir=${profile}`, '--no-sandbox', '--use-mock-keychain', ...MORE];
  const home = env.HOME ?? profile;
  const settings = join(profile, 'settings.json');
  const projects = folder && guide ? { projects: { [realpathSync.native(folder)]: { guide } } } : {};
  mkdirSync(profile, { recursive: true });
  if (!existsSync(settings)) writeFileSync(settings, JSON.stringify({ ...projects, ...(language ? { language } : {}) }));
  const started = performance.now();
  const app = await _electron.launch({ args, cwd: root, env: { ...process.env, HOME: home, USERPROFILE: home, ...env }, ...(executable ? { executablePath: executable } : {}) });
  const page = await app.firstWindow();
  const problems = [];
  page.on('console', (message) => ['error', 'warning'].includes(message.type()) && problems.push(message.text()));
  page.on('pageerror', (error) => problems.push(String(error)));
  await app.evaluate(({ BrowserWindow, dialog, nativeTheme }, [dark, [width, height]]) => {
    // Nobody is there to answer when a script ends while a change waits.
    dialog.showMessageBox = async (_window, { buttons }) => ({ response: buttons.length - 1, checkboxChecked: false });
    nativeTheme.themeSource = dark ? 'dark' : 'light';
    const [window] = BrowserWindow.getAllWindows();
    // Without this, Windows keeps it as small as the screen.
    if (process.platform === 'win32') window.setMaximumSize(10_000, 10_000);
    window.setContentSize(width, height);
  }, [dark, size]);
  await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' });
  const command = (name) =>
    app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0].webContents.send('command', name), name);
  return { app, page, problems, profile, command, started };
}

/** The code in an editor, without the letters that are still to be typed. */
export const typedText = (lines) =>
  lines.evaluate((element) => {
    const rows = [...element.querySelectorAll('.view-line')].sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top));
    const typed = (row) => [...row.querySelectorAll('span > span:not(.untyped)')].map((span) => span.textContent).join('');
    return rows.map(typed).join('\n').replaceAll('\u00a0', ' ');
  });
