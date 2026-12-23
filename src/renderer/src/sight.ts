/** Next approves a change, so all of it has to be on screen first. This keeps track of what was. */

/** Something to see, and where it is now. */
export interface Part {
  key: string;
  top: number;
  bottom: number;
}

/** Where the rest is. */
export type Unseen = 'above' | 'below' | null;

/** Less than a pixel is a matter of rounding. */
const EDGE = 1;

export class Sight {
  /** How much of each part was in sight, from 0 for its top to 1 for its bottom. Text can wrap in another way later. */
  private readonly seen = new Map<string, [from: number, to: number]>();

  /** What lies between these two is on screen. */
  look(parts: Part[], top: number, bottom: number): void {
    for (const part of parts) {
      const height = part.bottom - part.top;
      const before = this.seen.get(part.key);
      if (height <= 0 || part.top >= bottom || part.bottom <= top || (before && isAll(before))) continue;
      let from = top <= part.top + EDGE ? 0 : (top - part.top) / height;
      let to = bottom >= part.bottom - EDGE ? 1 : (bottom - part.top) / height;
      if (before && from <= before[1] && to >= before[0]) [from, to] = [Math.min(from, before[0]), Math.max(to, before[1])];
      // What lies between two places was never there, so only the larger one counts.
      else if (before && before[1] - before[0] >= to - from) continue;
      this.seen.set(part.key, [from, to]);
    }
  }

  /** Where the first part starts that wasn't on screen yet. */
  next(parts: Part[]): number | undefined {
    for (const { key, top, bottom } of parts) {
      const [from, to] = this.seen.get(key) ?? [0, 0];
      if (bottom > top && !isAll([from, to])) return from > 0 ? top : top + to * (bottom - top);
    }
    return undefined;
  }

  /** Nothing is left to look for. */
  end(parts: Part[]): void {
    for (const { key } of parts) this.seen.set(key, [0, 1]);
  }
}

const isAll = ([from, to]: [number, number]) => from === 0 && to === 1;
