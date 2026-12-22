import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { closeTab, keepTab, runCommand, selectTab } from './actions';
import { attachEditor, showDocument } from './documents';
import { Icon } from './icons';
import { keys } from './keys';
import { languageLabel, languageOf } from './languages';
import { StepView } from './StepView';
import { useStore, type FileInfo } from './store';
import { formatSize, nameOf, tabHints } from './text';

export function CodePane() {
  const active = useStore((state) => state.active);
  const info = useStore((state) => (state.active ? state.files.get(state.active) : undefined));
  // A step's change covers the open file until someone picks a file.
  const change = useStore((state) => state.step?.text);
  if (change) {
    return (
      <main className="code-pane">
        <TabStrip />
        <StepView change={change} />
      </main>
    );
  }
  return (
    <main className="code-pane">
      <TabStrip />
      {active && info && <PathBar path={active} info={info} />}
      <div className="stage">
        <Editor visible={info?.kind === 'text'} />
        {!active && <NothingOpen />}
        {active && info && info.kind !== 'text' && <Preview path={active} info={info} />}
      </div>
    </main>
  );
}

function TabStrip() {
  const tabs = useStore((state) => state.tabs);
  const active = useStore((state) => (state.step?.text ? null : state.active));
  const files = useStore((state) => state.files);
  const sidebarOpen = useStore((state) => state.sidebarOpen);
  const stepsOpen = useStore((state) => state.stepsOpen);
  const hints = useMemo(() => tabHints(tabs.map((tab) => tab.path)), [tabs]);
  const strip = useRef<HTMLDivElement>(null);

  useEffect(() => {
    strip.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active, tabs]);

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
      <button
        className="icon-button steps-toggle"
        aria-label="Steps"
        title={`Steps  ${keys('J')}`}
        aria-pressed={stepsOpen}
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
    facts.push(`${info.lines.toLocaleString('en')} ${info.lines === 1 ? 'line' : 'lines'}`, languageLabel(languageOf(path)));
  }
  const cut = info.kind === 'text' && info.shown < info.size;
  return (
    <div className="path-bar">
      <Path path={path} />
      {cut && (
        <span className="cut">
          Showing the first {formatSize(info.shown)} of {formatSize(info.size)}
        </span>
      )}
      <span className="facts">{facts.join('   ')}</span>
    </div>
  );
}

export function Path({ path }: { path: string }) {
  const folders = path.split('/').slice(0, -1);
  return (
    <div className="path" title={path}>
      {folders.map((folder, index) => (
        <span key={index} className="path-folder">
          {folder}
        </span>
      ))}
      <span className="path-file">{nameOf(path)}</span>
    </div>
  );
}

function Editor({ visible }: { visible: boolean }) {
  const container = useRef<HTMLDivElement>(null);
  const active = useStore((state) => state.active);
  const target = useStore((state) => state.target);

  useLayoutEffect(() => attachEditor(container.current!), []);
  useLayoutEffect(() => {
    showDocument(visible ? active : null, target ?? undefined);
  }, [visible, active, target]);

  return <div ref={container} className="editor" hidden={!visible} />;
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
