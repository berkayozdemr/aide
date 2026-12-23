import { useLayoutEffect, useRef } from 'react';
import { calm } from './motion';

/** What Hex is up to. */
export type Pose =
  /** Next to an explanation, while someone reads it. */
  | 'wait'
  /** Claude Code works on what comes next, or on an answer. */
  | 'think'
  /** The change is being typed. */
  | 'cast'
  /** There is something to check. */
  | 'check'
  /** The request is done. */
  | 'cheer'
  /** Fast-forward. */
  | 'rush'
  /** He explains something new, with a book. */
  | 'teach'
  /** Hello, or over here. */
  | 'wave';

/** A frame in hex.png, counted from the left, and for how many milliseconds it stays. */
type Frame = [at: number, ms: number];

interface Moves {
  /** The frame that says it best, for people who asked their computer for less motion. */
  still: number;
  /** What he does first, once. */
  first?: Frame[];
  /** And then over and over. */
  then: Frame[];
  /** Instead of all that, while he says something. */
  talks?: Frame[];
}

const times = (count: number, frames: Frame[]): Frame[] => Array.from({ length: count }, () => frames).flat();
/** Someone reads next to him, so he hardly moves. */
const rest: Frame[] = [[0, 1500], [1, 1400], [0, 1300], [2, 130]];
const talks: Frame[] = [[18, 140], [0, 90], [18, 100], [0, 130], [18, 170], [0, 80]];

const MOVES: Record<Pose, Moves> = {
  wait: { still: 0, then: rest, talks },
  think: { still: 3, then: [[3, 550], [4, 550]] },
  cast: { still: 5, then: [[5, 150], [6, 150], [7, 150]], talks },
  check: { still: 9, first: times(3, [[8, 160], [9, 160]]), then: [[9, 4000], [10, 130]] },
  cheer: { still: 13, first: times(6, [[11, 220], [12, 220]]), then: [[13, 3000], [0, 2500]] },
  rush: { still: 14, then: [[14, 120], [15, 120]] },
  teach: { still: 19, then: [[19, 3200], [21, 220], [19, 2600], [21, 160]], talks: talks.map(([at, ms]) => [at === 0 ? 19 : 20, ms]) },
  wave: { still: 16, first: times(6, [[16, 240], [17, 240]]), then: rest },
};

/** The wizard who explains the steps. All that he shows is also there in words, so for a screen reader he isn't there. */
export function Hex({ pose, talksFor = 0 }: { pose: Pose; /** How long he says something, in milliseconds, from when he comes up. */ talksFor?: number }) {
  const picture = useRef<HTMLSpanElement>(null);
  const quiet = useRef(0);
  quiet.current ||= performance.now() + talksFor;
  useLayoutEffect(() => {
    const { still, first = [], then, talks } = MOVES[pose];
    const show = (frame: number) => picture.current!.style.setProperty('--frame', String(frame));
    let timer: ReturnType<typeof setTimeout>;
    // Not in styles.css, because an animation there keeps the computer busy also when the picture stays the same.
    const play = (at: number, talked: boolean) => {
      // Asked each time, because someone can change it while he moves.
      if (calm()) return show(still);
      const talking = !!talks && performance.now() < quiet.current;
      if (talked && !talking) at = 0;
      const [frame, ms] = talking ? talks[at % talks.length]! : (first[at] ?? then[(at - first.length) % then.length]!);
      show(frame);
      timer = setTimeout(play, ms, at + 1, talking);
    };
    play(0, false);
    return () => clearTimeout(timer);
  }, [pose]);
  return <span ref={picture} className="hex" data-pose={pose} aria-hidden="true" />;
}
