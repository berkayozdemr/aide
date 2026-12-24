// The build reads this file too, and doesn't know "@shared".
import { words } from '../../shared/words';

/**
 * Picks a grammar from a file's name. Anything unknown is shown as plain text.
 * Only these grammars go into the app. A test keeps out those whose license doesn't fit: nginx, Ada, Racket and V
 * are under the GPL, GLSL and Tcl have none.
 */

const byName: Record<string, string> = {
  dockerfile: 'docker', containerfile: 'docker', makefile: 'make', gnumakefile: 'make', kbuild: 'make',
  'cmakelists.txt': 'cmake', gemfile: 'ruby', rakefile: 'ruby', podfile: 'ruby', fastfile: 'ruby', brewfile: 'ruby',
  vagrantfile: 'ruby', jenkinsfile: 'groovy', justfile: 'just', codeowners: 'codeowners', 'go.mod': 'go',
  '.bashrc': 'shellscript', '.bash_profile': 'shellscript', '.zshrc': 'shellscript', '.zprofile': 'shellscript',
  '.profile': 'shellscript', '.gitconfig': 'ini', '.gitmodules': 'ini', '.editorconfig': 'ini', '.npmrc': 'ini',
  '.babelrc': 'jsonc', '.eslintrc': 'jsonc', '.prettierrc': 'jsonc', '.swcrc': 'jsonc', 'composer.lock': 'json',
  'cargo.lock': 'toml', 'poetry.lock': 'toml', 'uv.lock': 'toml', pipfile: 'toml', 'pipfile.lock': 'json', 'yarn.lock': 'yaml',
  'package.resolved': 'json', '.vimrc': 'viml',
};

const byExtension: Record<string, string> = {
  ts: 'typescript', mts: 'typescript', cts: 'typescript', tsx: 'tsx', js: 'javascript', mjs: 'javascript', cjs: 'javascript',
  jsx: 'jsx', json: 'json', jsonc: 'jsonc', json5: 'json5', jsonl: 'jsonl', ndjson: 'jsonl', ipynb: 'json', webmanifest: 'json', map: 'json',
  html: 'html', htm: 'html', xhtml: 'html', vue: 'vue', svelte: 'svelte', astro: 'astro', css: 'css', scss: 'scss', sass: 'sass',
  less: 'less', styl: 'stylus', pcss: 'postcss', md: 'markdown', markdown: 'markdown', mdx: 'mdx', rst: 'rst', adoc: 'asciidoc', tex: 'latex', bib: 'bibtex',
  xml: 'xml', svg: 'xml', plist: 'xml', xsd: 'xml', xsl: 'xsl', xslt: 'xsl', csproj: 'xml', fsproj: 'xml', props: 'xml',
  storyboard: 'xml', xib: 'xml', entitlements: 'xml', xaml: 'xml', yml: 'yaml', yaml: 'yaml', toml: 'toml', ini: 'ini', cfg: 'ini', conf: 'ini',
  properties: 'properties', env: 'dotenv', csv: 'csv', tsv: 'tsv', py: 'python', pyi: 'python', pyw: 'python', rb: 'ruby', rake: 'ruby', gemspec: 'ruby',
  erb: 'erb', php: 'php', blade: 'blade', go: 'go', rs: 'rust', java: 'java', kt: 'kotlin', kts: 'kotlin', scala: 'scala', sc: 'scala', groovy: 'groovy',
  gradle: 'groovy', clj: 'clojure', cljs: 'clojure', cljc: 'clojure', edn: 'clojure', swift: 'swift', m: 'objective-c', mm: 'objective-cpp',
  c: 'c', h: 'c', cc: 'cpp', cpp: 'cpp', cxx: 'cpp', hpp: 'cpp', hh: 'cpp', hxx: 'cpp', ino: 'cpp', cu: 'cpp', cs: 'csharp', fs: 'fsharp', fsx: 'fsharp', fsi: 'fsharp',
  vb: 'vb', dart: 'dart', lua: 'lua', pl: 'perl', pm: 'perl', r: 'r', jl: 'julia', ex: 'elixir', exs: 'elixir', erl: 'erlang', hrl: 'erlang',
  hs: 'haskell', elm: 'elm', ml: 'ocaml', mli: 'ocaml', nim: 'nim', zig: 'zig', v: 'verilog', vala: 'vala', d: 'd', cr: 'crystal', gleam: 'gleam',
  sol: 'solidity', move: 'move', cairo: 'cairo', vy: 'vyper', sh: 'shellscript', bash: 'shellscript', zsh: 'shellscript', fish: 'fish', ps1: 'powershell',
  psm1: 'powershell', bat: 'bat', cmd: 'bat', sql: 'sql', prisma: 'prisma', graphql: 'graphql', gql: 'graphql', proto: 'proto', tf: 'terraform',
  tfvars: 'terraform', hcl: 'hcl', nix: 'nix', bicep: 'bicep', dockerfile: 'docker', mk: 'make', cmake: 'cmake', asm: 'asm', s: 'asm', glsl: 'hlsl',
  vert: 'hlsl', frag: 'hlsl', wgsl: 'wgsl', hlsl: 'hlsl', metal: 'cpp', shader: 'shaderlab', gd: 'gdscript', tscn: 'gdresource', tres: 'gdresource',
  vhd: 'vhdl', vhdl: 'vhdl', sv: 'system-verilog', svh: 'system-verilog', f90: 'fortran-free-form', f: 'fortran-fixed-form', pas: 'pascal',
  lisp: 'common-lisp', el: 'emacs-lisp', scm: 'scheme', rkt: 'scheme', vim: 'viml', diff: 'diff', patch: 'diff', log: 'log', http: 'http',
  pug: 'pug', hbs: 'handlebars', handlebars: 'handlebars', mustache: 'handlebars', liquid: 'liquid', twig: 'twig', haml: 'haml', jinja: 'jinja', j2: 'jinja',
  awk: 'awk', apex: 'apex', cls: 'apex', feature: 'gherkin', wat: 'wasm', cobol: 'cobol', cbl: 'cobol', dts: 'c', dtsi: 'c',
};

const labels: Record<string, string> = {
  typescript: 'TypeScript', tsx: 'TypeScript React', javascript: 'JavaScript', jsx: 'JavaScript React', json: 'JSON',
  jsonc: 'JSON', json5: 'JSON5', jsonl: 'JSON Lines', html: 'HTML', css: 'CSS', scss: 'SCSS', cpp: 'C++', csharp: 'C#', fsharp: 'F#', 'objective-c': 'Objective-C',
  'objective-cpp': 'Objective-C++', php: 'PHP', sql: 'SQL', graphql: 'GraphQL', yaml: 'YAML', toml: 'TOML', ini: 'INI', xml: 'XML', csv: 'CSV', tsv: 'TSV',
  shellscript: 'Shell', powershell: 'PowerShell', docker: 'Dockerfile', make: 'Makefile', cmake: 'CMake', mdx: 'MDX', latex: 'LaTeX', asm: 'Assembly',
  hlsl: 'HLSL', wgsl: 'WGSL', hcl: 'HCL', vhdl: 'VHDL', viml: 'Vim script', rst: 'reStructuredText', bat: 'Batch',
  ocaml: 'OCaml', proto: 'Protocol Buffers', gdscript: 'GDScript', postcss: 'PostCSS', erb: 'ERB', vb: 'Visual Basic', http: 'HTTP',
};

export function languageOf(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  // Own keys only: a file can be called "constructor".
  if (Object.hasOwn(byName, name)) return byName[name]!;
  if (name === '.env' || name.startsWith('.env.')) return 'dotenv';
  if (name.startsWith('dockerfile.')) return 'docker';
  if (name.startsWith('makefile.')) return 'make';
  if (name.endsWith('.blade.php')) return 'blade';
  if (/^(ts|js)config.*\.json$/.test(name)) return 'jsonc';
  const ending = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : '';
  return Object.hasOwn(byExtension, ending) ? byExtension[ending]! : 'plaintext';
}

export const languageLabel = (id: string) =>
  id === 'plaintext' ? words().file.plainText : id === 'dotenv' ? words().file.environment : labels[id] ?? id.charAt(0).toUpperCase() + id.slice(1).replaceAll('-', ' ');

export const knownLanguages = () => new Set([...Object.values(byName), ...Object.values(byExtension)]);
