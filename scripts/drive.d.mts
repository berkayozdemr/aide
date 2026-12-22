import type { ElectronApplication, Locator, Page } from 'playwright-core';

export function launch(options?: {
  folder?: string;
  profile?: string;
  dark?: boolean;
  size?: [number, number];
  /** Added to the environment. HOME is the profile folder unless you set it. */
  env?: Record<string, string>;
  /** A packaged app to test in place of the built files. */
  app?: string;
}): Promise<{
  app: ElectronApplication;
  page: Page;
  problems: string[];
  profile: string;
  command: (name: string) => Promise<void>;
  started: number;
}>;

/** The code in an editor, without the letters that are still to be typed. */
export function typedText(lines: Locator): Promise<string>;
