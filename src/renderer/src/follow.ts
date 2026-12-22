import type { Answer, FollowState, Step } from '@shared/follow';
import { revealInTree } from './actions';
import { calm } from './motion';
import { useStore } from './store';

/** Follows the agent: shows each step as it arrives, and lets it go ahead. */

const { aide } = window;
const get = useStore.getState;
const set = useStore.setState;

export const allSteps = (follow: FollowState): Step[] => follow.turns.flatMap((turn) => turn.steps);
export const waitingStep = (follow: FollowState) => allSteps(follow).find((step) => step.status === 'waiting');

/** The last step that was opened without anyone asking, so a step doesn't return after someone has moved on. */
let brought: string | undefined;
/** That step's text is still on its way here. */
let coming = false;
/** Steps that were typed out once. They show up whole from then on. */
const typed = new Set<string>();
/** A moment to look at a change before the next one starts, when nothing pauses in between. */
const REST_MS = 900;
let rest: ReturnType<typeof setTimeout> | undefined;
/** Next does nothing until a change has been on screen for a moment, so nobody lets one go by accident. */
const SETTLE_MS = 350;
let shownAt = Infinity;

export async function loadFollow(): Promise<void> {
  const [follow, connected] = await Promise.all([aide.followState(), aide.isConnected()]);
  set({ connected });
  receiveFollow(follow);
}

export function receiveFollow(follow: FollowState): void {
  if (!get().project) return;
  set({ follow });
  bringNext();
}

/** Puts the step on screen that the agent is at. */
function bringNext(): void {
  const { follow, step } = get();
  let next = follow.pausing ? waitingStep(follow) : undefined;
  if (!follow.pausing) {
    // The agent can be faster than the typing. Someone who watches sees every change in turn, and someone who doesn't gets the newest.
    const watching = step?.id === brought && !calm();
    if (coming || (watching && (step?.typing || rest))) return;
    const edits = editsOf(follow);
    const at = watching ? edits.findIndex((one) => one.id === brought) : -1;
    next = at === -1 ? edits.at(-1) : edits[at + 1];
  }
  if (!next || next.id === brought) return;
  brought = next.id;
  if (next.status === 'waiting') set({ stepsOpen: true });
  void showStep(next.id, true);
}

const editsOf = (follow: FollowState) => allSteps(follow).filter((step) => step.kind === 'edit');

/** How many changes the agent made since the one that is being typed. */
export function backlog(): number {
  const { follow, step } = get();
  if (follow.pausing || step?.id !== brought) return 0;
  const edits = editsOf(follow);
  return edits.length - 1 - edits.findIndex((one) => one.id === brought);
}

let latest = 0;

/** Shows a step. One that comes up by itself, or that waits, is typed out the first time. */
export async function showStep(id: string, bySelf = false): Promise<void> {
  if (!bySelf) lookAway();
  const ticket = ++latest;
  coming = bySelf;
  const text = await aide.stepText(id);
  if (ticket !== latest) return;
  coming = false;
  const step = allSteps(get().follow).find((one) => one.id === id);
  const typing = !!text && !typed.has(id) && !calm() && (bySelf || step?.status === 'waiting');
  // Code takes a moment to get on screen.
  shownAt = text ? Infinity : performance.now();
  set({ step: { id, text, typing }, selected: null, target: null });
  if (step?.path && !(step.created && step.status === 'waiting')) void revealInTree(step.path);
  // More may have happened in the meantime.
  if (bySelf) bringNext();
}

/** The step's code is on screen. */
export function codeShown(): void {
  shownAt = performance.now();
}

/** The change doesn't have to be typed anymore, because it is or because someone didn't want to wait. */
export function finishTyping(): void {
  const { step } = get();
  if (!step?.typing) return;
  typed.add(step.id);
  if (shownAt !== Infinity) codeShown();
  set({ step: { ...step, typing: false } });
  clearTimeout(rest);
  rest = setTimeout(() => {
    rest = undefined;
    bringNext();
  }, REST_MS);
}

export function typeAgain(): void {
  const { step } = get();
  if (step?.text) set({ step: { ...step, typing: true } });
}

export function leaveStep(): void {
  latest++;
  lookAway();
  set({ step: null, selected: null });
}

/** Someone picked something else to look at. Changes the agent made before that don't come up by themselves anymore. */
function lookAway(): void {
  coming = false;
  clearTimeout(rest);
  rest = undefined;
  const { follow } = get();
  if (!follow.pausing) brought = editsOf(follow).at(-1)?.id;
}

/** Another project has other steps. */
export function forgetSteps(): void {
  leaveStep();
  brought = undefined;
  typed.clear();
}

/** Lets the waiting step go ahead, but only once all of it is on screen. */
export function goOn(): void {
  const { follow, step } = get();
  const waiting = waitingStep(follow);
  if (!waiting) return;
  if (step?.id !== waiting.id) return void showStep(waiting.id);
  if (step.typing) return finishTyping();
  if (performance.now() - shownAt > SETTLE_MS) aide.nextStep(waiting.id);
}

export async function setConnected(on: boolean): Promise<void> {
  const connectError = await aide.setConnected(on);
  set({ connectError, connected: await aide.isConnected() });
}

let lastQuestion = 0;

export function ask(text: string): void {
  const { step, selected, asked } = get();
  if (!step || !text.trim()) return;
  const question = { id: ++lastQuestion, stepId: step.id, text: text.trim(), ...(selected ? { lines: selected } : {}) };
  // Only one question runs at a time. A new one takes the place of one that is still being answered.
  set({ asked: [...asked.filter((one) => one.done), { ...question, answer: '', done: false }] });
  aide.ask(question);
}

export function cancelQuestion(id: number): void {
  aide.cancelQuestion(id);
  set({ asked: get().asked.filter((one) => one.id !== id) });
}

export function receiveAnswer({ id, text, done, error }: Answer): void {
  set({ asked: get().asked.map((one) => (one.id === id ? { ...one, answer: text, done, ...(error ? { error } : {}) } : one)) });
}
