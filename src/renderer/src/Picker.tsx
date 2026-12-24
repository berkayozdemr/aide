import { useEffect, useRef, useState, type ReactNode } from 'react';
import { words } from '@shared/words';
import { openFile, openFolder, pickFolder } from './actions';
import { focusEditor } from './documents';
import { findFiles, refreshIndex } from './fileIndex';
import type { FileHit } from './fuzzy';
import { keys } from './keys';
import { Marked, toRanges } from './Marked';
import { useStore } from './store';
import { nameOf } from './text';

const close = () => useStore.setState({ picker: null });

interface Item {
  key: string;
  label: ReactNode;
  detail?: ReactNode;
  choose: () => void;
}

/** A search box over a short list. Arrow keys move, Enter chooses, Escape closes. */
function Picker(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  items: Item[];
  /** False while `items` still answers an older query. */
  settled: boolean;
  empty: string;
}) {
  const { label, value, onChange, items, settled, empty } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);
  const selected = Math.min(index, items.length - 1);

  useEffect(() => {
    dialog.current?.showModal();
    // Start typing after any text that is already there.
    const input = dialog.current?.querySelector('input');
    input?.setSelectionRange(input.value.length, input.value.length);
  }, []);
  useEffect(() => {
    dialog.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  // Enter pressed before the answer is in: open the best match once it arrives, not a leftover one.
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    if (!entered || !settled) return;
    setEntered(false);
    choose(items[0]);
  });

  const choose = (item: Item | undefined) => {
    if (!item) return;
    close();
    item.choose();
  };

  return (
    <dialog
      ref={dialog}
      className="picker"
      aria-label={label}
      onClose={close}
      onClick={(event) => event.target === dialog.current && close()}
    >
      <input
        type="text"
        role="combobox"
        aria-expanded="true"
        aria-controls="picker-list"
        aria-activedescendant={items.length ? `pick-${selected}` : undefined}
        aria-label={label}
        placeholder={label}
        spellCheck={false}
        autoFocus
        value={value}
        onChange={(event) => {
          setIndex(0);
          setEntered(false);
          onChange(event.target.value);
        }}
        onKeyDown={(event) => {
          const { key } = event;
          if (key === 'ArrowDown' || key === 'ArrowUp') {
            event.preventDefault();
            const by = key === 'ArrowDown' ? 1 : -1;
            if (items.length) setIndex((selected + by + items.length) % items.length);
          } else if (key === 'Enter') {
            event.preventDefault();
            if (settled) choose(items[selected]);
            else setEntered(true);
          }
        }}
      />
      {items.length > 0 ? (
        <ul id="picker-list" role="listbox" aria-label={label}>
          {items.map((item, i) => (
            <li
              key={item.key}
              id={`pick-${i}`}
              role="option"
              aria-selected={i === selected}
              onPointerMove={() => i !== selected && setIndex(i)}
              onClick={() => choose(item)}
            >
              <span className="pick-label">{item.label}</span>
              {item.detail && <span className="pick-detail">{item.detail}</span>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="picker-empty">{empty}</p>
      )}
    </dialog>
  );
}

/** Windows writes a path with "\\". Both ways find the same. */
const slashes = (path: string) => path.replaceAll('\\', '/');

/** Finds files by name. "store.ts:42" goes to a line in that file, and ":42" to a line in the open one. */
export function FilePicker({ start }: { start: string }) {
  const tabs = useStore((state) => state.tabs);
  const active = useStore((state) => state.active);
  const files = useStore((state) => state.files);
  const [value, setValue] = useState(start);
  const [result, setResult] = useState<{ query: string; hits: FileHit[]; total: number }>({ query: '', hits: [], total: 0 });
  const [ready, setReady] = useState(false);

  useEffect(() => void refreshIndex().then(() => setReady(true)), []);

  const says = words().picker;
  const [, name = '', line] = /^(?:\.\/)?(.*?)(?::(\d*))?$/.exec(slashes(value.trim())) ?? [];
  useEffect(() => {
    let current = true;
    void findFiles(name).then(({ hits, total }) => {
      if (current) setResult({ query: name, hits, total });
    });
    return () => {
      current = false;
    };
  }, [name, ready]);

  const target = line ? { line: Number(line) } : undefined;
  const item = (path: string, marks: number[]): Item => {
    const split = path.length - nameOf(path).length;
    const ranges = (from: number, to: number) => toRanges(marks.filter((mark) => mark >= from && mark < to).map((mark) => mark - from));
    return {
      key: path,
      label: <Marked text={path.slice(split)} ranges={ranges(split, path.length)} />,
      detail: split > 0 && <Marked text={path.slice(0, split - 1)} ranges={ranges(0, split - 1)} />,
      choose: () => void openFile(path, { ...(target ? { target } : {}) }).then(focusEditor),
    };
  };
  if (!name && value.trim().startsWith(':')) {
    const info = active ? files.get(active) : undefined;
    const lines = info?.kind === 'text' ? info.lines : 0;
    const wanted = Math.min(Number(line), lines);
    const jump: Item[] =
      active && wanted > 0
        ? [{ key: 'line', label: words().search.line(wanted), detail: nameOf(active), choose: () => void openFile(active, { target: { line: wanted } }).then(focusEditor) }]
        : [];
    const empty = lines ? says.typeLine(lines) : says.noneOpen;
    return <Picker label={says.toLine} value={value} onChange={setValue} items={jump} settled empty={empty} />;
  }

  // Before anything is typed, offer the other open files.
  const items = name
    ? result.hits.map((hit) => item(hit.path, hit.marks))
    : tabs.filter((tab) => tab.path !== active).map((tab) => item(tab.path, []));

  const settled = !name || (ready && result.query === name);
  let empty = says.typeName;
  if (name) empty = settled ? says.noFile : says.reading;
  return <Picker label={says.toFile} value={value} onChange={setValue} items={items} settled={settled} empty={empty} />;
}

export function ProjectPicker() {
  const recents = useStore((state) => state.recents);
  const project = useStore((state) => state.project);
  const [value, setValue] = useState('');
  const wanted = slashes(value.trim().toLowerCase());
  const items: Item[] = recents
    .filter((recent) => recent.root !== project?.root && slashes(recent.root.toLowerCase()).includes(wanted))
    .map((recent) => ({
      key: recent.root,
      label: recent.name,
      detail: recent.location,
      choose: () => void openFolder(recent.root),
    }));
  items.push({ key: 'open', label: words().picker.otherFolder, detail: keys('O'), choose: () => void pickFolder() });
  return <Picker label={words().window.switchProject} value={value} onChange={setValue} items={items} settled empty="" />;
}
