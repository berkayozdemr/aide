import { speak, type Language } from '@shared/words';
import { useStore } from './store';

/** The search box in the editor, and what a screen reader says there. The editor brings its own words along, in English. */
const EDITOR_WORDS: Partial<Record<Language, () => Promise<unknown>>> = {
  tr: () => import('monaco-editor/nls/lang/tr.js'),
  de: () => import('monaco-editor/nls/lang/de.js'),
};

function speakHere(language: Language): void {
  speak(language);
  document.documentElement.lang = language;
  useStore.setState({ language });
}

/** The editor picks up its words when it loads. So they come first, and after a change they come with the next start of AIDE. */
export async function start(): Promise<void> {
  window.aide.onLanguage(speakHere);
  const language = await window.aide.language();
  speakHere(language);
  await EDITOR_WORDS[language]?.();
}
