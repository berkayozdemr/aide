/** Splits a shell command into the programs that it runs. Reads enough of the shell's language to tell code from quoted text. */

/**
 * Text, a variable, or a command whose output is used here. In PowerShell, a list can stand inside of a text, a command can take a table as
 * its parameters, and a name behind a variable asks for one value of a table.
 */
export type Piece = string | (({ variable: string; spread?: boolean; entry?: string } | { script: Item[] }) & { inText?: boolean });
export type Word = Piece[];

export interface Command {
  words: Word[];
  /** Files that it sends its output to. */
  writes: Word[];
  /** What it reads, when that stands in the command itself. */
  input?: Word;
  /** The command before the | in front of this one. */
  from?: Command;
  /** For a loop of PowerShell, whose words are the name of its variable and the values: what it does with each of them. */
  body?: Item[];
  /** Whether PowerShell can also leave this one out, such as behind an if. */
  maybe?: boolean;
}

/** Brackets keep what happens between them to themselves, such as another folder. */
export type Item = Command | '(' | ')';

const UNKNOWN: Piece = { variable: '' };
const SPACE = /\s/;
/** Words that only say when the command after them runs. */
const KEYWORD = /^(if|then|elif|else|fi|while|until|do|done|esac|[!{}])$/;

export const parse = (text: string): Item[] => new Parser(text).list();

class Parser {
  private at = 0;
  /** Texts that start on the next line. */
  private awaited: { command: Command; end: string; tabs: boolean; plain: boolean }[] = [];

  constructor(private readonly text: string) {}

  /** Everything up to the end, or up to the bracket that closes this part. */
  list(inside = false): Item[] {
    const items: Item[] = [];
    let command: Command = { words: [], writes: [] };
    let depth = 0;
    // For every open bracket, where the commands began that a single & sends to the background.
    const starts = [0];
    // For every open brace, whether it holds what a function does.
    const functions: boolean[] = [];
    const end = () => {
      if (command.words.length > 0 || command.writes.length > 0) items.push(command);
      command = { words: [], writes: [] };
    };
    while (this.at < this.text.length) {
      const sign = this.text[this.at]!;
      const redirect = /^(?:\d*(<<<|<<-?|<>|<&|>>|>\||>&|<(?!\()|>(?!\())|(&>>?))/.exec(this.text.slice(this.at, this.at + 12));
      if (sign === '\n') {
        this.at++;
        this.readAwaited();
        end();
        starts[0] = items.length;
      } else if (SPACE.test(sign)) this.at++;
      else if (sign === '#') this.at = this.lineEnd();
      else if (redirect) {
        this.at += redirect[0].length;
        this.redirect(redirect[1] ?? redirect[2]!, command);
      } else if (sign === '(') {
        // Two brackets are a sum, such as ((i++)) or for ((i=9;i>0;i--)).
        if (this.text[this.at + 1] === '(' && /^(for)?$/.test(command.words.join())) this.skipPast('))');
        else {
          end();
          items.push('(');
          starts.unshift(items.length);
          depth++;
          this.at++;
        }
      } else if (sign === ')') {
        this.at++;
        end();
        if (depth === 0 && inside) return items;
        depth = Math.max(0, depth - 1);
        if (starts.length > 1) starts.shift();
        items.push(')');
      } else if (';|&'.includes(sign)) {
        const [joins] = /^(?:&&|\|\||\|&|.)/.exec(this.text.slice(this.at, this.at + 2))!;
        this.at += joins.length;
        const before = command;
        end();
        if (/^\|&?$/.test(joins)) command.from = before;
        // What runs in the background can't take the shell itself to another folder.
        if (joins === '&') {
          items.splice(starts[0]!, 0, '(');
          items.push(')');
        }
        if (joins === '&' || joins === ';') starts[0] = items.length;
      } else {
        const word = this.word();
        const first = command.words.length === 0 && word.length === 1 ? String(word[0]) : '';
        // A comparison, such as [[ $a > $b ]].
        if (first === '[[') this.skipPast(']]');
        else if (word.length > 0 && !KEYWORD.test(first)) command.words.push(word);
        else if (first === '{') {
          // What a function does only counts once something calls it, so a cd in there stays in there.
          functions.push(items.at(-1) === ')' && items.at(-2) === '(');
          if (functions.at(-1)) items.push('(');
        } else if (first === '}' && functions.pop()) items.push(')');
      }
    }
    end();
    return items;
  }

  private redirect(sign: string, command: Command): void {
    while (this.text[this.at] === ' ' || this.text[this.at] === '\t') this.at++;
    if (sign === '<<' || sign === '<<-') {
      const [raw] = /^[^\s;|&()<>]*/.exec(this.text.slice(this.at))!;
      this.at += raw.length;
      const end = raw.replace(/['"\\]/g, '');
      this.awaited.push({ command, end, tabs: sign === '<<-', plain: end !== raw });
      return;
    }
    const word = this.word();
    if (sign === '<<<') command.input = word;
    // Such as 2>&1, which only joins two outputs.
    else if (sign === '>&' ? !/^(\d+|-)$/.test(String(word[0])) : sign.includes('>')) command.writes.push(word);
  }

  private word(): Word {
    const word: Word = [];
    const add = (piece: Piece) => {
      if (typeof piece === 'string' && typeof word.at(-1) === 'string') word[word.length - 1] += piece;
      else word.push(piece);
    };
    while (this.at < this.text.length) {
      const sign = this.text[this.at]!;
      const next = this.text[this.at + 1];
      if ((sign === '<' || sign === '>') && next === '(' && word.length === 0) {
        this.at += 2;
        return ['/dev/fd/', { script: this.list(true) }];
      }
      if (sign === '(' && /^\w+\+?=$/.test(String(word[0]))) {
        // A list of values, such as A=(1 2).
        this.at++;
        this.list(true);
        return [...word, UNKNOWN];
      }
      if (SPACE.test(sign) || ';|&<>()'.includes(sign)) break;
      if (sign === '\\') {
        if (next !== '\n') add(next ?? '');
        this.at += 2;
      } else if (sign === "'") {
        add(this.until("'"));
      } else if (sign === '$' && next === "'") {
        this.at++;
        const [raw] = /^'(?:\\[^]|[^'\\])*'?/.exec(this.text.slice(this.at))!;
        this.at += raw.length;
        add(raw.replace(/^'|'$/g, '').replace(/\\([^])/g, (_all, one: string) => ({ n: '\n', t: '\t' })[one] ?? one));
      } else if (sign === '"' || (sign === '$' && next === '"')) {
        this.at += sign === '$' ? 2 : 1;
        add('');
        for (const piece of this.quoted('"')) add(piece);
      } else if (sign === '$' || sign === '`') add(this.dollar());
      else {
        add(sign);
        this.at++;
      }
    }
    return word;
  }

  /** Text in which only variables and commands mean something. */
  private quoted(end?: string): Word {
    const pieces: Word = [];
    let text = '';
    while (this.at < this.text.length) {
      const sign = this.text[this.at]!;
      if (sign === end) {
        this.at++;
        break;
      }
      if (sign === '\\' && '$`"\\\n'.includes(this.text[this.at + 1] ?? ' ')) {
        if (this.text[this.at + 1] !== '\n') text += this.text[this.at + 1];
        this.at += 2;
      } else if (sign === '$' || sign === '`') {
        const piece = this.dollar();
        if (typeof piece === 'string') text += piece;
        else {
          pieces.push(text, piece);
          text = '';
        }
      } else {
        text += sign;
        this.at++;
      }
    }
    return [...pieces, text].filter((piece) => piece !== '');
  }

  private dollar(): Piece {
    if (this.text[this.at] === '`') {
      const [raw] = /^`(?:\\[^]|[^`\\])*`?/.exec(this.text.slice(this.at))!;
      this.at += raw.length;
      return { script: parse(raw.replace(/^`|`$/g, '').replace(/\\([`$\\])/g, '$1')) };
    }
    const rest = this.text.slice(this.at, this.at + 200);
    if (rest.startsWith('$((')) {
      this.skipPast('))');
      return UNKNOWN;
    }
    if (rest.startsWith('$(')) {
      this.at += 2;
      return { script: this.list(true) };
    }
    const braces = /^\$\{(\w+)((?:%|:\?|:?-)(?:[^}$`]|\$(?!\())*)?\}/.exec(rest);
    const name = braces ?? /^\$(\w+|[?!#@*$-])/.exec(rest);
    if (name) {
      this.at += name[0].length;
      return { variable: name[1]! };
    }
    if (rest.startsWith('${')) {
      this.at += 2;
      // A command in there runs too, as in ${A:-$(pwd)}.
      return { script: [{ words: [[':'], this.quoted('}')], writes: [] }] };
    }
    this.at++;
    return '$';
  }

  /** The text between two of these signs. */
  private until(sign: string): string {
    const end = this.text.indexOf(sign, this.at + 1);
    const text = this.text.slice(this.at + 1, end === -1 ? undefined : end);
    this.at = end === -1 ? this.text.length : end + 1;
    return text;
  }

  private skipPast(end: string): void {
    const found = this.text.indexOf(end, this.at);
    this.at = found === -1 ? this.text.length : found + end.length;
  }

  private lineEnd(): number {
    const end = this.text.indexOf('\n', this.at);
    return end === -1 ? this.text.length : end;
  }

  private readAwaited(): void {
    for (const { command, end, tabs, plain } of this.awaited.splice(0)) {
      const lines: string[] = [];
      while (this.at < this.text.length) {
        const line = this.text.slice(this.at, this.lineEnd());
        const bare = tabs ? line.replace(/^\t+/, '') : line;
        // The bracket of a $( … ) around it can follow right after.
        if (bare.startsWith(`${end})`)) {
          this.at += line.length - bare.length + end.length;
          break;
        }
        this.at = Math.min(this.text.length, this.lineEnd() + 1);
        if (bare === end) break;
        lines.push(bare);
      }
      const body = lines.join('\n');
      command.input = plain ? [body] : new Parser(body).quoted();
    }
  }
}
