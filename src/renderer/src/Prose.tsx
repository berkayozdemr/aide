import type { ReactNode } from 'react';

/** Shows the small part of Markdown that agents use in short notes. Everything else stays as plain text. */
export function Prose({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  // Every second part sits between code fences. An answer that is still coming in may not have closed its last one.
  text.split(/^```.*$/m).forEach((part, index) => {
    if (index % 2 === 1) return blocks.push(<pre key={index}>{part.replace(/^\n|\n$/g, '')}</pre>);
    part.split(/\n\s*\n/).forEach((block, at) => {
      if (!block.trim()) return;
      const lines = block.trim().split('\n');
      const key = `${index}.${at}`;
      const bullet = /^\s*(?:[-*•]|\d+[.)])\s+/;
      if (lines.every((line) => bullet.test(line))) {
        const items = lines.map((line, i) => <li key={i}>{inline(line.replace(bullet, ''))}</li>);
        blocks.push(/^\s*\d/.test(lines[0]!) ? <ol key={key}>{items}</ol> : <ul key={key}>{items}</ul>);
      } else {
        blocks.push(<p key={key}>{lines.flatMap((line, i) => [...(i ? [<br key={`b${i}`} />] : []), <span key={i}>{inline(line.replace(/^#+\s+/, ''))}</span>])}</p>);
      }
    });
  });
  return <div className="prose">{blocks}</div>;
}

function inline(text: string): ReactNode[] {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/).map((part, index) => {
    if (part.startsWith('`') && part.length > 2) return <code key={index}>{part.slice(1, -1)}</code>;
    if (part.startsWith('**') && part.length > 4) return <strong key={index}>{part.slice(2, -2)}</strong>;
    return part;
  });
}
