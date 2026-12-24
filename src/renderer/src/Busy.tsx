import { useSyncExternalStore } from 'react';
import { spoken, words } from '@shared/words';
import { BUSY_WORDS } from './busyWords';

/** Two breaths of `breathe` in styles.css, so a word makes way for the next one when it is at its palest. */
const WORD_MS = 6_400;

let word = '';
let language = spoken();
let left: string[] = [];
/** Takes another word. None comes back before all the others had their turn. */
function draw(): void {
  if (!left.length || language !== spoken()) left = BUSY_WORDS[spoken()].filter((one) => one !== word);
  language = spoken();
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

function now(): string {
  if (language !== spoken()) draw();
  return word;
}

/** Says that Claude Code is at work, and nothing is there to look at yet. */
export function Busy() {
  const doing = useSyncExternalStore(follow, now);
  return (
    <p key={doing} className="working busy" data-busy="">
      {words().cloud.busy(doing)}
    </p>
  );
}
