import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, type Rectangle } from 'electron';
import type { Appearance } from '@shared/api';

interface Settings {
  recents: string[];
  /** The project to open again at the next launch. */
  lastProject: string | null;
  bounds?: Rectangle;
  appearance: Appearance;
  /** Hold the agent before each change until someone presses Next. */
  pausing: boolean;
}

const defaults: Settings = { recents: [], lastProject: null, appearance: 'system', pausing: true };
const file = () => join(app.getPath('userData'), 'settings.json');
let cache: Settings | undefined;

export function settings(): Settings {
  if (!cache) {
    try {
      cache = { ...defaults, ...(JSON.parse(readFileSync(file(), 'utf8')) as Partial<Settings>) };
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
