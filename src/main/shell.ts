import { homedir, tmpdir } from 'node:os';
import { basename, resolve } from 'node:path';
import { parse, type Command, type Item, type Word } from './shellParser';

/**
 * Tells whether a shell command changes files, so that AIDE can hold it until the reader has seen it. It knows the usual
 * programs and errs on the side of a pause, which costs one extra Next. What it can't see is what a script in the project
 * does, such as `npm run build`.
 */

interface Place {
  /** The folder that the command runs in. */
  cwd: string;
  root: string;
  /** Reads a small script that lies outside the project. */
  read?: (path: string) => string | null;
}

export function changesFiles(command: string, place: Place): boolean {
  try {
    return new Shell(place).run(command);
  } catch {
    return true;
  }
}

const words = (list: string) => new Set(list.split(' '));

/** Stands for text that only the shell knows, such as a variable. */
const UNKNOWN = '\0';
const DEVICE = /^\/dev\/(null|stdout|stderr|stdin|tty|fd\/\d+)$/;
/** On a Mac these two are links. */
const plain = (path: string) => path.replace(/^\/private(?=\/(tmp|var)(\/|$))/, '');
const isWithin = (folder: string, path: string) => path === folder || path.startsWith(folder.endsWith('/') ? folder : `${folder}/`);
const isTemporary = (path: string) => /^(\/var)?\/tmp(\/|$)|^\/var\/folders\/[^/]+\/[^/]+(\/|$)/.test(path) || isWithin(plain(tmpdir()), path);

/** Programs that only read or print, whatever else stands in the command. */
const READS = words(
  'echo printf cat ls grep egrep fgrep rg ag ack head tail less more wc diff cmp comm jq test [ : true false which type whereis pwd date stat file du df ps kill sleep man tr cut uniq column basename dirname realpath readlink printenv uname whoami id hostname lsof nl od hexdump strings md5 md5sum shasum sha256sum cksum seq expr read return exit break continue shift set unset shopt alias hash ulimit umask wait jobs history open say ping dig host nslookup ssh tmux',
);
/** Programs that change the files they are given, and their options that take a value. */
const CHANGES: Record<string, string> = {
  ...Object.fromEntries('rm rmdir unlink trash del rd ren mv rename mmv tee sponge dos2unix unix2dos mkfifo ed ex vi vim nvim nano emacs mogrify svgo venv virtualenv'.split(' ').map((name) => [name, ''])),
  ...{ shred: 'n s', truncate: 's r', touch: 't d r', mkdir: 'm' },
  ...Object.fromEntries(
    'remove-item move-item copy-item rename-item new-item set-content add-content clear-content out-file tee-object expand-archive compress-archive set-itemproperty'.split(' ').map((name) => [name, '']),
  ),
};
/** Programs that write to the last file they are given. */
const COPIES: Record<string, string> = { cp: '', ln: '', install: 'm o g', rsync: 'e', ditto: '', scp: 'P i o', convert: '', magick: '', ffmpeg: 'i f c vf ss t', pdftotext: 'f l' };
const COMPRESSES = words('gzip gunzip bzip2 bunzip2 xz unxz zstd unzstd');

/** Programs that run another one: their options that take a value, and how many words come before the other program. */
const WRAPS: Record<string, [values: string, skip?: number]> = {
  sudo: ['u g h p C T'],
  doas: ['u C'],
  env: ['u C S'],
  'cross-env': [''],
  nohup: [''],
  time: ['f o'],
  timeout: ['k s', 1],
  nice: ['n'],
  ionice: ['c n p'],
  stdbuf: ['i o e'],
  caffeinate: ['t w'],
  setsid: [''],
  exec: ['a'],
  builtin: [''],
  command: [''],
  xcrun: ['sdk toolchain'],
  corepack: [''],
  arch: ['arch'],
  npx: ['p package'],
  pnpx: ['p package'],
  bunx: ['p package'],
  uvx: ['from with python p'],
  'npm exec': ['p package w workspace'],
  'npm x': ['p package w workspace'],
  'pnpm exec': ['filter F'],
  'pnpm dlx': ['package'],
  'yarn exec': [''],
  'yarn dlx': ['p package'],
  'bun x': ['p package'],
  'uv run': ['with python p extra group with-requirements'],
  'uv tool run': ['from with python p'],
  'poetry run': [''],
  'pipenv run': [''],
  'pdm run': [''],
  'hatch run': ['e'],
  'rye run': [''],
  'bundle exec': [''],
  'rbenv exec': [''],
  'direnv exec': ['', 1],
  'mise exec': [''],
  'mise x': [''],
  'dotenvx run': ['f'],
  'doppler run': ['p c'],
  'op run': ['env-file'],
};

/** What installs or removes packages, creates files from a template, or rewrites code. */
const TASKS: Record<string, string> = {
  npm: 'install i in add ci clean-install a remove rm r un uninstall unlink link ln update up upgrade dedupe ddp prune init create innit version pkg:set pkg:delete pkg:fix audit:fix shrinkwrap install-test it',
  pnpm: 'install i add remove rm un uninstall unlink link ln update up upgrade dedupe prune init create import patch patch-commit patch-remove audit:fix fetch rebuild env approve-builds',
  yarn: 'install add remove up upgrade upgrade-interactive dedupe init create link unlink import set patch patch-commit version autoclean plugin',
  bun: 'install i add a remove rm update init create c link unlink patch',
  deno: 'install add remove uninstall init fmt upgrade',
  pip: 'install uninstall',
  uv: 'add remove sync lock init venv pip:install pip:uninstall pip:sync tool:install tool:uninstall version format',
  poetry: 'add remove install update init new lock sync version',
  pipenv: 'install uninstall update lock sync clean',
  pdm: 'add remove install update init lock sync',
  rye: 'add remove sync lock init fmt',
  conda: 'install remove update create env:create env:update env:remove',
  cargo: 'add remove rm new init update install uninstall fmt fix generate',
  go: 'get mod:tidy mod:init mod:edit mod:vendor fmt fix generate work:init work:use work:sync',
  gem: 'install uninstall update',
  bundle: 'install update add remove init lock clean',
  composer: 'install update require remove create-project init dump-autoload',
  pod: 'install update init deintegrate',
  brew: 'install uninstall remove rm upgrade reinstall link unlink bundle tap untap',
  apt: 'install remove purge upgrade autoremove',
  swift: 'package:init package:update package:resolve package:add-dependency package:add-target format',
  dotnet: 'new add remove format restore sln:add ef:migrations tool:install',
  mix: 'deps.get deps.update format new phx.new phx.gen.html phx.gen.schema phx.gen.context phx.gen.live phx.gen.json ecto.gen.migration',
  dart: 'pub:add pub:get pub:remove pub:upgrade create format',
  flutter: 'pub:add pub:get pub:remove pub:upgrade create format gen-l10n',
  terraform: 'fmt init',
  tofu: 'fmt init',
  helm: 'create',
  biome: 'init',
  ruff: 'format',
  zig: 'fmt init fetch',
  buf: 'generate format',
  sqlc: 'generate',
  taplo: 'fmt format',
  dprint: 'fmt init',
  ng: 'new n generate g add update',
  nx: 'generate g format:write format migrate add init import',
  nest: 'new n generate g add',
  rails: 'new generate g destroy d db:migrate db:rollback db:schema:dump app:update',
  prisma: 'init generate format migrate:dev migrate:reset db:pull',
  'drizzle-kit': 'generate pull introspect up',
  supabase: 'init migration:new db:pull db:diff functions:new',
  expo: 'install prebuild customize',
  'manage.py': 'startapp startproject makemigrations makemessages compilemessages',
  'django-admin': 'startapp startproject makemessages',
  alembic: 'init revision merge',
  shadcn: 'add init',
  'shadcn-ui': 'add init',
  storybook: 'init add upgrade automigrate',
  sb: 'init add upgrade',
  tailwindcss: 'init',
  husky: 'init install add',
  changeset: 'init add version',
  lerna: 'init version add import',
  gh: 'pr:checkout co repo:clone run:download release:download',
  'php-cs-fixer': 'fix',
  playwright: 'install',
};
/** Other names of the same programs. On a Mac, a g in front means the version that Linux has. */
const SAME: Record<string, string> = {
  ...Object.fromEntries('sed awk cp mv rm ln tar find xargs truncate split timeout touch mkdir chmod install dd'.split(' ').map((name) => [`g${name}`, name])),
  ...{ pip3: 'pip', mamba: 'conda', 'apt-get': 'apt', mawk: 'awk', nawk: 'awk', nodejs: 'node', fdfind: 'fd', bsdtar: 'tar', parallel: 'xargs', sg: 'ast-grep', ncu: 'npm-check-updates' },
};

/** Tools that change code only with one of these options. */
const WITH: Record<string, RegExp> = {
  prettier: /^(-w|--write)$/,
  eslint: /^--(fix|init)$/,
  biome: /^--(write|fix|apply|apply-unsafe)$/,
  yapf: /^(-i|--in-place)$/,
  autopep8: /^(-\w*i|--in-place)$/,
  autoflake: /^(-i|--in-place)$/,
  gofmt: /^-w$/,
  goimports: /^-w$/,
  gofumpt: /^-w$/,
  'clang-format': /^(-i|--i)$/,
  'swift-format': /^(-i|--in-place)$/,
  swiftlint: /^(--fix|autocorrect)$/,
  ktlint: /^(-F|--format)$/,
  'google-java-format': /^(-i|-r|--replace)$/,
  rubocop: /^(-a|-A|-x|--auto-?correct.*|--fix-layout)$/,
  shfmt: /^(-\w*w\w*|--write)$/,
  yq: /^(-\w*i\w*|--inplace|--in-place)$/,
  'ast-grep': /^(-U|--update-all)$/,
  codespell: /^(-\w*w\w*|--write-changes)$/,
  typos: /^(-w|--write-changes)$/,
  markdownlint: /^(-f|--fix)$/,
  'markdownlint-cli2': /^--fix$/,
  'npm-check-updates': /^(-\w*u\w*|--upgrade)$/,
  tsc: /^--init$/,
  vitest: /^(-u|--update.*)$/,
  jest: /^(-u|--updateSnapshot|--init)$/,
  playwright: /^(-u|--update-snapshots.*)$/,
  'graphql-codegen': /./,
};
/** Tools that change code unless one of these options says to only look. */
const WITHOUT: Record<string, RegExp> = {
  black: /^(--check|--diff|-c|-)$/,
  isort: /^(-c|--check.*|--diff|-)$/,
  rustfmt: /^--check$/,
  swiftformat: /^--(lint|dryrun)$/,
  stylua: /^(--check|-)$/,
  nixfmt: /^(-c|--check)$/,
  pint: /^--test$/,
  pyupgrade: /^-$/,
  jscodeshift: /^(-d|--dry.*)$/,
  'pre-commit': /^(install|uninstall|autoupdate|clean|gc|--version)$/,
  'lint-staged': /^--diff$/,
  protoc: /^--version$/,
  degit: /^$/,
  tiged: /^$/,
  sd: /^(-p|--preview)$/,
};
const ONLY_LOOKS = /^(--help|-h|--version|--dry-run|--check|--check-formatted|--verify-no-changes|--diff|-check|--set-exit-if-changed|--output=none|--output=show)$/;
/** For a program that isn't in any of the lists. */
const REWRITES = /^--(write|fix|autofix|in-?place|update-snapshots?)(=(?!false)|$)/;
/** Names of scripts that people give to what rewrites their code. */
const REWRITING_SCRIPT = /(^|[:_.-])(fix|format|fmt|prettify|write|codegen|generate|gen|scaffold|install)($|[:_.-])/i;
const CHECKING_SCRIPT = /(^|[:_.-])(check|verify|dry|diff|ci|test|lint-?only)($|[:_.-])/i;

const SHELLS = words('sh bash zsh dash ksh fish');
const INTERPRETERS: Record<string, RegExp> = {
  python: /^-\w*c$/,
  node: /^(-e|-p|-pe|--eval|--print)$/,
  deno: /^$/,
  bun: /^(-e|--eval|-p|--print)$/,
  tsx: /^(-e|--eval|-p|--print)$/,
  ruby: /^-\w*e$/,
  perl: /^-\w*[eE]$/,
  php: /^-r$/,
  osascript: /^-e$/,
};
const SCRIPT_FILE = /\.(sh|bash|zsh|py|[cm]?[jt]s|rb|pl|php)$/;

/** How common languages change files. TEMP is a path that is free to use. */
const WRITES_IN_CODE = [
  /\b(?:writeFile|appendFile|writeTextFile|createWriteStream|unlink|rmdir|rename|copyFile|mkdir|truncate|symlink|outputFile|writeJson|writeJSON|ensureDir|emptyDir)(?:Sync)?\s*\((?!\s*TEMP)/,
  /\b(?:fs|fsp|promises|Deno|fse)\.(?:rm|cp|remove|move|copy|create)(?:Sync)?\s*\((?!\s*TEMP)/,
  /\brmSync\s*\((?!\s*TEMP)/,
  /\bBun\.write\s*\((?!\s*TEMP)/,
  /\bopen\s*\(?\s*(?!TEMP)[^()]*(?:\([^()]*\))?[^()]*,\s*(?:mode\s*=\s*)?['"](?:[rbt]*[wax]|[rbt]+\+)/,
  /(?<!Path\(\s*TEMP\s*\))\.open\s*\(\s*(?:mode\s*=\s*)?['"](?:[rbt]*[wax]|[rbt]+\+)/,
  /(?<!Path\(\s*TEMP\s*\))\.(?:write_text|write_bytes|touch|unlink|rename|mkdir|rmdir)\s*\((?!\s*TEMP)/,
  /\bos\.(?:remove|removedirs|replace|makedirs|link)\s*\((?!\s*TEMP)/,
  /\bshutil\.(?:copy\w*|move|rmtree|make_archive|unpack_archive)\s*\((?!\s*TEMP)/,
  /\binplace\s*=\s*True/,
  /\.(?:to_csv|to_excel|to_parquet|to_json|savefig|save)\s*\(\s*(?!TEMP|\))/,
  /\bFile\.(?:write|delete|rename|binwrite)\s*\(?(?!\s*TEMP)|\bIO\.write\b|\bFileUtils\.\w+/,
  /\bopen\b[^;]*['"]\s*\+?>/,
  /\bfile_put_contents\s*\((?!\s*TEMP)/,
];
/** Code that runs another program, up to where its words begin. */
const RUNS_IN_CODE = /\b(?:system|popen|Popen|exec|execSync|execFile|execFileSync|spawn|spawnSync|run|call|check_call|check_output|shell_exec|do shell script)\b\s*\(?\s*/g;

class Shell {
  private readonly root: string;
  private cwd: string;
  private readonly variables = new Map<string, string>();
  /** Scripts that the command itself writes to a temporary file. */
  private readonly scripts = new Map<string, string>();
  private depth = 0;

  constructor(private readonly place: Place) {
    this.root = plain(place.root);
    this.cwd = plain(place.cwd);
  }

  run(text: string): boolean {
    if (++this.depth > 12) return true;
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

  private runOne({ words, writes, input }: Command): boolean {
    const inside = [...words, ...writes, ...(input ? [input] : [])].flat();
    for (const piece of inside) if (typeof piece === 'object' && 'script' in piece && this.runAll(piece.script)) return true;
    const targets = writes.map((word) => this.expand(word));
    if (this.touch(targets)) return true;

    const text = input && this.expand(input);
    const all = words.map((word) => this.expand(word));
    if (text !== undefined && all[0] === 'cat') for (const target of targets) this.scripts.set(this.pathOf(target), text);
    return this.does(all, text);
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
    return UNKNOWN;
  }

  private pathOf(target: string): string {
    return plain(resolve(this.cwd, target.replace(/^~(?=\/|$)/, homedir())));
  }

  /** Whether any of these is more than a temporary file. */
  private touch(targets: string[]): boolean {
    return targets.some((target) => {
      const known = target.split(UNKNOWN)[0]!;
      // Nobody can tell what a variable holds, but the folder before it says enough.
      if (known !== target && (known === '' || target.includes('..'))) return true;
      if (this.cwd.includes(UNKNOWN) && !known.startsWith('/')) return true;
      const path = this.pathOf(known);
      if (isWithin(this.root, path) || isWithin(path, this.root)) return true;
      return !isTemporary(path) && !DEVICE.test(path);
    });
  }

  /** Whether these paths, or else the folder it runs in, are more than temporary. */
  private touchHere = (targets: string[]) => this.touch(targets.length > 0 ? targets : ['.']);

  /** What one program does with the words after its name. */
  private does(command: string[], input?: string): boolean {
    let at = 0;
    for (let value; (value = /^(\w+)\+?=([^]*)$/.exec(command[at] ?? '')); at++) this.variables.set(value[1]!, value[2]!);
    if (at >= command.length) return false;
    const [first, ...args] = command.slice(at) as [string, ...string[]];
    if (first.includes(UNKNOWN) && basename(first).includes(UNKNOWN)) return true;
    // Such as prettier@3 and @biomejs/biome.
    const bare = basename(first.replace(/(?<=[^/])@[^/]*$/, ''));
    const name = SAME[bare] ?? (/^python[\d.]*$/.test(bare) ? 'python' : /^(create-|gen-)/.test(bare) ? bare : bare.toLowerCase());
    const has = (option: RegExp) => args.some((one) => option.test(one));
    const operands = (values = '') => operandsOf(args, values);
    const given = operands();

    for (const [length, key] of [[3, [name, ...args.slice(0, 2)].join(' ')], [2, [name, args[0]].join(' ')], [1, name]] as const) {
      if (Object.hasOwn(WRAPS, key)) return this.wraps(key, args.slice(length - 1), input);
    }
    if (READS.has(name)) return false;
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
        this.variables.set(args[0]!, values.find((one) => this.touch([one])) ?? values[0] ?? UNKNOWN);
        return false;
      }
      case 'case':
        return false;
      case 'function':
        return this.does(args.slice(args[1] === '{' ? 2 : 1), input);
      case 'cd':
      case 'pushd':
        this.cwd = given[0]?.includes(UNKNOWN) || given[0] === '-' ? UNKNOWN : this.pathOf(given[0] ?? '~');
        return false;
      case 'popd':
        this.cwd = plain(this.place.cwd);
        return false;
      case 'eval':
        return this.run(args.join(' '));
      case 'trap':
        return this.run(given[0] ?? '');
      case 'xargs':
        return this.wraps('xargs', args, input);
      case 'find':
      case 'fd':
        return this.finds(args);
      case 'git':
        return this.git(args);
      case 'chmod':
      case 'chown':
      case 'chgrp':
        return this.touch(given.slice(1));
      case 'sed':
        return has(/^(-[nErsuz]*i.*|--in-place.*)$/) && this.touchHere(operands('e f').slice(has(/^(-\w*[ef]|--expression|--file)/) ? 0 : 1));
      case 'awk':
        return (has(/^-iinplace$/) || (args.includes('inplace') && args.includes('-i')) || has(/\bprintf?\b[^;}\n]*>\s*(?:"(?!\/dev\/)|FILENAME|\w*[a-z])/)) && this.touchHere([]);
      case 'dd':
        return this.touch(args.filter((one) => one.startsWith('of=')).map((one) => one.slice(3)));
      case 'tar':
        return this.tar(args);
      case 'unzip':
        return !has(/^-\w*[lptvZ]/) && this.touchHere(valuesOf(args, /^-\w*d$/));
      case 'zip':
        return given[0] !== '-' && this.touch(given.slice(0, 1));
      case '7z':
        return /^[axdu]/.test(args[0] ?? '') && this.touchHere(args.filter((one) => /^-o./.test(one)).map((one) => one.slice(2)));
      case 'split':
      case 'csplit':
        return this.touchHere(operands('a b l n C').slice(1));
      case 'patch':
        return !has(/^(--dry-run|-C|--check)$/) && this.touchHere([...valuesOf(args, /^-d$|^--directory$/), ...valuesOf(args, /^-o$|^--output$/)]);
      case 'curl':
        return this.curl(args);
      case 'wget':
        if (has(/^--(spider|help|version)$/)) return false;
        return this.touchHere([...valuesOf(args, /^-\w*[OP]$|^--(output-document|directory-prefix)$/), ...args.flatMap((one) => /^-\w*O(.+)$/.exec(one)?.[1] ?? [])].map((one) => (one === '-' ? '/dev/null' : one)));
      case 'sort':
      case 'tree':
      case 'pandoc':
      case 'dot':
      case 'cwebp':
        return this.touch(valuesOf(args, /^(-o|--output)$/));
      case 'openssl':
        return this.touch(valuesOf(args, /^-(out|keyout)$/));
      case 'ssh-keygen':
        return this.touchHere(valuesOf(args, /^-\w*f$/));
      case 'sips':
        return !has(/^(-g|--getProperty)$/) && this.touchHere(given.slice(-1));
      case 'source':
      case '.':
        return this.script(given[0]);
      case 'make':
      case 'gmake':
      case 'just':
      case 'task':
      case 'rake':
      case 'turbo':
        return !has(/^(-n|--dry-run|--dry|--list|-l|-T)$/) && this.touchHere([]) && operands('C f j filter').some(rewrites);
    }
    if (COMPRESSES.has(name)) return !has(/^(-\w*[clt]\w*|--stdout|--list|--test)$/) && this.touch(given);
    if (Object.hasOwn(CHANGES, name)) return this.touch(operands(CHANGES[name]));
    if (Object.hasOwn(COPIES, name)) {
      const files = operands(COPIES[name]);
      const target = valuesOf(args, /^(-t|--target-directory)$/)[0] ?? (files.length > 1 ? files.at(-1)! : '.');
      return files.length > 0 && !(name === 'rsync' && has(/^(-\w*n\w*|--dry-run)$/)) && !/^[\w.@-]+:/.test(target) && this.touch([target]);
    }
    if (SHELLS.has(name)) return this.shell(args, input);
    if (Object.hasOwn(INTERPRETERS, name) && !(name in TASKS && isTask(name, args))) return this.interpreter(name, args, input);
    if (SCRIPT_FILE.test(name) && !(name in TASKS)) return this.script(first) || (has(REWRITES) && this.touchHere([]));
    if (has(ONLY_LOOKS)) return false;
    if (/^create-/.test(name)) return this.touchHere(given.slice(0, 1));
    return this.tool(name, args);
  }

  /** Package managers, formatters and everything that comes with commands of its own. */
  private tool(name: string, args: string[]): boolean {
    const at = valuesOf(args, /^(--prefix|--cwd|--dir|-C)$/)[0];
    if (at !== undefined && name in TASKS) {
      const [before, folder] = [this.cwd, at];
      this.cwd = folder.includes(UNKNOWN) ? UNKNOWN : this.pathOf(folder);
      const changes = this.tool(name, args.filter((one, i) => one !== at && args[i + 1] !== at && !one.endsWith(`=${at}`)));
      this.cwd = before;
      return changes;
    }
    const given = operandsOf(args, 'w workspace filter F');
    if (name === 'pre-commit') return given[0] === 'run' && this.touchHere([]);
    if (Object.hasOwn(WITHOUT, name)) return !args.some((one) => WITHOUT[name]!.test(one)) && (name !== 'sd' || given.length > 2) && this.touchHere(name === 'sd' ? given.slice(2) : given);
    if (Object.hasOwn(WITH, name) && args.some((one) => WITH[name]!.test(one))) return this.touchHere(given.filter((one) => !/^(check|lint|format|test|run|eval|e|ea)$/.test(one)));
    if (isTask(name, args)) return this.touchHere(['.', ...given.slice(1).filter((one) => /^[~/.]/.test(one))].slice(name === 'ruff' && given.length > 1 ? 1 : 0));
    if (/^(npm|pnpm|yarn|bun|deno|composer|poe|nr)$/.test(name)) {
      const run = /^(run|run-script|task)$/.test(given[0] ?? '');
      const script = run ? given[1] : name === 'npm' ? '' : given[0];
      if (name === 'yarn' && given.length === 0) return !args.some((one) => /^(-v|--version)$/.test(one)) && this.touchHere([]);
      const extra = args.slice(args.indexOf(script || given[0] || '') + 1);
      return (rewrites(script ?? '') || extra.some((one) => REWRITES.test(one) || (one === '-u' && /test|spec/.test(script || given[0] || '')))) && this.touchHere([]);
    }
    if (name === 'bundle' && given.length === 0) return this.touchHere([]);
    return args.some((one) => REWRITES.test(one)) && this.touchHere(given.filter((one) => /[/.]/.test(one)));
  }

  /** A program that runs the one after it. */
  private wraps(key: string, args: string[], input?: string): boolean {
    if (key === 'command' && /^-[vV]/.test(args[0] ?? '')) return false;
    const inline = valuesOf(args, /^(-c|--call)$/)[0];
    if (/^(npx|npm exec|npm x)$/.test(key) && inline !== undefined) return this.run(inline);
    if (key === 'xargs') {
      const placeholder = valuesOf(args, /^(-I|-J|--replace)$/)[0] ?? args.flatMap((one) => /^-I(.+)$/.exec(one)?.[1] ?? [])[0];
      const rest = afterOptions(args, 'I J n P L d a s E R S max-args max-procs delimiter arg-file');
      return rest.length > 0 && this.does(placeholder ? rest.map((one) => one.replaceAll(placeholder, UNKNOWN)) : [...rest, UNKNOWN]);
    }
    const [values, skip = 0] = WRAPS[key]!;
    let rest = afterOptions(args, values);
    if (key === 'env' || key === 'cross-env' || key === 'sudo') while (/^\w+=/.test(rest[0] ?? '')) rest = afterOptions(rest.slice(1), values);
    return this.does(rest.slice(skip), input);
  }

  private shell(args: string[], input?: string): boolean {
    if (args.some((one) => /^(-n|--version|--help)$/.test(one))) return false;
    const at = args.findIndex((one) => /^-\w*c$/.test(one));
    if (at !== -1) return this.run(args.slice(at + 1).find((one) => !one.startsWith('-')) ?? '');
    const [file] = operandsOf(args, 'o O');
    // Nobody can tell what comes in from another program, such as curl.
    if (file === undefined || file === '-') return input === undefined || this.run(input);
    return this.script(file);
  }

  private interpreter(name: string, args: string[], input?: string): boolean {
    const module = args.findIndex((one) => /^-\w*m$/.test(one));
    const [file] = operandsOf(args, name === 'node' ? 'r require import loader C' : 'W X');
    const code = args.findIndex((one) => INTERPRETERS[name]!.test(one));
    if (name === 'python' && module !== -1 && args.slice(0, module).every((one) => one.startsWith('-'))) return this.does(args.slice(module + 1));
    if (/^(ruby|perl)$/.test(name) && args.some((one) => /^-[0acdFglnpsStuUvwWX\d]*i/.test(one))) return this.touchHere(operandsOf(args, 'e E').slice(0));
    if (name === 'deno' && args[0] === 'eval') return this.code(args.slice(1).join('\n'));
    if (code !== -1) return this.code(args.slice(code + 1).join('\n'));
    if (args.some((one) => /^(-v|-V|--version|-h|--help)$/.test(one))) return false;
    if (name === 'bun' || name === 'deno') if (file === undefined || !SCRIPT_FILE.test(file)) return this.tool(name, args);
    if (file === undefined || file === '-') return input === undefined ? args.every((one) => one === '-') : this.code(input);
    if (basename(file) in TASKS) return this.does([basename(file), ...args.slice(args.indexOf(file) + 1)]);
    return this.script(file) || (args.some((one) => REWRITES.test(one)) && this.touchHere([]));
  }

  /** A script outside the project is often written just to change it. What the ones in the project do is up to them. */
  private script(file: string | undefined): boolean {
    if (!file) return false;
    if (file.includes(UNKNOWN)) return false;
    const path = this.pathOf(file);
    const text = this.scripts.get(path) ?? (isWithin(this.root, path) ? null : this.place.read?.(path));
    if (text == null) return false;
    return /\.(sh|bash|zsh)$/.test(path) || /^#!.*\b(ba|z|da|k)?sh\b/.test(text) ? this.run(text) : this.code(text);
  }

  /** Python, JavaScript and the like. */
  private code(text: string): boolean {
    const known = text.replace(/(['"`])((?:~|\/)[^'"`\n]*)\1/g, (all, _quote, path: string) => (this.touch([path]) ? all : 'TEMP'));
    // In a folder for temporary files, only code that names another place can change something else.
    const free = !this.touchHere([]) && !/(['"`])[~/]|\bhome|\benv/i.test(known);
    if (!free && WRITES_IN_CODE.some((pattern) => pattern.test(known))) return true;
    for (const { index, 0: start } of text.matchAll(RUNS_IN_CODE)) {
      const rest = text.slice(index + start.length, index + start.length + 2000);
      const list = /^\[([^\]]*)\]/.exec(rest) ?? /^(?=['"`][\w./-]+['"`]\s*,\s*\[)([^\]]*)\]/.exec(rest);
      const strings = [...(list ? list[1]! : rest).matchAll(/f?(['"`])((?:\\[^]|(?!\1)[^\\])*)\1/g)].map((one) => one[2]!.replace(/\\(.)/g, '$1').replace(/\$?\{[^}]*\}/g, UNKNOWN));
      if (list ? strings.length > 0 && this.does(strings) : /^f?['"`]/.test(rest) && this.run(strings[0] ?? '')) return true;
    }
    return false;
  }

  private finds(args: string[]): boolean {
    const start = args.slice(0, args.findIndex((one) => /^[-(!]/.test(one)) >>> 0).filter(Boolean);
    const from = start.find((one) => this.touch([one])) ?? start[0] ?? '.';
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
        if ('oDc'.includes(one[value]!) && rest !== '-') targets.push(rest);
      }
    }
    return this.touch(targets);
  }

  private git(all: string[]): boolean {
    const before = this.cwd;
    let args = all;
    while (args[0]?.startsWith('-')) {
      const value = /^(-C|-c|--git-dir|--work-tree|--namespace|--exec-path)$/.test(args[0]);
      if (args[0] === '-C') this.cwd = args[1]?.includes(UNKNOWN) ? UNKNOWN : this.pathOf(args[1] ?? '.');
      args = args.slice(value ? 2 : 1);
    }
    const changes = this.gitCommand(args);
    this.cwd = before;
    return changes;
  }

  /** What only changes git's own records, such as a commit, goes ahead. */
  private gitCommand([name = '', ...args]: string[]): boolean {
    const has = (option: RegExp) => args.some((one) => option.test(one));
    const given = operandsOf(args, 'b B c C m s X o strategy source');
    const here = () => this.touchHere([]);
    switch (name) {
      case 'apply':
        return !has(/^--(check|stat|numstat|summary|cached)$/) && here();
      case 'checkout':
      case 'co':
      case 'switch':
        // A new branch from here leaves every file as it is.
        return !(has(/^(-b|-B|-c|-C|--create|--orphan)$/) && given.length === 0) && args.length > 0 && here();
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
        return /^(add|remove|move)$/.test(args[0] ?? '') && this.touch(given.slice(1, 3).filter((one, i) => i === 0 || /[/~]/.test(one)));
      case 'submodule':
        return args[0] === 'foreach' ? this.run(args.slice(1).filter((one) => !one.startsWith('--')).join(' ')) : /^(add|update|deinit|init|sync|absorbgitdirs|set-url|set-branch)$/.test(given[0] ?? '') && here();
      case 'clone':
        return this.touchHere(operandsOf(args, 'b branch depth o origin c config reference j').slice(1));
      case 'bisect':
        return !/^(log|view|visualize|terms)$/.test(args[0] ?? 'log') && here();
      case 'lfs':
        return /^(pull|checkout|migrate|install|track|untrack)$/.test(args[0] ?? '') && here();
      case 'sparse-checkout':
        return !/^(list|check-rules)$/.test(args[0] ?? 'list') && here();
      case 'format-patch':
        return !has(/^--stdout$/) && this.touchHere(valuesOf(args, /^(-o|--output-directory)$/));
      case 'archive':
      case 'bundle':
        return this.touch(name === 'bundle' ? given.slice(args[0] === 'create' ? 1 : 9, 2) : valuesOf(args, /^(-o|--output)$/));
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
        return !has(/^(--help|-h)$/) && here();
      default:
        return this.touch(valuesOf(args, /^--output$/));
    }
  }
}

const rewrites = (script: string) => REWRITING_SCRIPT.test(script) && !CHECKING_SCRIPT.test(script);

/** Whether this is one of the tasks in the list: its first word, or the first two. */
function isTask(name: string, args: string[]): boolean {
  if (!Object.hasOwn(TASKS, name)) return false;
  const [first = '', second = ''] = operandsOf(args, 'w workspace filter F').map((one) => one.toLowerCase());
  const tasks = TASKS[name]!.split(' ');
  return tasks.includes(first) || tasks.includes(`${first}:${second}`);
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

/** What stands after an option, or after its equals sign. */
function valuesOf(args: string[], option: RegExp): string[] {
  return args.flatMap((one, i) => {
    const [name, value] = [one.split('=')[0]!, one.includes('=') && one.startsWith('-') ? one.slice(one.indexOf('=') + 1) : args[i + 1]];
    return option.test(name) && value !== undefined ? [value] : [];
  });
}
