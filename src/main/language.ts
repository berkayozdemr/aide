import { app } from 'electron';
import { firstSpoken, speak, type Language } from '@shared/words';
import { saveSettings, settings } from './settings';

/** The language that AIDE speaks: the one that someone picked, or else the first one of their computer that it knows. */

const ofComputer = () => firstSpoken(app.getPreferredSystemLanguages());

export const speakChosen = (): void => speak(settings().language ?? ofComputer() ?? 'en');

/** Without `language`, it is the one of the computer again. */
export function chooseLanguage(language: Language | undefined): void {
  saveSettings({ language });
  speakChosen();
}

/**
 * The language that Claude Code is asked for. English is also what someone gets whose own language AIDE doesn't speak. So
 * unless they picked it, the explanations come in the language that they write to Claude Code in.
 */
export function languageOfNotes(): Language | undefined {
  const own = ofComputer();
  return settings().language ?? (own === 'en' ? undefined : own);
}
