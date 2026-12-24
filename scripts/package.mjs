// Builds the app for others: `mac` makes dist/AIDE-mac-arm64.zip, `win` makes dist/AIDE-win-x64.zip. Both work on a Mac and on Linux. Windows
// can only make its own, because a Mac app is full of links.
// The Mac app is signed for local use only ("ad-hoc"), and the Windows one not at all, so both systems hold it back at the first start. README.md
// says how to get past that. Without it, sharing them widely needs an Apple Developer ID and a certificate for Windows.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { packager } from '@electron/packager';
import { writeLicenses } from './licenses.mjs';

const root = resolve(import.meta.dirname, '..');
const read = (path) => readFileSync(join(root, path), 'utf8');

const TARGETS = {
  mac: {
    platform: 'darwin',
    arch: 'arm64',
    options: {
      appBundleId: 'com.ki-ide.aide',
      appCategoryType: 'public.app-category.developer-tools',
      icon: 'build/icon.icns',
      extendInfo: {
        // Lets you drop a folder on the dock icon.
        CFBundleDocumentTypes: [{ CFBundleTypeName: 'Folder', CFBundleTypeRole: 'Viewer', LSHandlerRank: 'Alternate', LSItemContentTypes: ['public.folder'] }],
      },
    },
  },
  win: {
    platform: 'win32',
    arch: 'x64',
    options: {
      icon: 'build/icon.ico',
      appCopyright: /Copyright .*/.exec(read('LICENSE'))[0],
      win32metadata: { CompanyName: 'AIDE', FileDescription: 'AIDE' },
    },
  },
};

const target = process.argv[2];
if (!Object.hasOwn(TARGETS, target ?? '')) throw new Error('Say what to build for: mac or win');
const { platform, arch, options } = TARGETS[target];

const dist = join(root, 'dist');
const staging = join(dist, 'staging');
const zip = join(dist, `AIDE-${target}-${arch}.zip`);
const manifest = JSON.parse(read('package.json'));
const windows = process.platform === 'win32';
// npm is a script on Windows, which only a shell can start.
const run = (command, args, options = {}) => execFileSync(command, args, { stdio: 'inherit', cwd: root, shell: windows && /^np[mx]$/.test(command), ...options });

/** Windows doesn't move a folder while its virus scanner still reads the new files in it. */
async function move(from, to) {
  for (let tries = 20; ; tries--) {
    try {
      return renameSync(from, to);
    } catch (error) {
      if (!tries || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
      await wait(500);
    }
  }
}

run('npx', ['electron-vite', 'build']);

// Only what runs in the app goes in: the built files, and ripgrep for that system.
for (const old of [staging, zip, join(dist, `AIDE-${platform}-${arch}`), ...(target === 'win' ? [join(dist, 'windows')] : [])]) rmSync(old, { recursive: true, force: true });
mkdirSync(staging, { recursive: true });
cpSync(join(root, 'out'), join(staging, 'out'), { recursive: true, filter: (path) => !path.endsWith('licenses.json') });
const licenses = join(dist, 'licenses');
writeLicenses(licenses);
const { name, productName, version, description, type, main, dependencies } = manifest;
writeFileSync(join(staging, 'package.json'), JSON.stringify({ name, productName, version, description, type, main, dependencies }, null, 2));
run('npm', ['install', '--omit=dev', `--os=${platform}`, `--cpu=${arch}`, '--no-audit', '--no-fund', '--no-package-lock'], { cwd: staging });

const [folder] = await packager({
  dir: staging,
  out: dist,
  platform,
  arch,
  electronVersion: JSON.parse(read('node_modules/electron/package.json')).version,
  prune: false,
  asar: { unpack: '**/bin/rg*' },
  // They end up in AIDE.app/Contents/Resources/licenses, or in resources/licenses on Windows.
  extraResource: [licenses],
  ...options,
  icon: join(root, options.icon),
});

if (target === 'mac') {
  const app = join(folder, 'AIDE.app');
  if (process.platform === 'darwin') run('codesign', ['--force', '--deep', '--sign', '-', app]);
  else run(process.env.RCODESIGN ?? 'rcodesign', ['sign', app]);

  if (process.platform === 'darwin') run('ditto', ['-c', '-k', '--keepParent', app, zip]);
  else run('zip', ['-qry', zip, 'AIDE.app'], { cwd: folder });
} else {
  // Someone who unpacks it gets one folder with the name of the app.
  const parent = join(dist, 'windows');
  mkdirSync(parent);
  await move(folder, join(parent, 'AIDE'));
  if (windows) run(join(process.env.SystemRoot, 'System32/tar.exe'), ['-a', '-c', '-f', zip, 'AIDE'], { cwd: parent });
  else run('zip', ['-qrX', zip, 'AIDE'], { cwd: parent });
}
if (!existsSync(zip)) throw new Error('No zip was made');
console.log(`Made ${zip}`);
