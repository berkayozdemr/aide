/** The small part of Markdown that agents use in short notes, as blocks. Everything else stays as plain text. */

export type Block = [kind: 'text' | 'heading' | 'list' | 'table' | 'code', lines: string[]];

export const BULLET = /^\s*(?:[-*•]|\d+[.)])\s+/;
const isNumbered = (line: string) => /^\s*\d/.test(line);
/** A line that is longer than this and goes on in the next one was only cut to fit a page. */
const PAGE_LETTERS = 60;

const kindOf = (line: string): Block[0] => (/^\s*#+\s/.test(line) ? 'heading' : BULLET.test(line) ? 'list' : /^\s*\|/.test(line) ? 'table' : 'text');

export function blocksOf(text: string): Block[] {
  // Every second part sits between code fences. An answer that is still coming in may not have closed its last one.
  return text.split(/^[ \t]*```.*$/m).flatMap((part, index): Block[] => (index % 2 === 1 ? [['code', part.replace(/^\r?\n|\r?\n[ \t]*$/g, '').split('\n')]] : wordsIn(part)));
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
