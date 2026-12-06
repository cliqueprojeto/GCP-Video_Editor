import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { DetachedPreview } from './components/DetachedPreview';
import { isDetachedPreviewWindow } from './lib/previewSync';
import './styles/main.css';
import { preloadFonts } from './lib/fonts';

void preloadFonts();

// The editor has its own menus (clips, tracks, ruler). The browser's menu (Back, Forward, Reload…)
// never shows: it only stays available in text fields and over selected text, for cut/copy/paste.
document.addEventListener('contextmenu', (event) => {
  const target = event.target instanceof Element ? event.target : null;
  const editable = target?.closest('input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=color]), textarea, [contenteditable=""], [contenteditable="true"]');
  const selected = (window.getSelection()?.toString() ?? '').trim().length > 0;
  if (!editable && !selected) event.preventDefault();
});

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>{isDetachedPreviewWindow() ? <DetachedPreview /> : <App />}</React.StrictMode>,
);
