// The desktop module windows: dock, island, clock, widgets and standby.
import { api, emit, isTauri, listen } from './api.js';
import * as store from './store.js';
import { applyTheme } from './themevars.js';
import { clockHTML, dockHTML, islandHTML, widgetsHTML, weatherHTML, esc } from './components.js';
import { icon } from './icons.js';
import { setLang, t } from './i18n.js';
import { weather } from './weather.js';
import { thumbUrl, photosFor, sourceFor } from './photos.js';
import { runScene } from './live.js';
import { videoByKey, videoForWeather, videoSrc } from './videos.js';
import { WIDGETS, defaultOpts, loadWidget, widgetHTML } from './deskwidgets.js';
import { drawWallpaper } from './wallgen.js';

let win = null;
// GlassAI: the window calls go to the backend (overlay_win acts on the
// calling window). Sizes are logical pixels; X11 scale is 1.
async function W() {
  if (!win && isTauri) {
    const call = (op, a) => api.overlayWin(op, a);
    const size = function (w, h) { return { w, h }; };
    const pos = function (x, y) { return { x, y }; };
    win = {
      LogicalSize: size, PhysicalSize: size, LogicalPosition: pos, PhysicalPosition: pos,
      w: {
        setSize: (s) => call('size', s),
        setPosition: (p) => call('move', p),
        scaleFactor: async () => 1,
        hide: () => call('hide'),
        show: () => call('show'),
        destroy: () => call('close'),
        setIgnoreCursorEvents: (on) => call('ignore', { on }),
        startDragging: async () => {}, // -webkit-app-region: drag (glassai.css)
        onMoved: (fn) => listen('moved', (p) => fn({ payload: p })),
      },
    };
  }
  return win;
}

export function start(view, root) {
  const cfg = store.get();
  root.className = 'sp-root ov';
  applyTheme(root, cfg.theme);
  const views = { dock, island, clock, widgets, weather: weatherCard, live, launcher, standby, dw: deskWidget };
  const v = views[view];
  if (!v) return;
  const redraw = v(root);
  store.onChange((c) => { setLang(c.lang); applyTheme(root, c.theme); redraw?.(c); });
}

function dock(root) {
  const icons = new Map();
  let expanded = false, timer = null, size = null;
  const opts = () => store.get().modules.dock;
  const draw = (c) => {
    const pos = c.modules.dock.position;
    const hide = c.modules.dock.autohide;
    root.innerHTML = `<div class="ov-dock pos-${pos} ${hide && !expanded ? 'collapsed' : ''}">
      ${dockHTML(c.theme, c.dock.items.map((it) => ({ ...it, icon: icons.get(it.path) })), { position: pos })}
      <span class="dk-handle" aria-hidden="true"></span></div>`;
    root.querySelectorAll('.dk-item').forEach((b) => b.addEventListener('click', () => {
      const it = c.dock.items[+b.dataset.i];
      if (it.path === 'spinnaker:studio') emit('open-studio');
      else api.dockActivate(it.path).catch(() => {});
    }));
    size = null;
  };
  // Fits the window to the dock (plus room for the hover zoom) and pins it
  // to the screen edge. Collapsed, only a slim handle stays on screen.
  const fit = async () => {
    const x = await W();
    if (!x) return;
    const el = root.querySelector('.dock');
    if (el && el.offsetWidth) size = [el.offsetWidth, el.offsetHeight];
    if (!size) return;
    const { position: pos, autohide } = opts();
    const open = expanded || !autohide;
    const room = 26;
    let w = size[0] + room * 2, h = size[1] + room * 2;
    if (!open) { if (pos === 'bottom') h = 8; else w = 8; }
    const wa = await api.workArea();
    const sf = await x.w.scaleFactor();
    const W_ = Math.round(w * sf), H_ = Math.round(h * sf);
    const px = pos === 'right' ? wa.x + wa.w - W_ : pos === 'left' ? wa.x : wa.x + Math.round((wa.w - W_) / 2);
    const py = pos === 'bottom' ? wa.y + wa.h - H_ : wa.y + Math.round((wa.h - H_) / 2);
    await x.w.setSize(new x.PhysicalSize(W_, H_)).catch(() => {});
    await x.w.setPosition(new x.PhysicalPosition(px, py)).catch(() => {});
  };
  const setOpen = (o) => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (o === expanded) return;
      expanded = o;
      root.querySelector('.ov-dock')?.classList.toggle('collapsed', opts().autohide && !o);
      await fit();
    }, o ? 60 : 700);
  };
  root.addEventListener('mouseenter', () => setOpen(true));
  root.addEventListener('mouseleave', () => setOpen(false));
  const loadIcons = async (c) => {
    for (const it of c.dock.items) {
      if (it.sep || it.lucide || icons.has(it.path)) continue;
      const src = await api.fileIcon(it.path).catch(() => null);
      icons.set(it.path, src);
    }
    draw(c);
    await fit();
  };
  draw(store.get());
  requestAnimationFrame(() => fit());
  loadIcons(store.get());
  return (c) => { draw(c); fit(); loadIcons(c); };
}

function island(root) {
  let open = false;
  let st = { media: null, weather: null, stats: null, volume: null };
  let lastTitle = null;
  let resizing = false;
  let timerEnd = null;
  let dragging = false;
  const timerLeft = () => (timerEnd ? Math.max(0, (timerEnd - Date.now()) / 1000) : null);
  const draw = () => {
    if (dragging) return; // keep the slider under the mouse
    root.style.setProperty('--isl-a', String(store.get().modules.island?.opacity ?? 0.94));
    root.innerHTML = `<div class="ov-island ${open ? 'open' : ''}">${islandHTML(store.get().theme, { ...st, timerLeft: timerLeft(), now: new Date() }, open)}</div>`;
    root.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); act(b.dataset.act); }));
    const vol = root.querySelector('[data-vol]');
    if (vol) {
      vol.addEventListener('pointerdown', () => { dragging = true; });
      vol.addEventListener('input', () => { const v = +vol.value / 100; st.volume = { ...st.volume, level: v, muted: false }; vol.nextElementSibling.textContent = vol.value; api.volumeSet(v, false).catch(() => {}); });
      vol.addEventListener('change', () => { dragging = false; draw(); });
    }
  };
  const act = async (a) => {
    if (['prev', 'next', 'toggle'].includes(a)) { await api.mediaControl(a).catch(() => {}); setTimeout(poll, 300); }
    if (a === 'studio') emit('open-studio');
    if (a === 'city') emit('open-studio', 'settings');
    if (a === 'standby') emit('open-standby');
    if (a === 'shuffle') emit('shuffle-theme');
    if (a === 'icons') { const v = await api.desktopIconsGet(); api.desktopIconsSet(!v); }
    if (a === 'dark') { const s = await api.sysStats(); api.applySystem({ dark: !s.dark }); }
    if (a === 'mute' && st.volume) { const m = !st.volume.muted; st.volume = { ...st.volume, muted: m }; await api.volumeSet(null, m).catch(() => {}); draw(); }
    if (a === 'timer') { timerEnd = timerEnd ? null : Date.now() + 25 * 60e3; draw(); }
  };
  // Resizing the window under the pointer fires enter/leave events of its
  // own, so changes wait a moment and the last wish wins. Closing waits for
  // the pointer to really be gone; this stops the open/close flicker.
  let want = false, hoverTimer;
  const setOpen = async (o) => {
    want = o;
    if (o === open || resizing) return;
    resizing = true;
    open = o;
    const x = await W();
    if (x) {
      const pos = await x.w.outerPosition(); const size = await x.w.outerSize();
      const sf = await x.w.scaleFactor();
      const cx = pos.x + size.width / 2;
      const [w, h] = open ? [600, 330] : [340, 56];
      const px = Math.round(cx - (w * sf) / 2);
      // Growing: move first, then size; shrinking: the other way round.
      if (open) await x.w.setPosition(new x.PhysicalPosition(px, pos.y)).catch(() => {});
      await x.w.setSize(new x.PhysicalSize(Math.round(w * sf), Math.round(h * sf))).catch(() => {});
      if (!open) await x.w.setPosition(new x.PhysicalPosition(px, pos.y)).catch(() => {});
    }
    draw();
    if (open) poll(true);
    setTimeout(() => { resizing = false; if (want !== open) setOpen(want); }, 250);
  };
  const hoverIn = () => { want = true; clearTimeout(hoverTimer); hoverTimer = setTimeout(() => setOpen(true), 120); };
  const hoverOut = () => {
    want = false;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => { if (!root.matches(':hover')) setOpen(false); else want = true; }, 450);
  };
  root.addEventListener('mouseenter', hoverIn);
  root.addEventListener('mouseleave', hoverOut);
  const poll = async (full) => {
    const m = await api.mediaState(false).catch(() => null);
    if (m && m.title) {
      if (m.title !== lastTitle) { const withThumb = await api.mediaState(true).catch(() => m); m.thumb = withThumb?.thumb; lastTitle = m.title; } else m.thumb = st.media?.thumb;
      st.media = m;
    } else st.media = null;
    if (full || open) {
      st.weather = await weather(store.get());
      st.stats = await api.sysStats().catch(() => null);
      st.volume = await api.volumeGet().catch(() => null);
    }
    if (timerEnd && Date.now() >= timerEnd) { timerEnd = null; done(); }
    draw();
  };
  // Timer finished: open the island for a few seconds as a gentle alert.
  const done = () => { setOpen(true); setTimeout(() => { if (!root.matches(':hover')) setOpen(false); }, 6000); };
  // Hide while a full-screen app or game is in front.
  let hiddenFs = false;
  setInterval(async () => {
    const fs = !!(await api.fullscreenActive().catch(() => false));
    if (fs === hiddenFs) return;
    hiddenFs = fs;
    const x = await W();
    if (x) (fs ? x.w.hide() : x.w.show()).catch(() => {});
  }, 2000);
  draw();
  poll(true);
  setInterval(() => poll(false), 1500);
  return () => draw();
}

function clock(root) {
  let draw = () => {
    const c = store.get();
    root.innerHTML = `<div class="ov-clock ${c.layoutUnlocked ? 'unlocked' : ''}" ${c.layoutUnlocked ? 'data-tauri-drag-region' : ''}>${clockHTML(c.theme, new Date(), { h24: c.h24 })}</div>`;
  };
  // The window takes the size of the clock, so no layout is cut off.
  let last = '';
  const fit = async () => {
    const x = await W();
    const el = root.querySelector('.ov-clock');
    if (!x || !el) return;
    const w = Math.ceil(el.offsetWidth), h = Math.ceil(el.offsetHeight);
    const k = `${w}x${h}`;
    if (!w || !h || k === last) return;
    last = k;
    await x.w.setSize(new x.LogicalSize(w, h)).catch(() => {});
  };
  const draw0 = draw;
  draw = () => { draw0(); fit(); };
  setupMovable(root, 'clock');
  draw();
  document.fonts?.ready.then(() => { last = ''; fit(); });
  const tick = store.get().theme.clock === 'ring' || store.get().theme.clock === 'mono' ? 250 : 1000;
  setInterval(draw, tick);
  return () => draw();
}

function widgets(root) {
  let st = { weather: null, stats: null };
  const draw = () => {
    const c = store.get();
    root.innerHTML = `<div class="ov-widgets ${c.layoutUnlocked ? 'unlocked' : ''}" ${c.layoutUnlocked ? 'data-tauri-drag-region' : ''}>${widgetsHTML(c.theme, st)}</div>`;
  };
  const poll = async () => { st.stats = await api.sysStats().catch(() => null); st.weather = await weather(store.get()); draw(); };
  setupMovable(root, 'widgets');
  poll();
  setInterval(poll, 3000);
  return () => draw();
}

function weatherCard(root) {
  let wx = null;
  const draw = () => {
    const c = store.get();
    root.innerHTML = `<div class="ov-weather ${c.layoutUnlocked ? 'unlocked' : ''}">${weatherHTML(c.theme, wx)}</div>`;
  };
  const poll = async (force) => { wx = await weather(store.get(), force); draw(); };
  setupMovable(root, 'weather');
  poll(false);
  setInterval(() => poll(false), 10 * 60e3);
  let key = '';
  return (c) => { const k = `${c.weather?.lat},${c.weather?.lon}`; if (k !== key) { key = k; poll(true); } else draw(); };
}

/** A desktop widget the user added (Widgets page); ?id= picks which one. */
function deskWidget(root) {
  const id = new URLSearchParams(location.search).get('id');
  const entry = () => (store.get().deskWidgets || []).find((w) => w.id === id);
  let res = null, key = '';
  const draw = () => {
    const c = store.get(), e = entry();
    if (!e) return;
    const w = WIDGETS[e.type];
    // Interactive widgets keep what the user typed: draw them only once.
    if (w?.interactive && root.querySelector('.dw')) { root.firstElementChild.classList.toggle('unlocked', !!c.layoutUnlocked); return; }
    root.innerHTML = `<div class="ov-dw ${c.layoutUnlocked ? 'unlocked' : ''}">${widgetHTML(e.type, res, e.opts)}</div>`;
    w?.mount?.(root.querySelector('.dw'), { ...defaultOpts(e.type), ...e.opts });
  };
  const load = async () => {
    const e = entry();
    if (!e) return;
    res = await loadWidget(e.type, e.opts, store.get());
    draw();
  };
  const e0 = entry();
  setupMovable(root, `dw-${id}`, !!WIDGETS[e0?.type]?.interactive);
  draw();
  load();
  if (e0 && WIDGETS[e0.type]?.every) setInterval(load, Math.max(1, WIDGETS[e0.type].every) * 60e3);
  return () => {
    const e = entry();
    const k = JSON.stringify(e?.opts || {});
    if (k !== key) { key = k; res = null; root.innerHTML = ''; draw(); load(); } else draw();
  };
}

/** Animated wallpaper behind the desktop icons: a looping video when the
 *  theme has one (or when it follows the weather), otherwise a drawn scene.
 *  The drawn scene also covers the seconds while a video downloads. */
function live(root) {
  root.className = 'sp-root ov live';
  root.innerHTML = '<canvas class="live-cv"></canvas><video class="live-video" muted loop playsinline preload="auto"></video>';
  const cv = root.querySelector('canvas');
  const vid = root.querySelector('video');
  let handle = null, sceneKey = '', videoKey = '', wx = null;
  const scale = () => {
    const dpr = devicePixelRatio || 1;
    const px = innerWidth * dpr;
    return px > 2600 ? 2600 / innerWidth : dpr; // keep 4K/8K screens light
  };
  const runCanvas = (scene, th) => {
    const k = `${scene}|${th.wall.colors.join()}`;
    if (k === sceneKey) return;
    sceneKey = k;
    handle?.stop();
    handle = runScene(cv, scene, th.wall.colors, { scale: scale(), fps: 30 });
    if (wx) handle.setWeather(wx);
  };
  // "Follow the weather" fills in for still pictures only: a theme's own
  // scene or a clip the user picked always wins.
  const followWx = (c, src) => src === 'live:weather' || (!!c.weatherWall && !/^(live|video):/.test(src));
  const pickVideo = (c, src) => {
    if (followWx(c, src)) return videoForWeather(wx);
    if (src.startsWith('video:')) return videoByKey(src.slice(6));
    return null;
  };
  const showVideo = async (v) => {
    if (!v) { videoKey = ''; vid.removeAttribute('src'); vid.load(); root.classList.remove('has-video'); return; }
    if (v.key === videoKey) return;
    videoKey = v.key;
    try {
      const src = await videoSrc(v);
      if (videoKey !== v.key) return; // changed while downloading
      vid.src = src;
      await vid.play();
      root.classList.add('has-video');
      handle?.pause(true);
    } catch (e) {
      console.warn('video', e);
      videoKey = '';
      root.classList.remove('has-video');
    }
  };
  const sync = async (c) => {
    const th = c.theme;
    const src = sourceFor(c, th);
    const scene = src.startsWith('live:') ? src.slice(5) : (th.live || 'weather');
    if (followWx(c, src) || scene === 'weather') wx = await weather(c);
    runCanvas(followWx(c, src) ? 'weather' : scene, th);
    if (wx) handle?.setWeather(wx);
    await showVideo(pickVideo(c, src));
  };
  sync(store.get());
  // Weather every 10 minutes (the clip follows it); pause for full-screen apps.
  setInterval(async () => { wx = await weather(store.get()); handle?.setWeather(wx); sync(store.get()); }, 10 * 60e3);
  let hidden = false, full = false;
  const upd = () => {
    const stop = hidden || full;
    handle?.pause(stop || root.classList.contains('has-video'));
    if (root.classList.contains('has-video')) (stop ? vid.pause() : vid.play().catch(() => {}));
  };
  document.addEventListener('visibilitychange', () => { hidden = document.hidden; upd(); });
  setInterval(async () => { full = !!(await api.fullscreenActive().catch(() => false)); upd(); }, 2000);
  return (c) => { sync(c); };
}

/** Widgets are click-through until "Move widgets" is on; then they drag. */
async function setupMovable(root, name, interactive = false) {
  const x = await W();
  if (!x) return;
  const apply = async (c) => {
    await x.w.setIgnoreCursorEvents(!interactive && !c.layoutUnlocked).catch(() => {});
  };
  apply(store.get());
  store.onChange(apply);
  root.addEventListener('mousedown', (e) => { if (store.get().layoutUnlocked && e.button === 0) x.w.startDragging(); });
  let tm;
  x.w.onMoved(({ payload }) => {
    clearTimeout(tm);
    tm = setTimeout(async () => {
      const sf = await x.w.scaleFactor();
      emit('overlay-moved', { name, x: payload.x / sf, y: payload.y / sf });
    }, 400);
  });
}

function standby(root) {
  const c = store.get();
  const th = c.theme;
  const src = c.wallSource[th.id] || (photosFor(th.id).length ? 'photo:0' : 'art');
  const bg = src.startsWith('photo:') ? thumbUrl(th.id, +src.split(':')[1]) : null;
  let st = { media: null };
  const art = bg ? null : drawWallpaper(th, Math.min(screen.width * devicePixelRatio, 3840), Math.min(screen.height * devicePixelRatio, 2160)).toDataURL('image/jpeg', 0.9);
  const draw = () => {
    const m = st.media;
    root.innerHTML = `<div class="ov-standby" style="background-image:url('${bg || art}')">
      <div class="sb-shade"></div>
      <div class="sb-clock">${clockHTML({ ...th, clock: th.clock === 'stack' || th.clock === 'card' ? 'big' : th.clock }, new Date(), { h24: c.h24 })}</div>
      ${m ? `<div class="sb-media sp-panel">${m.thumb ? `<img src="${m.thumb}" alt="">` : ''}<div><b>${m.title}</b><span class="sp-muted">${m.artist}</span></div></div>` : ''}
      <div class="sb-hint">${t('standby.close')}</div></div>`;
  };
  const close = async () => { const x = await W(); x ? x.w.destroy() : window.close(); };
  root.addEventListener('click', close);
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  const poll = async () => { const m = await api.mediaState(!st.media).catch(() => null); st.media = m?.title ? { ...m, thumb: m.thumb || st.media?.thumb } : null; };
  draw(); poll().then(draw);
  setInterval(draw, 1000);
  setInterval(poll, 5000);
  return () => draw();
}


// ------------------------------------------------------------ launcher
/** Scores how well `q` matches `s`: prefix > word start > in order. */
export function fuzzy(q, s) {
  q = q.toLowerCase(); s = s.toLowerCase();
  if (!q) return 1;
  if (s.startsWith(q)) return 100 - s.length / 100;
  const i = s.indexOf(q);
  if (i > 0) return (/[\s\-_.]/.test(s[i - 1]) ? 80 : 60) - i / 100;
  let j = 0, gaps = 0, last = -1;
  for (let k = 0; k < s.length && j < q.length; k++) {
    if (s[k] === q[j]) { if (last >= 0) gaps += k - last - 1; last = k; j++; }
  }
  return j === q.length ? 40 - Math.min(30, gaps) : 0;
}

function launcher(root) {
  const close = async () => { const x = await W(); x ? x.w.destroy() : window.close(); };
  const cmds = [
    { kind: 'cmd', name: t('ln.studio'), ic: 'sailboat', run: () => emit('open-studio') },
    { kind: 'cmd', name: t('ln.themes'), ic: 'palette', run: () => emit('studio-page', 'themes') },
    { kind: 'cmd', name: t('ln.wallpaper'), ic: 'image', run: () => emit('studio-page', 'wallpaper') },
    { kind: 'cmd', name: t('ln.shuffle'), ic: 'shuffle', run: () => emit('shuffle-theme') },
    { kind: 'cmd', name: t('ln.standby'), ic: 'alarm-clock', run: () => emit('open-standby') },
    { kind: 'cmd', name: t('ln.icons'), ic: 'layout-grid', run: async () => api.desktopIconsSet(!(await api.desktopIconsGet())) },
    { kind: 'cmd', name: t('ln.dark'), ic: 'moon', run: async () => { const s = await api.sysStats(); await api.applySystem({ dark: !s.dark }); } },
    { kind: 'cmd', name: t('ln.overlays'), ic: 'eye-off', run: () => emit('tray-action', 'toggle-overlays') },
  ];
  const themes = store.allThemes().map((th) => ({ kind: 'theme', name: th.name, ic: th.live ? 'play' : 'palette', id: th.id, run: () => emit('apply-theme', th.id) }));
  let apps = [];
  let q = '', sel = 0, results = [];
  const icons = new Map();
  const search = () => {
    if (!q) results = [...cmds, ...apps.slice(0, 12)];
    else {
      results = [...cmds, ...apps, ...themes].map((it) => { const f = fuzzy(q, it.name); return { it, s: f && f + (it.kind === 'cmd' ? 1 : 0) }; })
        .filter((r) => r.s > 0).sort((a, b) => b.s - a.s).slice(0, 40).map((r) => r.it);
    }
    sel = Math.min(sel, Math.max(0, results.length - 1));
  };
  const list = () => (results.length ? results.map((it, i) => `<button class="ln-it ${i === sel ? 'sel' : ''}" data-i="${i}">
      <span class="ic">${it.kind === 'app' && icons.get(it.path) ? `<img src="${icons.get(it.path)}" alt="">` : icon(it.ic || 'app-window', 16)}</span>
      <b>${esc(it.name)}</b><small>${esc(t('ln.kind.' + it.kind))}</small></button>`).join('')
    : `<div class="ln-empty">${esc(t('ln.none'))}</div>`);
  root.innerHTML = `<div class="launcher sp-panel"><label class="ln-in">${icon('search', 20)}<input spellcheck="false" placeholder="${esc(t('ln.placeholder'))}"><kbd>Esc</kbd></label><div class="ln-list"></div></div>`;
  const inp = root.querySelector('input');
  const box = root.querySelector('.ln-list');
  const paint = () => {
    box.innerHTML = list();
    box.querySelectorAll('.ln-it').forEach((b) => {
      b.addEventListener('click', () => run(results[+b.dataset.i]));
      b.addEventListener('mousemove', () => { if (sel !== +b.dataset.i) { sel = +b.dataset.i; paint(); } });
    });
    box.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
    // Load icons for the visible apps, a few at a time.
    results.filter((it) => it.kind === 'app' && !icons.has(it.path)).slice(0, 10).forEach((it) => {
      icons.set(it.path, null);
      api.fileIcon(it.path).then((src) => { icons.set(it.path, src); if (src) paint(); }).catch(() => {});
    });
  };
  const run = async (it) => {
    if (!it) return;
    try { await (it.kind === 'app' ? api.launch(it.path) : it.run()); } catch { /* ignore */ }
    setTimeout(close, 60);
  };
  inp.addEventListener('input', () => { q = inp.value.trim(); sel = 0; search(); paint(); });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowDown') { sel = Math.min(results.length - 1, sel + 1); paint(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); paint(); e.preventDefault(); }
    else if (e.key === 'Enter') run(results[sel]);
  });
  window.addEventListener('blur', () => setTimeout(() => { if (isTauri && !document.hasFocus()) close(); }, 150));
  api.startMenuApps().then((a) => { apps = (a || []).map((x) => ({ kind: 'app', name: x.name, path: x.path })); search(); paint(); }).catch(() => {});
  search(); paint();
  setTimeout(() => inp.focus(), 50);
}
