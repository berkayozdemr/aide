import type { StepStatus, Doing } from '../follow';
import type { Detail, PresetName } from '../guide';

/** Every word that AIDE says itself, in English. The other languages have the same keys, and the type checker tells when one is missing. */

const number = (value: number) => value.toLocaleString('en');
const many = (count: number, one: string, more: string) => `${number(count)} ${count === 1 ? one : more}`;
const lines = (from: number, to: number) => (from === to ? `line ${from}` : `lines ${from}–${to}`);

export const en = {
  number,
  /** The names on the keys. A Mac has signs for them. */
  keyNames: { control: 'Ctrl', shift: 'Shift', alt: 'Alt', enter: 'Enter' },
  language: 'Language',

  start: {
    hint: 'Open a project folder to read it.',
    open: 'Open folder',
    recent: 'Recent',
    forget: (project: string) => `Remove ${project} from this list`,
    forgetShort: 'Remove from this list',
  },

  window: {
    files: 'Files',
    search: 'Search project',
    switchProject: 'Switch project',
    explanations: 'Change the explanations',
    sidebarWidth: 'Sidebar width',
    showSidebar: 'Show sidebar',
    dropFolder: 'Drop a folder to open it',
    allSteps: 'All steps',
    closeTab: (file: string) => `Close ${file}`,
  },

  tree: {
    new: 'New',
    empty: 'Empty',
    unreadable: 'Can’t read this folder',
    closeAll: 'Close all folders',
  },

  file: {
    pickOne: 'Pick a file on the left to read it.',
    new: 'New file',
    lines: (count: number) => many(count, 'line', 'lines'),
    /** The file is too large to show whole. */
    cut: (shown: string, all: string) => `Showing the first ${shown} of ${all}`,
    binary: 'This file isn’t text, so there is nothing to read here.',
    missing: 'There is no file here. It may have been deleted or renamed.',
    forbidden: (system: string) => `${system} or the file’s permissions don’t allow AIDE to read it.`,
    busy: 'Another program is using this file, so AIDE can’t read it right now.',
    unreadable: 'This file can’t be read.',
    readOnly: 'AIDE is for reading. Make changes in your coding agent.',
    /** Kinds of files whose name isn’t the name of a language. */
    plainText: 'Plain text',
    environment: 'Environment',
  },

  search: {
    matchCase: 'Match capital letters',
    regex: 'Use a regular expression',
    badRegex: 'That pattern isn’t a valid regular expression.',
    failed: 'The search couldn’t start.',
    none: 'No matches.',
    running: 'Searching…',
    found: (lines: number, files: number) => `${many(lines, 'line', 'lines')} in ${many(files, 'file', 'files')}`,
    /** There are more than these. */
    foundFirst: (lines: number, files: number) => `First ${many(lines, 'line', 'lines')} in ${many(files, 'file', 'files')}. Add more letters to narrow it down.`,
    line: (at: number) => `Line ${number(at)}`,
  },

  picker: {
    toFile: 'Go to file',
    toLine: 'Go to line',
    typeName: 'Type part of a file name.',
    typeLine: (last: number) => `Type a line number from 1 to ${number(last)}.`,
    noFile: 'No file matches.',
    noneOpen: 'Open a file first.',
    reading: 'Reading the project…',
    otherFolder: 'Open another folder…',
  },

  guide: {
    /** On the button that opens the dialog, while nothing is chosen. */
    choose: 'Choose your explanations',
    learning: (tech: string) => `Learning ${tech}`,
    title: (project: string) => `What brings you to ${project}?`,
    withHex: 'Hex talks you through each change, in a way that fits you.',
    withoutHex: 'AIDE fits its explanations to you.',
    iLearn: 'I’m learning',
    iKnow: 'I already know',
    adjust: 'Adjust',
    eachStep: 'Each step explains',
    details: { brief: 'What and why', normal: 'Plus what is new', deep: 'Full lessons' } as Record<Detail, string>,
    checks: 'Flag what I didn’t ask for, guesses and risks',
    about: 'Anything else about you',
    aboutExample: 'I’m a designer and know some CSS.',
    fromNextStep: 'Applies from Claude Code’s next step on.',
    anyTime: 'You can change this at any time, at the bottom left.',
    cancel: 'Cancel',
    notNow: 'Not now',
    save: 'Save',
    start: 'Start',
  },

  /** `short` is the same as `title` in a few words. `gives` is what someone gets with it. */
  presets: {
    beginner: { title: 'I’m new to coding', short: 'New to coding', gives: 'Each change in everyday words, with a short lesson for every new word and idea.' },
    'new-tech': { title: 'I code, and I’m learning a new tech', short: 'Learning a new tech', gives: 'Only what is different in that tech, next to what you know.' },
    reviewer: { title: 'I code, and I’m keeping an eye on the AI', short: 'Keeping an eye on the AI', gives: 'What and why in a line each, and a flag for what you didn’t ask for.' },
  } as Record<PresetName, { title: string; short: string; gives: string }>,

  /** What a step does. `name` is what the agent works with: a file, a search, a tool or a task. */
  does: {
    runs: () => 'Runs a command',
    'looks-for': (name) => `“${name}”`,
    delegates: (name) => `Hands work to a helper: ${name}`,
    asks: () => 'Asks you something in Claude Code',
    plans: () => 'Shows you a plan in Claude Code',
    lists: () => 'Updates its to-do list',
    uses: (name) => `Uses ${name}`,
    'writes-outside': (name) => `Writes ${name}, outside this project`,
  } as Record<Doing, (name: string) => string>,

  step: {
    all: 'Steps',
    one: 'Step',
    number: (at: number) => `Step ${at}`,
    waitingOne: 'Waiting step',
    creates: (file: string) => `Creates ${file}`,
    changes: (file: string) => `Changes ${file}`,
    created: 'new',
    status: {
      waiting: 'Waiting for you',
      running: 'In progress',
      done: 'Done',
      failed: 'Failed',
      'sent-back': 'Sent back for smaller steps',
      stopped: 'Stopped',
    } as Record<StepStatus, string>,
    /** Where the code of the step is. */
    facts: {
      waiting: 'Not in the file yet',
      running: 'Being written',
      done: 'Written',
      failed: 'Not written, Claude Code hit an error',
      'sent-back': 'Not written, sent back for smaller steps',
      stopped: 'Stopped before it was written',
    } as Record<StepStatus, string>,
    notCreated: 'Not created yet',
    hides: 'Something goes away that can’t be shown',
    partial: 'Only the changed part',
    showAll: 'Show it all',
    typeAgain: 'Type it again',
    tooMuch: 'Too much at once. AIDE asked for smaller steps.',
    earlier: 'Work that was already under way',
    stopped: 'Stopped.',
    lookedAt: (names: string[]) => `Looked at ${names.length <= 3 ? [names.slice(0, -1).join(', '), names.at(-1)].filter(Boolean).join(' and ') : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`}`,
  },

  cloud: {
    close: 'Close',
    closeStep: 'Close this step',
    connect: 'Connect Claude Code',
    connectWhy: 'See each change before Claude Code makes it, with a short note on what it does and why.',
    connectHow: 'This adds AIDE to your Claude Code settings, for all your projects. It only does something while AIDE has the project open. To undo it, choose File, then Disconnect Claude Code.',
    /** What stands before and after the name of the project. */
    ready: ['Connected. Give Claude Code a prompt in ', ', and its steps show up here.'] as [string, string],
    readyHint: 'If a session was already open and nothing shows up, start a new one.',
    busy: (word: string) => `Claude is ${word}…`,
    forwarding: 'Fast-forwarding…',
    pause: 'Pause',
    pauseHint: 'Wait at the next change again',
    why: 'Why',
    noWhy: 'Claude Code didn’t say why. You can ask below.',
    check: 'Check',
    checkThis: 'Check this',
    checkHint: 'Show what to check',
    newHere: 'New here',
    done: 'Claude Code is done',
    stopped: 'Claude Code stopped',
    readLast: 'Read the last step again',
    readAgain: 'Read again',
  },

  question: {
    aboutIt: 'Ask about it',
    aboutStep: 'Ask about this step',
    aboutLines: (from: number, to: number) => `Ask about ${lines(from, to)}`,
    asked: (from: number, to: number) => `About ${lines(from, to)}`,
    asking: 'Asking a copy of this conversation…',
    stop: 'Stop asking',
    change: 'To change it, press Esc in Claude Code and tell it there.',
  },

  next: {
    next: 'Next',
    toWaiting: 'Go to the waiting step',
    more: { below: 'More below', above: 'More above' },
    seconds: (count: number) => `${count} s`,
    stopCountdown: 'Stop the countdown',
    forward: 'Fast-forward',
    onlyStep: 'Only this step',
    wholeRequest: 'The whole request',
    forwardHint: 'Claude Code then finishes without waiting. Your next prompt pauses at each change again.',
    countdown: 'Go on after a countdown',
    countdownHint: 'Each change stays long enough to read, and then goes ahead by itself.',
  },

  /** While Hex explains a step. */
  talk: {
    of: (at: number, all: number) => `${at} of ${all}`,
    back: 'Back',
    backHint: 'Say the line before again',
    skip: 'Skip',
    goOn: 'Go on',
    openHint: 'Open the card with all of it, where you can also ask something',
  },

  menu: {
    file: 'File',
    openFolder: 'Open Folder…',
    newWindow: 'New Window',
    closeTab: 'Close Tab',
    closeProject: 'Close Project',
    disconnect: 'Disconnect Claude Code',
    edit: 'Edit',
    cut: 'Cut',
    copy: 'Copy',
    paste: 'Paste',
    selectAll: 'Select All',
    findInFile: 'Find in File',
    searchProject: 'Search Project',
    view: 'View',
    files: 'Files',
    sidebar: 'Show or Hide Sidebar',
    steps: 'Show or Hide Steps',
    hex: 'Show or Hide Hex the Wizard',
    wrap: 'Wrap Long Lines',
    explanations: 'Explanations…',
    larger: 'Larger Text',
    smaller: 'Smaller Text',
    defaultSize: 'Default Text Size',
    appearance: 'Appearance',
    /** In every language, the English word is there too, for someone who ended up in the wrong one. */
    language: 'Language',
    system: 'Match System',
    light: 'Light',
    dark: 'Dark',
    fullScreen: 'Toggle Full Screen',
    go: 'Go',
    next: 'Next Step',
    forwardStep: 'Fast-Forward This Step',
    forwardRequest: 'Fast-Forward the Whole Request',
    countdown: 'Turn Countdown On or Off',
    stay: 'Stop the Countdown',
    toFile: 'Go to File…',
    toLine: 'Go to Line…',
    nextTab: 'Next Tab',
    previousTab: 'Previous Tab',
    window: 'Window',
    minimize: 'Minimize',
    zoom: 'Zoom',
    front: 'Bring All to Front',
    close: 'Close Window',
    about: 'About AIDE',
    services: 'Services',
    hide: 'Hide AIDE',
    hideOthers: 'Hide Others',
    showAll: 'Show All',
    quit: 'Quit AIDE',
    showInFinder: 'Reveal in Finder',
    showInFolder: 'Show in Folder',
    copyPath: 'Copy Path',
    copyRelativePath: 'Copy Relative Path',
  },

  dialog: {
    chooseFolder: 'Choose a project folder',
    open: 'Open',
    waits: 'A change is still waiting for you',
    waitsHint: 'If you leave now, Claude Code asks about this change in its own window. After that it goes on without AIDE.',
    otherVersion: 'Another version of AIDE just started, and only one can run at a time.',
    stay: 'Keep Reading',
    leave: 'Leave Anyway',
  },

  /** What Claude Code shows in its own window. */
  inClaudeCode: {
    waiting: 'Waiting for Next in AIDE',
    closed: 'AIDE was closed while this change waited there.',
  },

  /** `reason` comes from the computer or from Claude Code, mostly in English. */
  problem: {
    noCommand:
      'Questions need the “claude” command, and this computer doesn’t have it. It is separate from the Claude desktop app. Install it from code.claude.com, run “claude” once in a terminal to sign in, then ask again.',
    notSignedIn: 'The “claude” command isn’t signed in on this computer. Run “claude” once in a terminal to sign in, then ask again.',
    noAnswer: (reason: string) => `Claude Code couldn’t answer. ${reason}`,
    noStart: (reason: string) => `AIDE couldn’t start Claude Code. ${reason}`,
    noEnd: (reason: string) => `Claude Code stopped before it answered. ${reason}`,
    settings: (reason: string, file: string) => `AIDE couldn’t change ${file}. ${reason}`,
    settingsForbidden: (_reason: string, file: string) => `AIDE isn’t allowed to change ${file}.`,
    settingsNotJson: (_reason: string, file: string) => `AIDE didn’t change ${file}, because it isn’t valid JSON. Fix it there, then try again.`,
    homeElsewhere: (_reason: string, file: string) => `AIDE can’t connect, because your user folder ${file} is on another computer.`,
  },
};
