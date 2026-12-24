// AIDE's download page: the small copy of AIDE that people can try, Hex's moves, and the link for people on another device.
{
  const at = (id) => document.getElementById(id);
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  /* Colors for a few lines of TypeScript. */
  const KINDS = [
    ['k', /^(?:export|class|private|return|this)\b/],
    ['t', /^(?:number|Item|Cart)\b/],
    ['f', /^[a-z]\w*(?=\()/],
    ['v', /^\d+/],
    ['', /^(?:\w+|\s+|[^\w\s])/],
  ];
  function paint(element, text) {
    element.replaceChildren();
    while (text) {
      const [kind, [word]] = KINDS.map(([kind, test]) => [kind, text.match(test)]).find(([, found]) => found);
      if (kind) element.append(Object.assign(document.createElement('span'), { className: kind, textContent: word }));
      else element.append(word);
      text = text.slice(word.length);
    }
  }
  for (const code of document.querySelectorAll('[data-code]')) paint(code, code.textContent);

  /* Hex. The numbers are frames in img/hex.png, and how many milliseconds each one stays. The app has the same moves. */
  const MOVES = {
    wait: [[0, 1500], [1, 1400], [0, 1300], [2, 130]],
    cast: [[5, 150], [6, 150], [7, 150]],
    check: [[8, 160], [9, 160], [8, 160], [9, 4000], [10, 130], [9, 2500]],
    teach: [[19, 3200], [21, 220], [19, 2600], [21, 160]],
    rush: [[14, 120], [15, 120]],
    happy: [[13, 3000], [0, 2500]],
    cheer: [[11, 220], [12, 220]],
  };
  const timers = new WeakMap();
  function pose(hex, name) {
    clearTimeout(timers.get(hex));
    const moves = MOVES[name];
    const show = (i) => {
      const [frame, ms] = moves[i % moves.length];
      hex.style.setProperty('--frame', frame);
      if (!calm.matches) timers.set(hex, setTimeout(show, ms, i + 1));
    };
    show(0);
  }
  // Out of sight, he rests.
  const seen = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) isIntersecting ? pose(target, target.dataset.pose) : clearTimeout(timers.get(target));
  });
  for (const hex of document.querySelectorAll('[data-pose]')) seen.observe(hex);

  /* The small copy of AIDE. Like the app, it only goes on to the next change after Next. */
  const BEFORE = ['export class Cart {', '  private items: Item[] = [];'];
  const STEPS = [
    {
      code: ['', '  total(): number {', '    return this.items.reduce((sum, item) => sum + item.price, 0);', '  }'],
      done: 'Added total() to cart.ts',
      lines: [
        ['Step 1', 'This adds a total, which adds up the price of every item.'],
        ['Why', 'We do this because the checkout needs one number to show.'],
        ['What reduce does', 'It goes through a list and turns it into one value. Here, a list of items becomes one price.', 'lesson'],
      ],
    },
    {
      code: ['', '  discounted(percent: number): number {', '    return this.total() * (1 - percent / 100);', '  }'],
      done: 'Added discounted() to cart.ts',
      lines: [
        ['Step 2', 'This adds a way to take a percentage off the total.'],
        ['Why', 'We do this because you asked for a discount.'],
        ['Check this', 'The result isn’t rounded: 10% off 9.99 is 8.991. Your prompt doesn’t say how to round.', 'check'],
      ],
    },
  ];
  const hex = at('hex');
  const go = at('go');
  const timer = at('timer');
  let step = 0;
  let line = 0;
  let typing = null;
  let goesOn = 0;
  let wentOn = -Infinity;

  const row = (n, text, isNew) => {
    const element = document.createElement('div');
    element.className = 'row';
    element.dataset.n = n;
    if (isNew) element.dataset.new = '';
    element.append(document.createElement('span'));
    paint(element.firstChild, text);
    return element;
  };
  /** Draws the file. Of the new lines, only the first `typed` letters are there. */
  function draw(typed = Infinity) {
    const old = [...BEFORE, ...STEPS.slice(0, step).flatMap(({ code }) => code)];
    const rows = old.map((text, i) => row(i + 1, text));
    const add = (text, isNew) => rows[rows.push(row(rows.length + 1, text, isNew)) - 1];
    if (step < STEPS.length) {
      const { code } = STEPS[step];
      let left = typed;
      let last;
      for (const text of code.slice(0, -1)) {
        if (left < 0) break;
        last = add(text.slice(0, left), true);
        left -= text.length + 1;
      }
      if (typed < Infinity) last.firstChild.append(Object.assign(document.createElement('i'), { className: 'caret' }));
      // An editor closes a bracket by itself, so its line is there as soon as someone types between the two.
      if (rows.length - old.length === code.length - 1) add(code.at(-1), true);
    }
    add('}');
    at('code').replaceChildren(...rows);
  }
  const lettersIn = ({ code }) => code.slice(0, -1).join('\n').length;

  function type() {
    clearTimeout(typing);
    const total = lettersIn(STEPS[step]);
    let typed = 0;
    const press = () => {
      typed += 1;
      if (typed > total || calm.matches) return finish();
      draw(typed);
      // About 15 letters a second, unevenly, like the app.
      typing = setTimeout(press, 28 + Math.random() * 70);
    };
    press();
  }
  function finish() {
    clearTimeout(typing);
    typing = null;
    draw();
    say();
  }

  function say() {
    clearTimeout(goesOn);
    delete timer.dataset.runs;
    const isEnd = step === STEPS.length;
    const { lines } = STEPS[step] ?? { lines: [['Done', 'Two changes, and you have seen both. Now try it with your own project.']] };
    const [topic, words, about = ''] = lines[line];
    const isLast = line === lines.length - 1;
    // Only what is new is said again to a screen reader.
    if (at('words').textContent !== words) {
      at('topic').replaceChildren(about === 'check' ? Object.assign(document.createElement('mark'), { textContent: topic }) : topic);
      at('topic').dataset.about = about;
      at('words').textContent = words;
    }
    at('count').textContent = isEnd ? '' : `${line + 1} of ${lines.length}`;
    go.textContent = isEnd ? 'Start again' : isLast ? 'Next' : 'Go on';
    at('state').textContent = isEnd ? 'In the file' : 'Not in the file yet';
    pose(hex, isEnd ? 'cheer' : { lesson: 'teach', check: 'check' }[about] ?? (typing ? 'cast' : 'wait'));
    if (isEnd || isLast || calm.matches) return;
    // What is new, or needs a second look, waits until the code is there.
    if (typing && line === lines.length - 2) return;
    const ms = 2400 + words.length * 45;
    timer.style.setProperty('--ms', `${ms}ms`);
    void timer.getBoundingClientRect();
    timer.dataset.runs = '';
    goesOn = setTimeout(() => {
      wentOn = performance.now();
      goOn();
    }, ms);
  }
  function goOn() {
    const { lines } = STEPS[step];
    if (typing && line === lines.length - 2) finish();
    line += 1;
    say();
  }
  function begin() {
    line = 0;
    type();
    say();
  }
  go.addEventListener('click', () => {
    // It has just gone on by itself, so this press was still meant for the line before.
    if (performance.now() - wentOn < 500) return;
    if (step === STEPS.length) {
      step = 0;
      at('agent').textContent = 'Waiting for you in AIDE';
      return begin();
    }
    if (line < STEPS[step].lines.length - 1) return goOn();
    at('agent').textContent = STEPS[step].done;
    step += 1;
    if (step < STEPS.length) return begin();
    line = 0;
    draw();
    say();
  });
  go.hidden = false;
  begin();

  /* Someone who comes from a phone can't use the download there. */
  const isMac = /Mac/.test(navigator.platform) && navigator.maxTouchPoints < 2;
  if (!isMac) for (const note of document.querySelectorAll('.elsewhere')) note.hidden = false;
  for (const button of document.querySelectorAll('.elsewhere button'))
    button.addEventListener('click', async () => {
      const url = 'https://ki-ide.com/';
      try {
        if (navigator.share) return await navigator.share({ title: 'AIDE for Mac', url });
        await navigator.clipboard.writeText(url);
        button.textContent = 'Link copied';
      } catch (problem) {
        if (problem.name !== 'AbortError') button.textContent = 'ki-ide.com';
      }
    });
}
