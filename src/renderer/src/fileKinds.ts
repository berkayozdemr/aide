import type { IconName } from './icons';
import { languageOf } from './languages';
import { nameOf } from './text';

/**
 * What the left panel shows in front of a name: a short glyph or a drawn icon, in the hue of its kind.
 * Hues are oklch degrees. styles.css gives them all the same lightness and strength.
 */
export type FileKind = { hue: number } & ({ glyph: string } | { icon: IconName });

/** Folders keep this hue to themselves. */
const FOLDER = 185;

const image: FileKind = { icon: 'image', hue: 330 };
const lock: FileKind = { icon: 'lock', hue: 10 };

/** A hue per language, and a glyph where the file's ending doesn't make a good one. */
const byLanguage: Record<string, [hue: number, glyph?: string]> = {
  typescript: [260, 'TS'], tsx: [222, 'TSX'], jsx: [222, 'JSX'], javascript: [88, 'JS'],
  json: [50, '{}'], jsonc: [50, '{}'], json5: [50, '{}'], jsonl: [50, '{}'],
  css: [305, '#'], scss: [305, '#'], sass: [305, '#'], less: [305, '#'], postcss: [305, '#'], stylus: [305, '#'],
  html: [28, '<>'], vue: [155], svelte: [40], python: [145, 'PY'], markdown: [350, 'MD'], mdx: [350],
  yaml: [325, 'YML'], toml: [335, 'TML'], ini: [315], dotenv: [130, 'ENV'], xml: [20], shellscript: [125, 'SH'], docker: [240, 'DK'], make: [15, 'MK'],
  java: [20], kotlin: [290], swift: [45, 'SW'], go: [210, 'GO'], rust: [40], ruby: [10], php: [280], c: [250], cpp: [270], csharp: [135], sql: [340],
};

/** For endings without a hue of their own. None is close to yellow or to the folders. */
const spare = [10, 25, 40, 125, 140, 155, 235, 250, 270, 285, 300, 320, 340];

const images = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'ico', 'icns', 'svg', 'tif', 'tiff', 'heic']);
const locks = /\.lock(b|\.hcl)?$|-lock\.(json|ya?ml)$|^(go\.sum|package\.resolved|npm-shrinkwrap\.json)$/;

export const folderKind = (open: boolean): FileKind => ({ icon: open ? 'folder-open' : 'folder', hue: FOLDER });

export function fileKind(path: string): FileKind {
  const name = nameOf(path).toLowerCase();
  const ending = name.slice(name.lastIndexOf('.') + 1);
  if (images.has(ending)) return image;
  if (locks.test(name)) return lock;
  const language = languageOf(name);
  // Own keys only, as in languageOf.
  const [hue, glyph] = Object.hasOwn(byLanguage, language) ? byLanguage[language]! : [steadyHue(ending)];
  return language === 'plaintext' ? { icon: 'file', hue } : { glyph: glyph ?? ending.slice(0, 3).toUpperCase(), hue };
}

/** The same letters always give the same hue. */
function steadyHue(letters: string): number {
  let sum = 0;
  for (const letter of letters) sum = (sum * 31 + letter.codePointAt(0)!) % 9973;
  return spare[sum % spare.length]!;
}
