import { posix } from 'node:path';
import { isWithin, Places, type Computer } from './places';
import { ENTRY, LIST, parsePowerShell, PATH, PLUS } from './powerShellParser';
import {
  ALIASES, ALWAYS, BUILDS, CHANGES, CHANGES_DATABASE, CHECKING_SCRIPT, CMDLETS, COMPRESSES, CONTAINER_VALUES, COPIES, EXEC_BUILT_IN, GENERATES, INTERPRETERS, LASTS, LOOKING, LOOKS, ONLY_LOOKS, OPENS, OUTPUT,
  READS, REWRITES, REWRITING_END, REWRITING_SCRIPT, RUNNING_MODULES, RUNS_IN_CODE, RUNS_SCRIPTS, RUNS_TASKS, SAME, SCRIPT_FILE, SETS_VARIABLES, SHELLS, SUBCOMMAND, SWITCHES, TARGETS, TASKS, TESTS,
  UPDATES_TESTS, UPDATING_VARIABLE, VALUES, WITH, WITHOUT, WRAPS, WRITES_IN_CODE,
} from './programs';
import { parse, type Command, type Item, type Word } from './shellParser';

/**
 * Tells whether a shell command changes files, so that AIDE can hold it until the reader has seen it. It knows the usual
 * programs from programs.ts and errs on the side of a pause, which costs one extra Next. What it can't see is what a script
 * in the project does, such as `npm run build`.
 */

interface Place {
  /** The folder that the command runs in. */
  cwd: string;
  root: string;
  /** Reads a small script that lies outside the project. */
  read?: (path: string) => string | null;
  /** Counts only the project and the folders that it lies in, not every path that isn't temporary. */
  near?: boolean;
  /** This one, unless a test says otherwise. */
  computer?: Computer;
}

/** The language of a command. One for Windows' old command prompt is read as if it were PowerShell. */
export type ShellLanguage = 'sh' | 'powershell' | 'cmd';

export const changesFiles = (command: string, place: Place, language: ShellLanguage = 'sh') => judged(() => new Shell(place).run(command, language));
/** The same for some Python or JavaScript. */
export const codeChangesFiles = (code: string, place: Place) => judged(() => new Shell(place).code(code));

function judged(judge: () => boolean): boolean {
  try {
    return judge();
  } catch {
    return true;
  }
}

/** Stands for text that only the shell knows, such as a variable. */
const UNKNOWN = '\0';
/** Stand for ENTRY and LIST in the values of a table, which can be tables and lists themselves. */
const INNER = '\x1c';
const INNER_LIST = '\x1b';
/** A text longer than this isn't followed any further. One that is added to itself again and again would never end. */
const LONGEST = 200_000;
/** Between the values of a list that a cmdlet gets. Those written as its words have a comma. */
const BETWEEN = new RegExp(`[,${LIST}]`);
let here: Places | undefined;
/** Stands for every place that isn't a file on this computer. */
const NOWHERE = '/dev/null';
const DEVICE = /^\/dev\/(null|stdout|stderr|stdin|tty|fd\/\d*|(tcp|udp)\/.+)$/;
/** What Windows calls nothing. */
const NUL = /^(\/\/[.?]\/)?nul:?$/i;
/** An option of a program that came with Windows, such as /q. In Git Bash it needs a second slash. */
const isSlashOption = (word: string) => /^\/{1,2}[a-z?][\w-]*(:.*)?$/i.test(word);

/** Whether this is a table of PowerShell with the names and values in it. */
const isTable = (text: string) => text.startsWith(`${UNKNOWN}${ENTRY}`);

/** The name of a cmdlet, or of a call of .NET. */
const CMDLET = /^([a-z]+-[a-z]+$|\[|\.\w+$)/;

const FOLDER = /^(-C|--(directory|dir|cwd))$/;
const PROJECT_FOLDER = /^(-C|--(directory|dir|cwd|prefix|project|working-dir))$/;

class Shell {
  private readonly places: Places;
  private readonly root: string;
  private cwd: string;
  private readonly variables = new Map<string, string>();
  /** What the command itself writes to files that are free to use. Null when nobody can tell. */
  private readonly scripts = new Map<string, string | null>();
  /** In a container, the folders of this computer that it can see: where they are in there, and here. */
  private mounts: [inside: string, here: string][] | undefined;
  /** Whether this is PowerShell. */
  private power = false;
  /** How many scripts run each other here, and how many programs do. */
  private depth = 0;
  private nested = 0;
  /** How often loops have gone around. */
  private turns = 0;

  constructor(private readonly place: Place) {
    this.places = place.computer ? new Places(place.computer) : (here ??= new Places());
    this.root = this.places.plain(place.root);
    this.cwd = this.places.plain(place.cwd);
  }

  run(text: string, language: ShellLanguage = this.power ? 'powershell' : 'sh'): boolean {
    if (++this.depth > 8) return true;
    const before = this.power;
    this.power = language !== 'sh';
    const plain = text.replaceAll(LIST, '\n');
    const changes = this.runAll(this.power ? parsePowerShell(language === 'cmd' ? fromCmd(plain) : plain) : parse(plain));
    this.power = before;
    this.depth--;
    return changes;
  }

  private runAll(items: Item[]): boolean {
    const outer: string[] = [];
    for (const item of items) {
      if (item === '(') outer.push(this.cwd);
      else if (item === ')') this.cwd = outer.pop() ?? this.cwd;
      else if (this.runOne(item)) return true;
    }
    return false;
  }

  private runOne({ words, writes, input, from, body, maybe }: Command): boolean {
    const inside = [...words, ...writes, ...(input ? [input] : [])].flat();
    for (const piece of inside) if (typeof piece === 'object' && 'script' in piece && this.apart(() => this.runAll(piece.script))) return true;
    if (body) return this.loops(this.expand(words[0]!), this.expand(words[1]!).split(LIST).filter(Boolean), body);
    const targets = writes.map((word) => this.orNowhere(this.expand(word)));
    const printed = from && this.outputOf([from]).replaceAll(LIST, '\n');
    const text = input ? this.expand(input) : printed?.includes(UNKNOWN) ? undefined : printed;
    const all = this.wordsOf(words);

    // These two write just the text that they are given, so a script made this way can be read.
    const passes = text !== undefined && (all[0] === 'tee' || /^cat( -)?$/.test(all.join(' ')));
    const written = passes ? [...targets, ...operandsOf(all.slice(1))].map((one) => this.pathOf(one)) : [];
    const before = written.map((path) => this.scripts.get(path) ?? '');
    const set = maybe && /^(\w+)=/.exec(all[0] ?? '')?.[1];
    const old = set && this.variables.get(set);
    if (this.touch(targets) || this.does(all, text)) return true;
    if (old) this.variables.set(set, this.either(old, this.variables.get(set)!));
    written.forEach((path, i) => this.scripts.set(path, `${before[i]}${text}\n`));
    return false;
  }

  /** A foreach of PowerShell, with each of its values. */
  private loops(variable: string, values: string[], body: Item[]): boolean {
    let last = values.length > 0 ? values[0]! : UNKNOWN;
    for (const value of values.length > 0 ? values : [UNKNOWN]) {
      const enough = ++this.turns > 200;
      this.variables.set(variable, enough ? UNKNOWN : value);
      if (this.runAll(body)) return true;
      if (enough) return false;
      last = this.either(last, value);
    }
    // It can also end before the last one.
    this.variables.set(variable, last);
    return false;
  }

  /** Of two values that a variable can have, the one that says more about the project. Two tables become one with the names of both. */
  private either(old: string, value: string): string {
    if (value.startsWith(old)) return value;
    if (isTable(old) && isTable(value)) return old + value.slice(1);
    return this.matters(old) && !this.matters(value) ? old : value;
  }

  /** What a command gets. A program gets each value of a list as a word of its own. A cmdlet takes a list whole. */
  private wordsOf([name, ...others]: Word[]): string[] {
    if (!name) return [];
    const first = this.expand(name);
    const whole = !this.power || CMDLET.test(this.nameOf(first));
    const rest = others.flatMap((word) => {
      const text = this.expand(word);
      const [piece] = word;
      if (typeof piece === 'object' && 'spread' in piece && isTable(text)) return text.replaceAll(INNER_LIST, LIST).split(ENTRY).slice(1);
      return whole || !text.includes(LIST) ? [text] : text.split(LIST).filter(Boolean);
    });
    return [first, ...rest];
  }

  /** Judges what can't take the shell itself to another folder. */
  private apart(judge: () => boolean): boolean {
    const { cwd, mounts } = this;
    if (++this.nested > 50) return true;
    const changes = judge();
    this.nested--;
    [this.cwd, this.mounts] = [cwd, mounts];
    return changes;
  }

  private expand(word: Word): string {
    let text = '';
    let added = false;
    for (const [i, piece] of word.entries()) {
      if (text.length > LONGEST) return UNKNOWN;
      if (piece === PLUS) {
        added = !text.includes(LIST);
        if (!added) text += LIST;
        continue;
      }
      let value = typeof piece === 'string' ? piece : 'variable' in piece ? this.valueOf(piece.variable, piece.entry) : this.outputOf(piece.script);
      // In a text, a list becomes its values with a space between them.
      if (value.includes(LIST) && (added || (typeof piece === 'object' && piece.inText))) value = value.split(LIST).filter(Boolean).join(' ');
      if (String(word[i - 1]).startsWith(ENTRY)) value = value.replaceAll(ENTRY, INNER).replaceAll(LIST, INNER_LIST);
      text += value;
      added = false;
    }
    return this.places.word(text);
  }

  private valueOf(name: string, entry?: string): string {
    if (entry) {
      const text = this.valueOf(name);
      if (!isTable(text)) return PATH.test(entry) ? text : UNKNOWN;
      const start = `-${entry}:`;
      const found = text.split(ENTRY).filter((one) => one.toLowerCase().startsWith(start));
      // A list that grew is in there once for each time.
      const values = found.flatMap((one) => one.slice(start.length).replaceAll(INNER, ENTRY).split(INNER_LIST));
      return found.length > 0 ? [...new Set(values)].join(LIST) : UNKNOWN;
    }
    const { home, temp, windows } = this.places;
    const system: Record<string, string> = { HOME: home, PWD: this.cwd, TMPDIR: temp, CLAUDE_PROJECT_DIR: this.root };
    if (windows) Object.assign(system, { USERPROFILE: home, TEMP: temp, TMP: temp, LOCALAPPDATA: `${home}/appdata/local` });
    return this.variables.get(name) ?? (Object.hasOwn(system, name) ? system[name]! : UNKNOWN);
  }

  /** On Windows, a program that writes to nul writes nothing. */
  private orNowhere = (target: string) => (this.places.windows && NUL.test(target) ? NOWHERE : target);

  private outputOf([command, ...others]: Item[]): string {
    if (typeof command !== 'object' || others.length > 0) return UNKNOWN;
    const words = command.words.map((word) => this.expand(word));
    if (words.join(' ') === 'git rev-parse --show-toplevel') return this.root;
    if (this.power) return this.resultOf(this.nameOf(words[0] ?? ''), words.slice(1));
    if (words[0] === 'mktemp') return `${this.places.temp}/${UNKNOWN}`;
    if (words[0] === 'pwd') return this.cwd;
    if (words[0] === 'cygpath') return words.at(-1)!;
    if (words[0] === 'cat' && words.length === 1 && command.input) return this.expand(command.input);
    if (setsVariables([this.nameOf(words[0] ?? ''), ...words.slice(1)])) return '';
    return UNKNOWN;
  }

  /** What a cmdlet hands back, when that is a path or the text that it was given. */
  private resultOf(name: string, args: string[]): string {
    if (name === 'write-output') return args.join(LIST);
    const { named, given } = bind(args, name === 'join-path' ? 'path childpath additionalchildpath' : 'path');
    const all = [...named.values(), ...given];
    if (/^(resolve-path|convert-path|get-item)$/.test(name)) return all.join(LIST);
    if (/^(join-path|\[io\.path\]::combine)$/.test(name)) return all.join('/');
    if (name === 'split-path') {
      const path = named.get('path') ?? UNKNOWN;
      const slashes = this.places.windows ? path.replaceAll('\\', '/') : path;
      return args.some((one) => /^-leaf$/i.test(one)) ? posix.basename(slashes) : path === UNKNOWN ? UNKNOWN : posix.dirname(slashes);
    }
    if (name === 'pwd') return this.cwd;
    if (/^(new-temporaryfile|\[io\.path\]::get(temppath|tempfilename))$/.test(name)) return `${this.places.temp}/${UNKNOWN}`;
    return UNKNOWN;
  }

  /** The whole path on this computer. A part of it can be unknown, or all of it. */
  private pathOf(target: string): string {
    const { home, plain, windows } = this.places;
    // PowerShell has drives that aren't one, such as Env: and the registry, and $null for nothing.
    if (this.power && (target === '' || NUL.test(target) || /^\w{2,}:/.test(target))) return NOWHERE;
    let path = (windows ? target.replaceAll('\\', '/') : target).replace(/^~(?=\/|$)/, home);
    // In a container, Git Bash leaves a path alone that starts with two slashes.
    if (this.mounts && windows) path = path.replace(/^\/\/(?![a-z]\/)/i, '/');
    const mount = this.mounts?.find(([inside]) => isWithin(inside, path));
    if (mount) path = `${mount[1]}/${path.slice(mount[0].length)}`;
    else if (this.mounts && path.startsWith('/')) return NOWHERE;
    else if (!path.startsWith('/') && !path.startsWith(UNKNOWN) && !(windows && /^[a-z]:(\/|$)/i.test(path))) path = `${this.cwd}/${path}`;
    // Next to something unknown, a step up can lead anywhere.
    if (path.startsWith(UNKNOWN) || (path.includes(UNKNOWN) && /(^|\/)\.\.(\/|$)/.test(path))) return UNKNOWN;
    return plain(posix.resolve(plain(path)));
  }

  /** Whether this is more than a temporary file. */
  private matters(target: string): boolean {
    const path = this.pathOf(target);
    if (path === UNKNOWN) return true;
    // Nobody can tell what a variable holds, but the folder before it says enough.
    const known = path.split(UNKNOWN)[0]!;
    if (isWithin(this.root, known) || isWithin(known, this.root)) return true;
    return !this.place.near && !this.places.isTemporary(known) && !DEVICE.test(known);
  }

  /** The same for files that the command writes to or removes. */
  private touch(targets: string[]): boolean {
    for (const target of targets) this.scripts.set(this.pathOf(target), null);
    return targets.some((target) => this.matters(target));
  }

  /** Whether these paths, or else the folder it runs in, are more than temporary. */
  private touchHere = (targets: string[]) => this.touch(targets.length > 0 ? targets : ['.']);

  private sets(name: string, value: string): void {
    const old = this.variables.get(name);
    // A table can also stand in another variable, or in a list of them.
    if (old && isTable(old) && value.startsWith(old + ENTRY)) {
      for (const [other, held] of this.variables) if (held.includes(old.slice(1))) this.variables.set(other, UNKNOWN);
    }
    this.variables.set(name, value);
  }

  /** What one program does with the words after its name. */
  private does(command: string[], input?: string): boolean {
    let at = 0;
    // Such as in `function f {` and `time {`.
    while (command[at] === '{') at++;
    for (let value; (value = /^(\w+)\+?=([^]*)$/.exec(command[at] ?? '')); at++) this.sets(value[1]!, value[2]!);
    if (at >= command.length) return false;
    const [first, ...rest] = command.slice(at) as [string, ...string[]];
    // A variable can hold a program together with its first words. The name of a file with a space in it mostly comes with its folder.
    if (!this.power && /^[^/~.]\S*\s/.test(first)) {
      const judge = () => (rest.length === 0 ? this.run(first) : this.does([...first.trim().split(/\s+/), ...rest], input));
      // Behind a folder that nobody knows it can be either, unless it ends like something that a program is given.
      if (!first.startsWith(`${UNKNOWN}/`) || !/\s.*\/[^/\s\0.]+(\.(exe|cmd|bat|com|sh))?$/i.test(first)) return judge();
      if (this.apart(judge)) return true;
    }
    if (first.includes(UNKNOWN) && posix.basename(first).includes(UNKNOWN)) return true;
    const name = this.nameOf(first);
    const args = Object.hasOwn(VALUES, name) ? subcommandFirst(rest, VALUES[name]!) : rest;
    // PowerShell can't set a variable for just one command.
    const set = this.power ? [...this.variables].map((one) => one.join('=')) : command.slice(0, at);
    if (set.some((one) => UPDATING_VARIABLE.test(one)) && runsTests(name, args)) return this.touchHere([]);
    const judge = () => this.program(first, name, args, input);
    return LASTS.has(name) ? judge() : this.apart(judge);
  }

  /** The program behind a path, a version or another name, such as prettier for node_modules/.bin/prettier@3. */
  private nameOf(first: string): string {
    if (this.power) {
      // Behind the name of its module, as in Microsoft.PowerShell.Utility/Write-Output.
      const short = first.toLowerCase().replace(/^microsoft\.powershell\.\w+\//, '');
      if (Object.hasOwn(ALIASES, short)) return ALIASES[short]!;
      if (/^(\[\w|\.\w+$|[a-z]+-[a-z]+$)/.test(short)) return short;
    }
    const full = (this.places.windows ? first.toLowerCase().replace(/\.(exe|cmd|bat|com)$/, '') : first).replace(/^(npm|jsr):|(?<=[^/])@[^/]*$/g, '');
    const bare = posix.basename(full);
    for (const one of [full, bare]) if (Object.hasOwn(SAME, one)) return SAME[one]!;
    return /^python[\d.]*$/.test(bare) ? 'python' : bare.toLowerCase();
  }

  private program(first: string, name: string, args: string[], input?: string): boolean {
    const has = (option: RegExp) => args.some((one) => option.test(one));
    const operands = (values = '') => operandsOf(args, values);
    const given = operands();

    const does = this.power ? this.cmdlet(name, args, input) : undefined;
    if (does !== undefined) return does;
    // Inside the project, and where programs are installed, it is just how Windows starts one, such as npm.cmd.
    if (/\.(bat|cmd)$/i.test(first) && (this.scripts.has(this.pathOf(first)) || (first.includes('/') && this.places.isTemporary(this.pathOf(first))))) return this.script(first);
    const wrapper = entryOf(WRAPS, name, args);
    if (wrapper) return this.wraps(wrapper.key, wrapper.entry, wrapper.rest, input);
    if (READS.has(name) || setsVariables([name, ...args])) return false;
    const looks = entryOf(LOOKS, name, args);
    if (looks?.rest.some((one) => looks.entry.test(one))) return false;
    // Installed somewhere else, it only changes what lies beside it.
    if (name === 'pip' && first.includes('/') && !this.matters(first)) return false;
    switch (name) {
      case 'export':
      case 'local':
      case 'declare':
      case 'typeset':
      case 'readonly':
        return this.does(given.filter((one) => one.includes('=')));
      case 'for':
      case 'select': {
        // The values can be many. One that matters is enough to know.
        const values = args.slice(args.indexOf('in') + 1);
        this.variables.set(args[0]!, values.find((one) => this.matters(one)) ?? values[0] ?? UNKNOWN);
        return false;
      }
      case 'case':
        return false;
      case 'function':
        return this.does(args.slice(1), input);
      case 'cd':
      case 'pushd': {
        const folder = given[0] === '-' ? UNKNOWN : this.pathOf(given[0] ?? '~');
        // Nobody can tell which folder of a container holds the project, so it can also be this one.
        if (folder !== NOWHERE) this.cwd = folder;
        return false;
      }
      case 'popd':
        this.cwd = this.places.plain(this.place.cwd);
        return false;
      case 'eval':
        return this.run(args.join(' '));
      case 'trap':
        return this.run(given[0] ?? '');
      case 'source':
      case '.': {
        // A file that someone keeps, such as nvm.sh, mostly defines functions that don't run here.
        const path = this.pathOf(given[0] ?? NOWHERE);
        return (this.places.isTemporary(path) || this.scripts.has(path)) && this.script(given[0]!, this.power ? undefined : 'sh');
      }
      case 'cmd': {
        // Many projects have a folder with this name for their own programs.
        if (!this.places.windows || /^\.\.?\//.test(first)) break;
        const at = args.findIndex((one) => /^\/{1,2}[ck]$/i.test(one));
        return this.run(at === -1 ? known(input) : args.slice(at + 1).join(' '), 'cmd');
      }
      case 'powershell':
        return this.powerShell(args, input, /(^|[\\/])pwsh(-preview)?(\.exe)?$/i.test(first));
      case 'start':
        // On Windows it opens a file or a page, or runs a program in a window of its own.
        return this.places.windows && this.does(args.filter((one) => one !== '' && !isSlashOption(one)));
      case 'icacls':
        return has(/^\/{1,2}(grant|deny|remove|reset|setowner|inheritance|restore)/i) && this.touch(given.slice(0, 1));
      case 'attrib':
        return args.some((one) => /^[-+][a-z]$/i.test(one)) && this.touchHere(given.filter((one) => !/^(\+[a-z]$|\/[sdl]$)/i.test(one)));
      case 'xcopy':
        return this.touch([given.filter((one) => !isSlashOption(one))[1] ?? '.']);
      case 'robocopy': {
        const [from = '.', to = '.'] = given.filter((one) => !isSlashOption(one));
        return !has(/^\/{1,2}l$/i) && this.touch(has(/^\/{1,2}move?$/i) ? [from, to] : [to]);
      }
      case 'certutil':
        return has(/^[-/](decode|encode|urlcache)/i) && this.touch(given.slice(-1));
      case 'reg':
        return /^(export|save)$/i.test(args[0] ?? '') && this.touch(args.slice(2, 3));
      case 'xargs':
        return this.xargs(args);
      case 'find':
      case 'fd':
        return this.finds(args);
      case 'git':
        return this.gitCommand(this.skip(args, 'C c git-dir work-tree namespace exec-path'));
      case 'docker':
        return args[0] === 'compose' ? this.does(['docker-compose', ...args.slice(1)], input) : this.docker(name, args, input);
      case 'docker-compose':
        return this.docker(name, args, input);
      case 'yarn':
        // These run yarn again, in parts of the project.
        if (/^(workspace |workspaces (foreach|run)( |$))/.test(args.join(' '))) return this.does(['yarn', ...afterOptions(args.slice(2), 'from include exclude j jobs')]);
        break;
      case 'gh':
        // With a name, this only changes the copy on GitHub.
        if (args[0] === 'repo' && args[1] === 'sync' && !(args[2] ?? '-').startsWith('-')) return false;
        break;
      case 'chmod':
      case 'chown':
      case 'chgrp':
        return given.slice(has(/^-[rwxXst]+$/) ? 0 : 1).some((one) => this.matters(one));
      case 'sed':
        return has(/^(-[nErsuz]*i.*|--in-place.*)$/) && this.touchHere(operands('e f').slice(has(/^(-\w*[ef]|--expression|--file)/) ? 0 : 1));
      case 'sd':
        return given.length > 2 && !has(/^(-p|--preview)$/) && this.touch(given.slice(2));
      case 'awk':
        return (has(/^-iinplace$/) || (args.includes('inplace') && args.includes('-i')) || args.some((one) => this.printsToFile(one))) && this.touchHere([]);
      case 'dd':
        return this.touch(args.filter((one) => one.startsWith('of=')).map((one) => one.slice(3)));
      case 'tar':
        return this.tar(args);
      case 'unzip':
        return this.touchHere(valuesOf(args, /^-\w*d$/));
      case 'zip':
        return given[0] !== '-' && this.touch(given.slice(0, 1));
      case '7z':
        return /^[axdu]/.test(args[0] ?? '') && this.touchHere(args.filter((one) => /^-o./.test(one)).map((one) => one.slice(2)));
      case 'split':
      case 'csplit':
        return this.touchHere(operands('a b l n C').slice(1));
      case 'patch':
        return this.touchHere([...valuesOf(args, /^-d$|^--directory$/), ...valuesOf(args, /^-o$|^--output$/)]);
      case 'curl':
        return this.curl(args);
      case 'wget':
        return this.touchHere([...valuesOf(args, /^-\w*[OP]$|^--(output-document|directory-prefix)$/), ...args.flatMap((one) => /^-\w*O(.+)$/.exec(one)?.[1] ?? [])].map((one) => (one === '-' ? NOWHERE : one)));
      case 'sort':
      case 'tree':
      case 'pandoc':
      case 'dot':
      case 'cwebp':
        return this.touch(valuesOf(args, /^(-o|--output)$/));
      case 'pg_dump':
        return this.touch(valuesOf(args, /^(-f|--file)$/));
      case 'libreoffice':
        return has(/^--convert-to$/) && this.touchHere(valuesOf(args, /^--outdir$/));
      case 'sqlite3': {
        // Without a word of SQL here, it comes from a file.
        const said = [...given.slice(1), input ?? ''].join('\n').trim();
        return !has(/^-readonly$/) && (said === '' || CHANGES_DATABASE.test(said)) && this.touch(given.slice(0, 1));
      }
      case 'tmux': {
        // What a new window runs, or what is typed into one.
        const typed = /^(new|neww|new-session|new-window|splitw|split-window|send|send-keys)$/.test(args[0] ?? '') ? operandsOf(args.slice(1), 't s n c x y F e') : [];
        return [...typed, typed.join(' ')].some((one) => this.run(one));
      }
      case 'concurrently':
        return given.some((one) => this.run(one));
      case 'openssl':
        return this.touch(valuesOf(args, /^-(out|keyout)$/));
      case 'ssh-keygen':
        return this.touchHere(valuesOf(args, /^-\w*f$/));
      case 'sips':
        return this.touchHere(given.slice(-1));
      case 'plistbuddy': {
        const commands = valuesOf(args, /^-c$/);
        return !(commands.length > 0 && commands.every((one) => /^print/i.test(one))) && this.touchHere(operands('c'));
      }
      case 'plutil': {
        const output = valuesOf(args, /^-o$/);
        return has(/^-(replace|insert|remove|convert|create)$/) && this.touch(output.length > 0 ? output : given.slice(-1));
      }
      case 'defaults':
        // A name without a folder stands for settings outside the project.
        return /^(write|delete|import)$/.test(given[0] ?? '') && given.slice(1, 2).some((one) => one.includes('/') && this.touch([one]));
    }
    if (COMPRESSES.has(name)) return !has(/^(-\w*[clt]\w*|--stdout|--list|--test)$/) && this.touch(given);
    if (Object.hasOwn(CHANGES, name)) return this.touch(operands(CHANGES[name]));
    const copies = entryOf(COPIES, name, args);
    if (copies) {
      const files = operandsOf(copies.rest, copies.entry);
      // For these a dash is a file with that name, and -t names the folder. For the others a dash is the output.
      const copy = /^(cp|ln|ditto|install)$/.test(name);
      if (files.length === 0 || (files.at(-1) === '-' && !copy)) return false;
      const last = files.length > 1 || /^(ffmpeg|screencapture)$/.test(name) ? files.at(-1)! : '.';
      const target = (copy && valuesOf(args, /^(-t|--target-directory)$/)[0]) || last;
      return !/^[\w.@-]+:/.test(target) && this.touch([target]);
    }
    if (SHELLS.has(name)) return this.shell(args, input);
    if (Object.hasOwn(INTERPRETERS, name) && !isTask(name, args)) return this.interpreter(first, name, args, input);
    if (SCRIPT_FILE.test(name) && !(name in TASKS)) return this.script(first) || (has(REWRITES) && this.touchHere([]));
    // A version that something follows is one to install.
    if (has(ONLY_LOOKS) || args.some((one, i) => one === '--version' && (i === 0 || (args[i + 1] ?? '-').startsWith('-')))) return false;
    if (name.startsWith('create-')) return this.touchHere(given.slice(0, 1));
    if (RUNS_TASKS.has(name)) return !has(/^(-n|--dry-run|--dry|--list|-l|-T)$/) && (isTask(name, args) || operands('C f j filter').some(rewrites)) && this.touchHere([]);
    if (this.tool(name, args)) return true;
    if (Object.hasOwn(TASKS, name) || Object.hasOwn(WITH, name) || RUNS_SCRIPTS.has(name) || TESTS.test(name)) return false;
    // What a program of the project itself does is up to that, unless its name says enough.
    const subcommands = /^\.\.?\//.test(first) ? [] : leading(args);
    return (rewrites(name) || subcommands.some((one) => GENERATES.test(one))) && this.touchHere([]);
  }

  /** What a cmdlet of PowerShell or a call of .NET does. Undefined for any other program. */
  private cmdlet(name: string, args: string[], input?: string): boolean | undefined {
    if (!CMDLET.test(name)) return undefined;
    const isCall = !/^\w/.test(name);
    const { named, given, looks } = isCall ? bind(args.map((one) => ` ${one}`), CMDLETS[name] ?? '') : bind(args, CMDLETS[name] ?? 'path');
    const the = (...names: string[]) => names.map((one) => named.get(one)).find((one) => one !== undefined);
    if (looks || (Object.hasOwn(OPENS, name) && /^read$/i.test(args[OPENS[name]!] ?? ''))) return false;
    switch (name) {
      case 'new-object':
        return this.cmdlet(`[${(the('typename', 'path') ?? '').toLowerCase().replace(/^system\./, '')}]::new`, [the('argumentlist') ?? given[0] ?? '']) ?? false;
      case 'invoke-expression':
        return this.run(known(the('command', 'path') ?? input));
      case 'start-process': {
        const folder = the('workingdirectory');
        if (folder !== undefined) this.cwd = this.pathOf(folder);
        // Such as in -ArgumentList '-Command "Remove-Item a"'.
        const words = ((the('argumentlist', 'args') ?? given.join(LIST)).match(/(?:"[^"]*"|[^\s",\x1f])+/g) ?? []).map((one) => one.replaceAll('"', ''));
        return this.touch([the('redirectstandardoutput'), the('redirectstandarderror')].filter((one) => one !== undefined)) || this.does([the('filepath', 'path') ?? '', ...words]);
      }
    }
    if (Object.hasOwn(CMDLETS, name)) {
      const stars = CMDLETS[name]!.split(' ').filter((one) => one.endsWith('*')).map((one) => one.slice(0, -1));
      const targets = stars.flatMap((one) => named.get(one)?.split(BETWEEN) ?? []).flatMap((one) => one.trim() || []);
      if (name === 'new-item' && named.has('name')) return this.touch([posix.join(targets[0] ?? '.', named.get('name')!)]);
      if (targets.length === 0) return name === 'new-item' || stars[0]!.startsWith('dest') ? this.touchHere([]) : stars[0] === 'path';
      const { cwd } = this;
      // .NET doesn't follow Set-Location.
      if (isCall) this.cwd = this.places.plain(this.place.cwd);
      const changes = this.touch(targets);
      this.cwd = cwd;
      const text = named.get('value')?.replaceAll(LIST, '\n') ?? input;
      if (/^(set-content|out-file)$/.test(name) && targets.length === 1 && text !== undefined && !text.includes(UNKNOWN)) this.scripts.set(this.pathOf(targets[0]!), text);
      return changes;
    }
    if (isCall || LOOKING.test(name)) return false;
    // Whatever else names a file, such as Set-AuthenticodeSignature -FilePath.
    const files = args.some((one) => /^-(path|literalpath|filepath|outfile|output\w*|destination\w*)(:|$)/i.test(one));
    return files ? this.touchHere([...named].flatMap(([key, one]) => (/path$|^out|^dest/.test(key) ? one.split(BETWEEN) : []))) : undefined;
  }

  /** PowerShell itself, started as a program. */
  private powerShell(args: string[], input: string | undefined, newer: boolean): boolean {
    const at = args.findIndex((one) => /^-(c|co\w*|f|fi\w*|e|ec|en\w*)$/i.test(one));
    const how = args[at]?.[1]!.toLowerCase();
    // Nobody can read this one.
    if (how === 'e') return true;
    if (how === 'f') return this.script(args[at + 1] ?? '', 'ps1');
    if (at === -1 && /^(--?v(ersion)?|--?h(elp)?|[-/]\?)$/i.test(args.at(-1) ?? '')) return false;
    const lower = args.map((one) => (one.startsWith('-') ? one.toLowerCase() : one));
    const rest = at === -1 ? afterOptions(lower, 'executionpolicy ep ex version windowstyle w workingdirectory wd configurationname outputformat inputformat') : args.slice(at + 1);
    if (rest.length === 0 || rest[0] === '-') return this.run(known(input), 'powershell');
    // Without a word on what it is, the newer PowerShell takes it for a file and the older one for a command.
    const file = at === -1 && SCRIPT_FILE.test(rest[0]!);
    if (file && newer && !/\s/.test(rest[0]!)) return this.script(rest[0]!, 'ps1');
    return (file && this.script(rest[0]!, 'ps1')) || this.run(rest.join(' '), 'powershell');
  }

  /** Package managers, formatters and everything that comes with commands of its own. */
  private tool(name: string, all: string[]): boolean {
    const folder = Object.hasOwn(TASKS, name) ? valuesOf(all, PROJECT_FOLDER)[0] : undefined;
    if (folder !== undefined) this.cwd = this.pathOf(folder);
    const args = folder === undefined ? all : all.filter((one, i) => !PROJECT_FOLDER.test(one.split('=')[0]!) && !PROJECT_FOLDER.test(all[i - 1] ?? ''));
    const has = (option: RegExp) => args.some((one) => option.test(one));
    const given = operandsOf(args, VALUES[name]);
    const files = (from: string[]) => from.filter((one) => !SUBCOMMAND.test(one));

    // On their own, these two install everything.
    if ((name === 'yarn' || name === 'bundle') && given.length === 0) return !has(/^-v$/) && this.touchHere([]);
    if (ALWAYS.has(name) || (runsTests(name, args) && has(UPDATES_TESTS))) return this.touchHere([]);
    const without = entryOf(WITHOUT, name, args);
    if (without) {
      const named = operandsOf(without.rest);
      return ![...without.rest, ...(named.length === 0 ? [''] : [])].some((one) => without.entry.test(one)) && this.touchHere(named);
    }
    const option = entryOf(WITH, name, args);
    if (option?.rest.some((one) => option.entry.test(one))) return this.touchHere(files(operandsOf(option.rest)));
    if (isTask(name, args)) {
      const target = entryOf(TARGETS, name, args);
      const named = target && (typeof target.entry === 'number' ? operandsOf(target.rest, VALUES[name])[target.entry] : valuesOf(target.rest, target.entry)[0]);
      return this.touch(named === undefined ? ['.', ...given.slice(1).filter((one) => /^[~/.]/.test(one))] : [named]);
    }
    if (RUNS_SCRIPTS.has(name)) {
      const run = /^(run|run-script|task)$/.test(given[0] ?? '');
      const script = run ? given[1] : /^(npm|mise)$/.test(name) ? undefined : given[0];
      const extra = args.slice(args.indexOf(script ?? given[0] ?? '') + 1);
      if (rewrites(script ?? '') || extra.some((one) => REWRITES.test(one))) return this.touchHere([]);
      // These also run a program or a file by its name, such as `yarn jest`.
      return script !== undefined && (/^(yarn|bun|deno)$/.test(name) || (name === 'pnpm' && !run)) && this.does([script, ...extra]);
    }
    // Only what looks like a path is a file, not a format such as `-o yaml`.
    if (!BUILDS.has(name) && this.touch(valuesOf(args, OUTPUT).filter((one) => /^[^={}]*[/.\0][^={}]*$/.test(one)))) return true;
    return has(REWRITES) && this.touchHere(files(given));
  }

  /** Everything after the options at the start, in the folder that one of them names. */
  private skip(args: string[], values: string): string[] {
    const rest = afterOptions(args, values);
    for (const folder of valuesOf(args.slice(0, args.length - rest.length), FOLDER)) this.cwd = this.pathOf(folder);
    return rest;
  }

  /** A program that runs the one after it. */
  private wraps(key: string, [values, skip = 0]: [string, number?], args: string[], input?: string): boolean {
    if (key === 'command' && /^-[vV]/.test(args[0] ?? '')) return false;
    // A dash is Python that comes in.
    const rest = key === 'uv run' && args.includes('-') ? ['python', '-'] : this.skip(args, values).slice(skip);
    const inline = /^(npx|npm exec|npm x)$/.test(key) ? valuesOf(args.slice(0, args.length - rest.length), /^(-c|--call)$/)[0] : undefined;
    if (inline !== undefined) return this.run(inline);
    // This dot is the program in the folder, not the shell's word for source.
    return this.does(key === 'go run' && rest[0] === '.' ? ['./main', ...rest.slice(1)] : rest, input);
  }

  private xargs(args: string[]): boolean {
    const placeholder = valuesOf(args, /^(-I|-J|--replace)$/)[0] ?? args.flatMap((one) => /^-I(.+)$/.exec(one)?.[1] ?? [])[0];
    const rest = afterOptions(args, 'I J n P L d a s E R S max-args max-procs delimiter arg-file');
    return rest.length > 0 && this.does(placeholder ? rest.map((one) => one.replaceAll(placeholder, UNKNOWN)) : [...rest, UNKNOWN]);
  }

  /** What a program in a container does to the folders of this computer that it can see. */
  private docker(name: string, args: string[], input?: string): boolean {
    const [verb = '', ...rest] = args[0] === 'container' ? args.slice(1) : args;
    if (verb === 'cp') return this.does(['cp', ...rest]);
    if (verb !== 'run' && verb !== 'exec') return this.tool(name, args);

    const [image = '', ...command] = afterOptions(rest, CONTAINER_VALUES);
    const options = rest.slice(0, rest.length - command.length);
    const mounts = mountsOf(options).map(([inside, here]): [string, string] => [posix.resolve('/', inside), this.pathOf(here)]);
    // Without a folder of this computer, a new container keeps everything to itself.
    if (name === 'docker' && verb === 'run' && mounts.length === 0) return false;
    this.mounts = mounts;
    for (const folder of valuesOf(options, /^(-w|--workdir)$/)) {
      if (this.pathOf(folder) === NOWHERE) mounts.push([posix.resolve('/', folder), this.cwd]);
      this.cwd = this.pathOf(folder);
    }
    if (this.does(command, input)) return true;
    // An image can be a program itself, such as composer:2.
    const program = valuesOf(options, /^--entrypoint$/)[0] ?? image.replace(/[:@][^/]*$/, '');
    return verb === 'run' && command.length > 0 && this.does([program, ...command], input);
  }

  private shell(args: string[], input?: string): boolean {
    const [file] = operandsOf(args, 'o O');
    const options = optionsBefore(file, args);
    if (options.some((one) => /^(-n|--version|--help)$/.test(one))) return false;
    if (options.some((one) => /^-\w*c$/.test(one))) return this.run(file ?? '', 'sh');
    // Nobody can tell what comes in from another program, such as curl.
    if (file === undefined || file === '-' || options.some((one) => /^-\w*s$/.test(one))) return input === undefined || this.run(input, 'sh');
    return this.script(file, 'sh');
  }

  private interpreter(first: string, name: string, args: string[], input?: string): boolean {
    const [option, values] = INTERPRETERS[name]!;
    const [file] = operandsOf(args, values);
    const options = optionsBefore(file, args);
    const code = options.findIndex((one) => option.test(one));
    // The module lies beside the program, such as pip in a venv.
    if (name === 'python' && file !== undefined && /^-\w*m$/.test(options.at(-1) ?? '')) return this.does([first.slice(0, first.lastIndexOf('/') + 1) + file, ...args.slice(options.length + 1)]);
    if (/^(ruby|perl)$/.test(name) && args.some((one) => /^-[0acdFglnpsStuUvwWX\d]*i/.test(one))) return this.touchHere(operandsOf(args, 'e E'));
    if (name === 'deno' && args[0] === 'eval') return this.code(args.slice(1).join('\n'), name);
    if (code !== -1) return this.code(args.slice(code + 1).join('\n'), name);
    if (options.some((one) => /^(-v|-V|--version|-h|--help|--check)$/.test(one))) return false;
    if (/^(bun|deno)$/.test(name) && !SCRIPT_FILE.test(file ?? '')) return this.tool(name, args);
    if (file === undefined || file === '-') return input === undefined ? file === '-' || args.length === 0 : this.code(input, name);
    if (posix.basename(file) in TASKS || /(^|\/)(node_modules|vendor\/bin)\//.test(file)) return this.does([posix.basename(file).replace(/\.[cm]?js$/, ''), ...args.slice(options.length + 1)]);
    return this.script(file, name) || (args.some((one) => REWRITES.test(one)) && this.touchHere([]));
  }

  /** A script outside the project is often written just to change it. What the ones in the project do is up to them. */
  private script(file: string, language = file.split('.').at(-1)!): boolean {
    const path = this.pathOf(file);
    if (path === NOWHERE || isWithin(this.root, path)) return false;
    const text = this.scripts.has(path) ? this.scripts.get(path) : this.place.read?.(this.places.native(path))?.replace(/^\uFEFF/, '');
    // Nobody can tell what this one does, such as one that curl just brought.
    if (text == null) return true;
    if (/^(ps1|bat|cmd)$/i.test(language)) return this.run(text, /^ps1$/i.test(language) ? 'powershell' : 'cmd');
    return /^(ba|z)?sh$/.test(language) || /^#!.*\b(ba|z|da|k)?sh\b/.test(text) ? this.run(text, 'sh') : this.code(text, language);
  }

  /** Python, JavaScript and the like. */
  code(source: string, language = ''): boolean {
    const { windows } = this.places;
    const paths = windows ? /(?:\b[rfbuRFBU]{1,2})?(['"`])((?:~|\/|[A-Za-z]:[\\/])[^'"`\n]*)\1/g : /(?:\b[rfbuRFBU]{1,2})?(['"`])((?:~|\/)[^'"`\n]*)\1/g;
    const known = withNames(source.replace(paths, (all, _quote, path: string) => (this.matters(path) ? all : 'TEMP')));
    // In a folder for temporary files, only code that names another place can change something else.
    const free = !this.matters('.') && !(windows ? /(['"`])([~/]|[a-z]:[\\/])|\bhome|\benv/i : /(['"`])[~/]|\bhome|\benv/i).test(known);
    if (!free && WRITES_IN_CODE.some((pattern) => pattern.test(known))) return true;
    const runs = EXEC_BUILT_IN.has(language) || RUNNING_MODULES.test(source);
    for (const { index, 0: start, 1: word } of source.matchAll(RUNS_IN_CODE)) {
      if (!runs && /^(exec|run|call)$/.test(word!)) continue;
      const rest = source.slice(index + start.length, index + start.length + 2000);
      const list = /^\[([^\]]*)\]/.exec(rest) ?? (windows ? /^(?=['"`][\w./\\: -]+['"`]\s*,\s*\[)([^\]]*)\]/ : /^(?=['"`][\w./-]+['"`]\s*,\s*\[)([^\]]*)\]/).exec(rest);
      const text = list ? list[1]! : (/^(?:[rfbuRFBU]{1,2})?('{3}|"{3}|['"`])(?:\\[^]|(?!\1)[^\\])*\1/.exec(rest)?.[0] ?? '');
      // In Python's r'…' a backslash is just that.
      const strings = [...text.matchAll(/([rfbuRFBU]{0,2})('{3}|"{3}|['"`])((?:\\[^]|(?!\2)[^\\])*)\2/g)]
        .map(([, how, , said]) => (/r/i.test(how!) ? said! : said!.replace(windows ? /\\(["'`\\])/g : /\\(.)/g, '$1')).replace(/\$?\{[^}]*\}/g, UNKNOWN));
      // Languages hand a whole command to the system's own shell.
      if (this.apart(() => (list ? this.does(strings.map((one) => this.places.word(one))) : this.run(strings[0] ?? '', windows ? 'cmd' : 'sh')))) return true;
    }
    return false;
  }

  /** Whether an awk program prints to a file. */
  private printsToFile(program: string): boolean {
    let bare = program.replace(/"((?:[^"\\\n]|\\.)*)"/g, (_all, text: string) => (this.matters(text) ? '""' : 'TEMP'));
    // A comparison always stands in brackets there.
    for (let level = 0; level < 5; level++) bare = bare.replace(/\([^()]*\)/g, ' _ ');
    return /(?<!\/)\bprintf?\b[^;}\n>]{0,500}>(?!>?\s*TEMP)/.test(bare);
  }

  private finds(args: string[]): boolean {
    const start = args.slice(0, args.findIndex((one) => /^[-(!]/.test(one)) >>> 0).filter(Boolean);
    const from = start.find((one) => this.matters(one)) ?? start[0] ?? '.';
    if (args.includes('-delete')) return this.touch([from]);
    if (this.touch(valuesOf(args, /^-f(print0?|printf|ls)$/))) return true;
    const at = args.findIndex((one) => /^(-exec|-execdir|-ok|-okdir|-x|-X|--exec|--exec-batch)$/.test(one));
    if (at === -1) return false;
    const end = args.findIndex((one, i) => i > at && (one === ';' || one === '+'));
    const run = args.slice(at + 1, end === -1 ? undefined : end);
    const found = `${from}/${UNKNOWN}`;
    const command = run.map((one) => one.replaceAll('{}', found));
    return this.does(run.some((one) => one.includes('{')) ? command : [...command, found]) || (end !== -1 && this.finds([from, ...args.slice(end + 1)]));
  }

  private tar(args: string[]): boolean {
    const [mode = ''] = args;
    const letters = (/^-?\w+$/.test(mode) ? mode : '') + args.slice(1).filter((one) => /^-\w+$/.test(one)).join('');
    const has = (letter: string, long: string) => letters.includes(letter) || args.some((one) => one.startsWith(`--${long}`));
    const file = [...valuesOf(args, /^(-\w*f|--file)$/), ...(/^\w*f\w*$/.test(mode) ? [args[1] ?? '-'] : [])][0] ?? '-';
    if (has('t', 'list')) return false;
    if (has('x', 'extract') || args.includes('--get')) return !has('O', 'to-stdout') && this.touchHere(valuesOf(args, /^(-\w*C|--directory)$/));
    return (has('c', 'create') || has('r', 'append') || has('u', 'update')) && file !== '-' && this.touch([file]);
  }

  private curl(args: string[]): boolean {
    const targets: string[] = [];
    for (let i = 0; i < args.length; i++) {
      const one = args[i]!;
      if (/^--(output|dump-header|cookie-jar|trace|trace-ascii)$/.test(one)) targets.push(args[++i] ?? '');
      else if (/^--(remote-name|remote-name-all)$/.test(one)) targets.push('.');
      else if (/^-[^-]/.test(one)) {
        // Letters can share a dash, and the first one that takes a value gets the rest.
        const value = one.slice(1).search(/[AbcCdDeEFhHKmoPQrTuUwxXyYz]/) + 1;
        if (one.slice(0, value === 0 ? undefined : value).includes('O')) targets.push('.');
        if (value === 0) continue;
        const rest = one.slice(value + 1) || args[++i] || '';
        if ('oDc'.includes(one[value]!)) targets.push(this.orNowhere(rest));
      }
    }
    return this.touch(targets.filter((one) => one !== '-'));
  }

  /** What only changes git's own records, such as a commit, goes ahead. */
  private gitCommand([name = '', ...args]: string[]): boolean {
    const has = (option: RegExp) => args.some((one) => option.test(one));
    const given = operandsOf(args, 'b B c C m s X o P strategy source create prefix');
    const here = () => this.touchHere([]);
    if (has(/^(--help|-h)$/)) return false;
    switch (name) {
      case 'apply':
        return !has(/^--(check|stat|numstat|summary|cached)$/) && here();
      case 'checkout':
      case 'co':
      case 'switch':
        // A new branch from here leaves every file as it is.
        return !(has(/^(-b|-B|-c|-C|--create)$/) && given.length === 0) && args.length > 0 && here();
      case 'restore':
        return !(has(/^(-S|--staged)$/) && !has(/^(-W|--worktree|-SW|-WS)$/)) && here();
      case 'reset':
        return has(/^--(hard|merge|keep)$/) && here();
      case 'clean':
      case 'rm':
      case 'mv':
        return !has(/^(-\w*n\w*|--dry-run|--cached)$/) && here();
      case 'stash':
        return !/^(list|show|create|store)$/.test(args[0] ?? '') && here();
      case 'worktree':
        return /^(add|remove|move)$/.test(args[0] ?? '') && this.touch(given.slice(1, args[0] === 'move' ? 3 : 2));
      case 'submodule':
        return args[0] === 'foreach' ? this.run(args.slice(1).filter((one) => !one.startsWith('--')).join(' ')) : /^(add|update|deinit|init|sync|absorbgitdirs|set-url|set-branch)$/.test(given[0] ?? '') && here();
      case 'subtree':
        return /^(add|pull|merge)$/.test(given[0] ?? '') && here();
      case 'clone':
        return this.touchHere(operandsOf(args, 'b branch depth o origin c config reference j').slice(1));
      case 'bisect':
        return !/^(log|view|visualize|terms)$/.test(args[0] ?? 'log') && here();
      case 'lfs':
        return (/^(pull|checkout|migrate|install|untrack)$/.test(args[0] ?? '') || (args[0] === 'track' && args.length > 1)) && here();
      case 'sparse-checkout':
        return !/^(list|check-rules)$/.test(args[0] ?? 'list') && here();
      case 'format-patch':
        return !has(/^--stdout$/) && this.touchHere(valuesOf(args, /^(-o|--output-directory)$/));
      case 'archive':
        return this.touch(valuesOf(args, /^(-o|--output)$/));
      case 'cliff':
        return has(/^(-o|--output|-p|--prepend)(=|$)/) && here();
      case 'bundle':
        return args[0] === 'create' && this.touch(given.slice(1, 2));
      case 'am':
      case 'merge':
      case 'rebase':
      case 'pull':
      case 'revert':
      case 'cherry-pick':
      case 'checkout-index':
      case 'read-tree':
      case 'filter-branch':
      case 'filter-repo':
      case 'mergetool':
      case 'merge-file':
        return here();
      default:
        return this.touch(valuesOf(args, /^--output$/));
    }
  }
}

/** Reads the names that some code gives to temporary paths. Only names that keep what they stand for count. */
function withNames(code: string): string {
  const names = new Set([...code.matchAll(/(?:\bconst (\w+)|\b([A-Z][A-Z\d_]*))\s*=\s*TEMP\s*(?:;|$)/gm)].map(([, one, other]) => one ?? other!));
  for (const [, name] of code.matchAll(/\b(\w+)\s*=(?![=>]|\s*TEMP\s*(?:;|$))/gm)) names.delete(name!);
  if (names.size === 0) return code;
  const read = code.replace(/(?:\b[fF])?(['"`])\$?\{(\w+)\}[^'"`\n]*\1|\b\w+\b/g, (all, _quote, start?: string) => (names.has(start ?? all) ? 'TEMP' : all));
  return read.replace(/\b(?:\w+\.)*join\(\s*TEMP\s*,[^()\n]*\)/g, 'TEMP');
}

const PARAMETER = /^-([a-z]+)(?::([^]*))?$/i;
/**
 * The words behind a cmdlet: by the names of its parameters, of which the first letters are enough, and those that are left. `takes` are the
 * parameters that work without their name, in order.
 */
function bind(args: string[], takes: string): { named: Map<string, string>; given: string[]; looks: boolean } {
  const named = new Map<string, string>();
  const given: string[] = [];
  const order = takes.replaceAll('*', '').split(' ').filter(Boolean);
  let looks = false;
  for (let i = 0; i < args.length; i++) {
    const [, option, value] = PARAMETER.exec(args[i]!) ?? [];
    if (option === undefined) {
      given.push(args[i]!);
      continue;
    }
    const start = option.toLowerCase();
    // Any path goes by these names too.
    const full = order.find((one) => one.startsWith(start)) ?? (/^(lit|psp|lp$|pa(t|th)?$)/.test(start) ? (order[0] ?? 'path') : (SWITCHES.find((one) => start !== 'verb' && one.startsWith(start)) ?? start));
    if (/^(wh\w*|wi)$/.test(start)) looks = value === undefined;
    // A value that looks like a parameter is one, such as the next one behind a switch that isn't in the list.
    else if (!SWITCHES.includes(full)) {
      const one = value ?? (PARAMETER.test(args[i + 1] ?? '') ? '' : (args[++i] ?? ''));
      // Only a table can name one twice, such as when a line further down changes it. Then it can be either.
      named.set(full, named.has(full) ? `${named.get(full)}${LIST}${one}` : one);
    }
  }
  for (const one of order) if (!named.has(one) && given.length > 0) named.set(one, given.shift()!);
  return { named, given, looks };
}

/** Writes a command for Windows' old command prompt the way that PowerShell would, as far as that matters here. */
function fromCmd(text: string): string {
  const bare = text
    .replace(/^[ \t]*(?:(?:::|rem\b|:\w).*|@+)/gim, '')
    .replace(/\bif\s+(?:\/i\s+)?(?:not\s+)?(?:(?:exist|defined|errorlevel)\s+(?:"[^"]*"|\S+)|(?:"[^"]*"|[^\s"]+)\s*(?:==|\b(?:equ|neq|lss|leq|gtr|geq)\b)\s*(?:"[^"]*"|\S+))/gi, '')
    .replace(/\bfor\s+(?:\/[a-z]\s+(?:(?:"[^"]*"|[^\s"%(/]\S*)\s+)?)*%%?\w\s+in\s*\([^)]*\)\s*do\b/gi, '')
    .replace(/(^|[\n&|(]|\belse\b)[ \t]*@+/gi, '$1 ')
    .replace(/%%?(\w)\b(?!%)/g, '$$_')
    .replace(/%(\w+)%/g, '$${env:$1}')
    .replace(/\bstart\s+(?:"[^"]*"\s+)?(?:\/\w+\s+)*/gi, '')
    .replace(/\bcall\s+/gi, '');
  // Only outside of quotes, where a > needs no space in front of it, options start with a slash, and ' and # are just signs.
  const part = (one: string) =>
    one
      .replace(/\^([^])|(['#])/g, (_all, escaped?: string, sign?: string) => `\`${escaped ?? sign}`)
      .replace(/(?<![\s>&`]|(?:^|[\s&|(])\d)>/g, ' >')
      .replace(/\b(?:del|erase|rd|rmdir|copy|move|mklink|cd|chdir|dir)\b[^&|\n]*/gi, (all) => all.replace(/(?<=\s|\/\w)\/[a-z?][\w-]*(?::\S*)?/gi, ''));
  // A program can stand in quotes there. PowerShell needs an & to run it.
  // To Git Bash behind -c, ' is a quote after all.
  const parts = bare.split(/("[^"\n]*"|(?<=\s-\w*c[ \t]+)'[^'\n]*')/);
  const starts = (i: number) => /(?:^|[\n&|(]|\b(?:do|else))[ \t]*$/i.test(parts[i - 1]!) && (i === 1 || parts[i - 1] !== '');
  return parts.map((one, i) => (i % 2 === 0 ? part(one) : starts(i) ? `& ${one}` : one)).join('');
}

/** Text that is known. What nobody can read is held. */
function known(text: string | undefined): string {
  if (text === undefined || text.includes(UNKNOWN)) throw new Error('Not known');
  return text;
}

/** The entry for a program, or for the subcommand that its words start with, and what follows. */
function entryOf<T>(table: Record<string, T>, name: string, args: string[]): { key: string; entry: T; rest: string[] } | undefined {
  for (const length of [2, 1, 0]) {
    const key = [name, ...args.slice(0, length)].join(' ');
    if (Object.hasOwn(table, key)) return { key, entry: table[key]!, rest: args.slice(length) };
  }
  return undefined;
}

const setsVariables = (words: string[]) => SETS_VARIABLES.test(words.slice(0, 3).join(' '));
const rewrites = (script: string) => REWRITING_END.test(script) || (REWRITING_SCRIPT.test(script) && !CHECKING_SCRIPT.test(script));

/** The first two words, as long as no option comes before them. */
const leading = (args: string[]) => args.slice(0, Math.min(2, args.findIndex((one) => one.startsWith('-')) >>> 0));
const runsTests = (name: string, args: string[]) => [name, ...leading(args)].some((one) => TESTS.test(one));

/** Whether this is one of the tasks in the list: its first word, or the first two. */
function isTask(name: string, args: string[]): boolean {
  if (!Object.hasOwn(TASKS, name)) return false;
  const [first = '', second = ''] = operandsOf(args, VALUES[name]).map((one) => one.toLowerCase());
  return TASKS[name]!.split(' ').some((task) => {
    const [start, end] = task.split('*') as [string, string?];
    return [first, `${first}:${second}`].some((one) => (end === undefined ? one === start : one.startsWith(start) && one.endsWith(end)));
  });
}

/** Moves options from before the subcommand to behind it, such as in `pnpm -w add` and `cargo +nightly fmt`. */
function subcommandFirst(args: string[], values: string): string[] {
  const all = args[0]?.startsWith('+') ? args.slice(1) : args;
  const [first, ...rest] = afterOptions(all, values);
  return first === undefined ? all : [first, ...all.slice(0, all.length - rest.length - 1), ...rest];
}

/** The folders that a container shares with this computer: where they are in there, and here. */
function mountsOf(options: string[]): [inside: string, here: string][] {
  const long = valuesOf(options, /^--mount$/).map((one) => [/(?:^|,)(?:source|src)=([^,]*)/.exec(one)?.[1], /(?:^|,)(?:target|dst|destination)=([^,]*)/.exec(one)?.[1]]);
  // The place in the container comes behind a colon, but so does what follows the letter of a drive.
  const short = valuesOf(options, /^(-v|--volume)$/).map((one) => one.split(/(?<!^[a-z]):/i));
  return [...short, ...long].flatMap(([here = '', inside]) => (inside && /^([.~/\0]|[a-z]:)/i.test(here) ? [[inside, here]] : []));
}

/** The words that aren't options. `values` are the options that the next word belongs to. */
function operandsOf(args: string[], values = ''): string[] {
  const takes = new Set(values.split(' ').filter(Boolean).map((one) => (one.length === 1 ? `-${one}` : `--${one}`)));
  const found: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const one = args[i]!;
    if (one === '--') return [...found, ...args.slice(i + 1)];
    if (takes.has(one)) i++;
    else if (one !== '' && (one === '-' || !one.startsWith('-'))) found.push(one);
  }
  return found;
}

/** Everything from the first word that isn't an option. */
function afterOptions(args: string[], values: string): string[] {
  const takes = new Set(values.split(' ').filter(Boolean).flatMap((one) => [`-${one}`, `--${one}`]));
  let at = 0;
  while (args[at]?.startsWith('-') && args[at] !== '--') at += takes.has(args[at]!) ? 2 : 1;
  return args.slice(args[at] === '--' ? at + 1 : at);
}

/** The options of a program that runs a file. What comes behind the file is up to that. */
const optionsBefore = (file: string | undefined, args: string[]) => (file === undefined ? args : args.slice(0, args.indexOf(file)));

/** What stands after an option, or after its equals sign. A dash there means the output or the input of the program. */
function valuesOf(args: string[], option: RegExp): string[] {
  return args.flatMap((one, i) => {
    const [name, value] = [one.split('=')[0]!, one.includes('=') && one.startsWith('-') ? one.slice(one.indexOf('=') + 1) : args[i + 1]];
    return option.test(name) && value !== undefined ? [value === '-' ? NOWHERE : value] : [];
  });
}
