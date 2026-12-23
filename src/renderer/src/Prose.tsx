import type { ReactNode } from 'react';
import { BULLET, blocksOf } from './markdown';
import { speech, wordsOf } from './speech';

/** Shows what an agent wrote. */
export function Prose({ text, saidFrom }: { text: string; /** Someone says it, so it comes word by word, after this many milliseconds. */ saidFrom?: number }) {
  const say = saidFrom === undefined ? undefined : speech(saidFrom);
  const blocks = blocksOf(text).map(([kind, lines], key) => {
    if (kind === 'code') return <pre key={key} {...word(say, '')}>{lines.join('\n')}</pre>;
    if (kind === 'heading') return <p key={key}><strong>{inline(lines[0]!.replace(/^#+\s+/, ''), say)}</strong></p>;
    if (kind === 'list') {
      const items = lines.map((line, i) => <li key={i} {...word(say, '')}>{inline(line.replace(BULLET, ''), say)}</li>);
      const first = parseInt(lines[0]!);
      return Number.isNaN(first) ? <ul key={key}>{items}</ul> : <ol key={key} start={first}>{items}</ol>;
    }
    return <p key={key}>{lines.flatMap((line, i) => [...(i ? [<br key={`b${i}`} />] : []), <span key={i}>{inline(line, say)}</span>])}</p>;
  });
  return <div className="prose">{blocks}</div>;
}

type Say = ((word: string) => number) | undefined;
const word = (say: Say, text: string) => (say ? { className: 'word', style: { animationDelay: `${say(text)}ms` } } : {});

function inline(text: string, say: Say): ReactNode[] {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/).flatMap((part, index): ReactNode[] => {
    if (part.startsWith('`') && part.length > 2) return [<code key={index} {...word(say, part)}>{part.slice(1, -1)}</code>];
    if (part.startsWith('**') && part.length > 4) return [<strong key={index} {...word(say, part)}>{part.slice(2, -2)}</strong>];
    if (!say) return [part];
    return wordsOf(part).map((one, at) => (one.trim() ? <span key={`${index}.${at}`} {...word(say, one)}>{one}</span> : one));
  });
}
