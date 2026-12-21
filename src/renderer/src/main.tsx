import '@fontsource-variable/jetbrains-mono/index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { applyChanges, receiveSearch, runCommand, start } from './actions';
import { App } from './App';
import './styles.css';

document.documentElement.dataset['platform'] = window.aide.platform;
window.aide.onCommand(runCommand);
window.aide.onChanged((paths) => void applyChanges(paths));
window.aide.onSearch(receiveSearch);
void start();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
