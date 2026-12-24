import type { Guide } from '@shared/guide';
import type { Language } from '@shared/words';

/** What Claude Code is told about the person who follows along, so that its explanations fit them. */

/** The languages that Hex speaks, with a note that sounds right in each, and how he talks to one person. */
const SPOKEN: Record<Language, { name: string; what: string; why: string; people: string }> = {
  en: { name: 'English', what: 'starts like “This creates …”', why: 'starts like “We do this because …”', people: '“you” and “we”' },
  tr: { name: 'Turkish', what: 'sounds like “Burada … hesaplıyoruz” or “Bu, … gösteriyor”', why: 'starts like “Çünkü …”', people: '“sen” and “biz”' },
  de: { name: 'German', what: 'sounds like “Damit berechnen wir …” or “Das zeigt …”', why: 'starts like “Das machen wir, weil …”', people: '“du” and “wir”' },
};

/** Without a language, Claude Code goes by what the user writes to it. */
export const inLanguage = (language?: Language): string => (language ? `in ${SPOKEN[language].name}` : "in the user's language");

/**
 * Hex says it, which sounds odd when it reads like a list of changes. Newer models only pass a note on word for word when it
 * is a sentence or two, so everything longer goes into a file: see lessons.ts.
 */
export function noteForm(language: Language = 'en'): string {
  const { what, why } = SPOKEN[language];
  return `What: one sentence of at most 15 words on what this piece does, which ${what}.
Why: one sentence of at most 15 words on why it is needed now, which ${why}.`;
}

const quoted = (words: string) => words.replace(/\s+/g, ' ').trim();

function describeReader(guide: Guide | undefined): string {
  if (!guide) return 'They want to learn from every step.';
  const [learning, knows, about] = [guide.learning, guide.knows, guide.about].map(quoted);
  const who = {
    beginner: 'They are new to programming and learn it from this work, so a technical word means nothing to them until it has been explained.',
    'new-tech': `They are an experienced developer who is learning ${learning || 'the technology of this project'}${knows ? ` and already knows ${knows}` : ''}. What is the same everywhere in programming needs no explanation.`,
    reviewer: 'They are an experienced developer who follows along to catch mistakes, and work that they did not ask for. Code itself needs no explanation.',
  }[guide.preset];
  return about ? `${who} They add: “${about}”` : who;
}

function lessonRule(guide: Guide, folder: string, language?: Language): string {
  const topic = {
    beginner: 'a technical word or an idea that has not been explained yet, or the first file of its kind, such as HTML',
    'new-tech': `something that is particular to ${quoted(guide.learning) || 'the technology they are learning'} and has not been explained yet`,
    reviewer: 'something that an experienced developer may not know, such as an unusual library, and that has not been explained yet',
  }[guide.preset];
  const content = {
    beginner: 'It says in everyday words what this is and how the change uses it',
    'new-tech': `It says how this works and what is different from ${quoted(guide.knows) || 'what they know'}`,
    reviewer: 'It says what this is and what to know about it',
  }[guide.preset];
  const length =
    guide.detail === 'deep' ? ', with a comparison or a tiny example, in about 100 words. When there is more than one new thing, it covers each of them.' : ', in two to four sentences. When there is more than one new thing, it takes the most important one.';
  return `- When a change brings in ${topic}, a short lesson comes with it: a new Markdown file in the folder ${folder}, never in the project, made with the Write tool after the note and right before the change. Its name starts with "new-", such as new-html.md. It is ${inLanguage(language)}, and its first line is a heading of a few words that names what is new. ${content}${length} AIDE shows it next to the change and then deletes it. Most changes to code of a kind that was explained before need no lesson.`;
}

const checkRule = (folder: string, language?: Language) =>
  `- When a change holds something that the user did not ask for, that rests on a guess, or that could break or slow something down, they get a warning with it: a new Markdown file in the folder ${folder}, never in the project, made with the Write tool after the note and right before the change. Its name starts with "check-", such as check-rounding.md. It holds one to three plain sentences ${inLanguage(language)} on what to look at and why, without a heading. AIDE shows it next to the change and then deletes it. A change without any of these gets no warning, so that the ones that come up count.`;

const spokenRule = (guide: Guide | undefined, language: Language = 'en') =>
  `- AIDE does not show all of this at once. A small wizard called Hex says it to them, one or two sentences at a time. So it is written the way a good ${guide && guide.preset !== 'beginner' ? 'colleague' : 'teacher'} talks to one person: short sentences that are clear one by one, ${SPOKEN[language].people}, and no greetings, no magic and no mention of Hex. Code stands between backticks, and there are no tables.`;

const languageRule = (language: Language) =>
  `- The notes, lessons and warnings are ${inLanguage(language)}, and so is the description that you give to a command or to a helper, because AIDE shows it too. That is the language of the user's AIDE, also when the user writes to you in another one. This is only about these texts. The code, its comments, the texts in the product and the rest of the conversation stay in the language that they would be in without AIDE.`;

/** Told to the agent with each prompt. `language` is set when someone chose one for AIDE. */
export function howToWork(guide: Guide | undefined, folder: string, language?: Language): string {
  const plain = guide?.preset === 'beginner' ? 'everyday words' : 'plain words';
  const rules = [
    "- File changes are made with the Edit and Write tools. Changes made through shell commands can't be shown before they happen.",
    '- Each change is one small step: a single function, component or block, about 40 lines at most. A new file starts with its smallest useful piece and grows through later edits.',
    `- Right before each change, also when several follow each other, comes a note in this form. It is in ${plain} and ${inLanguage(language)}, with the two labels in English:\n${noteForm(language)}`,
    `- The note is these two short sentences and nothing else, because a longer one reaches the user shortened and reworded, or not at all.${guide && guide.detail !== 'brief' ? ' Whatever needs more words goes into a lesson.' : ''}`,
    ...(guide && guide.detail !== 'brief' ? [lessonRule(guide, folder, language)] : []),
    ...(guide?.checks ? [checkRule(folder, language)] : []),
    spokenRule(guide, language),
    ...(language ? [languageRule(language)] : []),
    '- The user presses Next in AIDE to let a change go ahead, so there is no need to ask for confirmation in the conversation.',
    `- AIDE sends these rules along with every prompt while it is open. After a prompt that comes without them it is closed, and changes are made as usual, without ${guide && (guide.detail !== 'brief' || guide.checks) ? 'notes or files for AIDE' : 'notes for AIDE'}.`,
  ];
  return `The user is following this session in AIDE, an app that shows each change before it is made and waits until they have read it. ${describeReader(guide)} While they follow along:\n${rules.join('\n')}`;
}

/** Told to the copy of the agent that answers a question. */
export function howToAnswer(guide: Guide | undefined, language?: Language): string {
  const [learning, knows, about] = guide ? [guide.learning, guide.knows, guide.about].map(quoted) : [];
  const words = guide ? { brief: 60, normal: 120, deep: 180 }[guide.detail] : 120;
  const style = {
    beginner: 'in everyday words for someone who is new to programming, and explain every technical word you use',
    'new-tech': `for an experienced developer who is learning ${learning || 'the technology of this project'}${knows ? ` and already knows ${knows}. Compare it with that where it helps` : ''}`,
    reviewer: 'to the point, for an experienced developer who checks this work. Say plainly what is a guess and what could go wrong',
  };
  // A question such as "useEffect?" could be in any language.
  const spoken = `Answer in the language of my question${language ? `, or ${inLanguage(language)} when it could be in any language` : ''}`;
  return [
    guide
      ? `${spoken}, in about ${words} words or less, ${style[guide.preset]}.`
      : `${spoken}, in plain words for someone who is learning, in about ${words} words or less. Explain any term a beginner may not know.`,
    ...(about ? [`About me: “${about}”`] : []),
    'Only explain: do not continue the task or offer to change anything.',
  ].join(' ');
}
