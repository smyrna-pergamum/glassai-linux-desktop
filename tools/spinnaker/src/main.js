import './fonts.js';
import './styles/fx.css';
import './styles/components.css';
import '../glassai.css';
import * as store from './store.js';
import { setLang } from './i18n.js';

const view = new URLSearchParams(location.search).get('w') || 'studio';
document.documentElement.dataset.view = view;

(async () => {
  const cfg = await store.load();
  setLang(new URLSearchParams(location.search).get('lang') || cfg.lang);
  const root = document.getElementById('app');
  if (view === 'studio') {
    await import('./styles/studio.css');
    const { startStudio } = await import('./studio.js');
    startStudio(root);
  } else {
    await import('./styles/overlay.css');
    const o = await import('./overlay-views.js');
    o.start(view, root);
  }
})();
