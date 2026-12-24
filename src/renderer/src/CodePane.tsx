import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { words } from '@shared/words';
import { closeTab, keepTab, runCommand, selectTab } from './actions';
import { attachEditor, showDocument } from './documents';
import { FileTitle } from './FileTitle';
import { Icon } from './icons';
import { keys } from './keys';
import { languageLabel, languageOf } from './languages';
import { StepCloud } from './StepCloud';
import { StepBar, StepView } from './StepView';
import { useStore, type FileInfo } from './store';
import { slideIn, useGlide } from './motion';
import { formatSize, nameOf, tabHints } from './text';

export function CodePane() {
  const active = useStore((state) => state.active);
  const info = useStore((state) => (state.active ? state.files.get(state.active) : undefined));
  // A step's change covers the open file until someone picks a file.
  const step = useStore((state) => state.step?.id);
  const change = useStore((state) => state.step?.text);
  const stage = useRef<HTMLDivElement>(null);
  const covered = !!change;
  const shown = change?.path ?? active;
  const last = useRef(shown);
  useLayoutEffect(() => {
    const before = last.current;
    last.current = shown;
    // A step fades in by itself, on top of what is here.
    if (covered || before === shown) return;
    const places = [before, shown].map((path) => useStore.getState().tabs.findIndex((tab) => tab.path === path));
    slideIn(stage.current!, places.includes(-1) ? 0 : Math.sign(places[1]! - places[0]!));
  }, [shown, covered]);
  return (
    <main className="code-pane">
      <TabStrip />
      {change ? <StepBar change={change} /> : active && info && <PathBar path={active} info={info} />}
      <div className="stage" ref={stage}>
        <Editor visible={info?.kind === 'text'} covered={covered} />
        {!change && !active && <NothingOpen />}
        {!change && active && info && info.kind !== 'text' && <Preview path={active} info={info} />}
        {change && <StepView id={step!} change={change} />}
        <StepCloud />
      </div>
    </main>
  );
}

function TabStrip() {
  const tabs = useStore((state) => state.tabs);
  const active = useStore((state) => state.step?.text?.path ?? state.active);
  const files = useStore((state) => state.files);
  const sidebarOpen = useStore((state) => state.sidebarOpen);
  const listOpen = useStore((state) => state.listOpen);
  const hints = useMemo(() => tabHints(tabs.map((tab) => tab.path)), [tabs]);
  const strip = useRef<HTMLDivElement>(null);
  const says = words().window;

  useEffect(() => {
    strip.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active, tabs]);
  useGlide(strip, tabs);

  return (
    <div className="tab-strip drag">
      {!sidebarOpen && (
        <button
          className="icon-button"
          aria-label={says.showSidebar}
          title={`${says.showSidebar}  ${keys('B')}`}
          onClick={() => runCommand('toggle-sidebar')}
        >
          <Icon name="sidebar" />
        </button>
      )}
      <div
        className="tabs"
        ref={strip}
        onWheel={(event) => {
          if (strip.current && !event.deltaX) strip.current.scrollLeft += event.deltaY;
        }}
      >
        {tabs.map(({ path, preview }) => (
          <div
            key={path}
            data-glide={path}
            className="tab"
            data-active={path === active || undefined}
            data-preview={preview || undefined}
            data-missing={files.get(path)?.kind === 'missing' || undefined}
            onAuxClick={(event) => event.button === 1 && closeTab(path)}
          >
            <button
              className="tab-label"
              aria-current={path === active ? 'page' : undefined}
              title={path}
              onClick={() => selectTab(path)}
              onDoubleClick={() => keepTab(path)}
            >
              <span>{nameOf(path)}</span>
              {hints.has(path) && <small>{hints.get(path)}</small>}
            </button>
            <button className="tab-close" aria-label={says.closeTab(nameOf(path))} onClick={() => closeTab(path)}>
              <Icon name="close" />
            </button>
          </div>
        ))}
      </div>
      <button
        className="icon-button steps-toggle"
        aria-label={says.allSteps}
        title={`${says.allSteps}  ${keys('J')}`}
        aria-pressed={listOpen}
        onClick={() => runCommand('toggle-steps')}
      >
        <Icon name="steps" />
      </button>
    </div>
  );
}

function PathBar({ path, info }: { path: string; info: FileInfo }) {
  const facts: string[] = [];
  if (info.kind === 'text') {
    facts.push(words().file.lines(info.lines), languageLabel(languageOf(path)));
  }
  const cut = info.kind === 'text' && info.shown < info.size;
  return (
    <div className="path-bar">
      <FileTitle key={path} path={path} />
      {cut && (
        <span className="cut">
          {words().file.cut(formatSize(info.shown), formatSize(info.size))}
        </span>
      )}
      <span className="facts">{facts.join('   ')}</span>
    </div>
  );
}

function Editor({ visible, covered }: { visible: boolean; covered: boolean }) {
  const container = useRef<HTMLDivElement>(null);
  const active = useStore((state) => state.active);
  const target = useStore((state) => state.target);

  useLayoutEffect(() => attachEditor(container.current!), []);
  useLayoutEffect(() => {
    showDocument(visible ? active : null, target ?? undefined);
  }, [visible, active, target]);

  return <div ref={container} className="editor file-code" hidden={!visible} data-covered={covered || undefined} />;
}

function NothingOpen() {
  const hints = [
    [words().picker.toFile, keys('P'), () => runCommand('quick-open')],
    [words().window.search, keys('F', 'shift'), () => runCommand('search')],
  ] as const;
  return (
    <div className="nothing-open">
      <p>{words().file.pickOne}</p>
      <ul>
        {hints.map(([label, shortcut, run]) => (
          <li key={label}>
            <button onClick={run}>
              {label} <kbd>{shortcut}</kbd>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Preview({ path, info }: { path: string; info: Exclude<FileInfo, { kind: 'text' }> }) {
  const [size, setSize] = useState<string | null>(null);
  if (info.kind === 'image') {
    return (
      <figure className="image-preview">
        <img
          src={info.url}
          alt={nameOf(path)}
          onLoad={({ currentTarget: image }) => setSize(`${image.naturalWidth} × ${image.naturalHeight}`)}
        />
        <figcaption>{[size, formatSize(info.size)].filter(Boolean).join('   ')}</figcaption>
      </figure>
    );
  }
  const message = {
    binary: () => words().file.binary,
    missing: () => words().file.missing,
    forbidden: () => words().file.forbidden({ darwin: 'macOS', win32: 'Windows' }[window.aide.platform as string] ?? 'Linux'),
    busy: () => words().file.busy,
    error: () => words().file.unreadable,
  }[info.kind]();
  return (
    <div className="no-preview">
      <p>{message}</p>
      {info.kind === 'binary' && <small>{formatSize(info.size)}</small>}
      {info.kind === 'error' && <small>{info.message}</small>}
    </div>
  );
}
