import type { CSSProperties } from 'react';
import { fileKind, folderKind } from './fileKinds';

const paths = {
  chevron: 'M6 4l4 4-4 4',
  close: 'M4.5 4.5l7 7M11.5 4.5l-7 7',
  search: 'M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM10.5 10.5L13.5 13.5',
  files: 'M2.5 4h4l1.5 1.5h5.5v7h-11z',
  sidebar: 'M2.5 3.5h11v9h-11zM6.5 3.5v9',
  collapse: 'M5 6l3-3 3 3M5 10l3 3 3-3',
  folder: 'M2 4.2h4l1.4 1.5H14v6.8H2z',
  'folder-open': 'M2 10.8V3.7h3.8l1.4 1.5h5.3v.9H4.2zM5.2 8.6h9.4l-1.9 4.2H3.3z',
  file: 'M4 2.5h5l3 3v8H4zM9 2.5v3h3',
  image: 'M2.5 3.5h11v9h-11zM3 11.5l3-3.5 2.5 2.5L10.5 9l2.5 2.5M10.5 6.2v.1',
  steps: 'M3.5 4h.1M3.5 8h.1M3.5 12h.1M6.5 4h7M6.5 8h7M6.5 12h7',
  check: 'M3.5 8.5l3 3 6-7',
  back: 'M6 4L3 7l3 3M3 7h6.5a3.5 3.5 0 0 1 0 7H8',
  before: 'M10 4L6 8l4 4',
  skip: 'M4 4l5 4-5 4zM12 4v8',
  forward: 'M3 4l5 4-5 4zM8.5 4l5 4-5 4z',
  pause: 'M5.5 4v8M10.5 4v8',
  again: 'M12.6 6A5 5 0 1 0 13 8.6M12.8 3v3.2H9.6',
  book: 'M8 4.2C6.6 3.2 4.6 3 2.5 3v9c2.1 0 4.1.2 5.5 1.2 1.4-1 3.4-1.2 5.5-1.2V3c-2.1 0-4.1.2-5.5 1.2zM8 4.2v9',
  flag: 'M4 14V2.5M4 3h8l-2 3 2 3H4',
  lock: 'M3.5 7.5h9v6h-9zM5.5 7.5V5a2.5 2.5 0 0 1 5 0v2.5',
} as const;

export type IconName = keyof typeof paths;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className={`icon icon-${name}`} viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d={paths[name]} fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The colored icon in front of a name in the left panel. */
export function KindIcon({ path, folder }: { path: string; folder?: 'open' | 'closed' | undefined }) {
  const kind = folder ? folderKind(folder === 'open') : fileKind(path);
  return (
    <span className="kind" style={{ '--hue': kind.hue } as CSSProperties} aria-hidden="true">
      {'icon' in kind ? <Icon name={kind.icon} /> : kind.glyph}
    </span>
  );
}
