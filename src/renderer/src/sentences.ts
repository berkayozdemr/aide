/** Where a sentence ends, in the languages that Claude writes its notes in. */

/** Never the last word of a sentence. A single letter is part of one, as in "e.g." and "z. B.". */
const SHORT = /(?:^|[\s(])(?:(?:\p{L}\.)*\p{L}|vs|Mr|Mrs|Ms|Dr|Prof|ca|approx|incl|bzw|sog|[Bb]spw|[Vv]gl|[Ee]vtl|[Gg]gf|[Ii]nkl|[Ee]xkl|[Öö]rn|[Bb]kz)\.\s*$/u;
/** Often the last word. */
const AND_SO_ON = /(?:^|[\s(])(?:etc|usw|vb)\.\s*$/u;
/** Short only in front of a number. */
const COUNTS = /(?:^|[\s(])(?:[Nn]o|[Nn]r|[Ff]ig|[Mm]in|[Mm]ax|[Mm]ind)\.\s*$/u;
/** Turkish and German write "2nd" as "2.". */
const NUMBER = /(?:^|[\s(])\d+\.\s*$/u;
const GERMAN_NUMBER = /(?:^|\s)(?:de[rmns]|die|das|[ai]m|ins|zu[mr]|vom|beim|jede[rmns]?|eine?[rmns]?)\s+\d+\.\s*$/iu;

/** Whether the sentence goes on after the dot at the end of `before`. */
export function goesOn(before: string, after: string): boolean {
  if (SHORT.test(before)) return true;
  if (AND_SO_ON.test(before)) return !/^\P{L}*\p{Lu}/u.test(after);
  if (COUNTS.test(before)) return /^\d/.test(after);
  return NUMBER.test(before) && (/^\p{Ll}/u.test(after) || GERMAN_NUMBER.test(before));
}
