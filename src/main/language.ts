import { app } from 'electron';
import { firstSpoken, speak, type Language } from '@shared/words';
import { saveSettings, settings } from './settings';

/** The language that AIDE speaks: the one that someone picked, or else the first one of their computer that it knows. */

const ofComputer = (of?: number) => firstSpoken(app.getPreferredSystemLanguages().slice(0, of));

export const speakChosen = (): void => speak(settings().language ?? ofComputer() ?? 'en');

/** Without `language`, it is the one of the computer again. */
export function chooseLanguage(language: Language | undefined): void {
  saveSettings({ language });
  speakChosen();
}

/**
 * The language that Claude Code is asked for. English is also what someone gets whose own language AIDE doesn't speak, and
 * the others on their computer may be ones that they only know a little. So unless they picked one, the explanations come in
 * the first language of the computer, or else in the one that they write to Claude Code in.
 */
export function languageOfNotes(): Language | undefined {
  const own = ofComputer(1);
  return settings().language ?? (own === 'en' ? undefined : own);
}
