import { useSyncExternalStore } from 'react';
import { BUSY_WORDS } from './busyWords';

/** Two breaths of `breathe` in styles.css, so a word makes way for the next one when it is at its palest. */
const WORD_MS = 6_400;

let word = '';
let left: string[] = [];
/** Takes another word. None comes back before all the others had their turn. */
function draw(): void {
  if (!left.length) left = BUSY_WORDS.filter((one) => one !== word);
  word = left.splice(Math.floor(Math.random() * left.length), 1)[0]!;
}
draw();

const places = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

/** The cloud and the list of steps say the same word at the same time. */
function follow(place: () => void): () => void {
  places.add(place);
  timer ??= setInterval(() => {
    draw();
    for (const one of places) one();
  }, WORD_MS);
  return () => {
    places.delete(place);
    if (places.size) return;
    clearInterval(timer);
    timer = undefined;
    // The next wait starts with a word of its own.
    draw();
  };
}

/** Says that Claude Code is at work, and nothing is there to look at yet. */
export function Busy() {
  const doing = useSyncExternalStore(follow, () => word);
  return (
    <p key={doing} className="working busy" data-busy="">
      Claude is {doing}…
    </p>
  );
}
