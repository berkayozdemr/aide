import { glideFrom } from './motion';
import { CONTEXT, fits, placeFor, roomFor, sideFor, startFor, type Side, type Size, type Spot } from './placing';

/** Keeps the cloud next to the change on screen, also while the code scrolls. StepCloud.tsx says what is in it. */

/** The change that the cloud belongs to. */
export interface Change {
  /** Where it is once all of it is typed. Null when there is nothing to point at. */
  spot(cloudHeight: number): Spot | null;
  /** How far its first line is from the top of the stage now. */
  top(): number;
  /** Scrolls the code so that it starts this far from the top. */
  moveTo(top: number): void;
}

let node: HTMLElement | undefined;
let change: Change | undefined;
let spot: Spot | null = null;
let side: Side = 'corner';
/** The next step's code is not on screen yet. Until then the cloud stays where it is. */
let awaiting = true;
/** Where someone dragged it. It goes back to its own place at the next step. */
let put: { x: number; y: number } | undefined;
let stageBefore: Size = { width: 0, height: 0 };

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

/** Finds the best place again: `fresh` is for another step, and otherwise something only changed size. */
export function fit(fresh = false): void {
  if (!node || awaiting) return;
  const [stage, cloud] = sizes();
  const resized = stage.width !== stageBefore.width || stage.height !== stageBefore.height;
  stageBefore = stage;
  if (fresh) put = undefined;
  const before = side;
  spot = change?.spot(cloud.height) ?? null;
  side = sideFor(stage, cloud, spot);
  // The code only scrolls when it has to. An answer can make the cloud grow until there is no room for it below the change.
  if (change && spot) {
    const top = change.top();
    const hidden = !fits(stage, cloud, spot, side, top);
    if (fresh || resized ? hidden || top < CONTEXT : hidden && side === 'below') change.moveTo(startFor(stage, cloud, spot, side));
  }
  const glides = 'placed' in node.dataset && (fresh || side !== before);
  const from = glides ? node.getBoundingClientRect() : undefined;
  place();
  if (from) glideFrom(node, from);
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
  node.dataset['placed'] = '';
}

const inside = ({ x, y }: { x: number; y: number }, stage: Size, cloud: Size) => ({
  x: Math.max(0, Math.min(x, stage.width - cloud.width)),
  y: Math.max(0, Math.min(y, stage.height - cloud.height)),
});

/** How far down the stage the code that is being typed may get before the rest has to scroll up. */
export function lowestCaret(): number {
  if (!node || awaiting) return Infinity;
  const [stage, cloud] = sizes();
  const still = change && spot && fits(stage, cloud, spot, side, change.top());
  return roomFor(stage, cloud, side) * (still ? 1 : 0.75);
}

/** Lets someone move the cloud off the code it covers. Call it when the pointer goes down on its top bar. */
export function dragCloud(handle: HTMLElement, pointer: { pointerId: number; clientX: number; clientY: number }): void {
  if (!node) return;
  const box = node.getBoundingClientRect();
  const stage = node.parentElement!.getBoundingClientRect();
  const [left, top] = [pointer.clientX - box.left + stage.left, pointer.clientY - box.top + stage.top];
  const done = new AbortController();
  handle.setPointerCapture(pointer.pointerId);
  handle.addEventListener(
    'pointermove',
    (event) => {
      put = { x: event.clientX - left, y: event.clientY - top };
      place();
    },
    { signal: done.signal },
  );
  for (const end of ['pointerup', 'pointercancel']) handle.addEventListener(end, () => done.abort(), { signal: done.signal });
}
