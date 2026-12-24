// Puts the license texts of everything that goes into the app in one folder. Run it after `electron-vite build`.
// Most licenses ask for that, and `package-mac.mjs` puts the folder inside the app.
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { grammars } from 'tm-grammars';

const root = resolve(import.meta.dirname, '..');
const read = (...path) => readFileSync(join(root, ...path), 'utf8').replaceAll('\r\n', '\n').trim();
const installed = (name) => JSON.parse(read('node_modules', name, 'package.json')).version;

const TEXTMATE = `Permission to copy, use, modify, sell and distribute this software is granted. This software is provided "as is" without
express or implied warranty, and with no claim as to its suitability for any purpose.`;

/** The grammars in the built app. Some are inside the file of another one, so this looks for their scopes. */
export function builtGrammars() {
  const assets = join(root, 'out/renderer/assets');
  const scopes = new Set();
  for (const file of readdirSync(assets).filter((name) => name.endsWith('.js')))
    for (const [, scope] of readFileSync(join(assets, file), 'utf8').matchAll(/scopeName\\?["'`]?:\\?["'`]([\w.+#-]+)/g)) scopes.add(scope);
  return grammars.filter(({ scopeName }) => scopes.has(scopeName));
}

export function writeLicenses(folder) {
  const parts = [];
  const add = (title, text) => parts.push(`${'='.repeat(100)}\n${title}\n${'='.repeat(100)}\n\n${text}`);

  const packages = new Map();
  for (const side of ['main', 'preload', 'renderer'])
    for (const { name, version, identifier, text } of JSON.parse(read('out', side, 'licenses.json'))) {
      if (!text) throw new Error(`${name} ${version} has no license text`);
      packages.set(`${name} ${version} (${identifier})`, text.trim());
    }
  for (const name of [...packages.keys()].sort()) add(name, packages.get(name));
  add(`What is built into monaco-editor ${installed('monaco-editor')}`, read('node_modules/monaco-editor/ThirdPartyNotices.txt'));
  // Monaco's own list leaves these two out.
  add('DOMPurify, built into monaco-editor (Apache-2.0 or MPL-2.0)', `Copyright Cure53 and other contributors, https://github.com/cure53/DOMPurify\n\n${read('node_modules/dompurify/LICENSE')}`);
  add('Codicons, built into monaco-editor (CC-BY-4.0)', 'Icon font by Microsoft and contributors, https://github.com/microsoft/vscode-codicons\nUnchanged, under https://creativecommons.org/licenses/by/4.0/legalcode');
  add('What is built into @shikijs/engine-oniguruma', read('scripts/licenses/oniguruma.txt'));

  // What comes with @shikijs/langs is from many projects. tm-grammars collects them and their licenses.
  const inApp = builtGrammars();
  if (inApp.length < 100) throw new Error(`Only ${inApp.length} grammars found in the build`);
  const gpl = inApp.filter(({ license }) => /GPL|GNU/.test(license ?? ''));
  if (gpl.length) throw new Error(`These grammars are under the GPL and can't go along: ${gpl.map(({ name }) => name).join(', ')}`);
  const files = new Set(inApp.map(({ name }) => `${name}.json`));
  // A line of dashes is under the head of each notice, and a line like it with "=" is in front.
  const notices = read('node_modules/tm-grammars/NOTICE').split(/\n={60,}\n(?=Files:)/).slice(1);
  const texts = notices.flatMap((notice) => {
    const [, names] = notice.match(/^Files: *(.*)$/m);
    const ours = names.split(', ').filter((name) => files.has(name));
    ours.forEach((name) => files.delete(name));
    return ours.length ? [notice.replace(names, ours.map((name) => name.replace(/\.json$/, '')).join(', ')).trim()] : [];
  });
  // These have their license in a README, where tm-grammars doesn't look.
  const rest = inApp.filter(({ name }) => files.has(`${name}.json`));
  const unknown = rest.filter(({ source }) => !source?.startsWith('https://github.com/textmate/'));
  if (unknown.length) throw new Error(`No license is known for these grammars: ${unknown.map(({ name }) => name).join(', ')}`);
  add('The grammars that color the code, from @shikijs/langs', [...texts, `${rest.map(({ name, source }) => `${name}: ${source}`).join('\n')}\n\n${TEXTMATE}`].join(`\n\n${'-'.repeat(100)}\n`));

  const ripgrep = read('scripts/licenses/ripgrep.txt');
  if (!ripgrep.includes(`@vscode/ripgrep ${installed('@vscode/ripgrep')}.`)) throw new Error('scripts/licenses/ripgrep.txt is for another version of @vscode/ripgrep');
  add(`@vscode/ripgrep ${installed('@vscode/ripgrep')} (MIT)`, read('node_modules/@vscode/ripgrep/LICENSE'));
  add('The ripgrep program', ripgrep);
  add(`Electron ${installed('electron')} (MIT)`, `${read('node_modules/electron/dist/LICENSE')}\n\nFor Chromium, Node.js and what they are made of, see LICENSES.chromium.html next to this file.`);

  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  copyFileSync(join(root, 'LICENSE'), join(folder, 'LICENSE.txt'));
  copyFileSync(join(root, 'node_modules/electron/dist/LICENSES.chromium.html'), join(folder, 'LICENSES.chromium.html'));
  writeFileSync(join(folder, 'THIRD-PARTY.txt'), `AIDE is under the MIT license, see LICENSE.txt. It is built with the work of others, under these licenses.\n\n${parts.join('\n\n\n')}\n`);
}
