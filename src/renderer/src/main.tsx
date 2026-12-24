import '@fontsource-variable/jetbrains-mono/index.css';
import { start } from './language';
import './styles.css';

document.documentElement.dataset['platform'] = window.aide.platform;

/** How many pixels of the screen make one of ours. styles.css rounds with it. It changes when the window moves to another screen. */
function measureScreen(): void {
  document.documentElement.style.setProperty('--dpr', String(window.devicePixelRatio));
  matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener('change', measureScreen, { once: true });
}
measureScreen();

void start().then(() => import('./window'));
