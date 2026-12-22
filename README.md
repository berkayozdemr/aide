# AIDE

A quiet desktop IDE for watching and learning what your coding agent does. You keep prompting in your own
agent app; AIDE is the screen next to it.

This first version opens a project of any size and shows it. It never changes your files. Following the
agent, explaining its steps and pausing it come next.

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
| ⌘W | Close tab |
| ⇧⌘], ⇧⌘[ | Next tab, previous tab |
| ⌘+, ⌘-, ⌘0 | Text size |
| ⌥Z | Wrap long lines |

## How it is built

- `src/main` runs in Node. It lists folders, reads files, watches for changes, and searches with ripgrep.
- `src/preload` is the only bridge between the two sides. `src/shared/api.ts` describes it.
- `src/renderer` is the window: React for the interface, Monaco for the code, Shiki for the colors.

What keeps it fast in large projects:

- Folders are read when you open them, and only the rows on screen are drawn.
- File names are matched in a background worker.
- Files over 20 MB show their first 20 MB. Lines over 20,000 characters are not colored.

Yellow always means "look here": the open file, a search match, or code that just changed. Don't use it
for anything else. The colors live in `src/renderer/src/theme.ts` and at the top of `styles.css`. Each kind of
file in the left panel has its own hue, listed in `src/renderer/src/fileKinds.ts`.
