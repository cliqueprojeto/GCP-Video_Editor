import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { DetachedPreview } from './components/DetachedPreview';
import { isDetachedPreviewWindow } from './lib/previewSync';
import './styles/main.css';
import { preloadFonts } from './lib/fonts';

void preloadFonts();

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>{isDetachedPreviewWindow() ? <DetachedPreview /> : <App />}</React.StrictMode>,
);
