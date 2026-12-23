/** The small part of Markdown that agents use in short notes, as blocks. Everything else stays as plain text. */

export type Block = [kind: 'text' | 'heading' | 'list' | 'table' | 'code', lines: string[]];

export const BULLET = /^\s*(?:[-*•]|\d+[.)])\s+/;
const isNumbered = (line: string) => /^\s*\d/.test(line);
/** A line that is longer than this and goes on in the next one was only cut to fit a page. */
const PAGE_LETTERS = 60;

const kindOf = (line: string): Block[0] => (/^\s*#+\s/.test(line) ? 'heading' : BULLET.test(line) ? 'list' : /^\s*\|/.test(line) ? 'table' : 'text');

const FENCE = /^[ \t]*(`{3,})/;

export function blocksOf(text: string): Block[] {
  const blocks: Block[] = [];
  let words: string[] = [];
  let code: { fence: string; lines: string[] } | undefined;
  const add = () => {
    if (code) blocks.push(['code', code.lines.length > 0 ? code.lines : ['']]);
    else blocks.push(...wordsIn(words.join('\n')));
    [code, words] = [undefined, []];
  };
  for (const line of text.split('\n')) {
    const fence = FENCE.exec(line)?.[1];
    // Code can have fences of its own, and then the ones around it are longer.
    if (!fence || (code && fence.length < code.fence.length)) (code?.lines ?? words).push(line);
    else if (code) add();
    else {
      add();
      code = { fence, lines: [] };
    }
  }
  // An answer that is still coming in may not have closed its last one.
  add();
  return blocks;
}

/** Puts a text between fences that are longer than any in it. */
export function fenced(text: string): string {
  const fence = '`'.repeat(Math.max(2, ...text.split('\n').map((line) => FENCE.exec(line)?.[1]!.length ?? 0)) + 1);
  return `${fence}\n${text}\n${fence}`;
}

function wordsIn(text: string): Block[] {
  const blocks: Block[] = [];
  let ended = true;
  for (const line of text.split('\n')) {
    const words = line.trim();
    if (!words) {
      ended = true;
      continue;
    }
    const kind = kindOf(line);
    const [before, lines = []] = blocks.at(-1) ?? [];
    const last = lines.at(-1) ?? '';
    // A list may have empty lines between its items.
    const goesOn = kind === before && (!ended || (kind === 'list' && isNumbered(line) === isNumbered(lines[0]!)));
    if (kind === 'text' && !ended && ((before === 'text' && last.length > PAGE_LETTERS) || (before === 'list' && (/^\s/.test(line) || last.length > PAGE_LETTERS)))) lines[lines.length - 1] = `${last} ${words}`;
    else if (goesOn && kind !== 'heading') lines.push(words);
    else blocks.push([kind, [words]]);
    ended = false;
  }
  return blocks;
}
