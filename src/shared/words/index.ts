import type { Step } from '../follow';
import { de } from './de';
import { en } from './en';
import { tr } from './tr';

/** The languages that AIDE speaks. For another one, copy en.ts, translate it, and add it here. */
const WORDS = { en, tr, de };

export type Words = typeof en;
export type Language = keyof typeof WORDS;

/** Each in its own words, so that everyone finds theirs. */
export const LANGUAGES: Record<Language, string> = { en: 'English', tr: 'Türkçe', de: 'Deutsch' };
export const ALL_LANGUAGES = Object.keys(LANGUAGES) as Language[];

let current: Language = 'en';
/** What AIDE says, in the language that it speaks now. Ask each time, because someone can change it. */
export const words = (): Words => WORDS[current];
export const wordsIn = (language: Language): Words => WORDS[language];
export const spoken = (): Language => current;
export const speak = (language: Language): void => void (current = language);

export const readLanguage = (saved: unknown): Language | undefined => ALL_LANGUAGES.find((one) => one === saved);

/** The first one that AIDE speaks, out of what someone set on their computer, such as "de-AT". */
export const firstSpoken = (wanted: readonly string[]): Language | undefined => wanted.map((one) => readLanguage(one.toLowerCase().split(/[-_]/)[0])).find((one) => one !== undefined);

/** What a step is called. For most steps, that is a name and what the agent does with it. */
export const labelOf = ({ label, does }: Pick<Step, 'label' | 'does'>, { does: phrases } = words()): string => (does ? phrases[does](label) : label);

/** What went wrong. It turns into a sentence where it is shown, so that it changes with the language. `reason` is what another program said about it. */
export interface Trouble {
  is: keyof Words['problem'];
  reason?: string;
  file?: string;
}
export function tell({ is, reason = '', file = '' }: Trouble): string {
  const says = words().problem[is];
  return (typeof says === 'string' ? says : says(reason, file)).trim();
}
