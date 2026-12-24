// Builds dist/AIDE-mac-arm64.zip. Works on a Mac and on Linux.
// The app is signed for local use only ("ad-hoc"). Sharing it widely needs an Apple Developer ID.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { packager } from '@electron/packager';
import { writeLicenses } from './licenses.mjs';

const root = resolve(import.meta.dirname, '..');
const staging = join(root, 'dist/staging');
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const run = (command, args, options = {}) => execFileSync(command, args, { stdio: 'inherit', cwd: root, ...options });

run('npx', ['electron-vite', 'build']);

// Only what runs in the app goes in: the built files, and ripgrep for the Mac.
rmSync(join(root, 'dist'), { recursive: true, force: true });
mkdirSync(staging, { recursive: true });
cpSync(join(root, 'out'), join(staging, 'out'), { recursive: true, filter: (path) => !path.endsWith('licenses.json') });
writeLicenses(join(root, 'dist/licenses'));
const { name, productName, version, description, type, main, dependencies } = manifest;
writeFileSync(join(staging, 'package.json'), JSON.stringify({ name, productName, version, description, type, main, dependencies }, null, 2));
run('npm', ['install', '--omit=dev', '--os=darwin', '--cpu=arm64', '--no-audit', '--no-fund', '--no-package-lock'], { cwd: staging });

const [folder] = await packager({
  dir: staging,
  out: join(root, 'dist'),
  platform: 'darwin',
  arch: 'arm64',
  electronVersion: JSON.parse(readFileSync(join(root, 'node_modules/electron/package.json'), 'utf8')).version,
  appBundleId: 'com.ki-ide.aide',
  appCategoryType: 'public.app-category.developer-tools',
  icon: join(root, 'build/icon.icns'),
  prune: false,
  asar: { unpack: '**/bin/rg' },
  // They end up in AIDE.app/Contents/Resources/licenses.
  extraResource: [join(root, 'dist/licenses')],
  extendInfo: {
    // Lets you drop a folder on the dock icon.
    CFBundleDocumentTypes: [{ CFBundleTypeName: 'Folder', CFBundleTypeRole: 'Viewer', LSHandlerRank: 'Alternate', LSItemContentTypes: ['public.folder'] }],
  },
});
const app = join(folder, 'AIDE.app');

if (process.platform === 'darwin') run('codesign', ['--force', '--deep', '--sign', '-', app]);
else run(process.env.RCODESIGN ?? 'rcodesign', ['sign', app]);

const zip = join(root, 'dist/AIDE-mac-arm64.zip');
if (process.platform === 'darwin') run('ditto', ['-c', '-k', '--keepParent', app, zip]);
else run('zip', ['-qry', zip, 'AIDE.app'], { cwd: folder });
if (!existsSync(zip)) throw new Error('No zip was made');
console.log(`Made ${zip}`);
