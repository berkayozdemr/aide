import { realpathSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';

/** The computer that a command runs on, as far as shell.ts needs to know it. */
export interface Computer {
  windows: boolean;
  home: string;
  temp: string;
}

/** Windows can hand out a folder with a short name in it, such as ADALOV~1. Everything else calls it by its long one. */
function longName(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    return path;
  }
}

const DRIVE = /^([a-z]):(?=[\\/]|$)/i;
export const isWithin = (folder: string, path: string) => path === folder || path.startsWith(folder.endsWith('/') ? folder : `${folder}/`);

/**
 * Writes paths in one way, so that they can be compared. On Windows a folder has many names: C:\Users\Ada, c:/users/ada, and
 * /c/Users/Ada in Git Bash. Here it is /c/users/ada, so that everything that reads paths can count on slashes.
 */
export class Places {
  readonly windows: boolean;
  readonly home: string;
  readonly temp: string;
  /** Other names of the same folders. */
  private readonly aliases: [other: string, name: string][] = [];

  constructor(computer: Computer = { windows: process.platform === 'win32', home: homedir(), temp: tmpdir() }) {
    this.windows = computer.windows;
    this.home = this.plain(computer.home);
    this.temp = this.plain(this.windows ? longName(computer.temp) : computer.temp);
    if (!this.windows) return;
    const short = this.plain(computer.temp);
    // Both start with the person's own folder, such as /c/users/ada.
    const start = (path: string) => path.split('/').slice(0, 4).join('/');
    if (short !== this.temp) this.aliases.push([short, this.temp], [start(short), start(this.temp)]);
    // Git Bash has the folder for temporary files here.
    this.aliases.push(['/tmp', this.temp]);
  }

  plain = (path: string): string => {
    // On a Mac these two are links.
    if (!this.windows) return path.replace(/^\/private(?=\/(tmp|var)(\/|$))/, '');
    const slashes = path.replaceAll('\\', '/').replace(/^\/\/[?.]\/(unc(?=\/))?/i, '').replace(DRIVE, '/$1').toLowerCase();
    // The second is the same in Windows' own Linux.
    const whole = slashes.replace(/^\/{2,}/, '/').replace(/^\/(cygdrive|mnt)(?=\/[a-z](\/|$))/, '');
    const alias = this.aliases.find(([other]) => isWithin(other, whole));
    return alias ? alias[1] + whole.slice(alias[0].length) : whole;
  };

  /** A word of a command. One that is a path gets slashes and loses its colon, which means something else in many commands. */
  word(text: string): string {
    if (!this.windows || /["'`\n]/.test(text)) return text;
    const [, option = '', path = ''] = /^(-\w|--?[\w-]+[=:])?([^]*)$/.exec(text)!;
    if (DRIVE.test(path)) return option + path.replace(DRIVE, '/$1').replaceAll('\\', '/');
    // Text with a space in it is only a path when it starts like one, also with a variable at the start that is filled in by now, or that nobody knows.
    return /^(\.{1,2}\\|\/[a-z]\/|\0\\)/i.test(path) || !/[\s()<>|;]/.test(path) ? text.replaceAll('\\', '/') : text;
  }

  /** The way the computer itself writes a path. */
  native = (path: string) => (this.windows ? path.replace(/^\/([a-z])(?=\/|$)/, (_all, drive: string) => `${drive.toUpperCase()}:`).replaceAll('/', '\\') : path);

  isTemporary(path: string): boolean {
    const usual = this.windows ? /^\/[a-z]\/(users\/[^/]+\/appdata\/local\/temp|(windows\/)?te?mp)(\/|$)/ : /^(\/var)?\/tmp(\/|$)|^\/var\/folders\/[^/]+\/[^/]+(\/|$)/;
    return usual.test(path) || isWithin(this.temp, path);
  }
}
