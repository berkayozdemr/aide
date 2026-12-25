# AIDE

A quiet desktop IDE for watching and learning what your coding agent does. You keep prompting in your own
agent app; AIDE is the screen next to it.

It opens a project of any size and shows it. With Claude Code connected, it also shows each change before it is
made. The code is typed out letter by letter, the way a person would write it. Next to it stands Hex, a small wizard with a
text cursor on his staff. He tells you what the change does and why, and Claude Code waits until you press Next. When you
have seen enough, fast-forward one step or the rest of the request, or turn on a countdown that goes on by itself. AIDE never
changes your project's files.

## Who the explanations are for

Hex explains each change to you, one or two sentences at a time. How much he says is up to you: AIDE asks the first time you
open a project, and remembers the answer for that project.

| You choose | Each step explains |
| --- | --- |
| I'm new to coding | What and why in everyday words, and a short lesson for every new word and idea |
| I code, and I'm learning a new tech | What and why, and what is particular to that tech, compared with what you know |
| I code, and I'm keeping an eye on the AI | What and why in a line each, and a yellow "Check this" for what you didn't ask for, guesses and risks |

Under **Adjust** you can change how much is taught, turn "Check this" on or off, and add anything about yourself in your own
words. Change it at any time at the bottom left, also in the middle of a request. "Check this" comes from the same AI that
writes the code, so it helps you look, but it doesn't find every mistake.

## Languages

AIDE speaks English, Turkish and German. It goes by the language of your computer until you pick one: on the start screen, in
the explanations, or under **View > Language**. The choice counts for all projects, and it takes effect at once.

Hex speaks the same language, because Claude Code is asked to write its notes, lessons and warnings in it. The code, its
comments and the rest of the conversation stay in the language they are in anyway. When your computer is in English and you
didn't pick a language, or when AIDE doesn't speak yours, Hex answers in the language of your prompts.

## Windows

AIDE runs on Windows 10 and 11 (64-bit, Intel or AMD). The build is a zip and has no installer. It isn't signed, so Windows
holds it back at the first start:

1. Right-click the zip and choose **Extract All**. Inside the zip, AIDE doesn't start.
2. Put the folder `AIDE` where it can stay, and start `AIDE.exe` in it.
3. When a blue window says "Windows protected your PC", choose **More info**, then **Run anyway**.
4. Right-click AIDE in the taskbar and choose **Pin to taskbar**, so you find it again.

Claude Code can run in PowerShell, in the old command prompt, in Git Bash or in the Claude desktop app, with or without Git
for Windows. Claude Code inside WSL can't reach AIDE yet.

## Run it

You need Node 22.12 or later.

    npm install
    npm run dev

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the app and reloads it as you edit |
| `npm start` | Builds, then starts the app |
| `npm test` | Builds, then runs the unit tests and drives the real app. Its windows come and go for about seven minutes |
| `npm run typecheck` | Checks the types |
| `npm run package:mac` | Makes `dist/AIDE-mac-arm64.zip` for Apple Silicon Macs |
| `npm run package:win` | Makes `dist/AIDE-win-x64.zip` for Windows. It works on a Mac and on Linux too |
| `npm run site` | Makes `dist/site`, the download page for ki-ide.com with the zip for the Mac in it. Its source is in `site`, and [how to put it online](site-server/README.md) is in `site-server` |

GitHub runs the tests on Windows for each pull request, and builds the app there (`.github/workflows/windows.yml`), so nobody needs a
Windows computer to work on AIDE.

## Shortcuts

These are the keys on a Mac. On Windows and Linux, press Ctrl for ⌘ and ⌃, Shift for ⇧ and Alt for ⌥. The menu there shows them all.

| Keys | Action |
| --- | --- |
| ⌘O | Open a folder |
| ⌘P | Go to file. Add `:42` for a line |
| ⌃G | Go to line |
| ⌘F, ⇧⌘F | Find in file, search project |
| ⌘, | Change the explanations |
| ⌘B | Show or hide the sidebar |
| ⌘J | Show or hide the list of all steps |
| ⌘↵ | While Hex talks: go on to what he says next. Else show the rest of a change that is being typed, scroll on to what wasn't on screen yet, and then Next: let the waiting step go ahead. In the box for a question: send it |
| ⇧⌘↵ | Fast-forward this step: skip the typing and let it go ahead |
| ⌥⌘↵ | Fast-forward the whole request |
| ⌘. | Stop the countdown and stay at this step |
| ⌘W | Close tab |
| ⇧⌘], ⇧⌘[ | Next tab, previous tab. On Windows and Linux: Ctrl+Page Down, Ctrl+Page Up |
| ⌘+, ⌘-, ⌘0 | Text size |
| ⌥Z | Wrap long lines |

## How it is built

- `src/main` runs in Node. It lists folders, reads files, watches for changes, and searches with ripgrep.
- `src/preload` is the only bridge between the two sides. `src/shared/api.ts` describes it.
- `src/renderer` is the window: React for the interface, Monaco for the code, Shiki for the colors.

### Following Claude Code

**Connect Claude Code** adds [hooks](https://code.claude.com/docs/en/hooks) to `~/.claude/settings.json`. Each hook
passes its event to AIDE over a private socket file, `~/.aide/claude.sock`, and prints AIDE's reply. Windows has no such
file that curl can use. There AIDE listens on a port that only this computer can reach, and `~/.aide/hook.cmd` finds its
number and a secret, new at each start, in a small file next to it. When AIDE is closed, the hooks do nothing.
**File > Disconnect Claude Code** takes them out again.

| File in `src/main` | What it does |
| --- | --- |
| `claudeSettings.ts` | Adds and removes the hooks |
| `line.ts` | The line between Claude Code and AIDE: a socket, or a port on Windows |
| `hookServer.ts` | Listens on it |
| `follower.ts` | Turns events into steps, holds the ones that change files |
| `transcript.ts` | Finds the note for a step in Claude Code's log of the conversation |
| `guide.ts` | Writes what Claude Code is told about the reader, the small steps and the notes |
| `lessons.ts` | Takes the lessons and warnings that come with a change |
| `steps.ts` | Works out the file after an edit, and says what a command or another tool does |
| `shell.ts`, `shellParser.ts` | Reads a shell command and says whether it can change files of the project |
| `powerShellParser.ts` | Takes PowerShell apart, which Claude Code also uses on Windows. `shell.ts` judges it too |
| `places.ts` | Knows that `C:\shop`, `/c/shop` and `c:/Shop` are the same folder on Windows |
| `find.ts` | Finds `claude` and `git`, but never in the project itself |
| `programs.ts` | The tables of programs that `shell.ts` knows |
| `oneCopy.ts` | Lets a new copy of AIDE take over from the one that is open |
| `ask.ts` | Sends a question to a copy of the conversation, which can only read files |

- Next approves the edit on screen, so Claude Code doesn't ask again. Your own deny and ask rules still apply.
- Newer Claude models send a note of more than a sentence or two as a [progress update](https://platform.claude.com/docs/en/build-with-claude/thinking), which hooks don't report. AIDE then reads it from the conversation's log.
- Such a progress update is also shortened and reworded. So the note is two sentences for everyone, and Claude Code writes a longer lesson or a warning into a small file in `~/.aide/notes`, right before the change. AIDE shows it with the change and deletes the file. You see these files go by in Claude Code.
- A change of preset reaches Claude Code with its next step, through the reply of the hook.
- A change without a note is sent back with a request for one. AIDE never asks twice in a row, so a change can't get stuck.
- A change of more than 60 lines is sent back once per file and prompt, with a request for smaller steps.
- Fast-forward skips the rest of one step, or lets Claude Code finish the whole request. Then nothing is held or sent back, and AIDE approves the changes to files. Pause goes back to one at a time, and the next prompt always starts that way.
- With "Go on after a countdown" in the fast-forward menu, each step goes ahead by itself after some time to read it. `reading.ts` works that out from the length of the note and the change. It is off at first, and remembered per project.
- The countdown starts when the change is typed and Hex has finished talking, and stands still while the window can't be seen. Asking something, selecting lines or the pause button keep that one step until Next, and so does a warning. Scrolling leaves at least five seconds.
- When a countdown or a fast-forward lets go, shell commands and files that can change how your tools run (`isGuarded` in `steps.ts`) are left to Claude Code's own permission check.
- It works with Claude Code in a terminal and in the Claude desktop app. Questions also need the `claude` command, installed and signed in, because the desktop app keeps its own copy to itself.
- Shell commands that can create, change, move, delete or undo files of the project are held too, and so are tools of MCP servers that write files. Next lets them go on to Claude Code's own permission check. Commands that only read, or that only write to a temporary folder, just run. When Claude Code runs in a folder above the project, commands that change the project are held as well. When `shell.ts` can't tell, it holds the command. To teach it a new one, add it to a table in `programs.ts` and to the examples in `test/shell.test.ts`, or in `test/windows.test.ts` for PowerShell. It doesn't see what a script of the project does, and it misses rare forms such as sed's `w` command. Claude Code's own permission check still applies to those.
- AIDE asks before it closes a window or a project while a change waits there. If you leave anyway, Claude Code asks you about that change itself, also when it accepts edits by itself otherwise. The same goes for Ctrl+C in the terminal, and after a crash the hook tells Claude Code to ask.
- AIDE renews its hooks in Claude Code's settings when it starts, if an older version put them there.
- Only one copy of AIDE runs, because Claude Code reports to one. Another start of the same build brings the open one to the front, and a folder that is already open there gets no second window. A different build takes over, after a question if a change waits.
- If a hold lasts 24 hours, Claude Code carries on by its normal rules.
- Steps are kept in memory, so they are gone when you close the project.

### Speaking several languages

| File | What it does |
| --- | --- |
| `src/shared/words/en.ts`, `tr.ts`, `de.ts` | Every text of AIDE. `words()` in `index.ts` gives the ones for now |
| `src/main/language.ts` | Decides which language that is, and which one Claude Code writes in |
| `src/main/guide.ts` | `SPOKEN` tells Claude Code how a note sounds in each language |
| `src/renderer/src/language.ts` | Switches the window |
| `src/renderer/src/busyWords.ts` | The silly words of each language |
| `src/renderer/src/sentences.ts` | Knows short forms such as "z. B." and "vb.", which don't end a sentence |

- To add a language, copy `en.ts`, translate it, and list it in `index.ts`. The type check then names the other places that need it, and `test/language.test.ts` finds what was forgotten. If the editor has the language too, add it in `language.ts`: the search box in a file is part of the editor.
- The editor only picks up its words when it loads, so that search box changes with the next start of AIDE.
- Ask for `words()` where a text is drawn, and keep names and facts in the state instead of sentences. Then a switch changes everything on screen, also the steps that are already there.
- A file name, a project or a tech comes from outside, so a Turkish sentence can't put an ending on it.
- What Claude Code is told stays in English and names the language. The labels "What:" and "Why:" stay English too, because AIDE looks for them.

### The cloud and the file names

A step has no panel of its own. Its explanation and Next float over the code, next to the change.

| File in `src/renderer/src` | What it does |
| --- | --- |
| `StepCloud.tsx` | What is in the cloud: a step, a question, what Claude Code said at the end, the way back to a waiting step, or the button to connect |
| `Busy.tsx`, `busyWords.ts` | "Claude is vibing…": what it says while Claude Code works, and the words it picks from |
| `placing.ts` | Finds a place for it: beside the change, else below it, else in the corner |
| `cloud.ts` | Moves it along with the code, and lets someone drag it |
| `Hex.tsx`, `hex.png` | The wizard in the cloud, on the start screen and next to the question who the explanations are for |
| `Talk.tsx`, `speech.ts` | What Hex says about a step, cut into parts of a sentence or two |
| `markdown.ts`, `Prose.tsx` | The bits of Markdown in what an agent writes |
| `useTimeLeft.ts` | The time until the countdown is over, or until Hex goes on |
| `FileTitle.tsx` | The name of the open file, above the code |
| `StepsPanel.tsx` | The list of all steps, to look back. It is closed until someone opens it |
| `GuideDialog.tsx` | Asks who the explanations are for |

- The cloud never covers a change that fits on the screen with it. In the corner, for a longer change, the code scrolls clear of it.
- Hex explains the waiting step himself instead of the cloud: what it does, why, a warning if there is one, and then the lesson. He goes on after some time to read (`lineMs` in `reading.ts`, which is quicker on what and why for someone who codes), which a circle shows, or when someone presses Go on. Going back a line makes him wait for that button from then on.
- His last words stay, with Next below them. Read again opens the cloud with all of it, which is also where to ask something. Skip goes there at once. After his last line, Next starts to work after a second without a press, so nobody who goes through his lines in a steady rhythm lets the step go ahead by accident.
- A step with a warning says so from his first line on. Fast-forward goes to the warning first if he hasn't come to it yet, one press for each part of it, and lets the step go with the press after that.
- He says what and why while the code is typed. Warnings and lessons are about the code, so they wait until all of it is there.
- While Claude Code works, a random silly word says so, and another one takes its place after about six seconds. To add one, put it in the list of its language in `busyWords.ts`. They never claim to know what Claude Code is really doing.
- Hex casts while code is typed, waits while you read, puts up a "!" for a warning, thinks while Claude Code works, waves when a step waits in another file, holds up a book for a lesson, and cheers when the request is done. `poseFor` in `StepCloud.tsx` decides which. He never says anything that isn't there in words too. **View > Show or Hide Hex the Wizard** sends him away.
- `hex.png` has his 22 frames side by side, 34 by 28 pixels each. Any pixel editor can change it. `MOVES` in `Hex.tsx` says which frames make up a pose.
- When Claude Code moves on to another file, its name shows up large and flies to its place. The typing waits for it.
- A new file has a row in the left panel before it exists, in the place where it is going to be (`withComing` in `tree.ts`).

### Typing and motion

Claude Code hands over a change in one piece. AIDE puts the finished text in the editor, hides it, and lets it appear at
the pace of someone typing, so the colors are right from the first letter. Stopping halfway just shows the rest.

| File in `src/renderer/src` | What it does |
| --- | --- |
| `rhythm.ts` | Decides when each key is pressed: about 15 a second in an uneven rhythm. After 12 seconds it picks up speed, so no change takes over 45 |
| `typist.ts` | Hides what isn't typed yet, moves the caret and counts the line numbers up. Finds the brackets and quotes that belong together, but not in comments or strings |
| `stepEditor.ts` | Shows a step with its new and removed lines, and keeps the caret in sight |
| `motion.ts` | Page changes, slides, scrolling and names that fly in. `cloud.ts` moves the cloud, and `styles.css` has the rest |

- Next only approves a change that was on screen in full. Until then the button says "More below" or "More above" and goes there. `sight.ts` keeps track of what was on screen, and `useCloudSight.ts` does the same for a long command and for a warning. The countdown takes the same way, with five seconds for each part.
- Holding the keys down doesn't count as a second press.
- Brackets and quotes open as a pair and get filled in, as in most editors. Enter between two brackets moves the closing one to its own line, and the caret passes it when the block is done.
- In a fast-forward, changes are typed one after another, five times as fast, and faster still when Claude Code gets ahead.
- A change another program makes to the open file is typed too, if you can see that place.
- With "Reduce motion" on in the system settings, nothing is typed and nothing moves.

### Large projects

- Folders are read when you open them, and only the rows on screen are drawn.
- File names are matched in a background worker.
- Files over 20 MB show their first 20 MB. Lines over 20,000 characters are not colored.

Yellow always means "look here": the open file, a new file, a search match, a waiting step, a warning, or code that is
new. The only other yellow is on Hex: the cursor on his staff, and his "!". Don't use it for anything else. The colors live in `src/renderer/src/theme.ts` and at the top of `styles.css`. Each
kind of file in the left panel has its own hue, listed in `src/renderer/src/fileKinds.ts`.

## License

AIDE is under the [MIT license](LICENSE). You may use, change and share it, also in your own products, as long as the license text
stays with it.

The app is built with the work of others. Their license texts are in `AIDE.app/Contents/Resources/licenses`, or in
`resources/licenses` on Windows, and `scripts/licenses.mjs` puts them together. Only language grammars whose license fits go in,
so Ada and Tcl files stay without colors, and nginx, Racket, V and GLSL files borrow the colors of a similar language.

AIDE is an independent app. Claude Code is made by Anthropic, which has nothing to do with AIDE.
