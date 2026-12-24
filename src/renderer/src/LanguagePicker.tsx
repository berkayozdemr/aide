import { ALL_LANGUAGES, LANGUAGES, spoken, words } from '@shared/words';

/** The languages, each in its own words. A click changes all of AIDE at once, and what Hex says from the next step on. */
export function LanguagePicker() {
  return (
    <div className="languages" role="group" aria-label={words().language}>
      {ALL_LANGUAGES.map((one) => (
        <button key={one} type="button" lang={one} aria-pressed={one === spoken()} onClick={() => window.aide.setLanguage(one)}>
          {LANGUAGES[one]}
        </button>
      ))}
    </div>
  );
}
