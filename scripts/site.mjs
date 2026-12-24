// Puts together dist/site, which is all that the server at ki-ide.com needs. Run it after `npm run package:mac`.
// With --preview it leaves out the download, for a look at the page.
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import de from '../site/words/de.mjs';
import en from '../site/words/en.mjs';
import tr from '../site/words/tr.mjs';

const root = resolve(import.meta.dirname, '..');
const site = join(root, 'dist/site');
const zip = join(root, 'dist/AIDE-mac-arm64.zip');
const plist = join(root, 'dist/AIDE-darwin-arm64/AIDE.app/Contents/Info.plist');
if (!existsSync(zip)) throw new Error('There is no Mac build yet. Run npm run package:mac first.');

const info = readFileSync(plist, 'utf8');
const inPlist = (key) => info.match(new RegExp(`<key>${key}</key>\\s*<string>([^<]+)</string>`))?.[1];
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
if (inPlist('CFBundleShortVersionString') !== version) throw new Error(`The Mac build is not version ${version}. Run npm run package:mac again.`);

// The version is in the name, so a download that goes on after a break never mixes two versions.
const download = `download/AIDE-${version}-mac-arm64.zip`;
const facts = { version, download, size: Math.round(statSync(zip).size / 1e6), macos: inPlist('LSMinimumSystemVersion').replace(/(\.0)+$/, '') };

// Links to other sites. One is left out while its address isn't set or answers 404. --preview shows them all.
// In site/index.html, they stand between "if" and "end".
const outside = { code: 'https://github.com/berkayozdemr/aide', legal: process.env.LEGAL_NOTICE ?? '' };
const isThere = {};
for (const [name, url] of Object.entries(outside)) {
  const status = process.argv.includes('--preview') ? 200 : url ? (await fetch(url, { signal: AbortSignal.timeout(20_000) })).status : 404;
  if (status !== 200 && status !== 404) throw new Error(`${url} answers ${status}, so it is not clear if the page can link to it. Try again later.`);
  isThere[name] = status === 200;
  if (!isThere[name]) console.log(`Left out the link "${name}"`);
}

rmSync(site, { recursive: true, force: true });
mkdirSync(join(site, 'fonts'), { recursive: true });
cpSync(join(root, 'site'), site, { recursive: true, filter: (path) => !path.endsWith('.DS_Store') && path !== join(root, 'site/words') });
copyFileSync(join(root, 'src/renderer/src/hex.png'), join(site, 'img/hex.png'));
copyFileSync(join(root, 'build/icon.svg'), join(site, 'img/icon.svg'));
// The second one has the letters that only Turkish needs here, and browsers only load it there. The license asks to go along.
const font = join(root, 'node_modules/@fontsource-variable/jetbrains-mono');
for (const [from, to] of [['latin', 'jetbrains-mono'], ['latin-ext', 'jetbrains-mono-ext']])
  copyFileSync(join(font, `files/jetbrains-mono-${from}-wght-normal.woff2`), join(site, `fonts/${to}.woff2`));
copyFileSync(join(font, 'LICENSE'), join(site, 'fonts/OFL.txt'));

// One page per language, all from site/index.html. English is at the top, the others have a folder.
const PAGES = [
  { words: en, name: 'English', path: '' },
  { words: de, name: 'Deutsch', path: 'de/' },
  { words: tr, name: 'Türkçe', path: 'tr/' },
];
const address = (path) => `https://ki-ide.com/${path}`;
const alternates = [...PAGES.map(({ words, path }) => [words.lang, path]), ['x-default', '']]
  .map(([lang, path]) => `<link rel="alternate" hreflang="${lang}" href="${address(path)}" />`)
  .join('\n    ');
const template = readFileSync(join(site, 'index.html'), 'utf8')
  .replace(/^ *<!-- if (\w+) -->\n([^]*?)^ *<!-- end -->\n/gm, (_, name, inner) => (isThere[name] ? inner : ''));

// Every language has all the words that English has, and its own pictures: one for links, and two of the app.
const names = (value, name = '') => (typeof value === 'object' ? Object.entries(value).flatMap(([key, inner]) => names(inner, `${name}.${key}`)) : [name.slice(1)]);
for (const { words } of PAGES) {
  const missing = names(en).filter((name) => !names(words).includes(name));
  if (missing.length) throw new Error(`Missing in site/words/${words.lang}.mjs: ${missing.join(', ')}`);
  for (const picture of [`share-${words.lang}.png`, `aide-${words.lang}-light.webp`, `aide-${words.lang}-dark.webp`])
    if (!existsSync(join(site, 'img', picture))) throw new Error(`There is no site/img/${picture}`);
}

for (const { words, path } of PAGES) {
  const up = path && '../';
  const languages = PAGES.map(({ words: { lang }, name, path: other }) =>
    `<a href="${up}${other || (up ? '' : './')}" hreflang="${lang}" lang="${lang}" aria-label="${name}"${other === path ? ' aria-current="page"' : ''}>${lang.toUpperCase()}</a>`).join('');
  // It stands in a script element, which a "<" could close.
  const demoWords = JSON.stringify(words.demo).replaceAll('<', '\\u003c');
  const detect = path ? '' : `\n    <script src="language.js" data-languages="${PAGES.map(({ words: { lang } }) => lang).join(' ')}"></script>`;
  const all = { ...words, ...facts, ...outside, detect, root: up, here: address(path), alternates, languages, demoWords };
  const fill = (text) =>
    text.replace(/{{([\w.]+)}}/g, (_, name) => {
      const value = name.split('.').reduce((from, part) => from?.[part], all);
      if (value === undefined) throw new Error(`The page asks for {{${name}}}, which is missing in ${words.lang}`);
      return fill(Array.isArray(value) ? value.map((item) => `<li>${item}</li>`).join('') : String(value));
    });
  mkdirSync(join(site, path), { recursive: true });
  writeFileSync(join(site, path, 'index.html'), fill(template));
}
if (!process.argv.includes('--preview')) {
  mkdirSync(join(site, 'download'));
  copyFileSync(zip, join(site, download));
}
console.log(`Made ${site} with version ${version} (${facts.size} MB, macOS ${facts.macos} or later)`);
