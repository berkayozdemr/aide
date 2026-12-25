// AIDE's download page: the small copy of AIDE that people can try, Hex's moves, the video, the choice between Mac and Windows, and the
// link for people on another device.
{
  const at = (id) => document.getElementById(id);
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  /** What the small copy says, in the page's language: the same names as in site/words. */
  const said = JSON.parse(at('demo-words').textContent);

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
  const CODE = [
    ['', '  total(): number {', '    return this.items.reduce((sum, item) => sum + item.price, 0);', '  }'],
    ['', '  discounted(percent: number): number {', '    return this.total() * (1 - percent / 100);', '  }'],
  ];
  // The last line of each step is something to learn, or something to check.
  const LAST = ['lesson', 'check'];
  const STEPS = CODE.map((code, i) => ({ code, done: said.done[i], lines: said.steps[i], last: LAST[i] }));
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

  /** Makes room for the longest words from the start, in any language, so that nothing below moves. */
  const says = at('words').parentElement;
  function makeRoom() {
    const copy = says.cloneNode(true);
    const [topic, words] = copy.children;
    for (const part of [topic, words]) part.removeAttribute('id');
    Object.assign(copy.style, { position: 'absolute', visibility: 'hidden', width: `${says.offsetWidth}px`, minHeight: 0 });
    says.after(copy);
    const heights = [...said.steps.flat(), said.end].map(([, text]) => {
      words.textContent = text;
      return copy.offsetHeight;
    });
    copy.remove();
    says.style.minHeight = `${Math.max(...heights) + 6}px`;
  }
  let width = 0;
  new ResizeObserver(() => {
    if (says.offsetWidth === width) return;
    width = says.offsetWidth;
    makeRoom();
  }).observe(says);

  function say() {
    clearTimeout(goesOn);
    delete timer.dataset.runs;
    const isEnd = step === STEPS.length;
    const { lines, last = '' } = STEPS[step] ?? { lines: [said.end] };
    const [topic, words] = lines[line];
    const isLast = line === lines.length - 1;
    const about = isLast ? last : '';
    // Only what is new is said again to a screen reader.
    if (at('words').textContent !== words) {
      at('topic').replaceChildren(about === 'check' ? Object.assign(document.createElement('mark'), { textContent: topic }) : topic);
      at('topic').dataset.about = about;
      at('words').textContent = words;
    }
    at('count').textContent = isEnd ? '' : said.count.replace('{line}', line + 1).replace('{all}', lines.length);
    go.textContent = isEnd ? said.again : isLast ? said.next : said.goOn;
    at('state').textContent = isEnd ? said.inFile : said.notYet;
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
      at('agent').textContent = said.waiting;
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
  makeRoom();
  begin();

  /* The video. Without this script, it has only the browser's own buttons. */
  const film = at('film');
  const play = at('play');
  const scenes = [...document.querySelectorAll('.scenes a')];
  function watchFrom(seconds) {
    const jump = () => (film.currentTime = seconds);
    if (film.readyState) jump();
    else film.addEventListener('loadedmetadata', jump, { once: true });
    // The browser says no if it wants a press on its own button first, which is there too.
    film.play().catch(() => {});
  }
  play.hidden = false;
  play.addEventListener('click', () => {
    film.play().catch(() => {});
    film.focus();
  });
  film.addEventListener('play', () => (play.hidden = true));
  document.querySelector('.watch').addEventListener('click', () => film.play().catch(() => {}));
  for (const link of scenes)
    link.addEventListener('click', (event) => {
      event.preventDefault();
      watchFrom(Number(link.dataset.from));
      film.scrollIntoView({ block: 'nearest' });
    });
  film.addEventListener('timeupdate', () => {
    const now = scenes.findLast((link) => film.currentTime >= link.dataset.from);
    for (const link of scenes) {
      if (link === now) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    }
  });
  for (const track of film.textTracks) track.mode = 'showing';

  /* A language that someone picks here stays, whatever the system says. See language.js. */
  for (const link of document.querySelectorAll('.languages a'))
    link.addEventListener('click', () => {
      try {
        localStorage.setItem('language', link.lang);
      } catch {
        // Then it holds for this visit only.
      }
    });

  /* Mac or Windows. system.js has picked one, and someone who wants the other one changes the whole page. */
  const systems = at('systems');
  const pick = (system) => {
    document.documentElement.dataset.system = system;
    for (const button of systems.children) button.setAttribute('aria-pressed', button.dataset.pick === system);
  };
  pick(document.documentElement.dataset.system ?? 'mac');
  systems.hidden = false;
  for (const one of document.querySelectorAll('[data-pick]'))
    one.addEventListener('click', () => {
      // First the download starts, if it is a link, because that goes away then.
      setTimeout(() => {
        pick(one.dataset.pick);
        if (!one.offsetParent) document.querySelector(`.ways .get[data-for=${one.dataset.pick}]`).focus({ preventScroll: true });
      });
    });

  /* Someone who comes from a phone can't use the download there. */
  for (const button of document.querySelectorAll('.elsewhere button'))
    button.addEventListener('click', async () => {
      const url = document.querySelector('link[rel=canonical]').href;
      try {
        if (navigator.share) return await navigator.share({ title: document.title, url });
        await navigator.clipboard.writeText(url);
        button.textContent = said.copied;
      } catch (problem) {
        if (problem.name !== 'AbortError') button.textContent = url.replace('https://', '');
      }
    });
}
