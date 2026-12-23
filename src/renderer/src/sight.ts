/** Next approves a change, so all of it has to be on screen first. This keeps track of what was. */

/** Something to see, and where it is now. */
export interface Part {
  key: string;
  top: number;
  bottom: number;
}

/** Where the rest is. */
export type Unseen = 'above' | 'below' | null;

/** From 0 for the top of a part to 1 for its bottom, because text can wrap in another way later. */
type Range = [from: number, to: number];

/** Less than a pixel is a matter of rounding. */
const EDGE = 1;

export class Sight {
  /** What was in sight of each part, from its top to its bottom. */
  private readonly seen = new Map<string, Range[]>();

  /** What lies between these two is on screen. */
  look(parts: Part[], top: number, bottom: number): void {
    for (const part of parts) {
      const height = part.bottom - part.top;
      if (height <= 0 || part.top >= bottom || part.bottom <= top) continue;
      const now: Range = [top <= part.top + EDGE ? 0 : (top - part.top) / height, bottom >= part.bottom - EDGE ? 1 : (bottom - part.top) / height];
      this.seen.set(part.key, joined([...(this.seen.get(part.key) ?? []), now], EDGE / height));
    }
  }

  /** Where the first part starts that wasn't on screen yet. */
  next(parts: Part[]): number | undefined {
    for (const { key, top, bottom } of parts) {
      const [from, to] = this.seen.get(key)?.[0] ?? [0, 0];
      if (bottom > top && !this.saw(key)) return from > 0 ? top : top + to * (bottom - top);
    }
    return undefined;
  }

  /** Whether all of a part was on screen. */
  saw(key: string): boolean {
    const [from, to] = this.seen.get(key)?.[0] ?? [0, 0];
    return from === 0 && to === 1;
  }

  /** All of a part was said out loud, so nothing of it is left to look for. */
  end(key: string): void {
    this.seen.set(key, [[0, 1]]);
  }
}

function joined(ranges: Range[], gap: number): Range[] {
  const all: Range[] = [];
  for (const [from, to] of ranges.toSorted((a, b) => a[0] - b[0])) {
    const last = all.at(-1);
    if (last && from <= last[1] + gap) last[1] = Math.max(last[1], to);
    else all.push([from, to]);
  }
  return all;
}
