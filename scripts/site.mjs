// Puts together dist/site, which is all that the server at ki-ide.com needs. Run it after `npm run package:mac`.
// With --preview it leaves out the download, for a look at the page.
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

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

rmSync(site, { recursive: true, force: true });
mkdirSync(join(site, 'fonts'), { recursive: true });
cpSync(join(root, 'site'), site, { recursive: true, filter: (path) => !path.endsWith('.DS_Store') });
copyFileSync(join(root, 'src/renderer/src/hex.png'), join(site, 'img/hex.png'));
copyFileSync(join(root, 'build/icon.svg'), join(site, 'img/icon.svg'));
copyFileSync(join(root, 'node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2'), join(site, 'fonts/jetbrains-mono.woff2'));

const page = readFileSync(join(site, 'index.html'), 'utf8').replace(/{{(\w+)}}/g, (_, name) => {
  if (!(name in facts)) throw new Error(`index.html asks for {{${name}}}, which is not known here`);
  return facts[name];
});
writeFileSync(join(site, 'index.html'), page);
if (!process.argv.includes('--preview')) {
  mkdirSync(join(site, 'download'));
  copyFileSync(zip, join(site, download));
}
console.log(`Made ${site} with version ${version} (${facts.size} MB, macOS ${facts.macos} or later)`);
