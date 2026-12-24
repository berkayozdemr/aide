import '@fontsource-variable/jetbrains-mono/index.css';
import { start } from './language';
import './styles.css';

document.documentElement.dataset['platform'] = window.aide.platform;
void start().then(() => import('./window'));
