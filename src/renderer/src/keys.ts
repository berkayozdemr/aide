import { words } from '@shared/words';

const mac = window.aide.platform === 'darwin';

/** Writes a shortcut the way the platform does: keys("P") is "⌘P" on a Mac and "Ctrl+P" elsewhere, or "Strg+P" on a German keyboard. "↵" is the Enter key. */
export function keys(key: string, also?: 'shift' | 'alt'): string {
  if (mac) return `${also ? { shift: '⇧', alt: '⌥' }[also] : ''}⌘${key}`;
  const { keyNames } = words();
  return [keyNames.control, ...(also ? [keyNames[also]] : []), key === '↵' ? keyNames.enter : key].join('+');
}
