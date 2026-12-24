import { spawn, type ChildProcess } from 'node:child_process';
import { rgPath } from '@vscode/ripgrep';
import type { SearchBatch, SearchError, SearchMatch, SearchOptions } from '@shared/api';
import { toPosix } from './paths';

/** Inside a packaged app the binary sits next to the archive, because it can't run from inside it. */
const binary = rgPath.replace('app.asar', 'app.asar.unpacked');

/** Skip what git ignores, but keep dotfiles such as .github and .env.example. */
const SCOPE = ['--no-config', '--hidden', '--no-require-git', '--glob', '!.git', '--path-separator', '/'];

export const MAX_MATCHES = 5000;
const PREVIEW_LENGTH = 240;

export function listFiles(root: string): Promise<string> {
  return new Promise((done, fail) => {
    const child = spawn(binary, ['--files', '--null', '--no-messages', ...SCOPE], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
    });
    const chunks: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.on('error', fail);
    child.on('close', () => done(Buffer.concat(chunks).toString('utf8').replace(/\0$/, '')));
  });
}

interface RgText {
  text?: string;
  bytes?: string;
}
interface RgMatch {
  type: 'match';
  data: {
    path: RgText;
    lines: RgText;
    line_number: number;
    submatches: { start: number; end: number }[];
  };
}

const bytesOf = (value: RgText) =>
  value.text !== undefined ? Buffer.from(value.text) : Buffer.from(value.bytes ?? '', 'base64');

export function parseMatch(data: RgMatch['data']): { path: string; match: SearchMatch } | null {
  const first = data.submatches[0];
  if (!first) return null;
  const bytes = bytesOf(data.lines);
  // ripgrep counts bytes; the editor counts UTF-16 units.
  const column = (offset: number) => bytes.subarray(0, offset).toString('utf8').length;
  const line = bytes.toString('utf8').replace(/\r?\n$/, '');
  const start = column(first.start);

  const indent = line.length - line.trimStart().length;
  // On very long lines, begin the preview shortly before the first match.
  const from = start - indent > 80 ? start - 40 : Math.min(indent, start);
  const lead = from > indent ? '…' : '';
  const preview = lead + line.slice(from, from + PREVIEW_LENGTH);
  const ranges = data.submatches.slice(0, 20).flatMap((sub): [number, number][] => {
    const a = column(sub.start) - from + lead.length;
    const b = Math.min(column(sub.end) - from + lead.length, preview.length);
    return a < b ? [[a, b]] : [];
  });
  return {
    // It keeps Windows' own signs here, whatever it was asked for.
    path: toPosix(bytesOf(data.path).toString('utf8')).replace(/^\.\//, ''),
    match: {
      line: data.line_number,
      column: start + 1,
      endColumn: Math.min(column(first.end), line.length) + 1,
      preview,
      ranges,
    },
  };
}

/** Runs one search at a time and sends the matches on in batches. */
export class Searcher {
  private child: ChildProcess | undefined;

  constructor(
    private readonly root: string,
    private readonly send: (batch: SearchBatch) => void,
  ) {}

  cancel(): void {
    this.child?.kill();
    this.child = undefined;
  }

  start(id: number, options: SearchOptions): void {
    this.cancel();
    const args = ['--json', '--no-messages', ...SCOPE, options.matchCase ? '--case-sensitive' : '--ignore-case'];
    if (!options.regex) args.push('--fixed-strings');
    // Then "$" also finds the end of a line in files with Windows' line ends. ripgrep doesn't take that together with "\r".
    else if (!/\\(r|x0d|x\{0*d\}|u000d|u\{0*d\})/i.test(options.query)) args.push('--crlf');
    args.push('--', options.query, './');
    const child = spawn(binary, args, { cwd: this.root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    this.child = child;

    let total = 0;
    let limited = false;
    let rest = '';
    let problem = '';
    let files = new Map<string, SearchMatch[]>();
    const current = () => this.child === child;
    const flush = () => {
      if (files.size === 0 || !current()) return;
      this.send({ id, files: [...files].map(([path, matches]) => ({ path, matches })) });
      files = new Map();
    };
    const timer = setInterval(flush, 80);

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      if (!current() || limited) return;
      const lines = (rest + chunk).split('\n');
      rest = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.startsWith('{"type":"match"')) continue;
        const parsed = parseMatch((JSON.parse(line) as RgMatch).data);
        if (!parsed) continue;
        const matches = files.get(parsed.path);
        if (matches) matches.push(parsed.match);
        else files.set(parsed.path, [parsed.match]);
        if (++total >= MAX_MATCHES) {
          limited = true;
          child.kill();
          break;
        }
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => (problem += chunk));
    const finish = (error?: SearchError) => {
      clearInterval(timer);
      if (!current()) return;
      flush();
      this.child = undefined;
      this.send({ id, files: [], done: { limited, ...(error ? { error } : {}) } });
    };
    child.on('error', (error) => {
      console.error('Could not start the search', error);
      finish('failed');
    });
    // ripgrep exits with 2 for a pattern it can't read, and also when only some files failed.
    child.on('close', (code) =>
      finish(code === 2 && total === 0 && options.regex && problem ? 'badRegex' : undefined),
    );
  }
}
