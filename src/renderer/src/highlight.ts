import { createHighlighterCore, type HighlighterCore } from 'shiki/core';
import { createOnigurumaEngine } from 'shiki/engine/oniguruma';
import { bundledLanguages, type BundledLanguage } from 'shiki/langs';
import { monaco } from './monaco';
import { editorColors, syntaxThemes } from './theme';

/** Colors code with the same grammars VS Code uses, loaded one language at a time when first needed. */

type RuleStack = Parameters<ReturnType<HighlighterCore['getLanguage']>['tokenizeLine2']>[1];

class LineState implements monaco.languages.IState {
  constructor(readonly stack: RuleStack) {}
  clone() {
    return new LineState(this.stack);
  }
  equals(other: monaco.languages.IState) {
    if (!(other instanceof LineState)) return false;
    if (this.stack === other.stack) return true;
    return this.stack !== null && other.stack !== null && this.stack.equals(other.stack);
  }
}

const highlighter = createHighlighterCore({
  themes: syntaxThemes,
  langs: [],
  engine: createOnigurumaEngine(import('shiki/wasm')),
});

/** Minified files put megabytes on one line. Coloring those would freeze the window for seconds. */
const LONGEST_COLORED_LINE = 20_000;

const ready = new Map<string, Promise<void>>();
const loaded = new Set(['plaintext']);
const providers = new Map<string, monaco.IDisposable>();

/** Whether text in this language can have its colors right away. */
export const isLoaded = (id: string) => loaded.has(id);

export function ensureLanguage(id: string): Promise<void> {
  if (id === 'plaintext') return Promise.resolve();
  let loading = ready.get(id);
  if (!loading) {
    loading = loadLanguage(id).catch((error: unknown) => console.warn(`No colors for ${id}`, error));
    ready.set(id, loading);
  }
  return loading;
}

async function loadLanguage(id: string): Promise<void> {
  monaco.languages.register({ id });
  monaco.languages.setLanguageConfiguration(id, {
    brackets: [
      ['{', '}'],
      ['[', ']'],
      ['(', ')'],
    ],
  });
  const grammar = bundledLanguages[id as BundledLanguage];
  if (!grammar) throw new Error('not bundled');
  const shiki = await highlighter;
  await shiki.loadLanguage(grammar);
  provideTokens(shiki, id);
  loaded.add(id);
}

function provideTokens(shiki: HighlighterCore, id: string): void {
  const grammar = shiki.getLanguage(id);
  const languageId = monaco.languages.getEncodedLanguageId(id);
  // One uncolored token: the language, then the theme's default text and background.
  const plain = new Uint32Array([0, (languageId | (1 << 15) | (2 << 24)) >>> 0]);
  providers.get(id)?.dispose();
  providers.set(
    id,
    monaco.languages.setTokensProvider(id, {
      getInitialState: () => new LineState(null),
      tokenizeEncoded(line, state) {
        if (line.length > LONGEST_COLORED_LINE) return { tokens: plain, endState: state };
        const result = grammar.tokenizeLine2(line, (state as LineState).stack, 200);
        const { tokens } = result;
        // The lowest byte says which language a token belongs to. Bracket matching needs it.
        for (let i = 1; i < tokens.length; i += 2) tokens[i] = ((tokens[i]! & ~0xff) | languageId) >>> 0;
        return { tokens, endState: new LineState(result.ruleStack) };
      },
    }),
  );
}

for (const theme of syntaxThemes) {
  const name = theme.name as keyof typeof editorColors;
  monaco.editor.defineTheme(name, {
    base: theme.type === 'dark' ? 'vs-dark' : 'vs',
    inherit: true,
    rules: [],
    colors: editorColors[name],
  });
}

const prefersDark = window.matchMedia('(prefers-color-scheme: dark)');

async function applyTheme(): Promise<void> {
  const name = prefersDark.matches ? 'aide-dark' : 'aide-light';
  monaco.editor.setTheme(name);
  const shiki = await highlighter;
  const { colorMap } = shiki.setTheme(name);
  monaco.languages.setColorMap(colorMap);
  for (const id of providers.keys()) provideTokens(shiki, id);
}

prefersDark.addEventListener('change', () => void applyTheme());
export const themeReady = applyTheme();
