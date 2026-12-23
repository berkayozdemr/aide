import { useEffect, useRef, useState, type ReactNode } from 'react';
import { guideFor, isAdjusted, PRESETS, type Detail, type Guide } from '@shared/guide';
import { chooseGuide } from './actions';
import { Hex } from './Hex';
import { useStore } from './store';

const DETAILS: [Detail, string][] = [
  ['brief', 'What and why'],
  ['normal', 'Plus what is new'],
  ['deep', 'Full lessons'],
];

/** What the explanations are set to, in a few words. */
export function guideName(guide: Guide | undefined): string {
  if (!guide) return 'Choose your explanations';
  if (guide.preset === 'new-tech' && guide.learning.trim()) return `Learning ${guide.learning.trim()}`;
  return PRESETS.find((preset) => preset.name === guide.preset)!.short;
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
            <h2 id="guide-title">What brings you to {project.name}?</h2>
            <p>{hex ? 'Hex talks you through each change, in a way that fits you.' : 'AIDE fits its explanations to you.'}</p>
          </div>
        </header>
        <div className="presets" role="radiogroup" aria-labelledby="guide-title">
          {PRESETS.map((preset) => {
            const chosen = guide?.preset === preset.name;
            return (
              <div key={preset.name} className="preset" data-chosen={chosen || undefined}>
                <label>
                  <input type="radio" name="preset" checked={chosen} onChange={() => setGuide(guideFor(preset, guide ?? {}))} />
                  <span>
                    <strong>{preset.title}</strong>
                    <small>{preset.gives}</small>
                  </span>
                </label>
                {chosen && preset.name === 'new-tech' && (
                  <div className="preset-more">
                    <TextField label="I’m learning" example="SwiftUI" value={guide.learning} onChange={(learning) => change({ learning })} />
                    <TextField label="I already know" example="React" value={guide.knows} onChange={(knows) => change({ knows })} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {guide && (
          <details className="adjust" open={adjusted || undefined}>
            <summary>Adjust</summary>
            <fieldset className="segments">
              <legend>Each step explains</legend>
              {DETAILS.map(([detail, label]) => (
                <label key={detail}>
                  <input type="radio" name="detail" checked={guide.detail === detail} onChange={() => change({ detail })} />
                  <span>{label}</span>
                </label>
              ))}
            </fieldset>
            <label className="tick">
              <input type="checkbox" checked={guide.checks} onChange={(event) => change({ checks: event.target.checked })} />
              <span>Flag what I didn’t ask for, guesses and risks</span>
            </label>
            <Field label="Anything else about you">
              <textarea rows={2} maxLength={500} value={guide.about} placeholder="I’m a designer and know some CSS." onChange={(event) => change({ about: event.target.value })} />
            </Field>
          </details>
        )}
        <footer>
          <small>{current ? 'Applies from Claude Code’s next step on.' : 'You can change this at any time, at the bottom left.'}</small>
          <button type="button" className="plain" onClick={close}>
            {current ? 'Cancel' : 'Not now'}
          </button>
          <button className="primary" disabled={!guide}>
            {current ? 'Save' : 'Start'}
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
