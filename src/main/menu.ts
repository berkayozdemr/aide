import { app, BrowserWindow, Menu, nativeTheme, type MenuItemConstructorOptions } from 'electron';
import type { Appearance, Command } from '@shared/api';
import { ALL_LANGUAGES, LANGUAGES, words, type Language } from '@shared/words';
import { saveSettings, settings } from './settings';

/** Electron only has English names for the items that it brings along, so all of them get one here. */
export function buildMenu(newWindow: () => void, pickLanguage: (language: Language | undefined) => void): void {
  const mac = process.platform === 'darwin';
  const says = words().menu;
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
  const language = (label: string, value?: Language): MenuItemConstructorOptions => ({
    label,
    type: 'radio',
    checked: settings().language === value,
    click: () => pickLanguage(value),
  });
  const separator: MenuItemConstructorOptions = { type: 'separator' };
  const appMenu: MenuItemConstructorOptions = {
    role: 'appMenu',
    submenu: [
      { role: 'about', label: says.about },
      separator,
      { role: 'services', label: says.services },
      separator,
      { role: 'hide', label: says.hide },
      { role: 'hideOthers', label: says.hideOthers },
      { role: 'unhide', label: says.showAll },
      separator,
      { role: 'quit', label: says.quit },
    ],
  };

  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(mac ? [appMenu] : []),
      {
        label: says.file,
        submenu: [
          command(says.openFolder, 'open-folder', 'CmdOrCtrl+O'),
          { label: says.newWindow, accelerator: 'CmdOrCtrl+Shift+N', click: newWindow },
          separator,
          command(says.closeTab, 'close-tab', 'CmdOrCtrl+W'),
          command(says.closeProject, 'close-project'),
          separator,
          command(says.disconnect, 'disconnect'),
          ...(mac ? [] : [separator, { role: 'quit', label: says.quit } satisfies MenuItemConstructorOptions]),
        ],
      },
      {
        label: says.edit,
        submenu: [
          { role: 'cut', label: says.cut },
          { role: 'copy', label: says.copy },
          { role: 'paste', label: says.paste },
          { role: 'selectAll', label: says.selectAll },
          separator,
          command(says.findInFile, 'find', 'CmdOrCtrl+F'),
          command(says.searchProject, 'search', 'CmdOrCtrl+Shift+F'),
        ],
      },
      {
        label: says.view,
        submenu: [
          command(says.files, 'show-files', 'CmdOrCtrl+Shift+E'),
          command(says.sidebar, 'toggle-sidebar', 'CmdOrCtrl+B'),
          command(says.steps, 'toggle-steps', 'CmdOrCtrl+J'),
          command(says.hex, 'toggle-hex'),
          command(says.wrap, 'toggle-wrap', 'Alt+Z'),
          separator,
          command(says.explanations, 'explanations', 'CmdOrCtrl+,'),
          {
            label: says.language,
            submenu: [language(says.system), ...ALL_LANGUAGES.map((one) => language(LANGUAGES[one], one))],
          },
          separator,
          command(says.larger, 'text-larger', 'CmdOrCtrl+='),
          command(says.smaller, 'text-smaller', 'CmdOrCtrl+-'),
          command(says.defaultSize, 'text-reset', 'CmdOrCtrl+0'),
          separator,
          {
            label: says.appearance,
            submenu: [appearance(says.system, 'system'), appearance(says.light, 'light'), appearance(says.dark, 'dark')],
          },
          separator,
          { role: 'togglefullscreen', label: says.fullScreen },
          ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' } satisfies MenuItemConstructorOptions]),
        ],
      },
      {
        label: says.go,
        submenu: [
          command(says.next, 'next-step', 'CmdOrCtrl+Enter'),
          command(says.forwardStep, 'forward-step', 'CmdOrCtrl+Shift+Enter'),
          command(says.forwardRequest, 'forward-request', 'CmdOrCtrl+Alt+Enter'),
          command(says.countdown, 'toggle-countdown'),
          command(says.stay, 'stay', 'CmdOrCtrl+.'),
          separator,
          command(says.toFile, 'quick-open', 'CmdOrCtrl+P'),
          command(says.toLine, 'go-to-line', 'Ctrl+G'),
          separator,
          command(says.nextTab, 'next-tab', mac ? 'Cmd+Shift+]' : 'Ctrl+PageDown'),
          command(says.previousTab, 'previous-tab', mac ? 'Cmd+Shift+[' : 'Ctrl+PageUp'),
        ],
      },
      {
        role: 'windowMenu',
        label: says.window,
        submenu: [
          { role: 'minimize', label: says.minimize },
          // Outside a Mac, Electron would close the window with Ctrl+W, which is for tabs here.
          ...((mac
            ? [{ role: 'zoom', label: says.zoom }, separator, { role: 'front', label: says.front }]
            : [{ role: 'close', label: says.close, accelerator: 'Alt+F4' }]) satisfies MenuItemConstructorOptions[]),
        ],
      },
    ]),
  );
}
