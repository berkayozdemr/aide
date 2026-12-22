import { app, BrowserWindow, Menu, nativeTheme, type MenuItemConstructorOptions } from 'electron';
import type { Appearance, Command } from '@shared/api';
import { saveSettings, settings } from './settings';

export function buildMenu(newWindow: () => void): void {
  const mac = process.platform === 'darwin';
  const command = (label: string, name: Command, accelerator?: string): MenuItemConstructorOptions => ({
    label,
    ...(accelerator ? { accelerator } : {}),
    click: (_item, window) => {
      if (window instanceof BrowserWindow) window.webContents.send('command', name);
      else if (name === 'open-folder') newWindow();
    },
  });
  const appearance = (label: string, value: Appearance): MenuItemConstructorOptions => ({
    label,
    type: 'radio',
    checked: settings().appearance === value,
    click: () => {
      nativeTheme.themeSource = value;
      saveSettings({ appearance: value });
    },
  });
  const separator: MenuItemConstructorOptions = { type: 'separator' };

  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(mac ? [{ role: 'appMenu' } satisfies MenuItemConstructorOptions] : []),
      {
        label: 'File',
        submenu: [
          command('Open Folder…', 'open-folder', 'CmdOrCtrl+O'),
          { label: 'New Window', accelerator: 'CmdOrCtrl+Shift+N', click: newWindow },
          separator,
          command('Close Tab', 'close-tab', 'CmdOrCtrl+W'),
          command('Close Project', 'close-project'),
          separator,
          command('Disconnect Claude Code', 'disconnect'),
          ...(mac ? [] : [separator, { role: 'quit' } satisfies MenuItemConstructorOptions]),
        ],
      },
      {
        label: 'Edit',
        submenu: [
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' },
          separator,
          command('Find in File', 'find', 'CmdOrCtrl+F'),
          command('Search Project', 'search', 'CmdOrCtrl+Shift+F'),
        ],
      },
      {
        label: 'View',
        submenu: [
          command('Files', 'show-files', 'CmdOrCtrl+Shift+E'),
          command('Show or Hide Sidebar', 'toggle-sidebar', 'CmdOrCtrl+B'),
          command('Show or Hide Steps', 'toggle-steps', 'CmdOrCtrl+J'),
          command('Show or Hide Hex the Wizard', 'toggle-hex'),
          command('Wrap Long Lines', 'toggle-wrap', 'Alt+Z'),
          separator,
          command('Explanations…', 'explanations', 'CmdOrCtrl+,'),
          separator,
          command('Larger Text', 'text-larger', 'CmdOrCtrl+='),
          command('Smaller Text', 'text-smaller', 'CmdOrCtrl+-'),
          command('Default Text Size', 'text-reset', 'CmdOrCtrl+0'),
          separator,
          {
            label: 'Appearance',
            submenu: [appearance('Match System', 'system'), appearance('Light', 'light'), appearance('Dark', 'dark')],
          },
          separator,
          { role: 'togglefullscreen' },
          ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' } satisfies MenuItemConstructorOptions]),
        ],
      },
      {
        label: 'Go',
        submenu: [
          command('Next Step', 'next-step', 'CmdOrCtrl+Enter'),
          command('Fast-Forward This Step', 'forward-step', 'CmdOrCtrl+Shift+Enter'),
          command('Fast-Forward the Whole Request', 'forward-request', 'CmdOrCtrl+Alt+Enter'),
          command('Turn Countdown On or Off', 'toggle-countdown'),
          command('Stop the Countdown', 'stay', 'CmdOrCtrl+.'),
          separator,
          command('Go to File…', 'quick-open', 'CmdOrCtrl+P'),
          command('Go to Line…', 'go-to-line', 'Ctrl+G'),
          separator,
          command('Next Tab', 'next-tab', mac ? 'Cmd+Shift+]' : 'Ctrl+PageDown'),
          command('Previous Tab', 'previous-tab', mac ? 'Cmd+Shift+[' : 'Ctrl+PageUp'),
        ],
      },
      { role: 'windowMenu' },
    ]),
  );
}
