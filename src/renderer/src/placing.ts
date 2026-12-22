/** Decides where the cloud with a step's explanation goes, so that it sits by the change and never on top of it. */

export interface Size {
  width: number;
  height: number;
}

/** A change in the code, as it is once all of it is typed. Positions count from the left of the stage. */
export interface Spot {
  height: number;
  left: number;
  /** The end of its longest line. */
  right: number;
  /** The end of the longest line that a cloud beside it would touch, old code included. */
  around: number;
  /** The end of the longest line in the gap between it and a cloud below it. */
  under: number;
}

/** In a corner is for a change that fills the screen, and for a step without code. The code can then scroll clear of the cloud. */
export type Side = 'beside' | 'below' | 'corner';

export interface Place {
  x: number;
  y: number;
  /** Where the cloud points at the change, along its own edge. Null when the change isn't next to it. */
  tail: number | null;
}

/** Room between the cloud and the edges of the stage. */
const MARGIN = 16;
/** Room between the change and the cloud. */
const GAP = 34;
/** Code to leave in sight above a change, when there is room. */
export const CONTEXT = 64;
/** The tail stays clear of the round corners. */
const CORNER = 24;
/** How wide the tail is. */
const TAIL = 16;
/** How far Hex leans out over the top of the cloud. */
export const LEAN = 16;
/** How far above a change the cloud beside it reaches, with Hex. */
export const REACH = CORNER + LEAN;

export function sideFor(stage: Size, cloud: Size, spot: Spot | null): Side {
  if (!spot) return 'corner';
  if (spot.right + GAP + cloud.width + MARGIN <= stage.width) return 'beside';
  if (MARGIN + spot.height + GAP + cloud.height + MARGIN <= stage.height) return 'below';
  return 'corner';
}

/** How far down the stage the change can go without running under the cloud. */
export const roomFor = (stage: Size, cloud: Size, side: Side) =>
  stage.height - MARGIN - (side === 'beside' ? 0 : cloud.height) - (side === 'below' ? GAP : 0);

/** Whether all of the change can be in sight at once, clear of its cloud. */
export const canFit = (stage: Size, cloud: Size, spot: Spot, side: Side): boolean => spot.height <= roomFor(stage, cloud, side);

/** How far from the top of the stage a change should start, so that it and its cloud sit in the middle together. */
export function startFor(stage: Size, cloud: Size, spot: Spot, side: Side): number {
  const room = roomFor(stage, cloud, side);
  // Most of a low stage is for the change itself.
  if (!canFit(stage, cloud, spot, side)) return Math.max(0, Math.min(CONTEXT, room / 4));
  const wanted =
    side === 'below'
      ? Math.max(MARGIN, (stage.height - spot.height - GAP - cloud.height) / 2)
      : Math.max(CONTEXT, (room - (side === 'beside' ? Math.max(spot.height, cloud.height) : spot.height)) / 2);
  // The end of the change matters more than what is above it.
  return Math.min(wanted, room - spot.height);
}

/** Whether all of the change is in sight now, clear of its cloud. From here on, `top` is where the change starts now, from the top of the stage. */
export const fits = (stage: Size, cloud: Size, spot: Spot, side: Side, top: number): boolean =>
  top >= 0 && top + spot.height <= roomFor(stage, cloud, side);

export function placeFor(stage: Size, cloud: Size, spot: Spot | null, side: Side, top: number): Place {
  const within = (value: number, most: number) => Math.max(MARGIN, Math.min(value, most - MARGIN));
  const [mostX, mostY] = [stage.width - cloud.width, stage.height - cloud.height];
  if (!spot || side === 'corner') return { x: within(mostX, mostX), y: within(mostY, mostY), tail: null };
  if (side === 'beside') {
    const y = within(top - CORNER, mostY);
    // Points at the first line, or else at the first one that is next to it.
    const tail = Math.max(CORNER, top + 10 - y);
    const reaches = tail <= cloud.height - CORNER && top + spot.height >= y + CORNER;
    return { x: within(spot.around + GAP, mostX), y, tail: reaches ? tail : null };
  }
  const wanted = top + spot.height + GAP;
  const [x, y] = [within(spot.left, mostX), within(wanted, mostY)];
  // Next to the code in the gap when that is short enough, so it doesn't cover any letters.
  const free = spot.under + TAIL - x;
  const tail = free <= cloud.width - CORNER - TAIL ? Math.max(CORNER, free) : CORNER;
  return { x, y, tail: y === wanted ? tail : null };
}
