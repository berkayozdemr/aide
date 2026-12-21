import type { ElectronApplication, Page } from 'playwright-core';

export function launch(options?: {
  folder?: string;
  profile?: string;
  dark?: boolean;
  size?: [number, number];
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
