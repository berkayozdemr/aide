const mac = window.aide.platform === 'darwin';

/** Writes a shortcut the way the platform does: keys("P") is "⌘P" on a Mac and "Ctrl+P" elsewhere. */
export const keys = (key: string, shift = false) => (mac ? `${shift ? '⇧' : ''}⌘${key}` : `Ctrl+${shift ? 'Shift+' : ''}${key}`);
