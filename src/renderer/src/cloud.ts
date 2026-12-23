import { glideFrom } from './motion';
import { canFit, CONTEXT, fits, LEAN, placeFor, roomFor, sideFor, startFor, type Side, type Size, type Spot } from './placing';

/** Keeps the cloud next to the change on screen, also while the code scrolls. StepCloud.tsx says what is in it. */

/** The change that the cloud belongs to. */
export interface Change {
  /** Where it is once all of it is typed. Null when there is nothing to point at. */
  spot(cloudHeight: number): Spot | null;
  /** How far its first line is from the top of the stage now. */
  top(): number;
  /** Scrolls the code so that it starts this far from the top. */
  moveTo(top: number): void;
  /** The code or the cloud moved. */
  moved(): void;
}

let node: HTMLElement | undefined;
let change: Change | undefined;
let spot: Spot | null = null;
let side: Side = 'corner';
/** The next step's code is not on screen yet. Until then the cloud stays where it is. */
let awaiting = true;
/** Where someone dragged it. It goes back to its own place at the next step. */
let put: { x: number; y: number } | undefined;

function sizes(): [stage: Size, cloud: Size] {
  const { offsetWidth, offsetHeight, parentElement } = node!;
  return [
    { width: parentElement!.clientWidth, height: parentElement!.clientHeight },
    { width: offsetWidth, height: offsetHeight },
  ];
}

export function attachCloud(element: HTMLElement): () => void {
  node = element;
  awaiting = !change;
  const watch = new ResizeObserver(() => fit());
  watch.observe(element);
  watch.observe(element.parentElement!);
  if (change) fit(true);
  return () => {
    watch.disconnect();
    if (node === element) node = undefined;
  };
}

/** Puts the cloud next to a change that just came on screen. Returns a function that lets go of it. */
export function followChange(next: Change): () => void {
  change = next;
  awaiting = false;
  fit(true);
  return () => {
    if (change !== next) return;
    change = undefined;
    awaiting = true;
  };
}

/** For what has no code to sit next to. */
export function restCloud(): void {
  change = undefined;
  awaiting = false;
  fit(true);
}

/** Finds the best place again: `fresh` is for another step, and otherwise something only changed size. That can put part of the change out of sight. */
export function fit(fresh = false): void {
  if (!node || awaiting) return;
  const [stage, cloud] = sizes();
  if (fresh) put = undefined;
  const before = side;
  // The code can scroll in a moment, and that takes the cloud along.
  const from = 'placed' in node.dataset ? node.getBoundingClientRect() : undefined;
  spot = change?.spot(cloud.height) ?? null;
  side = sideFor(stage, cloud, spot);
  // The code only scrolls when it has to, and when that helps. A change that is too tall can still use the room above it.
  if (change && spot) {
    const top = change.top();
    const hidden = !fits(stage, cloud, spot, side, top);
    const whole = canFit(stage, cloud, spot, side);
    // Lines that wrap less in a wider window can take it up out of sight, and then Next would let something go that nobody sees.
    const gone = top + spot.height < CONTEXT;
    if (fresh ? hidden || top < CONTEXT : hidden && (whole || top > 0 || gone)) change.moveTo(fresh || whole ? startFor(stage, cloud, spot, side) : 0);
  }
  place();
  if (from && (fresh || side !== before)) glideFrom(node, from);
}

/** Puts the cloud back in its own place, off the code that someone moved it over. Returns false when it was there already. */
export function putBack(): boolean {
  if (!put) return false;
  put = undefined;
  fit();
  return true;
}

/** Moves the cloud along with the code. */
export function place(): void {
  if (!node || awaiting) return;
  const [stage, cloud] = sizes();
  const own = placeFor(stage, cloud, spot, side, change?.top() ?? 0);
  const { x, y, tail } = put ? { ...inside(put, stage, cloud), tail: null } : own;
  node.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  node.style.setProperty('--tail', `${Math.round(tail ?? 0)}px`);
  node.dataset['side'] = side;
  node.toggleAttribute('data-points', tail !== null);
  // A tall change needs all the room there is, so Hex stays inside.
  node.toggleAttribute('data-tight', side === 'corner' && !!spot);
  node.dataset['placed'] = '';
  change?.moved();
}

const inside = ({ x, y }: { x: number; y: number }, stage: Size, cloud: Size) => ({
  x: Math.max(0, Math.min(x, stage.width - cloud.width)),
  // Hex would lose his hat at the very top.
  y: Math.max(node?.querySelector('.hex') ? LEAN : 0, Math.min(y, stage.height - cloud.height)),
});

/** Between which heights on the stage the change is clear of the cloud. */
export function clearRoom(): [from: number, to: number] {
  if (!node || awaiting) return [0, Infinity];
  const [stage, cloud] = sizes();
  let [from, to] = [0, roomFor(stage, cloud, side)];
  if (put) {
    const { x, y } = inside(put, stage, cloud);
    const covers = !spot || (x < spot.right && x + cloud.width > spot.left);
    const below = y + cloud.height;
    [from, to] = !covers ? [0, stage.height] : y >= stage.height - below ? [0, y] : [below, stage.height];
  }
  return [from, Math.max(to, from + CONTEXT)];
}

/** How far down the stage the code that is being typed may get before the rest has to scroll up. */
export function lowestCaret(): number {
  if (!node || awaiting) return Infinity;
  const [stage, cloud] = sizes();
  const still = change && spot && fits(stage, cloud, spot, side, change.top());
  return Math.max(CONTEXT, roomFor(stage, cloud, side) * (still ? 1 : 0.75));
}

/** Lets someone move the cloud off the code it covers. Call it when the pointer goes down on the part to drag it by. */
export function startDrag(pointer: { button: number; target: EventTarget; currentTarget: HTMLElement; pointerId: number; clientX: number; clientY: number }): void {
  if (!node || pointer.button !== 0 || (pointer.target as Element).closest('button')) return;
  const handle = pointer.currentTarget;
  const box = node.getBoundingClientRect();
  const stage = node.parentElement!.getBoundingClientRect();
  const [left, top] = [pointer.clientX - box.left + stage.left, pointer.clientY - box.top + stage.top];
  let drags = false;
  const done = new AbortController();
  handle.setPointerCapture(pointer.pointerId);
  handle.addEventListener(
    'pointermove',
    (event) => {
      // A hand is never quite still during a click.
      drags ||= Math.hypot(event.clientX - pointer.clientX, event.clientY - pointer.clientY) >= 4;
      if (!drags) return;
      put = { x: event.clientX - left, y: event.clientY - top };
      place();
    },
    { signal: done.signal },
  );
  for (const end of ['pointerup', 'pointercancel']) handle.addEventListener(end, () => done.abort(), { signal: done.signal });
}
