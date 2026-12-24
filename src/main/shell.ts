import { homedir, tmpdir } from 'node:os';
import { basename, resolve } from 'node:path';
import {
  ALWAYS, BUILDS, CHANGES, CHANGES_DATABASE, CHECKING_SCRIPT, COMPRESSES, CONTAINER_VALUES, COPIES, EXEC_BUILT_IN, GENERATES, INTERPRETERS, LASTS, LOOKS, ONLY_LOOKS, OUTPUT, READS, REWRITES,
  REWRITING_END, REWRITING_SCRIPT, RUNNING_MODULES, RUNS_IN_CODE, RUNS_SCRIPTS, RUNS_TASKS, SAME, SCRIPT_FILE, SETS_VARIABLES, SHELLS, SUBCOMMAND, TARGETS, TASKS, TESTS, UPDATES_TESTS,
  UPDATING_VARIABLE, VALUES, WITH, WITHOUT, WRAPS, WRITES_IN_CODE,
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
}

export const changesFiles = (command: string, place: Place) => judged(() => new Shell(place).run(command));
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
/** Stands for every place that isn't a file on this computer. */
const NOWHERE = '/dev/null';
const DEVICE = /^\/dev\/(null|stdout|stderr|stdin|tty|fd\/\d*|(tcp|udp)\/.+)$/;
/** On a Mac these two are links. */
const plain = (path: string) => path.replace(/^\/private(?=\/(tmp|var)(\/|$))/, '');
const isWithin = (folder: string, path: string) => path === folder || path.startsWith(folder.endsWith('/') ? folder : `${folder}/`);
const isTemporary = (path: string) => /^(\/var)?\/tmp(\/|$)|^\/var\/folders\/[^/]+\/[^/]+(\/|$)/.test(path) || isWithin(plain(tmpdir()), path);

const FOLDER = /^(-C|--(directory|dir|cwd))$/;
const PROJECT_FOLDER = /^(-C|--(directory|dir|cwd|prefix|project|working-dir))$/;

class Shell {
  private readonly root: string;
  private cwd: string;
  private readonly variables = new Map<string, string>();
  /** What the command itself writes to files that are free to use. Null when nobody can tell. */
  private readonly scripts = new Map<string, string | null>();
  /** In a container, the folders of this computer that it can see: where they are in there, and here. */
  private mounts: [inside: string, here: string][] | undefined;
  /** How many scripts run each other here, and how many programs do. */
  private depth = 0;
  private nested = 0;

  constructor(private readonly place: Place) {
    this.root = plain(place.root);
    this.cwd = plain(place.cwd);
  }

  run(text: string): boolean {
    if (++this.depth > 8) return true;
    const changes = this.runAll(parse(text));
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

  private runOne({ words, writes, input, from }: Command): boolean {
    const inside = [...words, ...writes, ...(input ? [input] : [])].flat();
    for (const piece of inside) if (typeof piece === 'object' && 'script' in piece && this.apart(() => this.runAll(piece.script))) return true;
    const targets = writes.map((word) => this.expand(word));
    const printed = from && this.outputOf([from]);
    const text = input ? this.expand(input) : printed?.includes(UNKNOWN) ? undefined : printed;
    const all = words.map((word) => this.expand(word));

    // These two write just the text that they are given, so a script made this way can be read.
    const passes = text !== undefined && (all[0] === 'tee' || /^cat( -)?$/.test(all.join(' ')));
    const written = passes ? [...targets, ...operandsOf(all.slice(1))].map((one) => this.pathOf(one)) : [];
    const before = written.map((path) => this.scripts.get(path) ?? '');
    if (this.touch(targets) || this.does(all, text)) return true;
    written.forEach((path, i) => this.scripts.set(path, `${before[i]}${text}\n`));
    return false;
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
    return word.map((piece) => (typeof piece === 'string' ? piece : 'variable' in piece ? this.valueOf(piece.variable) : this.outputOf(piece.script))).join('');
  }

  private valueOf(name: string): string {
    return this.variables.get(name) ?? { HOME: homedir(), PWD: this.cwd, TMPDIR: plain(tmpdir()), CLAUDE_PROJECT_DIR: this.root }[name] ?? UNKNOWN;
  }

  private outputOf([command, ...others]: Item[]): string {
    if (typeof command !== 'object' || others.length > 0) return UNKNOWN;
    const words = command.words.map((word) => this.expand(word));
    if (words[0] === 'mktemp') return `${plain(tmpdir())}/${UNKNOWN}`;
    if (words[0] === 'pwd') return this.cwd;
    if (words.join(' ') === 'git rev-parse --show-toplevel') return this.root;
    if (words[0] === 'cat' && words.length === 1 && command.input) return this.expand(command.input);
    if (setsVariables([nameOf(words[0] ?? ''), ...words.slice(1)])) return '';
    return UNKNOWN;
  }

  /** The whole path on this computer. A part of it can be unknown, or all of it. */
  private pathOf(target: string): string {
    let path = target.replace(/^~(?=\/|$)/, homedir());
    const mount = this.mounts?.find(([inside]) => isWithin(inside, path));
    if (mount) path = `${mount[1]}/${path.slice(mount[0].length)}`;
    else if (this.mounts && path.startsWith('/')) return NOWHERE;
    else if (!path.startsWith('/') && !path.startsWith(UNKNOWN)) path = `${this.cwd}/${path}`;
    // Next to something unknown, a step up can lead anywhere.
    if (path.startsWith(UNKNOWN) || (path.includes(UNKNOWN) && /(^|\/)\.\.(\/|$)/.test(path))) return UNKNOWN;
    return plain(resolve(path));
  }

  /** Whether this is more than a temporary file. */
  private matters(target: string): boolean {
    const path = this.pathOf(target);
    if (path === UNKNOWN) return true;
    // Nobody can tell what a variable holds, but the folder before it says enough.
    const known = path.split(UNKNOWN)[0]!;
    if (isWithin(this.root, known) || isWithin(known, this.root)) return true;
    return !this.place.near && !isTemporary(known) && !DEVICE.test(known);
  }

  /** The same for files that the command writes to or removes. */
  private touch(targets: string[]): boolean {
    for (const target of targets) this.scripts.set(this.pathOf(target), null);
    return targets.some((target) => this.matters(target));
  }

  /** Whether these paths, or else the folder it runs in, are more than temporary. */
  private touchHere = (targets: string[]) => this.touch(targets.length > 0 ? targets : ['.']);

  /** What one program does with the words after its name. */
  private does(command: string[], input?: string): boolean {
    let at = 0;
    // Such as in `function f {` and `time {`.
    while (command[at] === '{') at++;
    for (let value; (value = /^(\w+)\+?=([^]*)$/.exec(command[at] ?? '')); at++) this.variables.set(value[1]!, value[2]!);
    if (at >= command.length) return false;
    const [first, ...rest] = command.slice(at) as [string, ...string[]];
    // A variable can hold a program together with its first words. The name of a file with a space in it mostly comes with its folder.
    if (/^[^/~.]\S*\s/.test(first)) return rest.length === 0 ? this.run(first) : this.does([...first.trim().split(/\s+/), ...rest], input);
    if (first.includes(UNKNOWN) && basename(first).includes(UNKNOWN)) return true;
    const name = nameOf(first);
    const args = Object.hasOwn(VALUES, name) ? subcommandFirst(rest, VALUES[name]!) : rest;
    if (command.slice(0, at).some((one) => UPDATING_VARIABLE.test(one)) && runsTests(name, args)) return this.touchHere([]);
    const judge = () => this.program(first, name, args, input);
    return LASTS.has(name) ? judge() : this.apart(judge);
  }

  private program(first: string, name: string, args: string[], input?: string): boolean {
    const has = (option: RegExp) => args.some((one) => option.test(one));
    const operands = (values = '') => operandsOf(args, values);
    const given = operands();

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
        this.cwd = plain(this.place.cwd);
        return false;
      case 'eval':
        return this.run(args.join(' '));
      case 'trap':
        return this.run(given[0] ?? '');
      case 'source':
      case '.': {
        // A file that someone keeps, such as nvm.sh, mostly defines functions that don't run here.
        const path = this.pathOf(given[0] ?? NOWHERE);
        return (isTemporary(path) || this.scripts.has(path)) && this.script(given[0]!, 'sh');
      }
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
    const mounts = mountsOf(options).map(([inside, here]): [string, string] => [resolve(inside), this.pathOf(here)]);
    // Without a folder of this computer, a new container keeps everything to itself.
    if (name === 'docker' && verb === 'run' && mounts.length === 0) return false;
    this.mounts = mounts;
    for (const folder of valuesOf(options, /^(-w|--workdir)$/)) {
      if (this.pathOf(folder) === NOWHERE) mounts.push([resolve(folder), this.cwd]);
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
    if (options.some((one) => /^-\w*c$/.test(one))) return this.run(file ?? '');
    // Nobody can tell what comes in from another program, such as curl.
    if (file === undefined || file === '-' || options.some((one) => /^-\w*s$/.test(one))) return input === undefined || this.run(input);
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
    if (basename(file) in TASKS || /(^|\/)(node_modules|vendor\/bin)\//.test(file)) return this.does([basename(file).replace(/\.[cm]?js$/, ''), ...args.slice(options.length + 1)]);
    return this.script(file, name) || (args.some((one) => REWRITES.test(one)) && this.touchHere([]));
  }

  /** A script outside the project is often written just to change it. What the ones in the project do is up to them. */
  private script(file: string, language = file.split('.').at(-1)!): boolean {
    const path = this.pathOf(file);
    if (path === NOWHERE || isWithin(this.root, path)) return false;
    const text = this.scripts.has(path) ? this.scripts.get(path) : this.place.read?.(path);
    // Nobody can tell what this one does, such as one that curl just brought.
    if (text == null) return true;
    return /^(ba|z)?sh$/.test(language) || /^#!.*\b(ba|z|da|k)?sh\b/.test(text) ? this.run(text) : this.code(text, language);
  }

  /** Python, JavaScript and the like. */
  code(source: string, language = ''): boolean {
    const known = withNames(source.replace(/(?:\b[rfbuRFBU]{1,2})?(['"`])((?:~|\/)[^'"`\n]*)\1/g, (all, _quote, path: string) => (this.matters(path) ? all : 'TEMP')));
    // In a folder for temporary files, only code that names another place can change something else.
    const free = !this.matters('.') && !/(['"`])[~/]|\bhome|\benv/i.test(known);
    if (!free && WRITES_IN_CODE.some((pattern) => pattern.test(known))) return true;
    const runs = EXEC_BUILT_IN.has(language) || RUNNING_MODULES.test(source);
    for (const { index, 0: start, 1: word } of source.matchAll(RUNS_IN_CODE)) {
      if (!runs && /^(exec|run|call)$/.test(word!)) continue;
      const rest = source.slice(index + start.length, index + start.length + 2000);
      const list = /^\[([^\]]*)\]/.exec(rest) ?? /^(?=['"`][\w./-]+['"`]\s*,\s*\[)([^\]]*)\]/.exec(rest);
      const text = list ? list[1]! : (/^f?('{3}|"{3}|['"`])(?:\\[^]|(?!\1)[^\\])*\1/.exec(rest)?.[0] ?? '');
      const strings = [...text.matchAll(/f?('{3}|"{3}|['"`])((?:\\[^]|(?!\1)[^\\])*)\1/g)].map((one) => one[2]!.replace(/\\(.)/g, '$1').replace(/\$?\{[^}]*\}/g, UNKNOWN));
      if (this.apart(() => (list ? this.does(strings) : this.run(strings[0] ?? '')))) return true;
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
        if ('oDc'.includes(one[value]!)) targets.push(rest);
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

/** The program behind a path, a version or another name, such as prettier for node_modules/.bin/prettier@3. */
function nameOf(first: string): string {
  const full = first.replace(/^(npm|jsr):|(?<=[^/])@[^/]*$/g, '');
  const bare = basename(full);
  for (const one of [full, bare]) if (Object.hasOwn(SAME, one)) return SAME[one]!;
  return /^python[\d.]*$/.test(bare) ? 'python' : bare.toLowerCase();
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
  return [...valuesOf(options, /^(-v|--volume)$/).map((one) => one.split(':')), ...long].flatMap(([here = '', inside]) => (inside && /^[.~/\0]/.test(here) ? [[inside, here]] : []));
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
