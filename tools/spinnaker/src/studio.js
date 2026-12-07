// The SPINNAKER studio: the main window.
import { api, isTauri, isGlass, listen } from './api.js';
import * as store from './store.js';
import { THEMES, THEME_TAGS, FONTS } from './themes.js';
import { applyTheme, contrast } from './themevars.js';
import { drawWallpaper, wallpaperThumb, GENERATORS } from './wallgen.js';
import { clockHTML, dockHTML, islandHTML, widgetsHTML, windowMockHTML, esc } from './components.js';
import { icon } from './icons.js';
import { t, setLang, lang } from './i18n.js';
import { photosFor, thumbUrl, photoPath, sourceFor } from './photos.js';
import { runScene, sceneThumb } from './live.js';
import { GLASS_DISABLED } from './overlays.js';
import { syncOverlays, openStandby, openLauncher } from './overlays.js';
import { geocode, weather } from './weather.js';
import { widgetsPage } from './page-widgets.js';
import { THEME_VIDEOS, VIDEO_GROUPS, videoByKey, videoForSeason } from './videos.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const PAGES = [
  ['themes', 'palette'], ['wallpaper', 'image'], ['desktop', 'monitor'], ['dock', 'panel-right'],
  ['widgets', 'layout-dashboard'], ['windows', 'app-window'], ['lock', 'lock-keyhole'], ['editor', 'sliders-horizontal'], ['backup', 'history'], ['settings', 'settings'],
].filter(([id]) => !isGlass || !['dock', 'lock'].includes(id)); // GlassAI: own panel, no lock screen picture

/** "Not in GlassAI" note for Windows-only features. */
const NA = () => ({ tr: "GlassAI'da yok", de: 'In GlassAI nicht verfügbar', en: 'Not available in GlassAI' })[lang()] || "GlassAI'da yok";
const naRow = (label) => `<div class="row glass-na"><span class="lbl"><b>${esc(label)}</b><small>${esc(NA())}</small></span></div>`;
/** Focus the studio window (GlassAI backend). */
const focusStudio = () => api.overlayWin('focus').catch(() => {});

let page = 'themes';
let selected = null; // theme shown in the preview (not yet applied)
let filter = { q: '', tag: 'all' };
let busy = false;
let overlaysHidden = false;

const cfg = () => store.get();
const overlaysOn = () => !overlaysHidden && !!cfg().overlaysActive;

// ------------------------------------------------------------------ shell
export async function startStudio(root) {
  selected = store.findTheme(cfg().themeId);
  // Deep links (used for README screenshots): ?page=editor&pick=synthwave
  const q = new URLSearchParams(location.search);
  if (q.get('page')) page = q.get('page');
  if (!PAGES.some(([id]) => id === page)) page = 'themes';
  if (q.get('pick')) selected = store.findTheme(q.get('pick'));
  document.documentElement.lang = lang();
  root.innerHTML = `
    <div class="app">
      <header class="titlebar" data-tauri-drag-region>
        <div class="brand" data-tauri-drag-region><img src="./logo.png" alt=""><b data-tauri-drag-region>SPINNAKER</b><span data-tauri-drag-region>${esc(isGlass ? t('app.tagline').replace('Windows', 'GlassAI') : t('app.tagline'))}</span></div>
        ${isGlass ? '' : `<div class="winbtns">
          <button data-win="min" aria-label="Minimize">${icon('minus', 16)}</button>
          <button data-win="max" aria-label="Maximize">${icon('square', 13)}</button>
          <button data-win="close" class="x" aria-label="Close">${icon('x', 16)}</button>
        </div>`}
      </header>
      <nav class="side"></nav>
      <main class="content"></main>
      <div class="toast" role="status" aria-live="polite"></div>
    </div>`;

  renderNav();
  renderPage();
  // Starting the app changes nothing on the desktop: modules and window
  // colors come back only if the user turned them on before.
  syncOverlays(cfg(), overlaysOn());
  if (cfg().applied && cfg().windows.enabled) pushWindowStyle(store.findTheme(cfg().themeId));
  // GlassAI: optional start page / theme to apply (GLASSAI_SPINNAKER_PAGE / _APPLY, used by snapshot checks)
  if (isGlass) api.startup().then((o) => {
    if (o?.page && PAGES.some(([id]) => id === o.page)) { page = o.page; renderNav(); renderPage(); }
    if (o?.apply) { selected = store.findTheme(o.apply); renderPage(); applyNow(selected); }
  }).catch(() => {});

  listen('open-studio', async (p) => {
    if (typeof p === 'string' && p) { page = p; renderNav(); renderPage(); }
    focusStudio();
  });
  listen('open-standby', () => openStandby());
  listen('shuffle-theme', () => { const th = THEMES[Math.floor(Math.random() * THEMES.length)]; selected = th; applyNow(th); });
  listen('tray-action', (a) => {
    if (a === 'standby') openStandby();
    if (a === 'toggle-overlays') { overlaysHidden = !overlaysHidden; syncOverlays(cfg(), overlaysOn()); }
    if (a === 'launcher') openLauncher();
  });
  listen('apply-theme', (id) => { const th = store.findTheme(id); if (th) { selected = th; applyNow(th); } });
  listen('studio-page', async (p) => {
    page = p; renderNav(); renderPage();
    focusStudio();
  });
  listen('overlay-moved', ({ name, x, y }) => {
    if (name.startsWith('dw-')) {
      const id = name.slice(3);
      store.save({ deskWidgets: (cfg().deskWidgets || []).map((w) => (w.id === id ? { ...w, x, y } : w)) });
    } else store.save({ modules: { [name]: { x, y } } });
  });
}

function renderNav() {
  $('.side').innerHTML = `
    ${PAGES.map(([id, ic]) => `<button class="nav ${id === page ? 'on' : ''}" data-page="${id}">${icon(ic, 18)}<span>${esc(t('nav.' + id))}</span></button>`).join('')}
    <div class="grow"></div>
    <div class="current">
      ${cfg().applied ? `<img src="${currentThumb(store.findTheme(cfg().applied))}" alt="">` : `<span class="noimg">${icon('palette', 18)}</span>`}
      <div><small>${esc(t(cfg().applied ? 'common.active' : 'common.notApplied'))}</small><b>${esc(cfg().applied ? store.findTheme(cfg().applied).name : '–')}</b></div>
    </div>`;
  $$('.side .nav').forEach((b) => b.addEventListener('click', () => { page = b.dataset.page; renderNav(); renderPage(); }));
}

function toast(msg, kind = 'ok') {
  const el = $('.toast');
  el.className = `toast show ${kind}`;
  el.innerHTML = `${icon(kind === 'ok' ? 'circle-check' : kind === 'warn' ? 'triangle-alert' : 'info', 18)}<span>${msg}</span>`;
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), 4200);
}

/** The user asked for something on the desktop: show the modules from now on. */
function activate() {
  if (!cfg().overlaysActive) store.save({ overlaysActive: true });
}

function renderPage() {
  pvScene?.stop(); pvScene = null;
  const el = $('.content');
  el.scrollTop = 0;
  if (page === 'widgets') { widgetsPage(el, { toast, rerender: renderPage, overlaysOn, activate }); return; }
  ({ themes, wallpaper, desktop, dock, windows, lock, editor, backup, settings })[page](el);
}

// ------------------------------------------------------------------ helpers
const wallSource = (th) => sourceFor(cfg(), th);

function currentThumb(th) {
  const s = wallSource(th);
  if (s.startsWith('photo:')) return thumbUrl(th.id, +s.split(':')[1]);
  if (s.startsWith('live:')) return sceneThumb(s.slice(5), th.wall.colors, 480, 270);
  if (s.startsWith('video:')) return videoByKey(s.slice(6))?.thumb || sceneThumb(th.live || 'weather', th.wall.colors, 480, 270);
  return wallpaperThumb(th);
}

function sourceLabel(src) {
  if (src.startsWith('photo')) return t('wall.photo');
  if (src.startsWith('file')) return t('wall.own');
  if (src === 'live:weather') return t('wall.liveWeather');
  if (src.startsWith('video:')) return t('wall.video');
  if (src.startsWith('live:')) return t('wall.live');
  return t('wall.art');
}

let pvScene = null; // running animation in the theme preview

const toggle = (key, on, label, hint = '') => `
  <label class="row toggle">
    <span class="lbl"><b>${esc(label)}</b>${hint ? `<small>${esc(hint)}</small>` : ''}</span>
    <input type="checkbox" data-key="${key}" ${on ? 'checked' : ''}><i class="sw" aria-hidden="true"></i>
  </label>`;

function bindToggles(el, onSet) {
  $$('input[type=checkbox][data-key]', el).forEach((inp) => inp.addEventListener('change', () => {
    const path = inp.dataset.key.split('.');
    const patch = {};
    let o = patch;
    path.forEach((p, i) => { o[p] = i === path.length - 1 ? inp.checked : {}; o = o[p]; });
    store.save(patch);
    onSet?.(inp.dataset.key, inp.checked);
  }));
}

/** Live preview of a whole desktop in the given theme (scaled 1920x1080 stage). */
function previewHTML(th, opts = {}) {
  const now = new Date();
  const media = { title: 'Northern Lights', artist: 'Open Sea Ensemble', playing: true, position: 74, duration: 212 };
  const items = cfg().dock.items;
  return `<div class="pv" data-pv>
    <div class="pv-bg" style="background-image:url('${opts.bg || currentThumb(th)}')"></div>
    <div class="pv-stage sp-root">
      <div class="pv-island">${islandHTML(th, { media, now })}</div>
      <div class="pv-clock">${clockHTML(th, now, { h24: cfg().h24 })}</div>
      <div class="pv-dock">${dockHTML(th, items, { position: 'right' })}</div>
      <div class="pv-win">${windowMockHTML(th)}</div>
      <div class="pv-bar"><span>${icon('layout-grid', 22)}</span><span>${icon('search', 22)}</span><span>${icon('folder', 22)}</span><span>${icon('globe', 22)}</span></div>
    </div>
  </div>`;
}

function mountPreview(el, th) {
  const pv = $('[data-pv]', el);
  if (!pv) return;
  const stage = $('.pv-stage', pv);
  applyTheme(stage, th);
  const fit = () => { stage.style.transform = `scale(${pv.clientWidth / 1366})`; };
  fit();
  new ResizeObserver(fit).observe(pv);
  const src = wallSource(th);
  if (src.startsWith('video:')) {
    // Stream the clip for the preview; the desktop plays a downloaded copy.
    const v = videoByKey(src.slice(6));
    if (v) {
      const vid = document.createElement('video');
      Object.assign(vid, { className: 'pv-live', muted: true, loop: true, autoplay: true, playsInline: true, src: v.url });
      $('.pv-bg', pv).after(vid);
      vid.play().catch(() => {});
    }
  }
  if (src.startsWith('live:')) {
    const cv = document.createElement('canvas');
    cv.className = 'pv-live';
    $('.pv-bg', pv).after(cv);
    pvScene?.stop();
    const scene = src.slice(5);
    pvScene = runScene(cv, scene, th.wall.colors, { scale: 1, fps: 30 });
    if (scene === 'weather') weather(cfg()).then((wx) => pvScene?.setWeather(wx));
  }
}

function swatches(th) {
  return ['bg', 'surface', 'text', 'accent', 'accent2'].map((k) => `<i style="background:${th.c[k]}" title="${k} ${th.c[k]}"></i>`).join('');
}

// ------------------------------------------------------------------ apply
async function pushWindowStyle(th) {
  const w = cfg().windows;
  await api.windowStyle({
    enabled: !!w.enabled,
    border: w.border ? th.c.accent : null,
    caption: w.caption ? (th.win.titlebar === 'accent' ? th.c.accent : th.c.surface) : null,
    captionText: w.caption ? (th.win.titlebar === 'accent' ? (contrast(th.c.accent, '#ffffff') > 3 ? '#ffffff' : '#111111') : th.c.text) : null,
    corner: w.corner ? th.win.corner : 'default',
    backdrop: w.backdrop ? (th.win.backdrop || 'mica') : undefined,
  }).catch(() => {});
}

async function wallpaperRequest(th, screen) {
  const src = wallSource(th);
  const W = screen.screenW, H = screen.screenH;
  if (src.startsWith('file:')) return { path: src.slice(5) };
  if (src.startsWith('photo:')) {
    try { return { path: await photoPath(th.id, +src.split(':')[1], W) }; }
    catch (e) { toast(t('apply.photoFallback'), 'warn'); }
  }
  await document.fonts.ready;
  if (isGlass && src.startsWith('live:')) return { b64: sceneStill(src.slice(5), th, W, H) };
  // A clip cannot be a GlassAI wallpaper: use the theme's own scene, if any.
  if (isGlass && src.startsWith('video:') && th.live) return { b64: sceneStill(th.live, th, W, H) };
  const cv = drawWallpaper(th, W, H);
  return { b64: isGlass ? cv.toDataURL('image/png') : cv.toDataURL('image/jpeg', 0.94) };
}

/** A full-size still of an animated scene (GlassAI shows no live window). */
function sceneStill(scene, th, W, H) {
  return sceneThumb(scene, th.wall.colors, W, H);
}

async function applyNow(th) {
  if (busy) return;
  busy = true;
  const btn = $('[data-apply]');
  if (btn) { btn.disabled = true; btn.innerHTML = `<span class="spin"></span>${esc(t('apply.working'))}`; }
  try {
    const c = cfg();
    const a = c.apply;
    const screen = await api.workArea();
    const req = {};
    if (isGlass) a.lockscreen = false; // GlassAI has no lock screen picture
    if (a.wallpaper || a.lockscreen) {
      const wp = await wallpaperRequest(th, screen);
      if (a.wallpaper) { if (wp.path) req.wallpaperPath = wp.path; else req.wallpaper = wp.b64; }
      if (a.lockscreen) { if (wp.path) req.lockscreenPath = wp.path; else req.lockscreen = wp.b64; }
      req.wallpaperStyle = c.wallStyle;
    }
    if (a.mode) { req.dark = th.dark; req.systemDark = th.dark || !!(a.accent && a.taskbarAccent); }
    if (a.accent) { req.accent = th.c.accent; req.accentOnTaskbar = a.taskbarAccent; req.accentOnTitlebars = a.titlebarAccent; }
    if (a.transparency) req.transparency = th.blur > 0 || th.fx === 'glass';
    const report = await api.applySystem(req);
    store.save({ themeId: th.id, applied: th.id, overlaysActive: true });
    await pushWindowStyle(th);
    await syncOverlays(cfg(), overlaysOn());
    const bad = Object.entries(report || {}).filter(([, v]) => v !== 'ok');
    if (bad.length) toast(`${t('apply.partial')} ${bad.map(([k, v]) => `${t('part.' + k)}: ${esc(String(v).startsWith('retry') ? t('lock.retry') : v)}`).join(' · ')}`, 'warn');
    else toast(t('apply.done').replace('{name}', esc(th.name)));
    renderNav();
  } catch (e) {
    toast(`${t('apply.failed')} ${esc(e?.message || e)}`, 'warn');
  } finally {
    busy = false;
    if (page === 'themes') renderPage();
  }
}

// ------------------------------------------------------------------ pages
function themes(el) {
  const th = selected;
  const list = store.allThemes().filter((x) =>
    (filter.tag === 'all' || x.tags.includes(filter.tag) || (filter.tag === 'custom' && x.custom)) &&
    (!filter.q || x.name.toLowerCase().includes(filter.q.toLowerCase())));
  const applied = cfg().themeId === th.id && cfg().applied === th.id;
  const a = cfg().apply;
  el.innerHTML = `
    <section class="hero">
      ${previewHTML(th)}
      <aside class="card info">
        <small class="eyebrow">${esc(t('themes.preview'))}</small>
        <h1 style="font-family:${FONTS[th.font.display]}">${esc(th.name)}</h1>
        <div class="tags">${th.tags.map((x) => `<span>${esc(t('tag.' + x))}</span>`).join('')}</div>
        <div class="sw5">${swatches(th)}</div>
        <dl class="facts">
          <dt>${esc(t('themes.fonts'))}</dt><dd>${esc(FONTS[th.font.display].split(',')[0].replace(/'/g, '').replace(' Variable', ''))} · ${esc(FONTS[th.font.body].split(',')[0].replace(/'/g, '').replace(' Variable', ''))}</dd>
          <dt>${esc(t('themes.mode'))}</dt><dd>${esc(t(th.dark ? 'common.dark' : 'common.light'))}</dd>
          <dt>${esc(t('themes.wallpaper'))}</dt><dd>${esc(sourceLabel(wallSource(th)))}</dd>
        </dl>
        <button class="btn primary big" data-apply ${applied ? 'disabled' : ''}>${icon(applied ? 'check' : 'sparkles', 18)}${esc(t(applied ? 'apply.active' : 'apply.button'))}</button>
        <div class="split">
          <button class="btn" data-go="wallpaper">${icon('image', 16)}${esc(t('themes.pickWall'))}</button>
          <button class="btn" data-go="editor">${icon('sliders-horizontal', 16)}${esc(t('themes.customize'))}</button>
        </div>
        <details class="what">
          <summary>${icon('list-checks', 16)}${esc(t('themes.whatChanges'))}</summary>
          ${toggle('apply.wallpaper', a.wallpaper, t('part.wallpaper'))}
          ${isGlass ? '' : toggle('apply.lockscreen', a.lockscreen, t('part.lockscreen'))}
          ${toggle('apply.mode', a.mode, t('part.mode'))}
          ${toggle('apply.accent', a.accent, t('part.accent'))}
          ${toggle('apply.transparency', a.transparency, t('part.transparency'))}
          ${isGlass ? '' : toggle('apply.taskbarAccent', a.taskbarAccent, t('part.taskbar'), t('part.taskbarHint'))}
          ${isGlass ? '' : toggle('windows.enabled', cfg().windows.enabled, t('part.windows'), t('part.windowsHint'))}
        </details>
      </aside>
    </section>
    <section class="bar">
      <label class="search">${icon('search', 16)}<input type="search" placeholder="${esc(t('themes.search'))}" value="${esc(filter.q)}"></label>
      <div class="chips">${['all', ...THEME_TAGS, ...(Object.keys(cfg().custom).length ? ['custom'] : [])].map((x) => `<button class="chip ${filter.tag === x ? 'on' : ''}" data-tag="${x}">${esc(t('tag.' + x))}</button>`).join('')}</div>
      <span class="count">${list.length} ${esc(t('themes.count'))}</span>
    </section>
    <section class="grid">
      ${list.map((x) => `
        <button class="tcard ${x.id === th.id ? 'sel' : ''}" data-id="${x.id}">
          <span class="thumb" style="background-image:url('${currentThumb(x)}')">
            <span class="mini" style="font-family:${FONTS[x.font.display]};color:${x.c.text};background:${x.c.surface}${x.dark ? 'cc' : 'e6'};border-radius:${Math.min(x.radius, 14)}px;border-color:${x.c.accent}">12:30</span>
            ${cfg().applied === x.id ? `<span class="badge">${icon('check', 12)}${esc(t('common.active'))}</span>` : ''}
            ${x.live ? `<span class="badge live">${icon('play', 11)}${esc(t('tag.live'))}</span>` : ''}
          </span>
          <span class="meta"><b>${esc(x.name)}</b><span class="sw5 small">${swatches(x)}</span></span>
        </button>`).join('')}
    </section>`;
  mountPreview(el, th);
  $('[data-apply]', el).addEventListener('click', () => applyNow(th));
  $$('[data-go]', el).forEach((b) => b.addEventListener('click', () => { page = b.dataset.go; renderNav(); renderPage(); }));
  bindToggles(el);
  const inp = $('.search input', el);
  inp.addEventListener('input', () => { filter.q = inp.value; const pos = inp.selectionStart; renderPage(); const n = $('.search input'); n.focus(); n.setSelectionRange(pos, pos); });
  $$('.chip', el).forEach((b) => b.addEventListener('click', () => { filter.tag = b.dataset.tag; renderPage(); }));
  $$('.tcard', el).forEach((b) => b.addEventListener('click', () => {
    selected = store.findTheme(b.dataset.id);
    renderPage();
  }));
  $$('.tcard', el).forEach((b) => b.addEventListener('dblclick', () => applyNow(store.findTheme(b.dataset.id))));
}

/** Puts only the wallpaper on the desktop (the theme is already applied):
 *  animated sources start the live window, pictures go to Windows. */
async function applyWallpaperOnly(th) {
  if (busy) return;
  busy = true;
  try {
    const src = wallSource(th);
    if (!isGlass && /^(live|video):/.test(src)) {
      store.save({ modules: { live: { on: true } }, overlaysActive: true });
      await syncOverlays(cfg(), overlaysOn());
    } else {
      const wp = await wallpaperRequest(th, await api.workArea());
      const req = wp.path ? { wallpaperPath: wp.path } : { wallpaper: wp.b64 };
      const r = await api.applySystem({ ...req, wallpaperStyle: cfg().wallStyle });
      await syncOverlays(cfg(), overlaysOn());
      if (r?.wallpaper && r.wallpaper !== 'ok') { toast(esc(r.wallpaper), 'warn'); return; }
    }
    toast(t('wall.set'));
  } catch (e) {
    toast(`${t('apply.failed')} ${esc(e?.message || e)}`, 'warn');
  } finally { busy = false; }
}

function wallpaper(el) {
  const th = selected;
  const isApplied = cfg().applied === th.id;
  const src = wallSource(th);
  const ph = photosFor(th.id);
  const tile = (key, img, title, sub, extra = '', media = '') => `
    <button class="wtile ${src === key ? 'sel' : ''}" data-src="${esc(key)}">
      ${media || `<span class="wimg" style="background-image:url('${img}')"></span>`}
      <span class="wmeta"><b>${title}</b><small>${sub}</small>${extra}</span>
      ${src === key ? `<span class="badge">${icon('check', 12)}</span>` : ''}
    </button>`;
  const vtile = (k) => {
    const v = videoByKey(k);
    if (!v) return '';
    // No still from Pexels: the tile shows a frame of the clip itself.
    const media = v.thumb ? '' : `<video class="wimg wvid" muted loop playsinline preload="metadata" src="${esc(v.url)}#t=2"></video>`;
    return tile(`video:${k}`, v.thumb || '', `${icon('video', 13)} ${esc(v.title)}`,
      `${esc(t('wall.by'))} <a href="#" data-open="${esc(v.page)}">${esc(v.author)}</a> · <a href="#" data-open="${esc(v.page)}">Pexels</a>`, '', media);
  };
  el.innerHTML = `
    <header class="phead"><div><small class="eyebrow">${esc(th.name)}</small><h2>${esc(t('nav.wallpaper'))}</h2><p>${esc(t('wall.intro'))}</p></div></header>
    <section class="wgrid">
      ${ph.map((p, i) => tile(`photo:${i}`, thumbUrl(th.id, i), `${esc(t('wall.photo'))} ${i + 1}`,
        `${esc(t('wall.by'))} <a href="#" data-open="${esc(p.authorUrl || p.page)}">${esc(p.author)}</a> · <a href="#" data-open="${esc(p.page)}">${esc(p.site)}</a>`)).join('')}
      ${th.live && th.live !== 'weather' ? tile(`live:${th.live}`, sceneThumb(th.live, th.wall.colors, 480, 270), `${icon('play', 13)} ${esc(t('wall.liveScene'))}`, esc(t('wall.liveSceneHint'))) : ''}
      ${[...(THEME_VIDEOS[th.id] || [])].map((k) => vtile(k)).join('')}
      ${tile('video:season', videoForSeason().thumb || sceneThumb('weather', th.wall.colors, 480, 270), `${icon('calendar-range', 13)} ${esc(t('wall.season'))}`, esc(t('wall.seasonHint')))}
    </section>
    ${VIDEO_GROUPS.map(([g, keys]) => `<h3 class="wgroup">${icon('video', 16)}${esc(t('wg.' + g))}</h3>
    <section class="wgrid">${keys.filter((k) => !(THEME_VIDEOS[th.id] || []).includes(k)).map((k) => vtile(k)).join('')}</section>`).join('')}
    <h3 class="wgroup">${icon('image', 16)}${esc(t('wg.more'))}</h3>
    <section class="wgrid">
      ${tile('live:weather', sceneThumb('weather', th.wall.colors, 480, 270, { kind: 'clear', isDay: true, wind: 10 }), `${icon('cloud-sun-rain', 13)} ${esc(t('wall.liveWeather'))}`, esc(cfg().weather?.lat == null ? t('wall.needCity') : t('wall.liveWeatherHint')))}
      ${tile('art', wallpaperThumb(th), esc(t('wall.art')), esc(t('wall.artHint')))}
      ${tile(src.startsWith('file:') ? src : 'file:', src.startsWith('file:') ? '' : '', esc(t('wall.own')), src.startsWith('file:') ? esc(src.slice(5).split(/[\\/]/).pop()) : esc(t('wall.ownHint')))}
    </section>
    <section class="card form">
      ${toggle('weatherWall', cfg().weatherWall, t('wall.followWeather'), cfg().weather?.lat == null ? t('wall.needCity') : t('wall.followWeatherHint'))}
      <div class="row"><span class="lbl"><b>${esc(t('wall.fit'))}</b></span>
        <div class="seg">${['fill', 'fit', 'stretch', 'center'].map((s) => `<button data-style="${s}" class="${cfg().wallStyle === s ? 'on' : ''}">${esc(t('fit.' + s))}</button>`).join('')}</div></div>
      <div class="row"><span class="lbl"><b>${esc(t('wall.sharp'))}</b><small>${esc(t('wall.sharpHint'))}</small></span></div>
      <div class="actions"><button class="btn primary" data-apply>${icon(isApplied ? 'image' : 'sparkles', 16)}${esc(t(isApplied ? 'wall.setNow' : 'wall.applyWith'))}</button>
      <button class="btn" data-export>${icon('download', 16)}${esc(t('wall.export'))}</button></div>
    </section>`;
  $$('[data-open]', el).forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); api.launch(a.dataset.open); }));
  // Clip tiles play while the pointer is on them.
  $$('.wvid', el).forEach((v) => {
    const tl = v.closest('.wtile');
    tl.addEventListener('mouseenter', () => v.play().catch(() => {}));
    tl.addEventListener('mouseleave', () => v.pause());
  });
  $$('.wtile', el).forEach((b) => b.addEventListener('click', async () => {
    let key = b.dataset.src;
    if (key.startsWith('file:') && (key === 'file:' || b.classList.contains('sel'))) {
      if (!isTauri) return;
      const f = await api.pickFile([{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'bmp', 'webp'] }]);
      if (!f) return;
      key = `file:${f}`;
    }
    // Picking a wallpaper by hand stops following the weather.
    const stopWeather = cfg().weatherWall;
    store.save({ wallSource: { [th.id]: key }, ...(stopWeather ? { weatherWall: false } : {}) });
    if (stopWeather) toast(t('wall.weatherOff'));
    renderPage();
    if (cfg().applied === th.id) applyWallpaperOnly(th);
  }));
  $$('[data-style]', el).forEach((b) => b.addEventListener('click', () => { store.save({ wallStyle: b.dataset.style }); renderPage(); }));
  bindToggles(el, (k) => { if (k === 'weatherWall') { if (cfg().weatherWall) activate(); syncOverlays(cfg(), overlaysOn()); } });
  $('[data-apply]', el).addEventListener('click', () => (cfg().applied === th.id ? applyWallpaperOnly(th) : applyNow(th)));
  $('[data-export]', el).addEventListener('click', async () => {
    const { screenW, screenH } = await api.workArea();
    const scale = Math.max(1, 7680 / screenW);
    await document.fonts.ready;
    const cv = drawWallpaper(th, Math.round(screenW * scale), Math.round(screenH * scale));
    cv.toBlob((blob) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = `spinnaker-${th.id}-${cv.width}x${cv.height}.png`; a.click();
      toast(t('wall.exported'));
    }, 'image/png');
  });
}

async function desktop(el) {
  const m = cfg().modules;
  const [tb, iconsOn] = await Promise.all([api.taskbarGet().catch(() => ({})), api.desktopIconsGet().catch(() => true)]);
  el.innerHTML = `
    <header class="phead"><div><h2>${esc(t('nav.desktop'))}</h2><p>${esc(t('desk.intro'))}</p></div></header>
    <section class="mods">
      ${[['dock', 'panel-right'], ['island', 'rectangle-ellipsis'], ['clock', 'clock'], ['widgets', 'layout-dashboard'], ['weather', 'cloud-sun'], ['live', 'clapperboard']].map(([k, ic]) => `
        ${isGlass && GLASS_DISABLED.has(k) ? `<div class="card mod glass-na"><div class="mhead"><span class="mi">${icon(ic, 20)}</span><div><b>${esc(t('mod.' + k))}</b><small>${esc(NA())}</small></div></div></div>` : `
        <div class="card mod ${m[k].on ? 'on' : ''}">
          <div class="mhead"><span class="mi">${icon(ic, 20)}</span><div><b>${esc(t('mod.' + k))}</b><small>${esc(t('mod.' + k + 'Hint'))}</small></div>
          <label class="toggle only"><input type="checkbox" data-key="modules.${k}.on" ${m[k].on ? 'checked' : ''}><i class="sw"></i></label></div>
          ${k === 'island' ? `<label class="row mini"><span class="lbl"><small>${esc(t('island.opacity'))} · ${Math.round((m.island.opacity ?? 0.94) * 100)}%</small></span><input type="range" min="40" max="100" value="${Math.round((m.island.opacity ?? 0.94) * 100)}" data-islop></label>` : ''}
          ${k === 'dock' ? `<label class="row toggle mini"><span class="lbl"><small>${esc(t('dock.autohide'))}</small></span><input type="checkbox" data-key="modules.dock.autohide" ${m.dock.autohide ? 'checked' : ''}><i class="sw"></i></label><div class="seg small">${['left', 'bottom', 'right'].map((p) => `<button data-dockpos="${p}" class="${m.dock.position === p ? 'on' : ''}">${esc(t('pos.' + p))}</button>`).join('')}</div>` : ''}
        </div>`}`).join('')}
    </section>
    <section class="card form">
      ${toggle('layoutUnlocked', cfg().layoutUnlocked, t('desk.unlock'), t('desk.unlockHint'))}
      ${isGlass ? naRow(t('desk.icons')) : `<label class="row toggle"><span class="lbl"><b>${esc(t('desk.icons'))}</b><small>${esc(t('desk.iconsHint'))}</small></span><input type="checkbox" data-icons ${iconsOn ? 'checked' : ''}><i class="sw"></i></label>`}
      ${toggle('h24', cfg().h24, t('desk.h24'))}
    </section>
    <section class="card form" ${isGlass ? 'hidden' : ''}>
      <h3>${icon('panel-bottom', 18)}${esc(t('desk.taskbar'))}</h3>
      <div class="row"><span class="lbl"><b>${esc(t('desk.align'))}</b></span>
        <div class="seg"><button data-align="left" class="${tb.alignLeft ? 'on' : ''}">${esc(t('pos.left'))}</button><button data-align="center" class="${tb.alignLeft ? '' : 'on'}">${esc(t('pos.center'))}</button></div></div>
      <label class="row toggle"><span class="lbl"><b>${esc(t('desk.autohide'))}</b><small>${esc(t('desk.autohideHint'))}</small></span><input type="checkbox" data-autohide ${tb.autohide ? 'checked' : ''}><i class="sw"></i></label>
      <div class="row"><span class="lbl"><b>${esc(t('tb.shape'))}</b><small>${esc(t('tb.shapeHint'))}</small></span>
        <div class="seg small">${['theme', 'mac', 'split', 'floating', 'pill', 'square', 'off'].map((s) => `<button data-tbshape="${s}" class="${(cfg().taskbarShape || 'theme') === s ? 'on' : ''}">${esc(t('tbs.' + s))}</button>`).join('')}</div></div>
    </section>
    <section class="card form">
      <h3>${icon('alarm-clock', 18)}${esc(t('lock.standby'))}</h3>
      <p class="muted">${esc(t('lock.standbyHint'))}</p>
      <div class="actions"><button class="btn" data-standby>${icon('maximize', 16)}${esc(t('lock.openStandby'))}</button></div>
    </section>`;
  bindToggles(el, (k, on) => { if (k.startsWith('modules.') && on) activate(); syncOverlays(cfg(), overlaysOn()); });
  $$('[data-dockpos]', el).forEach((b) => b.addEventListener('click', () => { store.save({ modules: { dock: { position: b.dataset.dockpos } } }); syncOverlays(cfg(), overlaysOn()); renderPage(); }));
  $('[data-islop]', el)?.addEventListener('change', (e) => { store.save({ modules: { island: { opacity: +e.target.value / 100 } } }); renderPage(); });
  $$('[data-tbshape]', el).forEach((b) => b.addEventListener('click', () => { store.save({ taskbarShape: b.dataset.tbshape }); syncOverlays(cfg(), overlaysOn()); renderPage(); }));
  $('[data-icons]', el)?.addEventListener('change', (e) => api.desktopIconsSet(e.target.checked).catch((er) => toast(esc(er), 'warn')));
  const setTb = (left, hide) => api.taskbarSet(left, hide).then(() => renderPage()).catch((er) => toast(esc(er), 'warn'));
  $$('[data-align]', el).forEach((b) => b.addEventListener('click', () => setTb(b.dataset.align === 'left', tb.autohide)));
  $('[data-autohide]', el).addEventListener('change', (e) => setTb(tb.alignLeft, e.target.checked));
  $('[data-standby]', el).addEventListener('click', () => openStandby());
}

async function dock(el) {
  const items = cfg().dock.items;
  el.innerHTML = `
    <header class="phead"><div><h2>${esc(t('nav.dock'))}</h2><p>${esc(t('dock.intro'))}</p></div>
      <div class="actions"><button class="btn primary" data-add>${icon('plus', 16)}${esc(t('dock.addApp'))}</button><button class="btn" data-file>${icon('file-plus', 16)}${esc(t('dock.addFile'))}</button><button class="btn" data-sep>${icon('separator-horizontal', 16)}${esc(t('dock.addSep'))}</button></div></header>
    <section class="card list">
      ${items.map((it, i) => `<div class="li" data-i="${i}">
        ${it.sep ? `<span class="li-ic sep"></span><b class="muted">${esc(t('dock.separator'))}</b>` : `<span class="li-ic" data-ic="${i}">${it.lucide ? icon(it.lucide, 20) : icon('app-window', 20)}</span><span class="li-txt"><b>${esc(it.name)}</b><small>${esc(it.path)}</small></span>`}
        <span class="li-act"><button class="ib" data-up="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Up">${icon('chevron-up', 16)}</button><button class="ib" data-down="${i}" ${i === items.length - 1 ? 'disabled' : ''} aria-label="Down">${icon('chevron-down', 16)}</button><button class="ib danger" data-del="${i}" aria-label="Remove">${icon('trash-2', 16)}</button></span>
      </div>`).join('')}
    </section>
    <dialog class="picker"><div class="pk-head"><b>${esc(t('dock.addApp'))}</b><input type="search" placeholder="${esc(t('themes.search'))}"><button class="ib" data-close>${icon('x', 16)}</button></div><div class="pk-list">${esc(t('common.loading'))}</div></dialog>`;
  items.forEach(async (it, i) => {
    if (it.sep || it.lucide) return;
    const src = await api.fileIcon(it.path).catch(() => null);
    const slot = $(`[data-ic="${i}"]`, el);
    if (src && slot) slot.innerHTML = `<img src="${src}" alt="">`;
  });
  const setItems = (next) => { store.save({ dock: { items: next } }); syncOverlays(cfg(), overlaysOn()); renderPage(); };
  $$('[data-up]', el).forEach((b) => b.addEventListener('click', () => { const n = [...items]; const i = +b.dataset.up; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setItems(n); }));
  $$('[data-down]', el).forEach((b) => b.addEventListener('click', () => { const n = [...items]; const i = +b.dataset.down; [n[i + 1], n[i]] = [n[i], n[i + 1]]; setItems(n); }));
  $$('[data-del]', el).forEach((b) => b.addEventListener('click', () => setItems(items.filter((_, i) => i !== +b.dataset.del))));
  $('[data-sep]', el).addEventListener('click', () => setItems([...items, { sep: true }]));
  $('[data-file]', el).addEventListener('click', async () => {
    if (!isTauri) return;
    const f = await api.pickFile([{ name: '*', extensions: ['*'] }]);
    if (f) setItems([...items, { name: f.split('\\').pop().replace(/\.(exe|lnk|url)$/i, ''), path: f }]);
  });
  const dlg = $('dialog.picker', el);
  $('[data-close]', dlg).addEventListener('click', () => dlg.close());
  $('[data-add]', el).addEventListener('click', async () => {
    dlg.showModal();
    const apps = await api.startMenuApps();
    const draw = (q = '') => {
      const list = $('.pk-list', dlg);
      list.innerHTML = apps.filter((a) => a.name.toLowerCase().includes(q.toLowerCase())).slice(0, 200)
        .map((a, i) => `<button class="pk" data-p="${esc(a.path)}" data-n="${esc(a.name)}"><span class="li-ic" data-pi="${i}"></span>${esc(a.name)}</button>`).join('') || `<p class="muted">–</p>`;
      $$('.pk', list).forEach(async (b, i) => {
        b.addEventListener('click', () => { dlg.close(); setItems([...items, { name: b.dataset.n, path: b.dataset.p }]); });
        if (i < 40) { const s = await api.fileIcon(b.dataset.p).catch(() => null); if (s) $('.li-ic', b).innerHTML = `<img src="${s}" alt="">`; }
      });
    };
    draw();
    const q = $('input', dlg);
    q.value = ''; q.focus();
    q.oninput = () => draw(q.value);
  });
}

function windows(el) {
  const a = cfg().apply;
  const w = cfg().windows;
  const th = store.findTheme(cfg().themeId);
  el.innerHTML = `
    <header class="phead"><div><h2>${esc(t('nav.windows'))}</h2><p>${esc(t('win.intro'))}</p></div></header>
    <section class="two">
      <div class="card form">
        <h3>${icon('palette', 18)}${esc(t('win.system'))}</h3>
        ${toggle('apply.mode', a.mode, t('part.mode'), t('win.modeHint'))}
        ${toggle('apply.accent', a.accent, t('part.accent'), t('win.accentHint'))}
        ${isGlass ? '' : toggle('apply.taskbarAccent', a.taskbarAccent, t('win.taskbarAccent'), t('win.taskbarAccentHint'))}
        ${isGlass ? '' : toggle('apply.titlebarAccent', a.titlebarAccent, t('win.titlebarAccent'))}
        ${toggle('apply.transparency', a.transparency, t('part.transparency'))}
      </div>
      <div class="card form">
        <h3>${icon('app-window', 18)}${esc(t('win.apps'))}</h3>
        ${isGlass ? naRow(t('win.enable')) : toggle('windows.enabled', w.enabled, t('win.enable'), t('win.enableHint'))}
        <div class="sub ${w.enabled ? '' : 'off'}" ${isGlass ? 'hidden' : ''}>
          ${toggle('windows.border', w.border, t('win.border'))}
          ${toggle('windows.caption', w.caption, t('win.caption'))}
          ${toggle('windows.corner', w.corner, t('win.corner'), t('corner.' + th.win.corner))}
          ${toggle('windows.backdrop', w.backdrop, t('win.backdrop'), t('win.backdropHint'))}
        </div>
      </div>
    </section>
    <section class="card form"><div class="actions"><button class="btn primary" data-apply>${icon('sparkles', 16)}${esc(t('win.applyNow'))}</button></div></section>`;
  bindToggles(el, (k) => { if (k.startsWith('windows.')) { pushWindowStyle(th); renderPage(); } });
  $('[data-apply]', el).addEventListener('click', () => applyNow(th));
}

function lock(el) {
  const th = store.findTheme(cfg().themeId);
  const now = new Date();
  el.innerHTML = `
    <header class="phead"><div><h2>${esc(t('nav.lock'))}</h2><p>${esc(t('lock.intro'))}</p></div></header>
    <section class="lockpv" style="background-image:url('${currentThumb(th)}')">
      <div class="lk-time">${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}</div>
      <div class="lk-date">${esc(now.toLocaleDateString({ en: 'en-GB', de: 'de-DE', tr: 'tr-TR' }[lang()], { weekday: 'long', day: 'numeric', month: 'long' }))}</div>
    </section>
    <section class="card form">
      ${toggle('apply.lockscreen', cfg().apply.lockscreen, t('lock.withTheme'), t('lock.withThemeHint'))}
      <div class="actions"><button class="btn primary" data-lock>${icon('lock-keyhole', 16)}${esc(t('lock.setNow'))}</button></div>
      <p class="muted small">${esc(t('lock.note'))}</p>
    </section>
    <section class="card form">
      <h3>${icon('alarm-clock', 18)}${esc(t('lock.standby'))}</h3>
      <p class="muted">${esc(t('lock.standbyHint'))}</p>
      <div class="actions"><button class="btn" data-standby>${icon('maximize', 16)}${esc(t('lock.openStandby'))}</button></div>
    </section>`;
  bindToggles(el);
  $('[data-standby]', el).addEventListener('click', () => openStandby());
  $('[data-lock]', el).addEventListener('click', async () => {
    try {
      const wp = await wallpaperRequest(th, await api.workArea());
      const r = await api.applySystem(wp.path ? { lockscreenPath: wp.path } : { lockscreen: wp.b64 });
      r.lockscreen === 'ok' ? toast(t('lock.done')) : toast(esc(String(r.lockscreen).startsWith('retry') ? t('lock.retry') : r.lockscreen), 'warn');
    } catch (e) { toast(esc(e), 'warn'); }
  });
}

function editor(el) {
  const base = selected;
  const d = structuredClone(base);
  const colorRow = (k) => `<label class="crow"><input type="color" data-c="${k}" value="${/^#[0-9a-f]{6}$/i.test(d.c[k]) ? d.c[k] : '#888888'}"><span>${esc(t('ed.c.' + k))}</span><code>${esc(d.c[k])}</code></label>`;
  const fontSel = (k) => `<select data-font="${k}">${Object.keys(FONTS).map((f) => `<option value="${f}" ${d.font[k] === f ? 'selected' : ''} style="font-family:${FONTS[f]}">${FONTS[f].split(',')[0].replace(/'/g, '').replace(' Variable', '')}</option>`).join('')}</select>`;
  const range = (k, min, max, step = 1) => `<label class="rrow"><span>${esc(t('ed.' + k))}</span><input type="range" data-r="${k}" min="${min}" max="${max}" step="${step}" value="${d[k]}"><output>${d[k]}</output></label>`;
  el.innerHTML = `
    <header class="phead"><div><small class="eyebrow">${esc(t('ed.basedOn'))} ${esc(base.name)}</small><h2>${esc(t('nav.editor'))}</h2><p>${esc(t('ed.intro'))}</p></div>
      <div class="actions"><button class="btn" data-import>${icon('upload', 16)}${esc(t('ed.import'))}</button><button class="btn" data-export>${icon('download', 16)}${esc(t('ed.export'))}</button></div></header>
    <section class="edit">
      <div class="ed-pv">${previewHTML(d, { bg: wallpaperThumb(d) })}<div class="contrast"></div></div>
      <div class="card form ed-form">
        <h3>${esc(t('ed.colors'))}</h3><div class="cgrid">${['bg', 'surface', 'text', 'muted', 'accent', 'accent2'].map(colorRow).join('')}</div>
        <h3>${esc(t('ed.type'))}</h3><div class="fgrid"><label>${esc(t('ed.display'))}${fontSel('display')}</label><label>${esc(t('ed.body'))}${fontSel('body')}</label></div>
        <h3>${esc(t('ed.shape'))}</h3>${range('radius', 0, 32)}${range('blur', 0, 40)}${range('alpha', 0.2, 1, 0.01)}${range('bw', 0, 5)}
        <div class="fgrid">
          <label>${esc(t('ed.fx'))}<select data-sel="fx">${['glass', 'flat', 'brutal', 'neu', 'clay', 'neon', 'hud', 'pixel', 'paper', 'sketch', 'chrome', 'deco', 'bevel'].map((x) => `<option ${d.fx === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
          <label>${esc(t('ed.clock'))}<select data-sel="clock">${['stack', 'big', 'serif', 'mono', 'pixel', 'card', 'ring', 'paper'].map((x) => `<option ${d.clock === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
          <label>${esc(t('ed.art'))}<select data-sel="gen">${GENERATORS.map((x) => `<option ${d.wall.gen === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
          <label class="chk"><input type="checkbox" data-dark ${d.dark ? 'checked' : ''}>${esc(t('common.dark'))}</label>
        </div>
        <h3>${esc(t('ed.save'))}</h3>
        <div class="saveRow"><input type="text" data-name value="${esc(base.custom ? base.name : base.name + ' ' + t('ed.copy'))}"><button class="btn primary" data-save>${icon('save', 16)}${esc(t('ed.saveBtn'))}</button>
        ${base.custom ? `<button class="btn danger" data-delete>${icon('trash-2', 16)}</button>` : ''}</div>
      </div>
    </section>`;
  const refresh = () => {
    const pv = $('.ed-pv', el);
    pv.innerHTML = previewHTML(d, { bg: wallpaperThumb(d) }) + '<div class="contrast"></div>';
    mountPreview(pv, d);
    const r1 = contrast(d.c.text, d.c.surface), r2 = contrast(d.c.text, d.c.bg), r3 = contrast(d.c.accent, d.c.surface);
    const badge = (r, label) => `<span class="${r >= 4.5 ? 'pass' : r >= 3 ? 'meh' : 'fail'}">${esc(label)} ${r.toFixed(1)}:1 ${r >= 4.5 ? 'AA' : r >= 3 ? 'AA large' : '✕'}</span>`;
    $('.contrast', pv).innerHTML = `${icon('contrast', 15)}${badge(r1, t('ed.textOnSurface'))}${badge(r2, t('ed.textOnBg'))}${badge(r3, t('ed.accentOnSurface'))}`;
  };
  refresh();
  $$('[data-c]', el).forEach((i) => i.addEventListener('input', () => { d.c[i.dataset.c] = i.value; i.nextElementSibling.nextElementSibling.textContent = i.value; if (['bg', 'accent', 'accent2', 'surface'].includes(i.dataset.c)) d.wall = { ...d.wall, colors: [d.c.bg, d.c.accent, d.c.accent2, d.c.surface, d.c.text] }; refresh(); }));
  $$('[data-font]', el).forEach((s) => s.addEventListener('change', () => { d.font[s.dataset.font] = s.value; refresh(); }));
  $$('[data-r]', el).forEach((r) => r.addEventListener('input', () => { d[r.dataset.r] = +r.value; r.nextElementSibling.textContent = r.value; refresh(); }));
  $$('[data-sel]', el).forEach((s) => s.addEventListener('change', () => { if (s.dataset.sel === 'gen') d.wall = { ...d.wall, gen: s.value }; else d[s.dataset.sel] = s.value; refresh(); }));
  $('[data-dark]', el).addEventListener('change', (e) => { d.dark = e.target.checked; refresh(); });
  $('[data-save]', el).addEventListener('click', () => {
    const name = $('[data-name]', el).value.trim() || 'My theme';
    const id = base.custom ? base.id : `custom-${Date.now().toString(36)}`;
    const th = { ...d, id, name, custom: true, tags: [...new Set([...(base.tags || []), 'custom'])] };
    store.save({ custom: { ...cfg().custom, [id]: th } });
    selected = th; page = 'themes'; filter.tag = 'all';
    toast(t('ed.saved')); renderNav(); renderPage();
  });
  $('[data-delete]', el)?.addEventListener('click', () => {
    const c = { ...cfg().custom }; delete c[base.id];
    store.save({ custom: c });
    selected = THEMES[0]; page = 'themes'; renderNav(); renderPage();
  });
  $('[data-export]', el).addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ spinnakerTheme: 1, ...d, name: $('[data-name]', el).value }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${d.id}.spinnaker-theme.json`; a.click();
  });
  $('[data-import]', el).addEventListener('click', () => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json';
    inp.onchange = async () => {
      try {
        const j = JSON.parse(await inp.files[0].text());
        if (!j.c || !j.font || !j.wall) throw new Error('not a SPINNAKER theme');
        const id = `custom-${Date.now().toString(36)}`;
        const th = { ...structuredClone(THEMES[0]), ...j, id, custom: true, tags: [...new Set([...(j.tags || []), 'custom'])] };
        store.save({ custom: { ...cfg().custom, [id]: th } });
        selected = th; renderPage(); toast(t('ed.imported'));
      } catch (e) { toast(esc(e.message), 'warn'); }
    };
    inp.click();
  });
}

async function backup(el) {
  const info = await api.backupInfo().catch(() => ({ exists: false }));
  el.innerHTML = `
    <header class="phead"><div><h2>${esc(t('nav.backup'))}</h2><p>${esc(t('bk.intro'))}</p></div></header>
    <section class="card form">
      <div class="row"><span class="lbl"><b>${esc(t('bk.status'))}</b><small>${info.exists ? esc(t('bk.from')) + ' ' + new Date(info.created * 1000).toLocaleString() : esc(t('bk.none'))}</small></span>
        <span class="pill ${info.exists ? 'ok' : ''}">${icon(info.exists ? 'shield-check' : 'shield', 14)}${esc(t(info.exists ? 'bk.safe' : 'bk.notYet'))}</span></div>
      <ul class="bullets">${['bk.l1', 'bk.l2', 'bk.l3', 'bk.l4'].map((k) => `<li>${esc(t(k))}</li>`).join('')}</ul>
      <div class="actions">
        <button class="btn" data-create>${icon('save', 16)}${esc(t(info.exists ? 'bk.recreate' : 'bk.create'))}</button>
        <button class="btn primary" data-restore ${info.exists ? '' : 'disabled'}>${icon('rotate-ccw', 16)}${esc(t('bk.restore'))}</button>
      </div>
      <p class="muted small">${esc(t('bk.note'))}</p>
    </section>`;
  $('[data-create]', el).addEventListener('click', async () => {
    if (info.exists && !confirm(t('bk.confirmRecreate'))) return;
    await api.backupCreate(); toast(t('bk.created')); renderPage();
  });
  $('[data-restore]', el).addEventListener('click', async () => {
    try {
      await api.backupRestore();
      store.save({ applied: null, windows: { enabled: false } });
      await pushWindowStyle(store.findTheme(cfg().themeId));
      toast(t('bk.restored')); renderNav(); renderPage();
    } catch (e) { toast(esc(e), 'warn'); }
  });
}

async function settings(el) {
  let auto = false;

  const w = cfg().weather;
  el.innerHTML = `
    <header class="phead"><div><h2>${esc(t('nav.settings'))}</h2></div></header>
    <section class="card form">
      <div class="row"><span class="lbl"><b>${esc(t('set.lang'))}</b></span>
        <div class="seg">${[['en', 'English'], ['de', 'Deutsch'], ['tr', 'Türkçe']].map(([c, n]) => `<button data-lang="${c}" class="${lang() === c ? 'on' : ''}">${n}</button>`).join('')}</div></div>
      <label class="row toggle" ${isGlass ? 'hidden' : ''}><span class="lbl"><b>${esc(t('set.autostart'))}</b><small>${esc(t('set.autostartHint'))}</small></span><input type="checkbox" data-auto ${auto ? 'checked' : ''}><i class="sw"></i></label>
      <div class="row"><span class="lbl"><b>${esc(t('set.weather'))}</b><small>${w.city ? esc(w.city) : esc(t('set.weatherHint'))}</small></span>
        <div class="geo"><input type="search" placeholder="${esc(t('set.city'))}"><div class="geo-res"></div></div></div>
    </section>
    <section class="card form" ${isGlass ? 'hidden' : ''}>
      <h3>${icon('keyboard', 18)}${esc(t('settings.shortcuts'))}</h3>
      <div class="row"><span class="lbl"><b>${esc(t('settings.scLauncher'))}</b></span><span class="keys"><kbd>Ctrl</kbd><kbd>Alt</kbd><kbd>Space</kbd></span></div>
      <div class="row"><span class="lbl"><b>${esc(t('settings.scExit'))}</b></span><span class="keys"><kbd>Ctrl</kbd><kbd>Alt</kbd><kbd>Shift</kbd><kbd>Q</kbd></span></div>
    </section>
    <section class="card about">
      <img src="./logo.png" alt="">
      <div><h3>SPINNAKER 1.3.0</h3><p>${esc(t('set.about'))}</p>
      <p class="muted small">${esc(t('set.credits'))}</p>
      <div class="actions"><button class="btn" data-link="https://github.com/smyrna-pergamum/SPINNAKER-windows-themes">${icon('code-xml', 16)}GitHub</button><button class="btn" data-link="https://github.com/smyrna-pergamum/SPINNAKER-windows-themes/blob/main/CREDITS.md">${icon('camera', 16)}${esc(t('set.photoCredits'))}</button></div></div>
    </section>`;
  $$('[data-lang]', el).forEach((b) => b.addEventListener('click', () => { setLang(b.dataset.lang); store.save({ lang: b.dataset.lang }); startStudio(document.getElementById('app')); page = 'settings'; renderNav(); renderPage(); }));

  $$('[data-link]', el).forEach((b) => b.addEventListener('click', () => api.launch(b.dataset.link)));
  const gi = $('.geo input', el), gr = $('.geo-res', el);
  let tm;
  gi.addEventListener('input', () => {
    clearTimeout(tm);
    tm = setTimeout(async () => {
      if (gi.value.trim().length < 2) { gr.innerHTML = ''; return; }
      const res = await geocode(gi.value.trim(), lang()).catch(() => []);
      gr.innerHTML = res.map((r, i) => `<button data-g="${i}">${esc(r.label)}</button>`).join('');
      $$('[data-g]', gr).forEach((b) => b.addEventListener('click', () => { const r = res[+b.dataset.g]; store.save({ weather: { city: r.city, lat: r.lat, lon: r.lon } }); toast(t('set.weatherSaved')); renderPage(); }));
    }, 350);
  });
}
