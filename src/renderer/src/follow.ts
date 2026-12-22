import type { Answer, FollowState, Step } from '@shared/follow';
import { revealInTree } from './actions';
import { useStore } from './store';

/** Follows the agent: shows each step as it arrives, and lets it go ahead. */

const { aide } = window;
const get = useStore.getState;
const set = useStore.setState;

export const allSteps = (follow: FollowState): Step[] => follow.turns.flatMap((turn) => turn.steps);
export const waitingStep = (follow: FollowState) => allSteps(follow).find((step) => step.status === 'waiting');

/** The last step that was opened without anyone asking, so a step doesn't return after someone has moved on. */
let brought: string | undefined;
/** Holding the shortcut down must not run through steps nobody has seen. */
const SETTLE_MS = 350;
let shownAt = 0;

export async function loadFollow(): Promise<void> {
  const [follow, connected] = await Promise.all([aide.followState(), aide.isConnected()]);
  set({ connected });
  receiveFollow(follow);
}

export function receiveFollow(follow: FollowState): void {
  if (!get().project) return;
  set({ follow });
  const next = follow.pausing ? waitingStep(follow) : allSteps(follow).findLast((step) => step.kind === 'edit');
  if (!next || next.id === brought) return;
  brought = next.id;
  if (next.status === 'waiting') set({ stepsOpen: true });
  void showStep(next.id);
}

let latest = 0;

export async function showStep(id: string): Promise<void> {
  const ticket = ++latest;
  const text = await aide.stepText(id);
  if (ticket !== latest) return;
  shownAt = performance.now();
  set({ step: { id, text }, selected: null, target: null });
  const step = allSteps(get().follow).find((one) => one.id === id);
  if (step?.path && !(step.created && step.status === 'waiting')) void revealInTree(step.path);
}

export function leaveStep(): void {
  latest++;
  set({ step: null, selected: null });
}

/** Lets the waiting step go ahead, but only once it is on screen. */
export function goOn(): void {
  const { follow, step } = get();
  const waiting = waitingStep(follow);
  if (!waiting) return;
  if (step?.id !== waiting.id) return void showStep(waiting.id);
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
