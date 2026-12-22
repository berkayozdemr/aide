import { forgetRecent, openFolder, pickFolder } from './actions';
import { Hex } from './Hex';
import { Icon } from './icons';
import { keys } from './keys';
import { useStore } from './store';

export function Welcome() {
  const recents = useStore((state) => state.recents);
  const hex = useStore((state) => state.hex);
  return (
    <main className="welcome">
      <div className="welcome-drag drag" />
      <div className="welcome-body">
        {hex && <Hex pose="wave" />}
        <h1>
          <span className="swipe">AIDE</span>
        </h1>
        <p>Open a project folder to read it.</p>
        <button className="primary" onClick={() => void pickFolder()}>
          Open folder <kbd>{keys('O')}</kbd>
        </button>
        {recents.length > 0 && (
          <section aria-labelledby="recent-title">
            <h2 id="recent-title">Recent</h2>
            <ul>
              {recents.map((project) => (
                <li key={project.root}>
                  <button className="recent" title={project.root} onClick={() => void openFolder(project.root)}>
                    <span>{project.name}</span>
                    <small>{project.location}</small>
                  </button>
                  <button
                    className="icon-button"
                    aria-label={`Remove ${project.name} from this list`}
                    title="Remove from this list"
                    onClick={() => void forgetRecent(project.root)}
                  >
                    <Icon name="close" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </main>
  );
}
