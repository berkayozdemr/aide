const mac = window.aide.platform === 'darwin';

/** Writes a shortcut the way the platform does: keys("P") is "⌘P" on a Mac and "Ctrl+P" elsewhere. */
export const keys = (key: string, also?: 'shift' | 'alt') =>
  mac ? `${also ? { shift: '⇧', alt: '⌥' }[also] : ''}⌘${key}` : `Ctrl+${also ? { shift: 'Shift+', alt: 'Alt+' }[also] : ''}${key}`;
