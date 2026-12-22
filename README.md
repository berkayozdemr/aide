# AIDE

A quiet desktop IDE for watching and learning what your coding agent does. You keep prompting in your own
agent app; AIDE is the screen next to it.

It opens a project of any size and shows it. With Claude Code connected, it also shows each step before it is
made, with a note on what it does and why, and Claude Code waits until you press Next. AIDE never changes your
project's files.

## Run it

You need Node 22.12 or later.

    npm install
    npm run dev

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the app and reloads it as you edit |
| `npm start` | Builds, then starts the app |
| `npm test` | Builds, then runs the unit tests and drives the real app |
| `npm run typecheck` | Checks the types |
| `npm run package:mac` | Makes `dist/AIDE-mac-arm64.zip` for Apple Silicon Macs |

## Shortcuts

| Keys | Action |
| --- | --- |
| ⌘O | Open a folder |
| ⌘P | Go to file. Add `:42` for a line |
| ⌃G | Go to line |
| ⌘F, ⇧⌘F | Find in file, search project |
| ⌘B | Show or hide the sidebar |
| ⌘J | Show or hide the steps |
| ⌘↵ | Next: let the waiting step go ahead |
| ⌘W | Close tab |
| ⇧⌘], ⇧⌘[ | Next tab, previous tab |
| ⌘+, ⌘-, ⌘0 | Text size |
| ⌥Z | Wrap long lines |

## How it is built

- `src/main` runs in Node. It lists folders, reads files, watches for changes, and searches with ripgrep.
- `src/preload` is the only bridge between the two sides. `src/shared/api.ts` describes it.
- `src/renderer` is the window: React for the interface, Monaco for the code, Shiki for the colors.

### Following Claude Code

**Connect Claude Code** adds [hooks](https://code.claude.com/docs/en/hooks) to `~/.claude/settings.json`. Each hook
passes its event to AIDE over a private socket file, `~/.aide/claude.sock`, and prints AIDE's reply. When AIDE is closed,
the hooks do nothing. **File > Disconnect Claude Code** takes them out again.

| File in `src/main` | What it does |
| --- | --- |
| `claudeSettings.ts` | Adds and removes the hooks |
| `hookServer.ts` | Listens on the socket |
| `follower.ts` | Turns events into steps, holds the ones that change files |
| `steps.ts` | Works out the file after an edit, and holds the text that asks for small steps |
| `ask.ts` | Sends a question to a copy of the conversation, which can only read files |

- A step is one function, component or block. It starts with a note, and Claude Code waits at each one.
- Next approves the edit on screen, and the edits without a note of their own that finish the step, such as an import or a test. Past 60 lines together, the next one waits again. Your own deny and ask rules still apply.
- A change of more than 60 lines is sent back once per file and prompt, with a request for smaller steps.
- It works with Claude Code in a terminal and in the Claude desktop app. Questions also need the `claude` command, installed and signed in, because the desktop app keeps its own copy to itself.
- Shell commands that seem to write files are held too. Next lets them go on to Claude Code's own permission check.
- If a hold lasts 24 hours, or AIDE quits, Claude Code carries on by its normal rules.
- Steps are kept in memory, so they are gone when you close the project.

What keeps it fast in large projects:

- Folders are read when you open them, and only the rows on screen are drawn.
- File names are matched in a background worker.
- Files over 20 MB show their first 20 MB. Lines over 20,000 characters are not colored.

Yellow always means "look here": the open file, a search match, a waiting step, or code that is new. Don't use it
for anything else. The colors live in `src/renderer/src/theme.ts` and at the top of `styles.css`. Each kind of
file in the left panel has its own hue, listed in `src/renderer/src/fileKinds.ts`.
