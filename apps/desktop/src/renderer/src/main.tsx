// SPDX-License-Identifier: GPL-3.0-only
import { DEFAULT_APP_SETTINGS } from '@ofa/ipc';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app';
import { initI18n } from './i18n/i18n';
import { resolveLanguage } from './i18n/resolve-language';
import './styles.css';

// Dropping a file onto the window must never navigate to it (Chromium's default). Feature code
// that accepts drops (e.g. video import) handles its own drop zones.
for (const type of ['dragover', 'drop'] as const) {
  window.addEventListener(type, (event) => {
    event.preventDefault();
  });
}

async function start(): Promise<void> {
  const rootElement = document.getElementById('root');
  if (!rootElement) throw new Error('Root element #root missing in index.html');

  // Language must be known before the first paint, otherwise the UI flashes in the wrong one.
  // Each read degrades on its own: a failed settings/keymap read must never leave the window blank.
  const [info, settings, project, keymap] = await Promise.allSettled([
    window.ofa.app.getInfo(),
    window.ofa.settings.get(),
    window.ofa.project.current(),
    window.ofa.keymap.get(),
  ]);
  const osLocale = info.status === 'fulfilled' ? info.value.osLocale : navigator.language;
  const defaultProjectsFolder = info.status === 'fulfilled' ? info.value.defaultProjectsFolder : '';
  const initialSettings = settings.status === 'fulfilled' ? settings.value : DEFAULT_APP_SETTINGS;
  const initialProject = project.status === 'fulfilled' ? project.value : null;
  const initialKeymap = keymap.status === 'fulfilled' ? keymap.value : {};
  for (const result of [info, settings, project, keymap]) {
    if (result.status === 'rejected') console.error('Startup read failed', result.reason);
  }
  await initI18n(resolveLanguage(initialSettings.language, osLocale));

  createRoot(rootElement).render(
    <StrictMode>
      <App
        initialSettings={initialSettings}
        initialKeymap={initialKeymap}
        initialProject={initialProject}
        osLocale={osLocale}
        defaultProjectsFolder={defaultProjectsFolder}
      />
    </StrictMode>,
  );
}

start().catch((error: unknown) => {
  console.error('Renderer failed to start', error);
});
