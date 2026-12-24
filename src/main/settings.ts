import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, type Rectangle } from 'electron';
import type { Appearance, ProjectSettings } from '@shared/api';
import { readGuide } from '@shared/guide';
import { readLanguage, type Language } from '@shared/words';

interface Settings {
  recents: string[];
  /** The project to open again at the next launch. */
  lastProject: string | null;
  bounds?: Rectangle;
  appearance: Appearance;
  /** Not there when AIDE goes by the language of the computer. */
  language?: Language | undefined;
  /** By root folder. */
  projects: Record<string, ProjectSettings>;
}

const defaults: Settings = { recents: [], lastProject: null, appearance: 'system', projects: {} };
const file = () => join(app.getPath('userData'), 'settings.json');
let cache: Settings | undefined;

export function settings(): Settings {
  if (!cache) {
    try {
      cache = { ...defaults, ...(JSON.parse(readFileSync(file(), 'utf8').replace(/^\uFEFF/, '')) as Partial<Settings>) };
      // Someone may have changed the file by hand.
      cache.language = readLanguage(cache.language);
    } catch {
      cache = { ...defaults };
    }
  }
  return cache;
}

export function saveSettings(change: Partial<Settings>): void {
  cache = { ...settings(), ...change };
  try {
    writeFileSync(file(), JSON.stringify(cache, null, 2));
  } catch (error) {
    console.error('Could not save settings', error);
  }
}

export function projectSettings(root: string): ProjectSettings {
  const { guide: saved, ...others } = settings().projects[root] ?? {};
  const guide = readGuide(saved);
  return guide ? { ...others, guide } : others;
}

export function saveProjectSettings(root: string, change: ProjectSettings): void {
  saveSettings({ projects: { ...settings().projects, [root]: { ...projectSettings(root), ...change } } });
}

export function forgetProject(root: string): void {
  const { recents, projects } = settings();
  const { [root]: _, ...others } = projects;
  saveSettings({ recents: recents.filter((recent) => recent !== root), projects: others });
}
