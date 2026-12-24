import type { Turn } from '@shared/follow';
import { words } from '@shared/words';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { closeInTree, collapseTree, openFile, openInTree, toggleInTree } from './actions';
import { focusEditor } from './documents';
import { showComing } from './follow';
import { Icon, KindIcon } from './icons';
import { MOVE_MS } from './motion';
import { useStore } from './store';
import { parentOf } from './text';
import { flattenTree, withComing, type TreeRow } from './tree';
import { useVirtual } from './useVirtual';

const ROW = 26;

export function FileTree() {
  const folders = useStore((state) => state.folders);
  const open = useStore((state) => state.open);
  const cursor = useStore((state) => state.cursor);
  const active = useStore((state) => state.step?.text?.path ?? state.active);
  const coming = useStore((state) => state.coming);
  const rows = useMemo(() => flattenTree(...withComing(folders, open, coming)), [folders, open, coming]);
  const made = useStore((state) => createdIn(state.follow.turns.at(-1)));
  const created = useMemo(() => new Set(made.split('\0')), [made]);
  const at = useMemo(() => rows.findIndex((row) => row.path === cursor), [rows, cursor]);
  const marked = useMemo(() => rows.findIndex((row) => row.path === active), [rows, active]);
  const { ref, onScroll, first, last, height, scrollToRow } = useVirtual(rows.length, ROW);

  // Rows unfold when a folder opens. Rows that come into view by scrolling are just there.
  const [settled, setSettled] = useState(open);
  const unfolding = settled !== open;
  useEffect(() => {
    if (!unfolding) return;
    const timer = setTimeout(() => setSettled(open), MOVE_MS);
    return () => clearTimeout(timer);
  }, [open, unfolding]);

  const visible = at !== -1;
  useEffect(() => {
    if (visible) scrollToRow(at);
    // Only follow the cursor when it moves, not when folders above it open or close.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cursor, visible]);

  const typed = useRef({ text: '', at: 0 });
  const moveTo = (index: number) => {
    const row = rows[Math.min(Math.max(index, 0), rows.length - 1)];
    if (row) useStore.setState({ cursor: row.path });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const row = rows[at];
    const page = Math.max(1, Math.floor((ref.current?.clientHeight ?? 0) / ROW) - 1);
    const handlers: Record<string, () => void> = {
      ArrowDown: () => moveTo(at + 1),
      ArrowUp: () => moveTo(at === -1 ? 0 : at - 1),
      PageDown: () => moveTo(at + page),
      PageUp: () => moveTo(at - page),
      Home: () => moveTo(0),
      End: () => moveTo(rows.length - 1),
      ArrowRight: () => {
        if (row?.dir && !row.open) void openInTree(row.path);
        else if (row?.open) moveTo(at + 1);
      },
      ArrowLeft: () => {
        if (row?.open) closeInTree(row.path);
        else if (row && parentOf(row.path)) useStore.setState({ cursor: parentOf(row.path) });
      },
      ' ': () => row && activate(row, true),
      Enter: () => {
        if (!row) return;
        activate(row, false);
        if (!row.dir) requestAnimationFrame(focusEditor);
      },
    };
    const handler = handlers[event.key];
    if (handler) {
      event.preventDefault();
      handler();
    } else if (event.key.length === 1) {
      // Typing a few letters jumps to the next row that starts with them.
      const now = Date.now();
      const text = (now - typed.current.at < 700 ? typed.current.text : '') + event.key.toLowerCase();
      typed.current = { text, at: now };
      const from = text.length > 1 ? at : at + 1;
      const match = rows.findIndex((_, i) => rows[(from + i) % rows.length]!.name.toLowerCase().startsWith(text));
      if (match !== -1) moveTo((from + match) % rows.length);
    }
  };

  return (
    <div className="tree-area">
      {open.size > 0 && (
        <button className="icon-button collapse" aria-label={words().tree.closeAll} title={words().tree.closeAll} onClick={collapseTree}>
          <Icon name="collapse" />
        </button>
      )}
      <div
        ref={ref}
        className="scroller tree"
        role="tree"
        aria-label={words().window.files}
        tabIndex={0}
        aria-activedescendant={visible ? `row-${at}` : undefined}
        onScroll={onScroll}
        onKeyDown={onKeyDown}
        onContextMenu={(event) => {
          // From the keyboard, it comes to what has the focus and not to a row. No button of the mouse is part of it.
          const row = rows[at];
          if (event.target !== event.currentTarget || event.button !== -1 || !row) return;
          event.preventDefault();
          const place = document.getElementById(`row-${at}`)?.getBoundingClientRect();
          showMenu(row, place && { x: place.left + 40, y: place.bottom });
        }}
      >
        <div className="rows" style={{ height }} data-unfolding={unfolding || undefined}>
          {marked !== -1 && <div className="tree-marker" style={{ top: marked * ROW, height: ROW }} />}
          {rows.slice(first, last).map((row, offset) => (
            <Row
              key={row.path}
              row={row}
              index={first + offset}
              active={row.path === active}
              created={created.has(row.path)}
              cursor={row.path === cursor}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

/** The files that the agent made for the last prompt, or is about to make. One text, so that the tree only draws again when it changes. */
const createdIn = (turn: Turn | undefined): string =>
  (turn?.steps ?? [])
    .filter((step) => step.created && (step.status === 'waiting' || step.status === 'running' || step.status === 'done'))
    .map((step) => step.path)
    .join('\0');

function activate(row: TreeRow, preview: boolean): void {
  useStore.setState({ cursor: row.path });
  if (row.note) return;
  if (row.coming) return row.dir ? undefined : showComing(row.path);
  if (row.dir) toggleInTree(row.path);
  else void openFile(row.path, { preview });
}

/** Without a place, the menu opens at the mouse. */
function showMenu(row: TreeRow, place?: { x: number; y: number }): void {
  if (row.note || row.coming) return;
  useStore.setState({ cursor: row.path });
  window.aide.showMenu(row.path, row.dir, place);
}

function Row({ row, index, active, cursor, created }: { row: TreeRow; index: number; active: boolean; cursor: boolean; created: boolean }) {
  return (
    <div
      id={`row-${index}`}
      role="treeitem"
      aria-level={row.depth + 1}
      aria-selected={active}
      aria-expanded={row.dir ? row.open : undefined}
      className="tree-row"
      data-active={active || undefined}
      data-cursor={cursor || undefined}
      data-ignored={row.ignored || undefined}
      data-note={row.note || undefined}
      data-coming={row.coming || undefined}
      style={{ top: index * ROW, height: ROW, '--depth': row.depth } as CSSProperties}
      title={row.note ? undefined : row.path}
      onClick={() => activate(row, true)}
      onDoubleClick={() => !row.dir && !row.note && !row.coming && void openFile(row.path)}
      onContextMenu={(event) => {
        event.preventDefault();
        showMenu(row);
      }}
    >
      {row.dir && (
        <span className="twist" data-open={row.open || undefined}>
          <Icon name="chevron" />
        </span>
      )}
      {!row.note && <KindIcon path={row.path} folder={row.dir ? (row.open ? 'open' : 'closed') : undefined} />}
      <span className="tree-name">{row.note ? words().tree[row.note] : row.name}</span>
      {created && <span className="new-tag">{words().tree.new}</span>}
    </div>
  );
}
