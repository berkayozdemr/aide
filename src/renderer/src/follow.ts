import type { Answer, FollowState, Step, Turn } from '@shared/follow';
import { openFile, revealInTree } from './actions';
import { calm } from './motion';
import { useStore, type State } from './store';
import { Sight, type Unseen } from './sight';
import { linesOf, needsCode, type Line } from './speech';
import { changedSpan, movedLine } from './text';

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
/** When the step came up, with or without its code. */
let cameAt = Infinity;
/** Until then a press was meant for what was there before, such as the line that Hex just finished. */
let deafUntil = 0;
/** After Hex is done, Next takes the place of his button. Someone can still be pressing that one in a steady rhythm. */
const TAKE_OVER_MS = 1000;

/** What a warning keeps free to the edge of the cloud. Less than this doesn't hide any of its words. */
const WARNING_EDGE = 8;

/** Next starts to work after a moment without a press, and is pale until then. */
function holdNext(): void {
  deafUntil = performance.now() + TAKE_OVER_MS;
  requestAnimationFrame(() => document.querySelector('.cloud .next')?.animate({ opacity: [0.45, 0.45, 1] }, TAKE_OVER_MS));
}

export async function loadFollow(): Promise<void> {
  const [follow, connected] = await Promise.all([aide.followState(), aide.isConnected()]);
  // What ended before is old news.
  set({ connected, follow });
  receiveFollow(follow);
}

export function receiveFollow(follow: FollowState): void {
  if (!get().project) return;
  const { follow: before, ended } = get();
  const isNew = ({ id, state, closing }: Turn) => {
    const old = before.turns.find((one) => one.id === id);
    return state !== old?.state || closing !== old.closing;
  };
  const ending = follow.turns.findLast((turn) => turn.state !== 'working' && isNew(turn));
  const starts = follow.turns.some((turn) => turn.state === 'working' && isNew(turn));
  set({ follow, ended: ending ? { turn: ending.id, seen: false } : starts ? null : ended });
  void settleNewFile();
  bringNext();
}

/** Shows a new file in the tree before it exists. Once it is written it has a row like any other, and if it never is, the row goes away. */
async function settleNewFile(): Promise<void> {
  const { follow, step, coming } = get();
  const next = comingIn(follow, step?.id);
  if (coming === next) return;
  const shown = allSteps(follow).find((one) => one.id === step?.id);
  // Reads the folder first, so the row doesn't blink.
  if (coming && shown?.path === coming && shown.status === 'done') await revealInTree(coming, true);
  if (get().coming === coming) set({ coming: comingIn(get().follow, get().step?.id) });
}

const makes = (step: Step) => !!step.created && (step.status === 'waiting' || step.status === 'running');

/** Helpers can each be making one. Then the one on screen counts. */
function comingIn(follow: FollowState, shown?: string): string | null {
  const made = allSteps(follow).filter(makes);
  return (made.find((step) => step.id === shown) ?? made.find((step) => step.status === 'waiting') ?? made.at(-1))?.path ?? null;
}

/** There is no file to open yet, but there is the step that makes it. */
export function showComing(path: string): void {
  const step = allSteps(get().follow).find((one) => makes(one) && one.path === path);
  if (step && step.id !== get().step?.id) void showStep(step.id);
}

/** Puts the step on screen that the agent is at. */
function bringNext(): void {
  const { follow, step } = get();
  let next = waitingStep(follow);
  if (!next) {
    // The agent can be faster than the typing. Someone who watches sees every change in turn, and someone who doesn't gets the newest.
    const watching = step?.id === brought && !calm();
    if (coming || (watching && (step?.typing || rest))) return;
    next = forwarded(follow).at(watching ? 0 : -1);
  }
  if (!next || next.id === brought) return;
  brought = next.id;
  // Nobody can read it now, so the countdown doesn't run. For a warning the main process calls.
  if (next.status === 'waiting' && !next.check && get().projectSettings.countdown && document.hidden) aide.callBack();
  void showStep(next.id, true);
}

/** The changes that were made without waiting, after the step that came up last. */
function forwarded(follow: FollowState): Step[] {
  const steps = follow.turns.flatMap((turn) => turn.steps.map((step) => ({ step, forward: turn.forward }))).sort((a, b) => a.step.at! - b.step.at!);
  const at = steps.findIndex(({ step }) => step.id === brought);
  return steps.slice(at + 1).flatMap(({ step, forward }) => (forward && step.kind === 'edit' ? [step] : []));
}

export const turnOf = (follow: FollowState, id: string | undefined) => follow.turns.find((turn) => turn.steps.some((step) => step.id === id));

/** How fast to type. Fast-forward goes five times as fast, and faster still when the agent gets ahead. */
export function pace(): number {
  const { follow, step } = get();
  if (!step || step.id !== brought || typed.has(step.id) || !turnOf(follow, step.id)?.forward) return 1;
  return 5 + forwarded(follow).length;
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
  const before = get().step?.text?.path ?? get().active;
  // The name of the next file is only worth a stop while someone can keep up with the agent.
  const arrives = typing && bySelf && text.path !== before && forwarded(get().follow).length < 2;
  // Code takes a moment to get on screen.
  cameAt = performance.now();
  shownAt = text ? Infinity : cameAt;
  set({ step: { id, text, typing, arrives, unseen: null, looks: 0 }, selected: null, target: null });
  if (lineNow(get())) deafUntil = cameAt + SETTLE_MS;
  // Someone who looks back wants to read it.
  else if (!bySelf && step?.status !== 'waiting') openCloud();
  const never = step?.created && (step.status === 'sent-back' || step.status === 'stopped' || step.status === 'failed');
  if (step?.path && !never) void revealInTree(step.path);
  void settleNewFile();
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
  if (step?.text) set({ step: { ...step, typing: true, arrives: false } });
}

export function leaveStep(): void {
  latest++;
  lookAway();
  set({ step: null, selected: null });
}

/** Puts a step away. What it wrote stays on screen, in the file itself. */
export async function closeStep(): Promise<void> {
  const { follow, step } = get();
  const text = step?.text;
  const written = allSteps(follow).filter((one) => one.path === text?.path && one.status === 'done').sort((a, b) => a.at! - b.at!);
  const at = written.findIndex((one) => one.id === step?.id);
  if (!text || at === -1) return leaveStep();
  // With only the changed part at hand, there is no telling where in the file it is.
  if (text.partial) return openFile(text.path, { preview: true });
  const ticket = latest;
  const later = await Promise.all(written.slice(at + 1).map((one) => aide.stepText(one.id)));
  if (ticket !== latest) return;
  const start = changedSpan(text.before, text.after)?.start ?? 0;
  let line = text.after.slice(0, start).split('\n').length;
  for (const one of later) if (one && !one.partial) line = movedLine(line, one.before, one.after);
  return openFile(text.path, { preview: true, target: { line } });
}

/** What the agent said at the end was on screen, or someone put it away. */
export function endingSeen(turn: string): void {
  const { ended } = get();
  if (ended?.turn === turn && !ended.seen) set({ ended: { ...ended, seen: true } });
}

/** Someone picked something else to look at. Changes the agent made before that don't come up by themselves anymore. */
function lookAway(): void {
  coming = false;
  clearTimeout(rest);
  rest = undefined;
  const { follow } = get();
  if (!waitingStep(follow)) brought = forwarded(follow).at(-1)?.id ?? brought;
}

/** Another project has other steps. */
export function forgetSteps(): void {
  leaveStep();
  brought = undefined;
  typed.clear();
  sights.clear();
}

/** What was on screen of each step. */
const sights = new Map<string, Sight>();
export function sightOf(id: string): Sight {
  if (!sights.has(id)) sights.set(id, new Sight());
  return sights.get(id)!;
}

export function setUnseen(id: string, unseen: Unseen): void {
  const { step } = get();
  if (step?.id === id && step.unseen !== unseen) set({ step: { ...step, unseen } });
}

/** Scrolls to a part of the step that wasn't on screen yet. Whatever shows the step knows how. */
let showMore: (() => void) | undefined;
export function watch(show: () => void): () => void {
  showMore = show;
  return () => {
    if (showMore === show) showMore = undefined;
  };
}

/** Takes the reader on to what they haven't seen. That approves nothing, so it never has to wait, but Next then does. */
function lookOn(): void {
  if (showMore) showMore();
  // The cloud has all of a command, also when Hex is at another line.
  else openCloud();
  holdNext();
}

/** Scrolls to the warning, or to the rest of it, when it is further down in the cloud. Returns whether it was. */
function bringWarning(): boolean {
  const warning = document.querySelector('.cloud-body > .check');
  const body = warning?.parentElement;
  if (!warning || !body) return false;
  const [text, room] = [warning.getBoundingClientRect(), body.getBoundingClientRect()];
  const hidden = Math.min(text.bottom - room.bottom, body.scrollHeight - body.clientHeight - body.scrollTop);
  if (hidden < WARNING_EDGE) return false;
  // A long one comes in pieces, from its start.
  const top = Math.min(hidden + WARNING_EDGE, Math.max(text.top - WARNING_EDGE - room.top, room.height * 0.8));
  body.scrollBy({ top, behavior: calm() ? 'auto' : 'smooth' });
  holdNext();
  return true;
}

/** Lets the waiting step go ahead, but only once all of it was on screen. */
export function goOn(): void {
  const { follow, step } = get();
  const waiting = waitingStep(follow);
  if (!waiting) return;
  if (step?.id !== waiting.id) return void showStep(waiting.id);
  const early = performance.now() < deafUntil;
  if (lineNow(get())) return early ? undefined : sayNext();
  // To see all of it approves nothing, so that never has to wait.
  if (step.typing) finishTyping();
  else if (step.unseen) return lookOn();
  else if (!early && performance.now() - shownAt > SETTLE_MS) return bringWarning() ? undefined : aide.nextStep(waiting.id, true);
  if (early && get().talks[waiting.id]?.over === 'told') holdNext();
}

/** The step that he is explaining: the one that waits. */
function toldStep(state: State): Step | undefined {
  const waiting = waitingStep(state.follow);
  // Without him there is only the cloud.
  return state.hex && waiting && waiting.id === state.step?.id && !state.talks[waiting.id]?.over ? waiting : undefined;
}

/** Hex's bubble also stays when he is done, until someone wants to read all of it in the cloud. */
export function hasBubble(state: State): boolean {
  if (lineNow(state)) return true;
  const { follow, step, hex, talks } = state;
  if (!step || !hex || talks[step.id]?.over !== 'told') return false;
  const status = allSteps(follow).find((one) => one.id === step.id)?.status;
  return status === 'waiting' || status === 'running' || status === 'done';
}

/** What Hex says now, or nothing when the cloud has all of it. */
export function lineNow(state: State): (Line & { at: number }) | undefined {
  const step = toldStep(state);
  if (!step) return undefined;
  const lines = linesOf(step);
  const at = Math.min(state.talks[step.id]?.at ?? 0, lines.length - 1);
  return lines[at] && { ...lines[at], at };
}

function setTalk(id: string, talk: State['talks'][string]): void {
  const { talks } = get();
  // The button that someone was at can be gone now. After a click it stays that way, or the space bar would press Next.
  const byKeyboard = document.activeElement?.matches('.cloud :focus-visible');
  set({ talks: { ...talks, [id]: talk } });
  if (talk.over === 'told') holdNext();
  // In the cloud, Next isn't where his button was, so a moment is enough.
  else if (talk.over) deafUntil = performance.now() + SETTLE_MS;
  if (byKeyboard && (talk.over || talk.at === 0)) focusOn(talk.over === 'open' ? '.cloud-body' : '.cloud .next');
}

/** Once it is on screen. */
function focusOn(selector: string): void {
  requestAnimationFrame(() => document.querySelector<HTMLElement>(selector)?.focus());
}

/** Hex goes on. After his last line it is up to the reader. */
export function sayNext(bySelf = false): void {
  const step = toldStep(get());
  if (!step) return;
  const lines = linesOf(step);
  const at = (get().talks[step.id]?.at ?? 0) + 1;
  if (lines[at] && needsCode(lines[at])) finishTyping();
  if (bySelf) deafUntil = performance.now() + SETTLE_MS;
  setTalk(step.id, lines[at] ? { at } : { at: at - 1, over: 'told' });
}

/** Says the line before once more. Someone who wants that sets the pace from then on. */
export function sayAgain(): void {
  const step = toldStep(get());
  const at = get().talks[step?.id ?? '']?.at ?? 0;
  if (!step || at === 0) return;
  stay();
  setTalk(step.id, { at: at - 1 });
}

/** Opens the cloud with all of it, to read or to ask something there. */
export function openCloud(asks = false): void {
  const { step, talks } = get();
  if (!step || !hasBubble(get())) return;
  setTalk(step.id, { at: talks[step.id]?.at ?? 0, over: 'open' });
  if (asks) focusOn('#step-question');
}

/** Where the warning is that he hasn't come to yet, or the next part of a long one. */
function warningAhead(): number | undefined {
  const [step, line] = [toldStep(get()), lineNow(get())];
  const at = step && line ? linesOf(step).findIndex(({ about }, index) => about === 'check' && index > line.at) : -1;
  return at < 0 ? undefined : at;
}

/** Someone doesn't wait for the rest. A warning stays on screen, also when it is late. */
function endTalk(): void {
  const { step } = get();
  const line = lineNow(get());
  if (step && line) setTalk(step.id, { at: warningAhead() ?? line.at, over: 'told' });
}

/** The countdown is over. The step only goes ahead if it is still the one on screen, and otherwise the rest of it gets some time too. */
export function timeIsUp(id: string): void {
  const { follow, step } = get();
  if (waitingStep(follow)?.id !== id || step?.id !== id || step.typing || performance.now() - shownAt <= SETTLE_MS) return;
  if (!step.unseen) return aide.nextStep(id, false);
  set({ step: { ...step, looks: step.looks + 1 } });
  lookOn();
}

/** Someone wants more time for the waiting step. It then waits for Next, and the one after it counts down again. */
export function stay(): void {
  const { follow, step } = get();
  if (step && waitingStep(follow)?.id === step.id) set({ stay: step.id });
}

/** Lets this one step go ahead without reading it. The next one waits again. */
export function forwardStep(): void {
  const waiting = waitingStep(get().follow);
  if (waiting && canPass(waiting)) aide.nextStep(waiting.id, false);
}

/** Whether the step on screen can go ahead unread. If not, this shows what someone has to see first, and the next press does it. */
function canPass(waiting: Step): boolean {
  if (get().step?.id !== waiting.id) {
    void showStep(waiting.id);
    return false;
  }
  // The next step comes up in the same place, and a second press isn't meant for that one.
  if (performance.now() - cameAt < SETTLE_MS) return false;
  finishTyping();
  const at = warningAhead();
  if (at !== undefined) setTalk(waiting.id, { at });
  if (at !== undefined || bringWarning()) {
    cameAt = performance.now();
    return false;
  }
  endTalk();
  return true;
}

/** Lets the agent finish the request without waiting. The next prompt waits at each change again. */
export function forwardRequest(): void {
  const { follow } = get();
  const waiting = waitingStep(follow);
  const turn = turnOf(follow, waiting?.id) ?? follow.turns.findLast((one) => one.state === 'working');
  if (!turn || (waiting && !canPass(waiting))) return;
  aide.fastForward(turn.id, true);
  if (waiting) aide.nextStep(waiting.id, false);
}

export async function setConnected(on: boolean): Promise<void> {
  const connectError = await aide.setConnected(on);
  const connected = await aide.isConnected();
  set({ connectError, connected, justConnected: on && connected });
}

let lastQuestion = 0;

export function ask(text: string): void {
  const { step, selected, asked } = get();
  if (!step || !text.trim()) return;
  stay();
  const question = { id: ++lastQuestion, stepId: step.id, text: text.trim(), ...(selected ? { lines: selected } : {}) };
  // Only one question runs at a time. A new one takes the place of one that is still being answered.
  set({ asked: [...asked.filter((one) => one.done), { ...question, answer: '', done: false }] });
  aide.ask(question);
  // A second press on the same keys isn't meant for the change.
  holdNext();
}

export function cancelQuestion(id: number): void {
  aide.cancelQuestion(id);
  set({ asked: get().asked.filter((one) => one.id !== id) });
}

export function receiveAnswer({ id, text, done, error }: Answer): void {
  set({ asked: get().asked.map((one) => (one.id === id ? { ...one, answer: text, done, ...(error ? { error } : {}) } : one)) });
}
