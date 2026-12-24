// The words of the page at ki-ide.com/. The other languages in this folder have the same names.
// {{version}}, {{size}}, {{macos}} and {{download}} come from the Mac build, see scripts/site.mjs.
export default {
  lang: 'en',
  title: 'AIDE for Mac',
  description: 'Watch your AI code and understand every step. AIDE is a Mac app that sits next to Claude Code, shows each change before it is made, and explains what it does and why.',
  share: {
    title: 'AIDE: watch your AI code, and understand it',
    description: 'A Mac app that sits next to Claude Code, shows each change before it is made, and explains what it does and why.',
    alt: 'Hex, a small pixel wizard, explains a change to the code in AIDE',
  },
  nav: { label: 'On this page', control: 'What it does', you: 'Who it is for', setup: 'Set it up', code: 'Open source', languages: 'Language' },
  headline: 'Watch your AI code. Understand every step.',
  lead: 'AIDE is a Mac app that sits next to Claude Code while it writes your code. It shows each change before it is made. Hex, a small wizard, tells you what it does and why. Then you press Next.',
  get: 'Download for Mac',
  fine: 'Version {{version}}, an early one. {{size}} MB. For Macs with Apple silicon (M1 or later). Your Mac will block it at first. <a href="#setup">This is how you allow it</a>.',
  elsewhere: 'You are not on a Mac right now.',
  send: 'Send yourself the link',
  demo: {
    label: 'A small copy of AIDE to try',
    code: 'Code of a shopping cart, with the new lines marked in yellow',
    prompt: 'Add a total to the cart, and a discount',
    waiting: 'Waiting for you in AIDE',
    done: ['Added total() to cart.ts', 'Added discounted() to cart.ts'],
    notYet: 'Not in the file yet',
    inFile: 'In the file',
    count: '{line} of {all}',
    goOn: 'Go on',
    next: 'Next',
    again: 'Start again',
    copied: 'Link copied',
    // Per step: what, why, and then a lesson in the first and a warning in the second.
    steps: [
      [
        ['Step 1', 'This adds a total, which adds up the price of every item.'],
        ['Why', 'We do this because the checkout needs one number to show.'],
        ['What reduce does', 'It goes through a list and turns it into one value. Here, a list of items becomes one price.'],
      ],
      [
        ['Step 2', 'This adds a way to take a percentage off the total.'],
        ['Why', 'We do this because you asked for a discount.'],
        ['Check this', 'The result isn’t rounded: 10% off 9.99 is 8.991. Your prompt doesn’t say how to round.'],
      ],
    ],
    end: ['Done', 'Two changes, and you have seen both. Now try it with your own project.'],
  },
  control: {
    title: 'Vibe coding, under control',
    intro: 'You keep prompting in Claude Code, as you do now. AIDE turns what comes back into small steps, and each one waits for you.',
    check: ['See what needs a second look', 'A yellow “Check this” points out guesses, risks, and things you didn’t ask for. It’s on if you choose to keep an eye on the AI, and anyone can turn it on. It comes from the same AI that writes the code, so it won’t catch everything.'],
    ask: ['Ask about any change', 'Select code in a step and ask. A copy of your conversation answers, and it can only read files. Your question never changes the code.'],
    forward: ['Fast-forward what you know', 'Seen enough? Let one step go ahead at once, or the whole request. Claude Code can still ask you before it runs a command.'],
    watch: ['Or sit back and watch', 'Turn on the countdown. Each change then goes ahead by itself, after enough time to read it. A “Check this” still waits for you, and so does a command that Claude Code asks about.'],
  },
  you: {
    title: 'One change, explained for you',
    intro: 'Tell AIDE who is reading. You can choose again for every project, and at any time.',
    why: 'Why',
    beginner: {
      name: 'I’m new to coding',
      what: 'This creates a way to take a percentage off the total.',
      why: 'We do this because a discount code should lower the price.',
      lesson: ['What a parameter is', '<code>percent</code> is a blank that you fill in each time. With <code>discounted(10)</code>, the price drops by 10%.'],
    },
    coder: {
      what: 'This adds <code>discounted()</code>, which takes a percentage off the total.',
      why: 'We do this because the checkout has to apply discount codes.',
    },
    tech: {
      name: 'I code, and I’m learning a new tech',
      lesson: ['Types, next to Python', '<code>percent: number</code> looks like a type hint. But TypeScript checks it before the code runs, so <code>discounted("10")</code> is an error.'],
    },
    reviewer: {
      name: 'I code, and I’m keeping an eye on the AI',
      check: ['Check this', 'Nothing stops a percent above 100, which makes the price negative. Your prompt doesn’t give a limit.'],
    },
  },
  real: {
    alt: 'AIDE with a small shop project. A new page, index.html, is on screen. Next to it, a card says what the page is for, why it is needed and what HTML is, with a Next button.',
    caption: 'AIDE itself, with a first web page for someone who is new to coding. It opens projects of any size and speaks English, German and Turkish. It starts in your Mac’s language, and follows its light or dark mode.',
  },
  setup: {
    title: 'Set it up',
    install: ['Put AIDE in your Applications folder', '<a href="{{root}}{{download}}" download>Download the zip</a> and open it. Then drag AIDE to Applications.'],
    allow: ['Allow it once', 'Open AIDE. Your Mac will stop it the first time, because this early version isn’t registered with Apple yet. Close that message, but don’t move AIDE to the Trash. Then open System Settings, go to Privacy &amp; Security, scroll down and click Open Anyway. Your Mac asks once more, and for your password. The button is there for about an hour after you try to open AIDE. <a href="https://support.apple.com/en-us/102445">Apple explains it here</a>.'],
    connect: ['Open your project and connect', 'Open a folder in AIDE, say who the explanations are for, and press Connect Claude Code.'],
    prompt: ['Prompt as always', 'Start Claude Code in the same folder and ask for something. The first step shows up in AIDE.'],
  },
  needs: {
    title: 'What you need',
    list: [
      'A Mac with Apple silicon and macOS {{macos}} or later',
      '<a href="https://code.claude.com/docs/en/overview">Claude Code</a>, the coding agent from Anthropic, set up and signed in. It can run in a terminal or in the Claude desktop app.',
      'If you use the desktop app and want to ask questions in AIDE, also the <code>claude</code> command in your terminal',
    ],
  },
  does: {
    title: 'What it does on your Mac',
    list: [
      'AIDE only reads your project. Claude Code makes the changes.',
      'For lessons and “Check this”, Claude Code writes short notes into a folder called <code>.aide</code> in your home folder. AIDE deletes them right after.',
      'Connect adds AIDE to your Claude Code settings, for all your projects. It only does something while AIDE has the project open. To undo it, choose File, then Disconnect Claude Code.',
      'There is no AIDE account and no AIDE server. Claude Code writes the explanations and answers your questions, so both count towards your Claude usage.',
    ],
  },
  open: {
    title: 'The code is open',
    text: 'AIDE is open source. On GitHub you can read how it works, report what goes wrong, or build your own version. If AIDE helps you, please give it a star there. That helps other people find it.',
    star: 'Star AIDE on GitHub',
  },
  closing: 'Your next prompt could teach you something',
  independent: 'AIDE is an independent app. Claude Code is made by Anthropic, which has nothing to do with AIDE.',
  legalNotice: 'Legal notice',
};
