/** Ranks file paths against what someone types in "Go to file". */

export interface FileHit {
  path: string;
  /** Character positions in `path` that matched. */
  marks: number[];
}

const isBoundary = (path: string, index: number) => {
  if (index === 0) return true;
  const before = path.charCodeAt(index - 1);
  // / . - _ space
  if (before === 47 || before === 46 || before === 45 || before === 95 || before === 32) return true;
  const here = path.charCodeAt(index);
  return here >= 65 && here <= 90 && !(before >= 65 && before <= 90);
};

/** Finds the word's letters in order from `from`, preferring starts of words. Returns null when they aren't all there. */
function subsequence(word: string, path: string, lower: string, from: number): number[] | null {
  const marks: number[] = [];
  let at = from;
  for (let i = 0; i < word.length; i++) {
    const letter = word[i]!;
    let next = lower.indexOf(letter, at);
    if (next === -1) return null;
    if (next !== at || i === 0) {
      // Look a little further for the same letter at the start of a word, if the rest still fits.
      for (let seek = next; seek !== -1; seek = lower.indexOf(letter, seek + 1)) {
        if (isBoundary(path, seek)) {
          if (hasRest(word, i + 1, lower, seek + 1)) next = seek;
          break;
        }
      }
    }
    marks.push(next);
    at = next + 1;
  }
  return marks;
}

function hasRest(word: string, index: number, lower: string, from: number): boolean {
  let at = from;
  for (let i = index; i < word.length; i++) {
    at = lower.indexOf(word[i]!, at) + 1;
    if (at === 0) return false;
  }
  return true;
}

/** Higher is better. Zero means no match. */
export function scoreWord(word: string, path: string, lower: string): { score: number; marks: number[] } | null {
  const nameStart = lower.lastIndexOf('/') + 1;
  const name = lower.length - nameStart;

  const inName = lower.indexOf(word, nameStart);
  if (inName !== -1) {
    const whole = inName === nameStart && (word.length === name || lower[nameStart + word.length] === '.');
    const score = 1000 + (whole ? 500 : 0) + (isBoundary(path, inName) ? 200 : 0) + (inName === nameStart ? 100 : 0) - name;
    return { score, marks: Array.from(word, (_, i) => inName + i) };
  }
  const inPath = lower.indexOf(word);
  if (inPath !== -1) {
    return { score: 600 + (isBoundary(path, inPath) ? 100 : 0) - name * 0.1, marks: Array.from(word, (_, i) => inPath + i) };
  }
  const nameMarks = subsequence(word, path, lower, nameStart);
  const marks = nameMarks ?? subsequence(word, path, lower, 0);
  if (!marks) return null;
  let score = nameMarks ? 300 : 0;
  marks.forEach((mark, i) => {
    if (i > 0 && marks[i - 1] === mark - 1) score += 12;
    else if (isBoundary(path, mark)) score += 16;
  });
  const spread = marks.at(-1)! - marks[0]! - word.length;
  return { score: Math.max(1, score - spread * 1.5 - name * 0.1), marks };
}

export function rankFiles(query: string, paths: string[], lowers: string[], limit: number): FileHit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const best: (FileHit & { score: number })[] = [];
  for (let i = 0; i < paths.length; i++) {
    const path = paths[i]!;
    const lower = lowers[i]!;
    let score = 0;
    let marks: number[] = [];
    let matched = true;
    for (const word of words) {
      const hit = scoreWord(word, path, lower);
      if (!hit) {
        matched = false;
        break;
      }
      score += hit.score;
      marks = marks.length ? marks.concat(hit.marks) : hit.marks;
    }
    if (!matched) continue;
    score -= path.length * 0.2;
    const worst = best.at(-1);
    if (best.length === limit && worst && score <= worst.score) continue;
    let low = 0;
    let high = best.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (best[middle]!.score >= score) low = middle + 1;
      else high = middle;
    }
    best.splice(low, 0, { path, marks, score });
    if (best.length > limit) best.pop();
  }
  // When something matches well, leave out files where the letters are only scattered around.
  const bar = (best[0]?.score ?? 0) * 0.25;
  return best.filter((hit) => hit.score >= bar).map(({ path, marks }) => ({ path, marks }));
}
