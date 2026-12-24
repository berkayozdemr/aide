import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { applyChanges, receiveLanguage, receiveSearch, runCommand, start } from './actions';
import { App } from './App';
import { receiveAnswer, receiveFollow } from './follow';

/** Puts AIDE on screen. main.tsx loads this when it knows the language. */

window.aide.onCommand(runCommand);
window.aide.onLanguage(receiveLanguage);
window.aide.onChanged((paths) => void applyChanges(paths));
window.aide.onSearch(receiveSearch);
window.aide.onFollow(receiveFollow);
window.aide.onAnswer(receiveAnswer);
void start();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
