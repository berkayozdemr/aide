/**
 * What AIDE knows about programs, for shell.ts. A new program needs one entry in the table that fits it. In many tables a key can also name a
 * subcommand, such as `gh pr merge`. The longest key counts, and the options are looked for behind it.
 */

const words = (list: string) => new Set(list.split(' '));
const each = (names: string): Record<string, string> => Object.fromEntries(names.split(' ').map((name) => [name, '']));

/** Other names of the same programs. On a Mac, a g in front means the version that Linux has. */
export const SAME: Record<string, string> = {
  ...Object.fromEntries('sed awk cp mv rm ln tar find xargs truncate split timeout touch mkdir chmod install dd'.split(' ').map((name) => [`g${name}`, name])),
  ...{ pip3: 'pip', mamba: 'conda', 'apt-get': 'apt', mawk: 'awk', nawk: 'awk', nodejs: 'node', fdfind: 'fd', bsdtar: 'tar', parallel: 'xargs', sg: 'ast-grep', ncu: 'npm-check-updates' },
  ...{ gradlew: 'gradle', podman: 'docker', 'podman-compose': 'docker-compose', 'ts-node-esm': 'ts-node', 'dotenv-cli': 'dotenv', 'cpy-cli': 'cpy', 'sequelize-cli': 'sequelize', 'grpc_tools.protoc': 'protoc' },
  ...{ mvnw: 'mvn', pwsh: 'powershell', py: 'python', django: 'django-admin', soffice: 'libreoffice' },
  ...Object.fromEntries('dnf yum zypper snap port winget choco scoop'.split(' ').map((name) => [name, 'apt'])),
  ...{ '@angular/cli': 'ng', '@nestjs/cli': 'nest', '@changesets/cli': 'changeset', '@graphql-codegen/cli': 'graphql-codegen', '@tailwindcss/upgrade': 'tailwindcss-upgrade', '@astrojs/upgrade': 'astro-upgrade' },
};

/** Programs that only read or print, whatever else stands in the command. */
export const READS = words(
  // The last ones come with Windows.
  'echo printf cat ls grep egrep fgrep rg ag ack head tail less more wc diff cmp comm jq test [ : true false which type whereis pwd date stat file du df ps kill sleep man tr cut uniq column basename dirname realpath readlink printenv uname whoami id hostname lsof nl od hexdump strings md5 md5sum shasum sha256sum cksum seq expr read return exit break continue shift set unset shopt alias hash ulimit umask wait jobs history open say ping dig host nslookup ssh dir where findstr tasklist taskkill clip cygpath ipconfig netstat systeminfo ver vol fc',
);
/** Programs from the tables below that only look with one of these words. */
export const LOOKS: Record<string, RegExp> = {
  'go mod tidy': /^-diff$/,
  'go mod edit': /^-(json|print)$/,
  'cargo install': /^--list$/,
  'brew bundle': /^(check|list|exec)$/,
  'prisma db pull': /^--print$/,
  'dart format': /^(none|show|json)$/,
  convert: /^-list$/,
  magick: /^(identify|-list)$/,
  rsync: /^(-\w*n\w*|--dry-run)$/,
  unzip: /^-\w*[lptvZ]/,
  patch: /^(--dry-run|-C|--check)$/,
  wget: /^--(spider|help|version)$/,
  sips: /^(-g|--getProperty)$/,
  'ssh-keygen': /^-[lyF]/,
  pdfimages: /^-list$/,
  qpdf: /^--(check|show|json|is-|requires-)/,
};
/** Programs whose output only sets variables, as in `eval "$(fnm env)"`. */
export const SETS_VARIABLES = /^(ssh-agent|direnv (export|hook)|fnm env|(py|rb|nod|j)env (virtualenv-)?init|mise (env|activate)|brew shellenv|conda shell\.\w+|opam env|minikube docker-env)\b/;
/** Only the shell's own words can take it to another folder for good. */
export const LASTS = words('cd pushd popd eval source . builtin command time function');

/** Programs that change the files they are given, and their options that take a value. */
export const CHANGES: Record<string, string> = {
  ...each('rm rmdir unlink trash trash-put trash-cli rimraf del del-cli rd ren mv rename mmv mklink takeown tee sponge dos2unix unix2dos mkfifo ed ex vi vim nvim nano emacs mogrify optipng jpegoptim pngquant venv virtualenv'),
  ...{ shred: 'n s', truncate: 's r', touch: 't d r', mkdir: 'm', mkdirp: 'm mode' },
  // Some also run these from another shell.
  ...each('remove-item move-item copy-item rename-item new-item set-content add-content clear-content out-file tee-object expand-archive compress-archive set-itemproperty'),
};
/** Programs that write to the last file they are given. */
export const COPIES: Record<string, string> = {
  ...each('cp ln ditto convert magick ncp qpdf pdfunite wkhtmltopdf'),
  ...{ install: 'm o g', rsync: 'e', scp: 'P i o', ffmpeg: 'i f c vf ss t', pdftotext: 'f l', pdftoppm: 'f l r', pdfimages: 'f l', screencapture: 't T l R D', cpy: 'cwd rename concurrency', copyfiles: 'u up e exclude' },
  ...{ 'aws s3 cp': 'profile region exclude include', 'aws s3 sync': 'profile region exclude include', 'gsutil cp': '', 'gsutil rsync': 'x', 'gcloud storage cp': '', 'gcloud storage rsync': '' },
  ...{ 'rclone copy': '', 'rclone copyto': '', 'rclone sync': '', 'rclone move': '', 'kubectl cp': 'n namespace c container context', 'adb pull': '', 'simctl io': '', 'playwright screenshot': '' },
};
export const COMPRESSES = words('gzip gunzip bzip2 bunzip2 xz unxz zstd unzstd');

/** Programs that run another one: their options that take a value, and how many words come before the other program. */
export const WRAPS: Record<string, [values: string, skip?: number]> = {
  sudo: ['u g h p C T'],
  doas: ['u C'],
  env: ['u C'],
  'cross-env': [''],
  'env-cmd': ['f file e environments r rc-file'],
  nohup: [''],
  time: ['f o'],
  coproc: [''],
  timeout: ['k s', 1],
  nice: ['n'],
  ionice: ['c n p'],
  stdbuf: ['i o e'],
  caffeinate: ['t w'],
  setsid: [''],
  watch: ['n interval'],
  entr: [''],
  flock: ['w timeout', 1],
  strace: ['o e p s'],
  unbuffer: [''],
  busybox: [''],
  winpty: [''],
  wsl: ['d distribution u user cd'],
  'xvfb-run': ['s n e'],
  'nix develop': [''],
  exec: ['a'],
  builtin: [''],
  command: [''],
  xcrun: ['sdk toolchain'],
  corepack: [''],
  arch: ['arch'],
  shx: [''],
  npx: ['p package w workspace c call prefix'],
  pnpx: ['p package'],
  bunx: ['p package'],
  uvx: ['from with python p'],
  'npm exec': ['p package w workspace c call'],
  'npm x': ['p package w workspace c call'],
  'pnpm exec': ['filter F C dir'],
  'pnpm dlx': ['package'],
  'yarn exec': ['cwd'],
  'yarn dlx': ['p package'],
  'bun x': ['p package'],
  'uv run': ['with python p extra group with-requirements with-editable package directory project env-file'],
  'uv tool run': ['from with python p'],
  'pipx run': ['spec python pip-args'],
  'poetry run': ['C directory P project'],
  'pipenv run': [''],
  'pdm run': ['p project'],
  'hatch run': ['e'],
  'rye run': [''],
  'conda run': ['n p name prefix cwd'],
  'bundle exec': [''],
  'rbenv exec': [''],
  'go run': ['exec p C mod modfile tags ldflags gcflags'],
  'go tool': [''],
  'rustup run': ['', 1],
  'mint run': [''],
  'dart run': ['define D'],
  'dart pub run': [''],
  'flutter pub run': [''],
  'direnv exec': ['', 1],
  'mise exec': [''],
  'mise x': [''],
  dotenv: ['e v p c f'],
  'dotenv run': ['f file'],
  'dotenvx run': ['f'],
  'doppler run': ['p c'],
  'op run': ['env-file'],
};

/** Options that can stand before the subcommand and take a value. */
export const VALUES: Record<string, string> = {
  npm: 'w workspace C prefix loglevel registry userconfig cache',
  pnpm: 'F filter C dir loglevel reporter',
  yarn: 'cwd',
  bun: 'F filter cwd c config e eval p print',
  pip: 'python proxy log cache-dir',
  uv: 'directory project p python color cache-dir config-file',
  poetry: 'C directory P project',
  cargo: 'C color config Z manifest-path',
  go: 'C',
  composer: 'd working-dir',
  flask: 'A app e env-file',
  goose: 'dir',
  typeorm: 'd dataSource',
  docker: 'c context H host l log-level config',
  'docker-compose': 'f file p project-name profile env-file project-directory',
  jj: 'R repository config',
  gh: 'R repo hostname',
  gsutil: 'o h',
  kubectl: 'n namespace context kubeconfig',
};
/** Options that take a value when a program is run in a container. */
export const CONTAINER_VALUES =
  'v volume mount volumes-from w workdir e env env-file u user name entrypoint p publish expose project-name f file profile project-directory network net network-alias ip dns platform h hostname add-host link l label a attach m memory cpus gpus device tmpfs shm-size ulimit cap-add cap-drop security-opt log-driver log-opt pull restart cidfile index detach-keys';

/** Subcommands that install or remove packages, create files from a template, or rewrite code. A star stands for anything. */
export const TASKS: Record<string, string> = {
  npm: 'install i in add ci clean-install a remove rm r un uninstall unlink link ln update up upgrade dedupe ddp prune init create innit pkg:set pkg:delete pkg:fix audit:fix shrinkwrap install-test it rebuild pack',
  pnpm: 'install i add remove rm un uninstall unlink link ln update up upgrade dedupe prune init create import patch patch-commit patch-remove audit:fix fetch rebuild env:use env:add env:remove approve-builds pack',
  yarn: 'install add remove up upgrade upgrade-interactive dedupe init create link unlink import set patch patch-commit version autoclean plugin workspaces:focus pack',
  bun: 'install i add a remove rm update init create c link unlink patch',
  deno: 'install add remove uninstall init fmt upgrade',
  pip: 'install uninstall',
  uv: 'add remove sync lock init venv pip:install pip:uninstall pip:sync tool:install tool:uninstall format',
  poetry: 'add remove install update init new lock sync',
  piptools: 'compile sync',
  pipenv: 'install uninstall update lock sync clean',
  pdm: 'add remove install update init lock sync',
  hatch: 'new fmt',
  rye: 'add remove sync lock init fmt',
  conda: 'install remove update create env:create env:update env:remove',
  cargo: 'add remove rm new init update install uninstall fmt fix generate clean vendor sqlx:prepare insta:accept insta:review insta:reject upgrade sort set-version',
  go: 'get mod:tidy mod:init mod:edit mod:vendor fmt fix generate work:init work:use work:sync',
  gem: 'install uninstall update',
  bundle: 'install update add remove init lock clean',
  composer: 'install update require remove create-project init dump-autoload',
  pod: 'install update init deintegrate',
  brew: 'install uninstall remove rm upgrade reinstall link unlink bundle tap untap',
  apt: 'install remove purge upgrade autoremove',
  apk: 'add del upgrade',
  nix: 'fmt flake:update flake:init flake:lock',
  asdf: 'local set',
  volta: 'pin',
  nuget: 'install restore update add',
  mise: 'use unuse set settings:set',
  swift: 'package:init package:update package:resolve package:add-dependency package:add-target',
  dotnet: 'new add remove format restore sln:add ef:migrations tool:install',
  mix: 'deps.get deps.update format new phx.new phx.gen.* ecto.gen.migration',
  dart: 'pub:add pub:get pub:remove pub:upgrade create format',
  flutter: 'pub:add pub:get pub:remove pub:upgrade create format gen-l10n',
  build_runner: 'build watch',
  mvn: '*:format *:apply *:generate versions:set versions:use-* versions:update-*',
  gradle: 'init wrapper *spotlessapply *ktlintformat',
  kustomize: 'create edit',
  terraform: 'fmt init',
  tofu: 'fmt init',
  helm: 'create dependency:update dependency:build dep:update dep:build',
  docker: 'init',
  biome: 'init',
  zig: 'fmt init fetch',
  buf: 'generate',
  sqlc: 'generate',
  taplo: 'fmt format',
  dprint: 'fmt init',
  sqlfluff: 'fix format',
  'golangci-lint': 'fmt',
  ultracite: 'init fix format',
  ng: 'new n generate g add update',
  nx: 'generate g format:write format migrate add init import',
  nest: 'new n generate g add',
  astro: 'add',
  sv: 'create add migrate',
  nuxi: 'init add upgrade module:add',
  cap: 'init add sync copy update migrate',
  rails: 'new generate g destroy d db:migrate db:rollback db:schema:dump app:update *:install',
  rake: 'db:migrate db:rollback db:schema:dump *:install',
  importmap: 'pin unpin update',
  artisan: 'make:* key:generate vendor:publish',
  symfony: 'new console:make:*',
  console: 'make:* doctrine:migrations:diff doctrine:migrations:generate',
  rector: 'process',
  hugo: 'new',
  jekyll: 'new',
  mkdocs: 'new',
  prisma: 'init generate format migrate:dev migrate:reset db:pull',
  'drizzle-kit': 'generate pull introspect up',
  typeorm: 'init migration:generate migration:create entity:create subscriber:create',
  knex: 'init migrate:make seed:make',
  sequelize: 'init init:* migration:* model:* seed:*',
  sqlx: 'migrate:add prepare',
  diesel: 'setup migration:generate',
  goose: 'create',
  migrate: 'create',
  supabase: 'init migration:new db:pull functions:new',
  wrangler: 'init generate types',
  vercel: 'init link pull env:pull',
  expo: 'install prebuild customize',
  'manage.py': 'startapp startproject makemigrations makemessages compilemessages',
  'django-admin': 'startapp startproject makemessages',
  flask: 'db:init db:migrate db:revision db:merge',
  alembic: 'init revision merge',
  shadcn: 'add init',
  'shadcn-ui': 'add init',
  'shadcn-vue': 'add init',
  'shadcn-svelte': 'add init',
  storybook: 'init add upgrade automigrate',
  sb: 'init add upgrade',
  tailwindcss: 'init',
  husky: 'init install add',
  changeset: 'init add version',
  lerna: 'init version add import',
  'pre-commit': 'run autoupdate migrate-config',
  hg: 'update up checkout co revert merge rebase graft import shelve unshelve purge remove rm move mv rename copy cp',
  svn: 'update up checkout co switch sw revert merge patch cleanup delete rm move mv copy cp',
  gh: 'pr:checkout co gist:clone repo:clone repo:sync run:download release:download',
  glab: 'mr:checkout repo:clone',
  gt: 'sync get checkout co up down top bottom restack move fold reorder split delete pop undo continue abort absorb',
  jj: 'restore undo redo abandon edit rebase revert backout next prev fix resolve op:restore op:undo op:revert git:clone',
  gio: 'trash remove move copy rename mkdir save',
  claude: 'mcp:add mcp:add-json mcp:add-from-claude-desktop mcp:remove plugin:install plugin:uninstall plugin:enable plugin:disable',
  skills: 'add remove update init',
  agvtool: 'new-* next-* bump',
  'php-cs-fixer': 'fix',
  playwright: 'install',
};
/** Where a task writes to, if that is named: after this option, or as this word behind the task. */
export const TARGETS: Record<string, RegExp | number> = {
  'gh repo clone': 1,
  'gh run download': /^(-D|--dir)$/,
  'gh release download': /^(-D|--dir|-O|--output)$/,
  'uv venv': 0,
  'pip install': /^(-t|--target)$/,
  'uv pip install': /^(-t|--target)$/,
  'npm pack': /^--pack-destination$/,
  'pnpm pack': /^--pack-destination$/,
};

/** Tools that change files only with one of these options. */
export const WITH: Record<string, RegExp> = {
  prettier: /^(-w|--write)$/,
  eslint: /^--(fix|init)$/,
  biome: /^--(write|fix|apply|apply-unsafe)$/,
  yapf: /^(-\w*i\w*|--in-place)$/,
  autopep8: /^(-\w*i\w*|--in-place)$/,
  autoflake: /^(-\w*i\w*|--in-place)$/,
  docformatter: /^(-\w*i\w*|--in-place)$/,
  gofmt: /^-w$/,
  goimports: /^-w$/,
  gofumpt: /^-w$/,
  golines: /^-w$/,
  'clang-format': /^(-i|--i)$/,
  'swift-format': /^(-\w*i\w*|--in-place)$/,
  'swift format': /^(-\w*i\w*|--in-place)$/,
  'buf format': /^(-w|--write)$/,
  'dart fix': /^--apply$/,
  swiftlint: /^(--fix|(--)?autocorrect)$/,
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
  'npm-check': /^(-\w*[uy]\w*|--update(-all)?)$/,
  taze: /^-\w*w\w*$/,
  comby: /^-(i|in-place)$/,
  json: /^-I$/,
  exiftool: /^-[\w:]+[-+]?=/,
  jupytext: /^(-o|--(sync|to|output|set-formats))$/,
  tsc: /^--init$/,
  jest: /^--init$/,
  'npm version': /^[^-]/,
  'pnpm version': /^[^-]/,
  'uv version': /^([^-]|--bump)/,
  'poetry version': /^[^-]/,
  'hatch version': /^[^-]/,
  'jj new': /^[^-]/,
  'pyenv local': /^[^-]/,
  'rbenv local': /^[^-]/,
  'nodenv local': /^[^-]/,
  'go install': /@/,
  pacman: /^-[SRU]/,
  'supabase db diff': /^(-f|--file)$/,
  'gh pr merge': /^(-[a-z]*d[a-z]*|--delete-branch)$/,
  'gh issue develop': /^(-c|--checkout)$/,
  'gh repo create': /^(-c|--clone)$/,
  'gh repo fork': /^--clone$/,
  'codex exec': /^(--full-auto|--yolo|--dangerously-.*|(--sandbox=)?(workspace-write|danger-full-access))$/,
  gemini: /^(-y|--yolo)$/,
};
/** Tools that change the files they are given unless one of these options says to only look. An empty word stands for no file at all. */
export const WITHOUT: Record<string, RegExp> = {
  black: /^(--diff|-c|-)$/,
  isort: /^(-c|--check.*|-d|--stdout|-)$/,
  'ruff format': /^-$/,
  rustfmt: /^$/,
  swiftformat: /^--(lint|dryrun)$/,
  stylua: /^-$/,
  nixfmt: /^(-c|)$/,
  mdformat: /^-$/,
  pint: /^--test$/,
  pyupgrade: /^-$/,
  jscodeshift: /^(-d|--dry.*)$/,
  svgo: /^-$/,
  'pip-compile': /^-n$/,
  nbstripout: /^(-t|--textconv|)$/,
  'jupyter nbconvert': /^--stdout$/,
  wire: /^(check|diff|show|help)$/,
  xcodegen: /^(dump|help|version)$/,
};
/** Tools that always change the folder they run in. */
export const ALWAYS = words(
  'tailwindcss-upgrade astro-upgrade migrate-config lint-staged graphql-codegen protoc degit tiged sort-package-json patch-package pod-install cookiecutter pip-sync mockery sourcery swiftgen iconutil phpcbf orval relay-compiler plop hygen wizard standard-version commit-and-tag-version release-it auto-changelog bump2version bumpversion aider',
);
/** What can follow a formatter's name without being a file. */
export const SUBCOMMAND = /^(check|lint|format|fmt|fix|test|run|eval|e|ea)$/;
/** For every program: options with which it only looks. */
export const ONLY_LOOKS = /^(--help|-h|--dry-run|--check|--check-formatted|--verify-no-changes|--diff|-check|--set-exit-if-changed|--output=none|--output=show)$/;
/** For every program: options with which it rewrites files. */
export const REWRITES = /^--(write|fix|fix-only|autofix|autocorrect|reformat|add-noqa|in-?place|(test-)?update-?snapshots?|snapshot-update|update-goldens)(=(?!false)|$)/i;
/** For a program in none of the tables: subcommands that usually create or rewrite files. */
export const GENERATES = /(^|[:_-])(generate|codegen|codemod|scaffold|init|migrate|upgrade|fix|format)($|[:_-])/i;

/** For a program that isn't a build: options that name the file it writes. */
export const OUTPUT = /^(-o|--?(out|output|destination|out-?(file|dir)|output-?(file|dir|path)|export-filename))$/i;
/** Builds, which are free to write what they make. */
export const BUILDS = words(
  'build esbuild tsc webpack rollup rolldown vite tsup parcel swc babel ncc next nx ng bun deno go cargo rustc zig gcc g++ cc c++ clang clang++ emcc swiftc javac kotlinc dotnet dart flutter pyinstaller',
);

/** Programs that run the tasks of a project by name. */
export const RUNS_TASKS = words('make gmake just task rake turbo tox nox');
/** The same for scripts, which can also come after `run`. */
export const RUNS_SCRIPTS = words('npm pnpm yarn bun deno composer poe nr mise');
/** Names of scripts that people give to what rewrites or deletes files. */
export const REWRITING_SCRIPT = /(^|[:_.-])(fix|format|fmt|prettify|write|codegen|codemod|typegen|generate|gen|scaffold|install|update|clean)($|[:_.-])/i;
/** SQL that changes a database, and what sqlite3 does to files with its own commands. */
export const CHANGES_DATABASE = /(^|;)[ \t]*(insert|update|delete|replace|drop|create|alter|vacuum)\b|^[ \t]*\.(import|restore|read|output|once)\b/im;
/** Such as check:fix, which fixes, whatever else its name says. */
export const REWRITING_END = /(^|[:_.-])((auto|lint)?fix|write|update)$/i;
export const CHECKING_SCRIPT = /(^|[:_.-])(check|verify|dry|diff|ci|test|lint-?only)($|[:_.-])/i;

/** Names of what runs tests, and what makes tests overwrite the results that they expect. */
export const TESTS = /(^|[^a-z])(t|jest|(py|vi|unit)?tests?|r?spec|e2e)($|[^a-z])/i;
export const UPDATES_TESTS = /^(-u|--?update(=(?!false).*)?|--accept|--review)$/;
export const UPDATING_VARIABLE = /^(UPDATE_\w+|INSTA_UPDATE)=(?!(0|no|false)?$)/i;

export const SHELLS = words('sh bash zsh dash ksh fish');
/** Languages: the option that code follows, and options that take a value. */
export const INTERPRETERS: Record<string, [code: RegExp, values: string]> = {
  python: [/^-\w*c$/, 'W X'],
  node: [/^(-e|-p|-pe|--eval|--print)$/, 'r require import loader C'],
  deno: [/^$/, ''],
  bun: [/^(-e|--eval|-p|--print)$/, ''],
  tsx: [/^(-e|--eval|-p|--print)$/, 'r require import tsconfig'],
  'ts-node': [/^(-e|-p|-pe|--eval|--print)$/, 'r require P project O compiler-options'],
  ruby: [/^-\w*e$/, 'I r'],
  perl: [/^-\w*[eE]$/, 'I'],
  php: [/^-r$/, 'd'],
  osascript: [/^-e$/, 'l'],
};
export const SCRIPT_FILE = /\.(sh|bash|zsh|ps1|py|[cm]?[jt]s|rb|pl|php)$/;

/** What stands between the brackets of a call, with other calls in it. */
const ARGUMENTS = String.raw`(?:[^()]|\((?:[^()]|\((?:[^()]|\([^()]{0,200}\)){0,200}\)){0,200}\)){0,300}?`;
/** A mode in which a file is opened to change it, such as w, r+b or w:gz. */
const MODE = String.raw`['"](?:[rbt]*[wax][bt+]*|[rbt]+\+[bt]*)(?::\w*)?['"]`;
/** How common languages change files. TEMP is a path that is free to use. */
export const WRITES_IN_CODE = [
  /\b(?:writeFile|appendFile|writeTextFile|createWriteStream|unlink|rmdir|mkdir|truncate|symlink|linkSync|chmodSync|outputFile|writeJson|writeJSON|ensureDir|emptyDir)(?:Sync)?\s*\((?!\s*TEMP)/,
  /\b(?:fs|fsp|promises|Deno|fse)(?:['"]\))?\.(?:rm|remove|create)(?:Sync)?\s*\((?!\s*TEMP)/,
  /\brmSync\s*\((?!\s*TEMP)/,
  // Taken out of the module first, as in import { rm } from 'fs/promises'.
  /^(?=[^]*?\brm\b[^\n]{0,200}['"](?:node:)?fs(?:\/promises)?['"])[^]*?(?<![.\w])rm\((?!\s*TEMP)/,
  /\bBun\.write\s*\((?!\s*TEMP)/,
  /(?:\b(?:imwrite|imsave|savetxt|savez\w*|save_screenshot|write_html|write_image)|\.toFile|\.extractall)\s*\((?!\s*(?:path\s*=\s*)?TEMP)/,
  /\b(?:Canvas|SimpleDocTemplate|xlsxwriter\.Workbook)\s*\(\s*['"]/,
  /\.(?:screenshot|pdf)\s*\([^)]{0,300}\bpath\s*[:=](?!\s*TEMP)/,
  new RegExp(String.raw`\b(?:f?open|openSync|ZipFile)\s*\((?!\s*TEMP)${ARGUMENTS},\s*(?:mode\s*=\s*)?${MODE}`),
  // Ruby and Perl can leave the brackets out.
  new RegExp(String.raw`\bopen[ \t]+(?!TEMP)[^\s()][^()\n]{0,200},\s*${MODE}`),
  /\bopen\b[^;\n]{0,80},\s*['"]\s*\+?>/,
  new RegExp(String.raw`(?<!Path\(\s*TEMP\s*\))\.open\s*\(\s*(?:mode\s*=\s*)?${MODE}`),
  /(?<!Path\(\s*TEMP\s*\))\.(?:write_text|write_bytes|touch|unlink|mkdir|rmdir)\s*\((?!\s*TEMP)/,
  // Perl again, where a statement can start with these.
  /(?:^|[;{\n])[ \t]*(?:unlink|rename|mkdir|rmdir)[ \t]+["'$@<]/,
  /\bos\.(?:remove|removedirs|makedirs|link|chmod)\s*\((?!\s*TEMP)/,
  /\bshutil\.(?:rmtree|make_archive)\s*\((?!\s*TEMP)/,
  // Of a copy only the target counts, and of a move both ends do.
  /(?:\bcopyFile(?:Sync)?|\bcpSync|\b(?:fs|fsp|promises|fse)(?:['"]\))?\.(?:cp|copy|copySync)|\bshutil\.(?:copy(?!fileobj)\w*|unpack_archive)|\bnbformat\.write|\burlretrieve)\s*\((?![^,]{0,300},\s*(?:\w+\s*=\s*)?TEMP)/,
  /\b(?:moveSync|(?:fs|fse)\.move|shutil\.move|os\.replace)\s*\((?!\s*TEMP\s*,\s*TEMP)/,
  /(?<!Path\(\s*TEMP\s*\)\.)\brename(?:Sync)?\s*\((?!\s*(?:TEMP\s*,\s*TEMP|(?:columns|index|mapper|axis)\s*=|\{))/,
  /\bPath\(\s*TEMP\s*\)\.rename\s*\((?!\s*TEMP)/,
  /\bPath\((?!\s*TEMP\s*\)\.replace\(\s*TEMP)[^()\n]{0,200}\)\.replace\s*\(/,
  /\bfileinput\b[^]{0,200}\binplace\s*=\s*(?:True|1)/,
  /\.(?:savefig|save)\s*\((?!\s*(?:TEMP|\)))/,
  // Without a path, pandas returns the text.
  /\.to_(?:csv|excel|parquet|json|markdown|html|pickle|feather)\s*\((?!\s*(?:TEMP|\)|sys\.stdout|\w+\s*=))/,
  /\.to_(?:csv|excel|parquet|json|markdown|html|pickle|feather)\s*\([^)]{0,300}\b(?:path_or_buf|path|excel_writer)\s*=\s*(?!TEMP|None)/,
  // Elsewhere, saving without a name often means a database.
  /^(?=[^]*?(?:xcodeproj|pbxproj|ts-morph))[^]*?\.save(?:Sync)?\b/,
  /\bFile\.(?:write|delete|rename|binwrite)\s*\(?(?!\s*TEMP)|\bIO\.write\b|\bFileUtils\.\w+/,
  /\bfile_put_contents\s*\((?!\s*TEMP)/,
  /^(?=[^]*?\bsqlite)(?![^]*?\b(?:connect|Database|DatabaseSync)\(\s*(?:TEMP|['"]:memory:))[^]*?\b(?:execute\w*|exec|prepare)\s*\(\s*\w?['"`]{1,3}\s*(?:insert|update|delete|replace|drop|create|alter)\b/i,
];
/** Code that runs another program, up to where its words begin. */
export const RUNS_IN_CODE = /\b(system|popen|Popen|exec|execSync|execFile|execFileSync|spawn|spawnSync|run|call|check_call|check_output|shell_exec|execa|do shell script)\b\s*(?:\(\s*)?/g;
/** Languages in which exec runs a program. In the others it takes one of these modules, and exec, run and call often mean something else. */
export const EXEC_BUILT_IN = words('ruby rb perl pl php osascript');
export const RUNNING_MODULES = /subprocess|child_process|execa|shelljs|cross-spawn|tinyexec|\bzx\b|pexpect|\binvoke\b|\bBun\b|\bDeno\b/;

const pairs = (list: string) => Object.fromEntries(list.split(' ').map((pair) => pair.split('=') as [string, string]));
/** Short names in PowerShell, and the cmdlets that do the same as a program from the tables above. */
export const ALIASES: Record<string, string> = pairs(
  'gc=cat get-content=cat type=cat ls=ls get-childitem=ls gci=ls dir=ls get-location=pwd gl=pwd set-location=cd sl=cd chdir=cd push-location=pushd pop-location=popd echo=write-output write=write-output ' +
    'sc=set-content ac=add-content clc=clear-content ri=remove-item rm=remove-item del=remove-item erase=remove-item rd=remove-item rmdir=remove-item ni=new-item md=new-item mkdir=new-item mi=move-item mv=move-item move=move-item ' +
    'cpi=copy-item cp=copy-item copy=copy-item rni=rename-item ren=rename-item si=set-item cli=clear-item sp=set-itemproperty rp=remove-itemproperty clp=clear-itemproperty rnp=rename-itemproperty cpp=copy-itemproperty mp=move-itemproperty ' +
    'tee=tee-object epcsv=export-csv epal=export-alias iwr=invoke-webrequest irm=invoke-restmethod iex=invoke-expression saps=start-process start=start-process where=where-object ?=where-object %=foreach-object foreach=foreach-object ' +
    'sort=sort-object diff=compare-object compare=compare-object set=set-variable sv=set-variable r=invoke-history ft=format-table fl=format-list fw=format-wide fc=format-custom pwsh=powershell',
);
const same = (names: string, takes: string): Record<string, string> => Object.fromEntries(names.split(' ').map((name) => [name, takes]));
/**
 * Cmdlets and calls of .NET that write: what they take without a name, in that order, with a star at the paths that they change. Without any of
 * these, a cmdlet whose first one has a star gets its paths from the | in front of it.
 */
export const CMDLETS: Record<string, string> = {
  ...same('set-content add-content set-item', 'path* value'),
  ...same('clear-content remove-item clear-item export-clixml export-alias start-transcript set-acl unblock-file new-modulemanifest new-item', 'path*'),
  ...same('set-itemproperty new-itemproperty remove-itemproperty clear-itemproperty rename-itemproperty', 'path* name value'),
  ...{ 'rename-item': 'path* newname', 'move-item': 'path* destination*', 'copy-item': 'path destination*', 'out-file': 'filepath* encoding', 'tee-object': 'filepath* variable', 'export-csv': 'path* delimiter' },
  ...{ 'expand-archive': 'path destinationpath*', 'compress-archive': 'path destinationpath*', 'invoke-webrequest': 'uri outfile*', 'invoke-restmethod': 'uri outfile*', 'start-bitstransfer': 'source destination*' },
  ...same(['writealltext', 'writealllines', 'writeallbytes', 'appendalltext', 'appendalllines', 'appendtext', 'createtext', 'create', 'delete', 'openwrite', 'open'].map((one) => `[io.file]::${one}`).join(' '), 'path*'),
  ...same('[io.directory]::createdirectory [io.directory]::delete [io.streamwriter]::new [io.filestream]::new [io.compression.zipfile]::open [xml.xmlwriter]::create .save .saveas .delete .moveto .copyto', 'path*'),
  ...same('[io.file]::move [io.directory]::move', 'path* destination*'),
  // The first two can put it in the recycle bin.
  ...same(['deletefile', 'deletedirectory', 'movefile', 'movedirectory', 'renamefile', 'renamedirectory', 'writealltext', 'writeallbytes'].map((one) => `[microsoft.visualbasic.fileio.filesystem]::${one}`).join(' '), 'path*'),
  ...same('[io.file]::copy [io.compression.zipfile]::extracttodirectory [io.compression.zipfile]::createfromdirectory .downloadfile', 'path destination*'),
  '[io.file]::replace': 'path* destination* backup*',
};
/** Calls that open a file, and the place of the word that says whether they only read it. */
export const OPENS: Record<string, number> = { '[io.file]::open': 2, '[io.filestream]::new': 2, '[io.compression.zipfile]::open': 1 };
/** Parameters of those that stand alone. Any other one takes a value. */
// PowerShell itself refuses "rm -rf", but a server can also run it in Git Bash.
export const SWITCHES = 'rf fr force recurse append nonewline passthru noclobber nooverwrite container asbytestream notypeinformation useculture update usebasicparsing resume skipcertificatecheck skiphttperrorcheck skipheadervalidation disablekeepalive usedefaultcredentials wait nonewwindow loaduserprofile parent leaf resolve verbose debug confirm'.split(' ');
/** What a cmdlet's name starts with when it only looks, or when what it does lies outside of files. */
export const LOOKING = /^(get|select|where|foreach|test|measure|format|out|write|read|convertto|convertfrom|convert|compare|resolve|split|join|sort|group|find|show|import|start|stop|wait|receive|invoke|enable|disable|trace|debug|clear|push|pop|enter|exit)-/;
