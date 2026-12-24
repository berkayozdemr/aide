/** Who the explanations are for, and how much they say. Someone picks a preset for each project and can change it at any time. */

export type PresetName = 'beginner' | 'new-tech' | 'reviewer';

/** Brief is what a change does and why. The others also teach what is new, in a few sentences or thoroughly. */
export const DETAILS = ['brief', 'normal', 'deep'] as const;
export type Detail = (typeof DETAILS)[number];

export interface Guide {
  preset: PresetName;
  detail: Detail;
  /** Point out what wasn't asked for, what rests on a guess and what could break. */
  checks: boolean;
  /** Only for someone who learns a new tech, such as "SwiftUI", and what they know already. */
  learning: string;
  knows: string;
  /** Anything else about them, in their own words. */
  about: string;
}

export interface Preset {
  name: PresetName;
  detail: Detail;
  checks: boolean;
}

/** What they are called is in shared/words. */
export const PRESETS: readonly Preset[] = [
  { name: 'beginner', detail: 'deep', checks: false },
  { name: 'new-tech', detail: 'normal', checks: false },
  { name: 'reviewer', detail: 'brief', checks: true },
];

/** What was saved, as a guide. Someone may have changed the file by hand. */
export function readGuide(saved: unknown): Guide | undefined {
  const { preset, detail, checks, learning, knows, about } = (saved ?? {}) as Record<string, unknown>;
  const from = PRESETS.find((one) => one.name === preset);
  if (!from) return undefined;
  const words = (value: unknown) => (typeof value === 'string' ? value : '');
  return {
    preset: from.name,
    detail: DETAILS.find((one) => one === detail) ?? from.detail,
    checks: typeof checks === 'boolean' ? checks : from.checks,
    learning: words(learning),
    knows: words(knows),
    about: words(about),
  };
}

/** Whether someone changed more than the preset itself. */
export const isAdjusted = (guide: Guide): boolean => {
  const { detail, checks } = PRESETS.find((preset) => preset.name === guide.preset)!;
  return guide.detail !== detail || guide.checks !== checks || guide.about.trim() !== '';
};

export const guideFor = ({ name, detail, checks }: Preset, own: Partial<Guide> = {}): Guide => ({ learning: '', knows: '', about: '', ...own, preset: name, detail, checks });
