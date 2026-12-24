import { writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeText } from '../src/main/decode';
import { describeProject, resolveInside } from '../src/main/paths';
import { parseMatch, Searcher } from '../src/main/ripgrep';
import { BUSY_WORDS } from '../src/renderer/src/busyWords';
import { fileKind, folderKind } from '../src/renderer/src/fileKinds';
import { rankFiles } from '../src/renderer/src/fuzzy';
import { knownLanguages, languageOf } from '../src/renderer/src/languages';
import { toRanges } from '../src/renderer/src/Marked';
import { lineMs, readingMs } from '../src/renderer/src/reading';
import { blocksOf, fenced } from '../src/renderer/src/markdown';
import { linesOf, portions, sayingMs, wordsOf } from '../src/renderer/src/speech';
import { strokesFor, type Place, type Stretch } from '../src/renderer/src/rhythm';
import { canFit, fits, placeFor, sideFor, startFor, type Spot } from '../src/renderer/src/placing';
import { ALL_LANGUAGES } from '../src/shared/words';
import { ancestorsOf, changedSpan, formatSize, movedLine, newLetters, tabHints } from '../src/renderer/src/text';
import { flattenTree, withComing, type Folder } from '../src/renderer/src/tree';
import { makeBox, removeBox } from './box';

describe('paths', () => {
  it('stays inside the project', () => {
    const root = resolve('/a/b');
    expect(resolveInside(root, 'c/d.ts')).toBe(join(root, 'c', 'd.ts'));
    expect(resolveInside(root, '')).toBe(root);
    expect(() => resolveInside(root, '../bc/x')).toThrow();
    expect(() => resolveInside(root, '/etc/passwd')).toThrow();
    expect(resolveInside(resolve('/'), 'etc')).toBe(resolve('/etc'));
  });
  it('shortens the home folder', () => {
    const home = resolve('/Users/k');
    expect(describeProject(join(home, 'Projects', 'app'), home)).toMatchObject({ name: 'app', location: `~${sep}Projects` });
    expect(describeProject(join(home, 'app'), home).location).toBe('~');
    expect(describeProject(resolve('/Users/kim/app'), home).location).toBe(resolve('/Users/kim'));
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
  it('find the end of a line, also of one that Windows wrote', async () => {
    const box = makeBox();
    writeFileSync(join(box, 'a.txt'), 'one;\r\ntwo;\n');
    const found = (query: string) =>
      new Promise((done) => {
        let count = 0;
        const send: ConstructorParameters<typeof Searcher>[1] = ({ files, done: end }) => {
          count += files.flatMap(({ matches }) => matches).length;
          if (end) done(end.error ?? count);
        };
        new Searcher(box, send).start(1, { query, regex: true, matchCase: true });
      });
    expect(await found(';$')).toBe(2);
    expect(await found('\\r$')).toBe(1);
    expect(await found('two;\\r?$')).toBe(1);
    removeBox(box);
  });
});

describe('changedSpan', () => {
  it('follows a line through a later change', () => {
    const before = 'a\nb\nc\nd\n';
    expect(movedLine(3, before, `new\nlines\n${before}`)).toBe(5);
    expect(movedLine(3, before, 'b\nc\nd\n')).toBe(2);
    expect(movedLine(3, before, 'a\nb\nc\nmore\nd\n')).toBe(3);
    expect(movedLine(3, before, before)).toBe(3);
    // Without a line break at the end, the last line is still the same line.
    expect(movedLine(1, 'a', 'a\nb\nc')).toBe(1);
    expect(movedLine(3, 'a\nb\nc', 'x\na\nb\nc\nd')).toBe(4);
  });
  it('follows a line through a change in more than one place', () => {
    const lines = Array.from({ length: 200 }, (_, index) => (index % 5 === 4 ? '}' : `line ${index}`));
    const more = Array.from({ length: 45 }, (_, index) => (index % 5 === 4 ? '}' : `more ${index}`));
    expect(movedLine(170, lines.join('\n'), [...more, ...lines, 'end'].join('\n'))).toBe(215);
    // It went away along with the lines around it.
    expect(movedLine(80, lines.join('\n'), lines.toSpliced(10, 80).join('\n'))).toBe(11);
    // It says something else now.
    expect(movedLine(48, lines.join('\n'), lines.map((line, index) => (index % 10 === 7 ? 'new' : line)).join('\n'))).toBe(48);
    // Thousands of equal lines don't take forever.
    const empty = '\n'.repeat(200_000);
    expect(movedLine(100_000, `a${empty}b`, `c${empty}\nd`)).toBeGreaterThan(0);
  });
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
    expect(rows.map((row) => [row.note ?? row.name, row.depth])).toEqual([['a', 0], ['empty', 1], ['b', 0], ['z.ts', 0]]);
  });
});

describe('withComing', () => {
  const file = (name: string) => ({ name, dir: false });
  const folder = (name: string) => ({ name, dir: true });
  const names = (folders: [string, Folder][], open: string[], path: string) =>
    flattenTree(...withComing(new Map(folders), new Set(open), path)).map((row) => `${'  '.repeat(row.depth)}${row.note ?? row.name}${row.coming ? ' *' : ''}`);
  it('puts a new file where it is going to be, with the folders it needs', () => {
    const root: [string, Folder] = ['', [folder('src'), file('a.ts'), file('c.ts')]];
    expect(names([root], [], 'b.ts')).toEqual(['src', 'a.ts', 'b.ts *', 'c.ts']);
    expect(names([root], [], 'page/new/index.html')).toEqual(['page *', '  new *', '    index.html *', 'src', 'a.ts', 'c.ts']);
    expect(names([root, ['src', [file('z.ts')]]], ['src'], 'src/y.ts')).toEqual(['src', '  y.ts *', '  z.ts', 'a.ts', 'c.ts']);
  });
  it('leaves closed folders and files that are there alone', () => {
    const root: [string, Folder] = ['', [folder('src'), file('a.ts')]];
    expect(names([root], [], 'src/y.ts')).toEqual(['src', 'a.ts']);
    expect(names([root], [], 'a.ts')).toEqual(['src', 'a.ts']);
    expect(names([root, ['src', { error: 'no' }]], ['src'], 'src/y.ts')).toEqual(['src', '  unreadable', 'a.ts']);
  });
});

describe('placing the cloud', () => {
  const stage = { width: 1000, height: 700 };
  const cloud = { width: 372, height: 240 };
  const spot = (change: Partial<Spot> = {}): Spot => ({ height: 100, left: 50, right: 400, around: 450, under: 200, ...change });
  const place = (of: Spot, on = stage) => {
    const side = sideFor(on, cloud, of);
    const top = startFor(on, cloud, of, side);
    return { side, top, ...placeFor(on, cloud, of, side, top) };
  };
  it('goes beside short lines, below long ones, and in the corner when the change is tall', () => {
    expect(place(spot()).side).toBe('beside');
    expect(place(spot({ right: 900, around: 900 })).side).toBe('below');
    expect(place(spot({ right: 900, around: 900, height: 600 })).side).toBe('corner');
    expect(sideFor(stage, cloud, null)).toBe('corner');
  });
  it('never covers a change that fits on the screen with it', () => {
    for (let width = 420; width <= 1600; width += 59) {
      for (let height = 300; height <= 1000; height += 70) {
        for (let tall = 20; tall <= 900; tall += 40) {
          for (const right of [120, 400, 700, 1200]) {
            const on = { width, height };
            const of = spot({ height: tall, right: Math.min(right, width), around: Math.min(right + 200, width) });
            const { side, top, x, y } = place(of, on);
            if (side === 'corner' && !canFit(on, cloud, of, side)) {
              // Too tall for both, so at least its start is there, and not far down.
              expect(top).toBeGreaterThanOrEqual(0);
              expect(top).toBeLessThanOrEqual(height / 4);
              continue;
            }
            expect(x).toBeGreaterThanOrEqual(0);
            expect(x + cloud.width).toBeLessThanOrEqual(width);
            expect(y + cloud.height).toBeLessThanOrEqual(height);
            expect(x >= of.right || y >= top + tall).toBe(true);
            if (canFit(on, cloud, of, side)) expect(fits(on, cloud, of, side, top)).toBe(true);
          }
        }
      }
    }
  });
  it('stays on screen and stops pointing when the change scrolls away', () => {
    expect(place(spot()).tail).not.toBeNull();
    for (const top of [-2000, 2000]) {
      const { y, tail } = placeFor(stage, cloud, spot(), 'beside', top);
      expect(tail).toBeNull();
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y + cloud.height).toBeLessThanOrEqual(stage.height);
    }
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
  it('only uses grammars whose license fits an app under the MIT license', async () => {
    const { grammars } = await import('tm-grammars');
    const fits = ({ license, source }: (typeof grammars)[number]) => (license ? !/GPL|GNU/.test(license) : source?.startsWith('https://github.com/textmate/'));
    const others = grammars.filter((grammar) => !fits(grammar)).map(({ name }) => name);
    expect(others).toEqual(expect.arrayContaining(['nginx', 'glsl']));
    expect([...knownLanguages()].filter((id) => others.includes(id))).toEqual([]);
  });
});

describe('typing', () => {
  const lines = (...texts: string[]): Stretch[] =>
    texts.map((text, i) => ({ line: i + 1, from: 1, to: text.length + 1, text, marks: text.replace(/[^()[\]{}'"]/g, ' '), whole: true, arrives: i === 0 }));
  /** What is on screen after each key, with | for the caret. */
  const screens = (...texts: string[]) => {
    const all = lines(...texts);
    return strokesFor(all).map(({ stretch, column, ahead, below }) => {
      const letters = (places: Place[]) => places.map((place) => texts[place.line - 1]![place.column - 1]).join('');
      const rest = texts.slice(stretch + 1).flatMap((text, i) => {
        const there = below.filter(({ line }) => line === stretch + i + 2).toSorted((a, b) => a.column - b.column);
        return there.length > 0 ? [/^ */.exec(text)![0] + letters(there)] : [];
      });
      return [...texts.slice(0, stretch), `${texts[stretch]!.slice(0, column - 1)}|${letters(ahead)}`, ...rest].join('\n');
    });
  };
  const seconds = (count: number) => strokesFor(lines(...Array.from({ length: count }, () => 'const total = price * quantity;'))).at(-1)!.at / 1000;

  it('lands every letter by itself, in order', () => {
    expect(screens('ab', '  c')).toEqual(['|', '|', 'a|', 'ab|', 'ab\n  |', 'ab\n  c|']);
    const times = strokesFor(lines('const one = 1;', 'const two = 2;')).map(({ at }) => at);
    expect(times).toEqual(times.toSorted((a, b) => a - b));
    // The caret arrives and looks, then come 14 letters, Enter and 14 more.
    expect(times).toHaveLength(31);
  });
  it('opens brackets and quotes as a pair, and fills them in', () => {
    expect(screens("f(['a'])").slice(2)).toEqual(['f|', 'f(|)', 'f([|])', "f(['|'])", "f(['a|'])", "f(['a'|])", "f(['a']|)", "f(['a'])|"]);
    // A string inside another one, as in `${of(`it`)}`.
    expect(screens("'('')'").slice(2)).toEqual(["'|'", "'(|)'", "'('|')'", "'(''|)'", "'('')|'", "'('')'|"]);
    // Without its other half in the new code, a bracket is just a letter.
    expect(screens('a) (b').slice(2)).toEqual(['a|', 'a)|', 'a) |', 'a) (|', 'a) (b|']);
  });
  it('makes room for a block with Enter, and goes on after it', () => {
    const seen = screens('  on(() => {', '    go();', '', '    end();', '  }, [a]);', 'z');
    expect(seen).toContain('  on(() => {|})');
    expect(seen).toContain('  on(() => {\n    |\n  })');
    expect(seen).toContain('  on(() => {\n    go();\n|\n  })');
    expect(seen).toContain('  on(() => {\n    go();\n\n    end();|\n  })');
    expect(seen).toContain('  on(() => {\n    go();\n\n    end();\n  }|)');
    expect(seen).toContain('  on(() => {\n    go();\n\n    end();\n  }, [|])');
    expect(seen).not.toContain('  on(() => {\n    go();\n\n    end();\n  |})');
  });
  it('keeps the closing bracket with the caret when the lines go on inside', () => {
    const seen = screens('f(a,', '  b)');
    expect(seen).toContain('f(a,|)');
    expect(seen).toContain('f(a,\n  |)');
    expect(seen.at(-1)).toBe('f(a,\n  b)|');
  });
  it('starts at the end of the line before, where Enter makes room', () => {
    const [line] = lines('new');
    const after = { line: 0, column: 9 };
    const strokes = strokesFor([{ ...line!, after }]);
    expect(strokes[0]).toMatchObject({ caret: after, column: 0 });
    expect(strokes[1]).toMatchObject({ caret: { line: 1, column: 1 }, column: 1 });
  });
  it('types like a fast coder, with an uneven rhythm', () => {
    const text = 'const total = price * quantity;';
    const times = strokesFor(lines(...Array.from({ length: 4 }, () => text))).map(({ at }) => at);
    const gaps = times.slice(3).map((at, i) => at - times[i + 2]!).toSorted((a, b) => a - b);
    // Every letter gets a frame of its own, and the slow keys take several times as long as the quick ones.
    expect(gaps[0]).toBeGreaterThan(16);
    expect(gaps[Math.floor(gaps.length * 0.9)]! / gaps[Math.floor(gaps.length * 0.1)]!).toBeGreaterThan(3);
    const pace = (4 * text.length) / (times.at(-1)! / 1000);
    expect(pace).toBeGreaterThan(10);
    expect(pace).toBeLessThan(20);
  });
  it('picks up speed in a long change, but starts at the same pace', () => {
    expect(seconds(4)).toBeGreaterThan(seconds(1) * 3);
    expect(seconds(60)).toBeLessThan(45);
    expect(seconds(1000)).toBeLessThan(45);
    const [short, long] = [4, 400].map((count) => strokesFor(lines(...Array.from({ length: count }, () => 'a line'))));
    expect(long!.slice(0, 20)).toEqual(short!.slice(0, 20));
    // Once it is up to speed it stays there, so the end doesn't rush by.
    const lineAt = (share: number) => long!.findLast(({ at }) => at <= long!.at(-1)!.at * share)!.stretch;
    expect((400 - lineAt(0.8)) / (lineAt(0.8) - lineAt(0.6))).toBeCloseTo(1, 0);
  });
  it('has nothing to type for a change that only removes code', () => {
    expect(strokesFor([{ line: 3, from: 9, to: 9, text: '', marks: '', whole: false, arrives: true }]).every(({ column }) => column === 9)).toBe(true);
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

describe('the countdown', () => {
  it('gives more time for more to read, within reason', () => {
    const note = 'What: Adds a total.\nWhy: The checkout shows what everything costs together.';
    const seconds = (more: object) => readingMs({ note, added: 4, ...more }) / 1000;
    expect(seconds({})).toBeGreaterThan(8);
    expect(seconds({})).toBeLessThan(12);
    expect(seconds({ note: note.repeat(4) })).toBeGreaterThan(20);
    expect(seconds({ note: '', added: 0 })).toBe(6);
    expect(seconds({ added: 5000 })).toBe(90);
  });
});

describe('Markdown in notes', () => {
  it('is cut into blocks', () => {
    expect(blocksOf('# Title\nSome\nwords:\n- one\n\n- two\n\n1. first\n```html\n\n<b>\n```\n| a |')).toEqual([
      ['heading', ['# Title']],
      ['text', ['Some', 'words:']],
      ['list', ['- one', '- two']],
      ['list', ['1. first']],
      ['code', ['', '<b>']],
      ['table', ['| a |']],
    ]);
    expect(blocksOf(' \n')).toEqual([]);
  });

  it('undoes line breaks that only fit a page', () => {
    const long = 'This line has more than sixty letters, so whoever wrote it ran';
    expect(blocksOf(`${long}\nout of room.\n- ${long}\nout of room\n- short\n  and on\nThe end`)).toEqual([
      ['text', [`${long} out of room.`]],
      ['list', [`- ${long} out of room`, '- short and on']],
      ['text', ['The end']],
    ]);
  });
  it('keeps code with fences of its own in one piece', () => {
    const code = 'cat > a.md <<EOF\n```bash\nnpm test\n```\nEOF\nrm -rf old';
    expect(blocksOf(`Before\n${fenced(code)}\nAfter`)).toEqual([['text', ['Before']], ['code', code.split('\n')], ['text', ['After']]]);
    expect(fenced('ls')).toBe('```\nls\n```');
  });
});

describe('what Hex says', () => {
  const step = { id: '1', kind: 'edit', status: 'waiting', label: 'index.html', created: true, note: 'What: Creates a page.\nWhy: A website needs one.' } as const;

  it('comes in the order of a lesson', () => {
    const lines = linesOf({ ...step, check: 'Look at the title.', lesson: '# HTML\nIt says what is on a page.\n# Tags\nThey go around it.' });
    expect(lines.map(({ about, title }) => title ?? about)).toEqual(['what', 'why', 'check', 'HTML', 'Tags']);
    expect(lines.map(({ text }) => text)).toEqual(['Creates a page.', 'A website needs one.', 'Look at the title.', 'It says what is on a page.', 'They go around it.']);
  });

  it('is nothing when nobody said anything, and has a command from the start', () => {
    expect(linesOf({ ...step, note: ' ' })).toEqual([]);
    expect(linesOf({ ...step, note: '', lesson: '# HTML\nIt is new.' })[0]!.text).toBe('Creates index.html');
    expect(linesOf({ ...step, kind: 'command', command: 'touch a' })[0]!.text).toBe('Creates a page.\n\n```\ntouch a\n```');
  });

  it('is a sentence or two at a time', () => {
    const sentence = 'This one has about seventy letters, so that two of them fill up a line.';
    expect(portions([sentence, sentence, sentence, sentence].join(' '))).toEqual([`${sentence} ${sentence}`, `${sentence} ${sentence}`]);
    expect(portions([sentence, sentence, 'Short.'].join(' '))).toEqual([`${sentence} ${sentence} Short.`]);
    expect(portions(`${'long '.repeat(60)}end.`)).toHaveLength(1);
    expect(portions('It is in cart.ts. That is it.')).toEqual(['It is in cart.ts. That is it.']);
    expect(portions(' \n')).toEqual([]);
  });

  it('is about one thing at a time', () => {
    const [one, two] = ['A tag is a label in angle brackets, and most come in pairs.', 'A class is a name tag for a part of the page.'];
    expect(portions(`${one}\n\n${two}`)).toEqual([one, two]);
    expect(portions(`HTML uses tags.\n\n${one}\n\nThat is all.`)).toEqual([`HTML uses tags.\n\n${one}\n\nThat is all.`]);
    expect(portions(`## The \`body\` tag\n${one}`)).toEqual([`## The \`body\` tag\n\n${one}`]);
  });

  it('keeps together what belongs together', () => {
    const code = '```\n<p>One. Two.</p>\n\n<p>Three.</p>\n```';
    expect(portions(`A block has two tags:\n\n${code}\n\nOne of them opens it, and the other one closes it.`)).toEqual([
      `A block has two tags:\n\n${code}`,
      'One of them opens it, and the other one closes it.',
    ]);
    expect(portions(`It looks like this:\n${code}\nThat is a block.`)).toEqual([`It looks like this:\n\n${code}\n\nThat is a block.`]);
    expect(portions('There are two:\n- one\n- two')).toEqual(['There are two:\n\n- one\n- two']);
    expect(portions('| Sign | Meaning |\n| --- | --- |\n| == | the same |')).toEqual(['| Sign | Meaning |\n| --- | --- |\n| == | the same |']);
    for (const [from, to] of [['**', '**'], ['input("', '")']]) {
      const inside = `${from}${'word '.repeat(20)}end? ${'word '.repeat(20)}${to}`;
      expect(portions(`${inside} and after.`)).toEqual([`${inside} and after.`]);
    }
    expect(portions('```\nnever closed')).toEqual(['```\nnever closed\n```']);
    expect(portions(Array.from({ length: 6 }, (_, i) => `${i + 1}. ${'item '.repeat(12)}${i}`).join('\n'))[1]).toMatch(/^2\. item/);
  });

  it('only ends a sentence where there is one', () => {
    const parts = '`head` holds notes for the browser, such as the name on the tab. `body` holds all that you see. `h1` is a heading, the largest one there is. `p` is a paragraph, which is a piece of text.';
    expect(portions(parts)).toHaveLength(2);
    const code = `We check if age != 18, e.g. in <!DOCTYPE html> or cart.ts?x=1. ${'Then more words follow. '.repeat(8)}`.trim();
    expect(portions(code).join(' ')).toBe(code);
    expect(portions(code)[0]).toMatch(/^We check if age != 18, e\.g\. in <!DOCTYPE html> or cart\.ts\?x=1\. Then/);
    // Other scripts say more with fewer signs, and have no spaces in between.
    const chinese = '网页是一个文本文件。浏览器会把它变成你看到的画面。HTML是用来写网页的语言。它告诉浏览器页面上有什么。标签就像搬家箱子上的标签。';
    expect(portions(chinese).length).toBeGreaterThan(1);
    expect(portions(chinese).join('')).toBe(chinese);
    expect(lineMs(chinese)).toBeGreaterThan(12_000);
    expect(wordsOf('打开 app，好。')).toEqual(['打', '开', ' ', 'app，', '好。']);
  });

  it('ends when the last word is there', () => {
    expect(sayingMs('1. one\n2. two')).toBeLessThan(sayingMs('one two') + 200);
  });

  it('stays long enough to be read', () => {
    for (const text of ['Short.', 'word '.repeat(30)]) {
      expect(lineMs(text)).toBeGreaterThan(sayingMs(text) + 1_500);
      expect(lineMs(text, true)).toBeGreaterThan(sayingMs(text) + 1_500);
      expect(lineMs(text, true)).toBeLessThan(lineMs(text));
    }
  });
});

describe('the words for a wait', () => {
  it('are all different, and fit after "Claude is" in the small cloud', () => {
    const forms = { en: /^[a-z-]{3,13}ing$/, tr: /^[\p{Ll}’ ]{4,24}$/u, de: /^[\p{L} -]{4,24}$/u };
    for (const language of ALL_LANGUAGES) {
      const all = BUSY_WORDS[language];
      expect(new Set(all).size).toBe(all.length);
      expect(all.length).toBeGreaterThan(40);
      for (const word of all) expect(word).toMatch(forms[language]);
    }
  });
});
