import { useEffect, useRef, useState, type ReactNode } from 'react';
import { DETAILS, guideFor, isAdjusted, PRESETS, type Guide } from '@shared/guide';
import { words } from '@shared/words';
import { chooseGuide } from './actions';
import { Hex } from './Hex';
import { LanguagePicker } from './LanguagePicker';
import { useStore } from './store';

/** What the explanations are set to, in a few words. */
export function guideName(guide: Guide | undefined): string {
  if (!guide) return words().guide.choose;
  if (guide.preset === 'new-tech' && guide.learning.trim()) return words().guide.learning(guide.learning.trim());
  return words().presets[guide.preset].short;
}

/** Asks who the explanations are for. It opens by itself for a new project, and later on from the left panel or the menu. */
export function GuideDialog() {
  const project = useStore((state) => state.project)!;
  const current = useStore((state) => state.projectSettings.guide);
  const hex = useStore((state) => state.hex);
  const [guide, setGuide] = useState<Guide | null>(() => current ?? useStore.getState().lastGuide);
  // What was chosen for another project comes along, so it has to be in sight.
  const [adjusted] = useState(() => !!guide && isAdjusted(guide));
  const dialog = useRef<HTMLDialogElement>(null);
  /** Selecting text can end outside the dialog, and that is no click on what is behind it. */
  const pressedOutside = useRef(false);
  // Closed this way, the button that opened it gets the focus back.
  const close = () => dialog.current?.close();
  const { guide: says, presets } = words();
  const change = (part: Partial<Guide>) => setGuide((now) => now && { ...now, ...part });

  useEffect(() => {
    dialog.current?.showModal();
    // Without this, the first choice looks like it is picked already.
    dialog.current?.focus();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="guide"
      tabIndex={-1}
      aria-labelledby="guide-title"
      onClose={() => useStore.setState({ picker: null })}
      onPointerDown={(event) => (pressedOutside.current = event.target === dialog.current)}
      onClick={(event) => event.target === dialog.current && pressedOutside.current && close()}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!guide) return;
          chooseGuide(guide);
          close();
        }}
      >
        <header>
          {hex && <Hex pose="wave" />}
          <div>
            <h2 id="guide-title">{says.title(project.name)}</h2>
            <p>{hex ? says.withHex : says.withoutHex}</p>
          </div>
        </header>
        <LanguagePicker />
        <div className="presets" role="radiogroup" aria-labelledby="guide-title">
          {PRESETS.map((preset) => {
            const chosen = guide?.preset === preset.name;
            return (
              <div key={preset.name} className="preset" data-chosen={chosen || undefined}>
                <label>
                  <input type="radio" name="preset" checked={chosen} onChange={() => setGuide(guideFor(preset, guide ?? {}))} />
                  <span>
                    <strong>{presets[preset.name].title}</strong>
                    <small>{presets[preset.name].gives}</small>
                  </span>
                </label>
                {chosen && preset.name === 'new-tech' && (
                  <div className="preset-more">
                    <TextField label={says.iLearn} example="SwiftUI" value={guide.learning} onChange={(learning) => change({ learning })} />
                    <TextField label={says.iKnow} example="React" value={guide.knows} onChange={(knows) => change({ knows })} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {guide && (
          <details className="adjust" open={adjusted || undefined}>
            <summary>{says.adjust}</summary>
            <fieldset className="segments">
              <legend>{says.eachStep}</legend>
              {DETAILS.map((detail) => (
                <label key={detail}>
                  <input type="radio" name="detail" checked={guide.detail === detail} onChange={() => change({ detail })} />
                  <span>{says.details[detail]}</span>
                </label>
              ))}
            </fieldset>
            <label className="tick">
              <input type="checkbox" checked={guide.checks} onChange={(event) => change({ checks: event.target.checked })} />
              <span>{says.checks}</span>
            </label>
            <Field label={says.about}>
              <textarea rows={2} maxLength={500} value={guide.about} placeholder={says.aboutExample} onChange={(event) => change({ about: event.target.value })} />
            </Field>
          </details>
        )}
        <footer>
          <small>{current ? says.fromNextStep : says.anyTime}</small>
          <button type="button" className="plain" onClick={close}>
            {current ? says.cancel : says.notNow}
          </button>
          <button className="primary" disabled={!guide}>
            {current ? says.save : says.start}
          </button>
        </footer>
      </form>
    </dialog>
  );
}

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="field">
    <span>{label}</span>
    {children}
  </label>
);

function TextField({ label, example, value, onChange }: { label: string; example: string; value: string; onChange: (value: string) => void }) {
  return (
    <Field label={label}>
      <input type="text" maxLength={80} value={value} placeholder={example} onChange={(event) => onChange(event.target.value)} />
    </Field>
  );
}
