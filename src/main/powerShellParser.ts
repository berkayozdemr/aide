import type { Command, Item, Piece, Word } from './shellParser';

/**
 * Splits PowerShell into the programs that it runs, in the form that shellParser.ts gives for sh. A value on its own becomes write-output,
 * and a call such as [IO.File]::Delete('a') or $x.Save('a') becomes a command with that name.
 */
export const parsePowerShell = (text: string): Item[] => new Parser(text.replace(/\r\n?/g, '\n').replace(/[‘’‚]/g, "'").replace(/[“”„]/g, '"').replace(/[–—]/g, '-')).list();

/**
 * Signs that nobody writes: between the values of a list, in front of each name in a table, and for a +, which adds to a list or to a text.
 * A comma can also be part of a text.
 */
export const LIST = '\x1f';
export const ENTRY = '\x1e';
export const PLUS = '\x1d';
/** What stands behind a file to get its path. */
export const PATH = /^(path|fullname|providerpath)$/;
const UNKNOWN: Piece = { variable: '' };
/** Words that only say when what follows them runs. */
const KEYWORD = /^(?:if|elseif|else|switch|for|while|do|until|try|catch|finally|trap|return|throw|exit|param|begin|process|end)(?=[\s({;}]|$)/i;
/** One more name in a table, as in $table.Path = or $table['Path'] =. */
const SETS_ENTRY = /^\$(?:\w+:)?(\w+)(?:\.(['"]?)([\w-]+)\2|\[\s*(['"])([\w-]+)\4\s*\])\s*(\+)?=(?!=)/;
/** What changes a list or a table itself. */
const CHANGES_PART = /^(add|addrange|set_item|insert|remove|removeat|clear)$/;
const ASSIGNS = /^(?:\[[\w.[\]]+\]\s*)?(?:\$\{([^}]+)\}|\$((?:\w+:)?\w+))\s*(\+|\?\?|[-*/%])?=(?!=)/;

/** Names in capitals are those that the system gives, which shell.ts knows. */
function nameOf(name: string): string {
  const bare = name.toLowerCase().replace(/^(script|global|local|private|using|variable):/, '');
  return /^(home|pwd|env:.+)$/.test(bare) ? bare.replace('env:', '').toUpperCase() : bare;
}

class Parser {
  private at = 0;
  /** How often a value was set in the middle of another one. */
  private sets = 0;
  constructor(private readonly text: string) {}

  /** Every statement up to the end, or up to the bracket that closes this part. */
  list(end = ''): Item[] {
    const items: Item[] = [];
    for (;;) {
      this.skip(/^(?:[\s;]|`\n|#.*|<#[^]*?#>)+/);
      if (this.at >= this.text.length && end) throw new Error('Not closed');
      if (this.at >= this.text.length || (end && this.text[this.at] === end)) {
        this.at++;
        return items;
      }
      const before = this.at;
      this.statement(items);
      if (this.at === before) throw new Error('Not read');
    }
  }

  /** What stands in braces, such as those of an if or a loop. It can also not run at all. */
  private sometimes = (): Item[] => this.list('}').map((one) => (typeof one === 'object' ? { ...one, maybe: true } : one));

  /** The names in @{ … } with their values, written the way a command gets its parameters. */
  private table(): Word {
    const word: Word = [UNKNOWN];
    for (;;) {
      this.skip(/^(?:[\s;]|`\n|#.*|<#[^]*?#>)+/);
      if (this.take(/^\}/)) return word;
      const name = this.take(/^(['"]?)([\w.-]+)\1\s*=\s*/);
      const value: Item[] = [];
      const before = this.at;
      this.statement(value);
      if (this.at === before) throw new Error('Not read');
      word.push(`${ENTRY}-${name?.[2] ?? 'unknown'}:`, { script: value });
    }
  }

  private statement(items: Item[]): void {
    const loop = this.take(/^foreach\s*\(\s*\$(\w+)\s+in\b/i);
    if (loop) {
      const values = this.list(')');
      this.blanks(true);
      if (!this.take(/^\{/)) throw new Error('Not a loop');
      items.push({ words: [[nameOf(loop[1]!)], [{ script: values }]], writes: [], body: this.sometimes() });
      return;
    }
    if (this.take(/^(?:function|filter)\s+[\w:-]+\s*/i)) {
      if (this.take(/^\(/)) this.list(')');
      this.skip(/^\s+/);
      if (!this.take(/^\{/)) throw new Error('Not a function');
      items.push('(', ...this.list('}'), ')');
      return;
    }
    if (this.take(KEYWORD)) {
      this.skip(/^(?:\s+-\w+)*[ \t]*/);
      if (this.take(/^\(/)) items.push(...this.list(')'));
      return;
    }
    if (this.take(/^\{/)) return void items.push(...this.sometimes());

    const entry = this.take(SETS_ENTRY);
    if (entry) {
      const value: Item[] = [];
      this.blanks(true);
      this.statement(value);
      const name = nameOf(entry[1]!);
      const part = (entry[3] ?? entry[5])!.toLowerCase();
      items.push(sets(name, entry[6] ? [{ variable: name, entry: part }, PLUS, { script: value }] : [{ script: value }], part));
      return;
    }
    const set = this.take(ASSIGNS);
    if (set) {
      const [name, value]: [string, Item[]] = [nameOf(set[1] ?? set[2]!), []];
      this.blanks(true);
      this.statement(value);
      if (name === 'null') items.push(...value);
      else items.push(sets(name, [...(set[3] === '+' ? [{ variable: name }, PLUS] : set[3] ? [UNKNOWN] : []), { script: value }]));
      return;
    }
    let from: Command | undefined;
    for (;;) {
      const command: Command = { words: [], writes: [], ...(from ? { from } : {}) };
      // A dot or an & runs what follows, which can also stand in a string.
      const call = this.take(/^[&.](?=[\s"'$({])/);
      this.blanks();
      if (call && this.take(/^\{/)) items.push(...this.list('}'));
      else {
        if (call || !/^(?:[$@"'([!,{+-]|\d[\d.]*(?:[kmgtp]b)?(?![\w:\\/-]))/i.test(this.rest())) this.command(command);
        else {
          const part = /^\$(?:\w+:)?(\w+)[.[]/.exec(this.rest());
          const before = this.sets;
          command.words = [['write-output'], this.value(command)];
          // Such as $table[$name].Path = 'a'.
          if (part && this.sets > before) items.push(sets(nameOf(part[1]!), [UNKNOWN]));
        }
        if (command.words.length + command.writes.length > 0) items.push(command);
      }
      from = command;
      this.blanks();
      // A line can also start with the sign.
      const joins = this.take(/^\s*(?:&&|\|\|?)/);
      if (!joins) return this.skip(/^&/);
      if (!/(^|[^|])\|$/.test(joins[0])) from = undefined;
      this.blanks(true);
    }
  }

  /** A program or a cmdlet with its words. */
  private command(command: Command): void {
    for (;;) {
      this.blanks();
      if (this.redirects(command)) continue;
      if (/^(?:[\n;|&)}\]]|$)/.test(this.rest())) return;
      const raw = this.take(/^--%([^\n|]*)/);
      if (raw) command.words.push(...raw[1]!.trim().split(/\s+/).map((one) => [one.replace(/"/g, '')]));
      else command.words.push(this.word());
    }
  }

  private redirects(command: Command): boolean {
    const sign = this.take(/^[1-6*]?>>?(&\d)?/);
    if (sign && !sign[1]) {
      this.blanks();
      if (!this.take(/^\$null\b/i)) command.writes.push(this.word());
    }
    return !!sign;
  }

  /** One word of a command. Values with a comma between them belong together. */
  private word(): Word {
    const word: Word = [];
    const before = this.at;
    for (;;) {
      // Remove-Item('a.ts') is the same as Remove-Item 'a.ts'. Only behind a comma or the colon of a parameter does a bracket go on.
      if (word.length > 0 && this.text[this.at] === '(' && !/,$|^-\w+:$/.test(String(word.at(-1)))) break;
      // A word that starts with a quote or a bracket ends with it, as in "x">a.txt.
      const alone = /^['"({[@]|^\$\(/.test(this.text.slice(this.at, this.at + 2)) && (word.length === 0 || word.at(-1) === ',');
      const piece = this.term();
      if (piece) word.push(...piece);
      if (piece && alone && !/^[ \t]*,/.test(this.rest())) break;
      if (!piece) {
        const text = this.take(/^(?:`[^]|[^\s'"`$;|&(){},])+/) ?? (word.length === 0 || this.text[this.at] === '$' ? this.take(/^[^\s;|)}]/) : null);
        if (text) word.push(text[0].replace(/`([^])/g, '$1'));
        else {
          const comma = this.take(/^[ \t]*,\s*/);
          if (!comma) break;
          word.push(',');
        }
      }
    }
    if (this.at === before) throw new Error('Not read');
    return word;
  }

  /** A string, a variable or something in brackets, with what is asked of it. Undefined when something else stands here. */
  private term(): Word | undefined {
    // It only ends at the start of a line, so an import from '@/a' can stand in it.
    const here = this.take(/^@(['"])[ \t]*\n(?:([^]*?)\n)??\1@/);
    if (here) return this.asked(here[1] === "'" ? [here[2] ?? ''] : new Parser(here[2] ?? '').filled());
    const plain = this.take(/^'((?:[^']|'')*)'/);
    if (plain) return this.asked([plain[1]!.replaceAll("''", "'")]);
    if (this.take(/^"/)) return this.asked(this.filled('"'));
    if (this.take(/^@\(/)) {
      const items = this.list(')');
      // It stays a list when only one value is in it, or none, so that another one can be added.
      const known = items.every((one) => typeof one === 'object' && !one.from);
      return this.asked(known ? [LIST, ...items.flatMap((one): Word => [{ script: [one] }, LIST])] : [{ script: items }]);
    }
    if (this.take(/^\$?\(/)) return this.asked([{ script: this.list(')') }]);
    if (this.take(/^@\{/)) return this.asked(this.table());
    if (this.take(/^\{/)) return [{ script: this.sometimes() }, UNKNOWN];
    const all = this.take(/^@(\w+)/);
    if (all) return [{ variable: nameOf(all[1]!), spread: true }];
    // Such as [Parameter(Mandatory)] in front of what a script takes.
    if (this.take(/^\[\w+\(/)) return this.list(')'), this.skip(/^\s*\]/), [];
    const type = this.take(/^\[([\w.+]+(?:\[[^\]\n]*\])?)\]/);
    if (type) return this.asked([], `[${type[1]!.toLowerCase().replace(/^system\./, '')}]`);
    const variable = this.variable();
    return variable && this.asked(variable);
  }

  private variable(): Word | undefined {
    const found = this.take(/^\$(?:\{([^}]+)\}|((?:\w+:)?\w+|[?^$]))/);
    if (!found) return undefined;
    const name = nameOf(found[1] ?? found[2]!);
    return name === 'null' ? [''] : [{ variable: name }];
  }

  /** What stands behind a value: a property, a place in a list, or a call. */
  private asked(value: Word, type = ''): Word {
    for (;;) {
      if (this.take(/^\[/)) value = [UNKNOWN, ...value.filter(isScript), ...this.list(']').flatMap((one) => (typeof one === 'object' ? one.words.flat().filter(isScript) : []))];
      const name = this.take(/^(?:\??\.|::)(\w+)/);
      if (!name) return value;
      const what = name[1]!.toLowerCase();
      if (this.take(/^\(/)) {
        const command: Command = { words: [[`${type}${type ? '::' : '.'}${what}`]], writes: [] };
        for (;;) {
          this.blanks(true);
          if (this.take(/^\)/)) break;
          const from = this.at;
          if (!this.take(/^,/)) command.words.push(this.value(command, true));
          if (this.at === from) throw new Error('Not read');
        }
        const [of] = value;
        const items: Item[] = [command];
        if (CHANGES_PART.test(what) && typeof of === 'object' && 'variable' in of) {
          const [, first, second] = command.words;
          const key = !of.entry && first?.length === 1 && typeof first[0] === 'string' ? first[0].toLowerCase() : undefined;
          // These do the same as $table.Key = 'a' and $list += 'a'.
          if (second && key && /^(add|set_item)$/.test(what)) items.push(sets(of.variable, second, key));
          else items.push(sets(of.variable, first && !second && what.startsWith('add') ? [of, PLUS, ...first] : [UNKNOWN], of.entry));
        }
        value = [...value.filter(isScript), { script: items }];
      } else if (/(mode|access)\]$/.test(type)) value = [what];
      else if (value.length === 1 && typeof value[0] === 'object' && 'variable' in value[0] && !value[0].entry) value = [{ ...value[0], entry: what }];
      else if (!PATH.test(what)) value = [UNKNOWN, ...value.filter(isScript)];
      type = '';
    }
  }

  /** A sum of values. Next to anything but a + nobody can tell what comes out. */
  private value(command: Command, one = false): Word {
    const found: Word = [];
    let known = true;
    for (;;) {
      this.blanks(one);
      if (this.redirects(command)) continue;
      if (/^(?:[\n;|&)}\]]|$)/.test(this.rest()) || (one && this.text[this.at] === ',')) return known ? found : [UNKNOWN, ...found.map((piece) => (piece === LIST ? ',' : piece))];
      const term = this.term();
      if (term) found.push(...term);
      else if (this.take(/^,/)) found.push(LIST);
      else if (this.take(/^=/)) {
        this.sets++;
        const items: Item[] = [];
        this.blanks(true);
        this.statement(items);
        found.push({ script: items });
      } else if (this.take(/^\+(?!\+)/)) found.push(PLUS);
      else {
        const text = this.take(/^(?:-?\d[\w.]*|-?\w+|[^])/)!;
        if (/^\d+$/.test(text[0])) found.push(text[0]);
        else known = false;
      }
      // Such as "a" + `n "b".
      if (/[+,=]\s*$|-\w+\s*$/.test(this.text.slice(Math.max(0, this.at - 12), this.at))) this.blanks(true);
    }
  }

  /** Text in which only variables and commands mean something. */
  private filled(end?: string): Word {
    const word: Word = [];
    while (this.at < this.text.length) {
      if (end && this.take(/^""/)) word.push('"');
      else if (end && this.take(/^"/)) return word;
      else if (this.take(/^\$\(/)) word.push({ script: this.list(')'), inText: true });
      else {
        const text = this.take(/^(?:`[^]|[^`"$])+/);
        if (text) word.push(text[0].replace(/`([^])/g, (_all, one: string) => ({ n: '\n', t: '\t', r: '' })[one] ?? one));
        else word.push(...(this.variable()?.map((one) => (typeof one === 'object' ? { ...one, inText: true } : one)) ?? [this.take(/^[^]/)![0]]));
      }
    }
    if (end) throw new Error('Not closed');
    return word;
  }

  private blanks(lines = false): void {
    this.skip(lines ? /^(?:\s|`\n|#.*|<#[^]*?#>)+/ : /^(?:[ \t]|`\n|#.*|<#[^]*?#>)+/);
  }
  private rest = () => this.text.slice(this.at, this.at + 200);
  private skip = (pattern: RegExp) => void this.take(pattern);
  private take(pattern: RegExp): RegExpExecArray | null {
    const found = pattern.exec(this.text.slice(this.at));
    if (found) this.at += found[0].length;
    return found;
  }
}

/** Sets a variable, or one name in the table that it holds. */
const sets = (name: string, value: Word, part?: string): Command => ({
  words: [[`${name}=`, ...(part ? [{ variable: name }, `${ENTRY}-${part}:`, { script: [{ words: [['write-output'], value], writes: [] }] }] : value)]],
  writes: [],
});

const isScript = (piece: Piece) => typeof piece === 'object' && 'script' in piece;
