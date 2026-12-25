// Puts together dist/site, which is all that the server at ki-ide.com needs. Run it after `npm run package:mac` and `npm run package:win`.
// With --preview it leaves out the downloads, for a look at the page.
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { extractFile } from '@electron/asar';
import de from '../site/words/de.mjs';
import en from '../site/words/en.mjs';
import tr from '../site/words/tr.mjs';

const root = resolve(import.meta.dirname, '..');
const site = join(root, 'dist/site');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

const app = join(root, 'dist/AIDE-darwin-arm64/AIDE.app/Contents');
// What each build says about itself is in the folder that its zip was made from.
const BUILDS = {
  mac: { command: 'package:mac', zip: 'AIDE-mac-arm64.zip', asar: join(app, 'Resources/app.asar') },
  windows: { command: 'package:win', zip: 'AIDE-win-x64.zip', asar: join(root, 'dist/windows/AIDE/resources/app.asar') },
};
// The version is in the name, so a download that goes on after a break never mixes two versions.
const file = {};
for (const [system, { command, zip, asar }] of Object.entries(BUILDS)) {
  const from = join(root, 'dist', zip);
  if (!existsSync(from) || !existsSync(asar)) throw new Error(`There is no build for ${system} yet. Run npm run ${command} first.`);
  if (JSON.parse(extractFile(asar, 'package.json')).version !== version) throw new Error(`The build for ${system} is not version ${version}. Run npm run ${command} again.`);
  file[system] = { from, path: `download/${zip.replace('AIDE-', `AIDE-${version}-`)}`, size: Math.round(statSync(from).size / 1e6) };
}
const macos = /<key>LSMinimumSystemVersion<\/key>\s*<string>([^<]+)<\/string>/.exec(readFileSync(join(app, 'Info.plist'), 'utf8'))[1].replace(/(\.0)+$/, '');
const facts = { version, file, macos };

// Two parts of the page can be left out. In site/index.html, they stand between "if" and "end". --preview shows them all.
const preview = process.argv.includes('--preview');
// The code, while GitHub answers 404.
const code = 'https://github.com/berkayozdemr/aide';
const status = preview ? 200 : (await fetch(code, { signal: AbortSignal.timeout(20_000) })).status;
if (status !== 200 && status !== 404) throw new Error(`${code} answers ${status}, so it is not clear if the page can link to it. Try again later.`);
// The legal notice, without the file that says who it is for. That is private, so it isn't in Git.
const who = join(root, 'legal-notice.json');
const example = { name: 'Erika Mustermann', address: ['Musterstraße 1', '12345 Musterstadt', 'Germany'], email: 'erika@example.com' };
const notice = existsSync(who) ? JSON.parse(readFileSync(who, 'utf8')) : preview ? example : undefined;
if (notice && !(notice.name && notice.email && Array.isArray(notice.address) && notice.address.length > 1 && notice.address.every(Boolean)))
  throw new Error('legal-notice.json needs a name, an email and an address with several lines, see site-server/README.md');
const isThere = { code: status === 200, legal: Boolean(notice) };
for (const [name, there] of Object.entries(isThere)) if (!there) console.log(`Left out "${name}"`);

rmSync(site, { recursive: true, force: true });
mkdirSync(join(site, 'fonts'), { recursive: true });
cpSync(join(root, 'site'), site, { recursive: true, filter: (path) => !path.endsWith('.DS_Store') && !['site/words', 'site/legal.html'].some((own) => path === join(root, own)) });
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
const template = (name) => readFileSync(join(root, 'site', name), 'utf8')
  .replace(/^ *<!-- if (\w+) -->\n([^]*?)^ *<!-- end -->\n/gm, (_, name, inner) => (isThere[name] ? inner : ''));

// Every language has all the words that English has, and its own pictures: one for links, and two of the app.
const names = (value, name = '') => (typeof value === 'object' ? Object.entries(value).flatMap(([key, inner]) => names(inner, `${name}.${key}`)) : [name.slice(1)]);
for (const { words } of PAGES) {
  const missing = names(en).filter((name) => !names(words).includes(name));
  if (missing.length) throw new Error(`Missing in site/words/${words.lang}.mjs: ${missing.join(', ')}`);
  for (const picture of [`share-${words.lang}.png`, `aide-${words.lang}-light.webp`, `aide-${words.lang}-dark.webp`])
    if (!existsSync(join(site, 'img', picture))) throw new Error(`There is no site/img/${picture}`);
}

const escaped = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const noticeWords = notice && { name: escaped(notice.name), email: escaped(notice.email), address: notice.address.map(escaped).join('<br />') };

/** Writes one page in one language. `sub` is the folder below that of the language. */
function write(name, { words, name: language, path }, sub = '') {
  const up = '../'.repeat(`${path}${sub}`.split('/').length - 1);
  const languages = PAGES.map(({ words: { lang }, name, path: other }) =>
    `<a href="${up}${other}${sub}" hreflang="${lang}" lang="${lang}" aria-label="${name}"${other === path ? ' aria-current="page"' : ''}>${lang.toUpperCase()}</a>`).join('').replaceAll('href=""', 'href="./"');
  // It stands in a script element, which a "<" could close.
  const demoWords = JSON.stringify(words.demo).replaceAll('<', '\\u003c');
  const subtitles = existsSync(join(root, `site/video/${words.lang}.vtt`))
    ? `\n          <track kind="subtitles" src="${up}video/${words.lang}.vtt" srclang="${words.lang}" label="${language}" default />`
    : '';
  const detect = path ? '' : `\n    <script src="language.js" data-languages="${PAGES.map(({ words: { lang } }) => lang).join(' ')}"></script>`;
  const all = { ...words, ...facts, code, notice: noticeWords, detect, subtitles, root: up, home: `${up}${path}`, here: address(path), alternates, languages, demoWords };
  const fill = (text) =>
    text.replace(/{{([\w.]+)}}/g, (_, name) => {
      const value = name.split('.').reduce((from, part) => from?.[part], all);
      if (value === undefined) throw new Error(`The page asks for {{${name}}}, which is missing in ${words.lang}`);
      return fill(Array.isArray(value) ? value.map((item) => `<li>${item}</li>`).join('') : String(value));
    });
  mkdirSync(join(site, path, sub), { recursive: true });
  writeFileSync(join(site, path, sub, 'index.html'), fill(template(name)));
}
for (const page of PAGES) {
  write('index.html', page);
  if (notice) write('legal.html', page, 'legal/');
}
if (!preview) {
  mkdirSync(join(site, 'download'));
  for (const { from, path } of Object.values(file)) copyFileSync(from, join(site, path));
}
console.log(`Made ${site} with version ${version} (${file.mac.size} MB for macOS ${macos} or later, ${file.windows.size} MB for Windows)`);
