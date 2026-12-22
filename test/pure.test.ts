import { describe, expect, it } from 'vitest';
import { decodeText } from '../src/main/decode';
import { describeProject, resolveInside } from '../src/main/paths';
import { parseMatch } from '../src/main/ripgrep';
import { fileKind, folderKind } from '../src/renderer/src/fileKinds';
import { rankFiles } from '../src/renderer/src/fuzzy';
import { knownLanguages, languageOf } from '../src/renderer/src/languages';
import { toRanges } from '../src/renderer/src/Marked';
import { strokesFor, type Stretch } from '../src/renderer/src/rhythm';
import { ancestorsOf, changedSpan, formatSize, newLetters, tabHints } from '../src/renderer/src/text';
import { flattenTree } from '../src/renderer/src/tree';

describe('paths', () => {
  it('stays inside the project', () => {
    expect(resolveInside('/a/b', 'c/d.ts')).toBe('/a/b/c/d.ts');
    expect(resolveInside('/a/b', '')).toBe('/a/b');
    expect(() => resolveInside('/a/b', '../bc/x')).toThrow();
    expect(() => resolveInside('/a/b', '/etc/passwd')).toThrow();
    expect(resolveInside('/', 'etc')).toBe('/etc');
  });
  it('shortens the home folder', () => {
    expect(describeProject('/Users/k/Projects/app', '/Users/k')).toMatchObject({ name: 'app', location: '~/Projects' });
    expect(describeProject('/Users/kim/app', '/Users/k').location).toBe('/Users/kim');
  });
});

describe('decodeText', () => {
  it('reads common encodings and refuses binary', () => {
    expect(decodeText(Buffer.from('héllo'), false)).toBe('héllo');
    expect(decodeText(Buffer.from('caf\xe9', 'latin1'), false)).toBe('café');
    expect(decodeText(Buffer.from('\ufeffhi', 'utf16le'), false)).toBe('hi');
    expect(decodeText(Buffer.from([1, 0, 2]), false)).toBeNull();
    expect(decodeText(Buffer.alloc(0), false)).toBe('');
  });
  it('cuts large files at a line, never inside a character', () => {
    expect(decodeText(Buffer.from('one\ntw'), true)).toBe('one\n');
    expect(decodeText(Buffer.from('漢字').subarray(0, 4), true)).toBe('漢');
  });
});

describe('search results', () => {
  const match = (text: string, start: number, end: number) =>
    parseMatch({ path: { text: './a.ts' }, lines: { text }, line_number: 3, submatches: [{ start, end }] })!;
  it('counts characters, not bytes', () => {
    const { path, match: found } = match('  é = "🎉x";\n', 12, 13);
    expect(path).toBe('a.ts');
    expect(found).toMatchObject({ line: 3, column: 10, endColumn: 11, preview: 'é = "🎉x";', ranges: [[7, 8]] });
  });
  it('shows the match on very long lines', () => {
    const { match: found } = match(`${'a'.repeat(5000)}needle${'b'.repeat(5000)}`, 5000, 5006);
    expect(found.column).toBe(5001);
    const [start, end] = found.ranges[0]!;
    expect(found.preview.slice(start, end)).toBe('needle');
    expect(found.preview.length).toBeLessThan(260);
  });
});

describe('changedSpan', () => {
  const apply = (before: string, after: string) => {
    const span = changedSpan(before, after)!;
    return before.slice(0, span.start) + after.slice(span.start, span.newEnd) + before.slice(span.oldEnd);
  };
  it('finds the lines that differ', () => {
    const before = 'a\nb\nc\n';
    const after = 'a\nb\nnew\nc\n';
    const span = changedSpan(before, after)!;
    expect(after.slice(span.start, span.newEnd)).toBe('new\n');
    expect(changedSpan(before, before)).toBeNull();
    const top = changedSpan('b\n', 'a\nb\n')!;
    expect('a\nb\n'.slice(top.start, top.newEnd)).toBe('a\n');
  });
  it('always rebuilds the new text, on whole lines', () => {
    const alphabet = ['a', 'b', '\n', '\r\n', '🎉'];
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const text = () => Array.from({ length: random(12) }, () => alphabet[random(alphabet.length)]).join('');
    for (let i = 0; i < 20000; i++) {
      const [before, after] = [text(), text()];
      if (before === after) continue;
      const span = changedSpan(before, after)!;
      expect(apply(before, after)).toBe(after);
      expect(span.oldEnd).toBeGreaterThanOrEqual(span.start);
      expect(span.newEnd).toBeGreaterThanOrEqual(span.start);
      expect(span.start === 0 || before[span.start - 1] === '\n').toBe(true);
      if (span.newEnd < after.length) expect(span.newEnd === 0 || after[span.newEnd - 1] === '\n').toBe(true);
      if (span.oldEnd < before.length) expect(span.oldEnd === 0 || before[span.oldEnd - 1] === '\n').toBe(true);
    }
  });
});

describe('go to file', () => {
  const files = ['src/store.ts', 'src/app/restore.ts', 'docs/store/readme.md', 'src/components/UserCard.tsx', 'src/uncorded.ts'];
  const find = (query: string) => rankFiles(query, files, files.map((file) => file.toLowerCase()), 10).map((hit) => hit.path);
  it('prefers file names, then folders, then scattered letters', () => {
    expect(find('store').slice(0, 3)).toEqual(['src/store.ts', 'src/app/restore.ts', 'docs/store/readme.md']);
    expect(find('uc')[0]).toBe('src/components/UserCard.tsx');
    expect(find('docs read')).toEqual(['docs/store/readme.md']);
    expect(find('zzz')).toEqual([]);
  });
  it('marks the letters that matched', () => {
    const [hit] = rankFiles('uca', [files[3]!], [files[3]!.toLowerCase()], 1);
    expect(hit!.marks.map((mark) => files[3]![mark])).toEqual(['U', 'C', 'a']);
    expect(toRanges([3, 1, 2, 9])).toEqual([[1, 4], [9, 10]]);
  });
});

describe('text helpers', () => {
  it('tells tabs with the same name apart', () => {
    const hints = tabHints(['a/x/index.ts', 'b/x/index.ts', 'index.ts', 'main.ts']);
    expect(hints.get('a/x/index.ts')).toBe('a/x');
    expect(hints.get('b/x/index.ts')).toBe('b/x');
    expect(hints.get('index.ts')).toBe('/');
    expect(hints.has('main.ts')).toBe(false);
  });
  it('lists ancestors and formats sizes', () => {
    expect(ancestorsOf('a/b/c.ts')).toEqual(['a', 'a/b']);
    expect(ancestorsOf('c.ts')).toEqual([]);
    expect([900, 1536, 20971520].map(formatSize)).toEqual(['900 B', '1.5 KB', '20 MB']);
  });
});

describe('flattenTree', () => {
  it('shows open folders and notes empty or unreadable ones', () => {
    const folders = new Map([
      ['', [{ name: 'a', dir: true }, { name: 'b', dir: true }, { name: 'z.ts', dir: false }]],
      ['a', []],
    ] as const);
    const rows = flattenTree(folders as never, new Set(['a']));
    expect(rows.map((row) => [row.name, row.depth])).toEqual([['a', 0], ['Empty', 1], ['b', 0], ['z.ts', 0]]);
  });
});

describe('file kinds', () => {
  it('gives folders and common files a hue each', () => {
    const files = ['a.ts', 'a.tsx', 'a.js', 'a.json', 'a.css', 'a.html', 'a.py', 'a.md'].map(fileKind);
    expect(files.map((kind) => 'glyph' in kind && kind.glyph)).toEqual(['TS', 'TSX', 'JS', '{}', '#', '<>', 'PY', 'MD']);
    expect(new Set([folderKind(true), ...files].map((kind) => kind.hue)).size).toBe(9);
    expect(folderKind(false)).toEqual({ ...folderKind(true), icon: 'folder' });
  });
  it('draws images, lock files and unknown files', () => {
    const icon = (path: string) => (fileKind(path) as { icon?: string }).icon;
    expect(['a/logo.SVG', 'yarn.lock', 'package-lock.json', 'go.sum', 'LICENSE', '.gitignore', 'constructor'].map(icon)).toEqual([
      'image', 'lock', 'lock', 'lock', 'file', 'file', 'file',
    ]);
    expect(icon('door-lock.ts')).toBeUndefined();
  });
  it('always gives the same ending the same hue', () => {
    expect(fileKind('a/one.parquet')).toEqual(fileKind('b/TWO.PARQUET'));
    expect(fileKind('a.parquet').hue).not.toBe(fileKind('a.onnx').hue);
    // Known to the editor, without a hue of its own.
    expect(fileKind('Main.hs')).toMatchObject({ glyph: 'HS', hue: expect.any(Number) });
  });
});

describe('languages', () => {
  it('recognizes files by name and ending', () => {
    expect(languageOf('a/Dockerfile')).toBe('docker');
    expect(languageOf('a/.env.local')).toBe('dotenv');
    expect(languageOf('tsconfig.build.json')).toBe('jsonc');
    expect(languageOf('views/x.blade.php')).toBe('blade');
    expect(languageOf('a.b/noending')).toBe('plaintext');
    expect(languageOf('constructor')).toBe('plaintext');
  });
  it('only names grammars that exist', async () => {
    const { bundledLanguages } = await import('shiki/langs');
    expect([...knownLanguages()].filter((id) => !(id in bundledLanguages))).toEqual([]);
  });
});

describe('typing', () => {
  const lines = (...texts: string[]): Stretch[] => texts.map((text, i) => ({ line: i + 1, from: 1, to: text.length + 1, text, arrives: i === 0 }));
  it('lands every letter once, in order', () => {
    const strokes = strokesFor(lines('ab', '  c'));
    expect(strokes.map(({ stretch, column }) => [stretch, column])).toEqual([[0, 1], [0, 1], [0, 2], [0, 3], [1, 3], [1, 4]]);
    const times = strokes.map(({ at }) => at);
    expect(times).toEqual(times.toSorted((a, b) => a - b));
  });
  it('types small changes at a human pace and never takes long for big ones', () => {
    const seconds = (count: number) => strokesFor(lines(...Array.from({ length: count }, () => 'const total = price * quantity;'))).at(-1)!.at / 1000;
    expect(seconds(1)).toBeGreaterThan(0.8);
    expect(seconds(1)).toBeLessThan(2);
    expect(seconds(4)).toBeGreaterThan(seconds(1) * 2);
    expect(seconds(1000)).toBeLessThanOrEqual(20);
  });
  it('has nothing to type for a change that only removes code', () => {
    expect(strokesFor([{ line: 3, from: 9, to: 9, text: '', arrives: true }]).every(({ column }) => column === 9)).toBe(true);
    expect(strokesFor([])).toEqual([]);
  });
  it('finds the new letters in a line', () => {
    const typed = (before: string, after: string) => {
      const { start, end } = newLetters(before, after);
      return after.slice(start, end);
    };
    expect(typed('add(a)', 'add(a, b)')).toBe(', b');
    expect(typed('let a', 'let ab')).toBe('b');
    expect(typed('aa', 'aaa')).toBe('a');
    expect(typed('old', 'new')).toBe('new');
    expect(typed('gone', '')).toBe('');
  });
});
