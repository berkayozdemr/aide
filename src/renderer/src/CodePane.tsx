import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
        {change && <StepView change={change} />}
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

  useEffect(() => {
    strip.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active, tabs]);
  useGlide(strip, tabs);

  return (
    <div className="tab-strip drag">
      {!sidebarOpen && (
        <button
          className="icon-button"
          aria-label="Show sidebar"
          title={`Show sidebar  ${keys('B')}`}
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
            <button className="tab-close" aria-label={`Close ${nameOf(path)}`} onClick={() => closeTab(path)}>
              <Icon name="close" />
            </button>
          </div>
        ))}
      </div>
      <PauseSwitch />
      <button
        className="icon-button steps-toggle"
        aria-label="All steps"
        title={`All steps  ${keys('J')}`}
        aria-pressed={listOpen}
        onClick={() => runCommand('toggle-steps')}
      >
        <Icon name="steps" />
      </button>
    </div>
  );
}

function PauseSwitch() {
  const pausing = useStore((state) => state.follow.pausing);
  const useful = useStore((state) => state.connected || state.follow.turns.length > 0);
  if (!useful) return null;
  return (
    <label className="switch" title="Hold each change until you press Next">
      <span className="switch-label">
        Pause<span className="switch-more"> at each change</span>
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-label="Pause at each change"
        checked={pausing}
        onChange={(event) => window.aide.setPausing(event.target.checked)}
      />
    </label>
  );
}

function PathBar({ path, info }: { path: string; info: FileInfo }) {
  const facts: string[] = [];
  if (info.kind === 'text') {
    facts.push(`${info.lines.toLocaleString('en')} ${info.lines === 1 ? 'line' : 'lines'}`, languageLabel(languageOf(path)));
  }
  const cut = info.kind === 'text' && info.shown < info.size;
  return (
    <div className="path-bar">
      <FileTitle key={path} path={path} />
      {cut && (
        <span className="cut">
          Showing the first {formatSize(info.shown)} of {formatSize(info.size)}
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
    ['Go to file', keys('P'), () => runCommand('quick-open')],
    ['Search project', keys('F', true), () => runCommand('search')],
  ] as const;
  return (
    <div className="nothing-open">
      <p>Pick a file on the left to read it.</p>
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
    binary: () => `This file isn’t text, so there is nothing to read here.`,
    missing: () => 'There is no file here. It may have been deleted or renamed.',
    error: () => (info.kind === 'error' ? info.message : ''),
  }[info.kind]();
  return (
    <div className="no-preview">
      <p>{message}</p>
      {info.kind === 'binary' && <small>{formatSize(info.size)}</small>}
    </div>
  );
}
