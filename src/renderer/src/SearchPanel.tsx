import { useMemo, useRef, useState } from 'react';
import { openFile, setSearch, toggleSearchFile } from './actions';
import { Icon, KindIcon } from './icons';
import { Marked } from './Marked';
import { useStore, type SearchState } from './store';
import { nameOf, parentOf } from './text';
import { useVirtual } from './useVirtual';

const ROW = 24;

type Row =
  | { kind: 'file'; path: string; count: number; open: boolean }
  | { kind: 'match'; path: string; match: SearchState['files'][number]['matches'][number] };

export function SearchPanel() {
  const search = useStore((state) => state.search);
  const [draft, setDraft] = useState(search.query);
  const [chosen, setChosen] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const rows = useMemo(
    () =>
      search.files.flatMap(({ path, matches }): Row[] => {
        const open = !search.collapsed.has(path);
        const file: Row = { kind: 'file', path, count: matches.length, open };
        return open ? [file, ...matches.map((match): Row => ({ kind: 'match', path, match }))] : [file];
      }),
    [search.files, search.collapsed],
  );
  const { ref, onScroll, first, last, height } = useVirtual(rows.length, ROW);

  const submit = (query: string, wait: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setSearch({ query }), wait);
  };

  return (
    <div className="search">
      <div className="search-box">
        <input
          id="search-query"
          type="text"
          placeholder="Search project"
          aria-label="Search project"
          spellCheck={false}
          autoFocus
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            submit(event.target.value, 180);
          }}
          onKeyDown={(event) => event.key === 'Enter' && submit(draft, 0)}
        />
        <button
          className="toggle"
          aria-pressed={search.matchCase}
          title="Match capital letters"
          aria-label="Match capital letters"
          onClick={() => setSearch({ query: draft, matchCase: !search.matchCase })}
        >
          Aa
        </button>
        <button
          className="toggle"
          aria-pressed={search.regex}
          title="Use a regular expression"
          aria-label="Use a regular expression"
          onClick={() => setSearch({ query: draft, regex: !search.regex })}
        >
          .*
        </button>
      </div>
      <p className="search-status" role="status">
        {describe(search)}
      </p>
      <div ref={ref} className="scroller" onScroll={onScroll}>
        <div className="rows" style={{ height }}>
          {rows.slice(first, last).map((row, offset) => {
            const style = { top: (first + offset) * ROW, height: ROW };
            if (row.kind === 'file') {
              return (
                <button key={row.path} className="result-file" style={style} title={row.path} aria-expanded={row.open} onClick={() => toggleSearchFile(row.path)}>
                  <span className="twist" data-open={row.open || undefined}>
                    <Icon name="chevron" />
                  </span>
                  <KindIcon path={row.path} />
                  <span className="result-name">{nameOf(row.path)}</span>
                  <span className="result-folder">{parentOf(row.path)}</span>
                  <span className="result-count">{row.count}</span>
                </button>
              );
            }
            const { path, match } = row;
            const key = `${path}:${match.line}:${match.column}`;
            const target = { line: match.line, column: match.column, endColumn: match.endColumn };
            return (
              <button
                key={key}
                className="result-match"
                style={style}
                data-active={chosen === key || undefined}
                title={`Line ${match.line}`}
                onClick={() => {
                  setChosen(key);
                  void openFile(path, { preview: true, target });
                }}
                onDoubleClick={() => void openFile(path, { target })}
              >
                <Marked text={match.preview} ranges={match.ranges} />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function describe({ query, status, error, files, limited }: SearchState): string {
  if (!query) return '';
  if (error) return error;
  const count = files.reduce((sum, file) => sum + file.matches.length, 0);
  if (count === 0) return status === 'done' ? 'No matches.' : 'Searching…';
  const total = `${count.toLocaleString('en')} ${count === 1 ? 'line' : 'lines'} in ${files.length.toLocaleString('en')} ${files.length === 1 ? 'file' : 'files'}`;
  return limited ? `First ${total}. Add more letters to narrow it down.` : total;
}
