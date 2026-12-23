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
  title: string;
  /** The same in a few words. */
  short: string;
  /** What someone gets with it. */
  gives: string;
  detail: Detail;
  checks: boolean;
}

export const PRESETS: readonly Preset[] = [
  { name: 'beginner', title: 'I’m new to coding', short: 'New to coding', gives: 'Hex, the little wizard, talks you through each change in everyday words and teaches every new word and idea.', detail: 'deep', checks: false },
  { name: 'new-tech', title: 'I code, and I’m learning a new tech', short: 'Learning a new tech', gives: 'Only what is different in that tech, next to what you know.', detail: 'normal', checks: false },
  { name: 'reviewer', title: 'I code, and I’m keeping an eye on the AI', short: 'Keeping an eye on the AI', gives: 'What and why in a line each, and a flag for what you didn’t ask for.', detail: 'brief', checks: true },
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
