import { useEffect, useState, type CSSProperties, type DragEvent } from 'react';
import { words } from '@shared/words';
import { openFolder, openGuide, runCommand } from './actions';
import { CodePane } from './CodePane';
import { FileTree } from './FileTree';
import { GuideDialog, guideName } from './GuideDialog';
import { Icon } from './icons';
import { keys } from './keys';
import { FilePicker, ProjectPicker } from './Picker';
import { SearchPanel } from './SearchPanel';
import { StepsPanel } from './StepsPanel';
import { useStore } from './store';
import { Welcome } from './Welcome';

export function App() {
  const started = useStore((state) => state.started);
  const project = useStore((state) => state.project);
  const picker = useStore((state) => state.picker);
  const drop = useFolderDrop();
  const drawn = started || !!project;
  useEffect(() => {
    if (drawn) window.aide.drawn();
  }, [drawn]);
  // Everything below asks for its words when it draws, so all of it draws again in another language.
  useStore((state) => state.language);

  return (
    <div className="app" data-dropping={drop.active ? words().window.dropFolder : undefined} {...drop.handlers}>
      {project ? <Workspace /> : started ? <Welcome /> : null}
      {(picker === 'files' || picker === 'line') && <FilePicker key={picker} start={picker === 'line' ? ':' : ''} />}
      {picker === 'projects' && <ProjectPicker />}
      {picker === 'guide' && project && <GuideDialog key={project.root} />}
    </div>
  );
}

function Workspace() {
  const project = useStore((state) => state.project)!;
  const sidebar = useStore((state) => state.sidebar);
  const sidebarOpen = useStore((state) => state.sidebarOpen);
  const width = useStore((state) => state.sidebarWidth);
  const listOpen = useStore((state) => state.listOpen);
  const guide = useStore((state) => state.projectSettings.guide);
  const says = words().window;

  return (
    <div className="workspace" data-sidebar={sidebarOpen ? 'open' : 'closed'} data-steps={listOpen ? 'open' : 'closed'}>
      <aside className="sidebar" style={{ '--width': `${width}px` } as CSSProperties} inert={!sidebarOpen}>
        <div className="sidebar-top drag">
          <button
            className="icon-button"
            aria-label={says.files}
            title={`${says.files}  ${keys('E', 'shift')}`}
            aria-pressed={sidebar === 'files'}
            onClick={() => useStore.setState({ sidebar: 'files' })}
          >
            <Icon name="files" />
          </button>
          <button
            className="icon-button"
            aria-label={says.search}
            title={`${says.search}  ${keys('F', 'shift')}`}
            aria-pressed={sidebar === 'search'}
            onClick={() => runCommand('search')}
          >
            <Icon name="search" />
          </button>
        </div>
        <button
          className="project-name"
          title={`${project.root}\n${says.switchProject}`}
          onClick={() => useStore.setState({ picker: 'projects' })}
        >
          <span>{project.name}</span>
          <Icon name="chevron" />
        </button>
        {sidebar === 'files' ? <FileTree /> : <SearchPanel />}
        <button className="guide-name" title={`${says.explanations}  ${keys(',')}`} onClick={openGuide}>
          <Icon name="book" />
          <span>{guideName(guide)}</span>
        </button>
        <SidebarEdge width={width} />
      </aside>
      <div className="main">
        <CodePane />
        <StepsPanel open={listOpen} />
      </div>
    </div>
  );
}

const clampWidth = (width: number) => Math.min(Math.max(width, 180), Math.max(180, window.innerWidth * 0.6));

function SidebarEdge({ width }: { width: number }) {
  return (
    <div
      className="sidebar-edge"
      role="separator"
      aria-orientation="vertical"
      aria-label={words().window.sidebarWidth}
      aria-valuenow={width}
      tabIndex={0}
      onKeyDown={(event) => {
        const by = event.key === 'ArrowLeft' ? -16 : event.key === 'ArrowRight' ? 16 : 0;
        if (by) useStore.setState({ sidebarWidth: clampWidth(width + by) });
      }}
      onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          useStore.setState({ sidebarWidth: clampWidth(event.clientX) });
        }
      }}
    />
  );
}

function useFolderDrop() {
  const [active, setActive] = useState(false);
  useEffect(() => {
    const end = () => setActive(false);
    window.addEventListener('dragend', end);
    return () => window.removeEventListener('dragend', end);
  }, []);
  const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');
  return {
    active,
    handlers: {
      onDragOver: (event: DragEvent) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setActive(true);
      },
      onDragLeave: (event: DragEvent) => {
        if (!event.relatedTarget) setActive(false);
      },
      onDrop: (event: DragEvent) => {
        event.preventDefault();
        setActive(false);
        const file = event.dataTransfer.files[0];
        if (file) void openFolder(window.aide.pathOfDroppedFile(file));
      },
    },
  };
}
