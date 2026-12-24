import { words } from '@shared/words';
import { forgetRecent, openFolder, pickFolder } from './actions';
import { Hex } from './Hex';
import { Icon } from './icons';
import { keys } from './keys';
import { LanguagePicker } from './LanguagePicker';
import { useStore } from './store';

export function Welcome() {
  const recents = useStore((state) => state.recents);
  const hex = useStore((state) => state.hex);
  const says = words().start;
  return (
    <main className="welcome">
      <div className="welcome-drag drag" />
      <div className="welcome-body">
        {hex && <Hex pose="wave" />}
        <h1>
          <span className="swipe">AIDE</span>
        </h1>
        <p>{says.hint}</p>
        <button className="primary" onClick={() => void pickFolder()}>
          {says.open} <kbd>{keys('O')}</kbd>
        </button>
        {recents.length > 0 && (
          <section aria-labelledby="recent-title">
            <h2 id="recent-title">{says.recent}</h2>
            <ul>
              {recents.map((project) => (
                <li key={project.root}>
                  <button className="recent" title={project.root} onClick={() => void openFolder(project.root)}>
                    <span>{project.name}</span>
                    <small>{project.location}</small>
                  </button>
                  <button
                    className="icon-button"
                    aria-label={says.forget(project.name)}
                    title={says.forgetShort}
                    onClick={() => void forgetRecent(project.root)}
                  >
                    <Icon name="close" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <LanguagePicker />
      </div>
    </main>
  );
}
