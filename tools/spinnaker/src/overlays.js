// Creates, places and removes the desktop module windows. Runs in the studio
// window. GlassAI port: the windows are made by the backend
// (electron/tools/spinnaker.js, overlay_sync). The dock, the dynamic island
// and the launcher overlap GlassAI's own panel, top bar and start menu, so
// they are off under GlassAI. The animated wallpaper is not a separate window
// either: GlassAI's desktop layer shows a still of the scene instead.
import { isTauri, api } from './api.js';
import { sourceFor } from './photos.js';
import { WIDGETS } from './deskwidgets.js';
import { findTheme } from './store.js';

/** Modules GlassAI provides itself (or that need a Windows shell). */
export const GLASS_DISABLED = new Set(['dock', 'island', 'launcher', 'live']);

/** Taskbar cut-out for the applied theme: GlassAI has its own panel. */
export function taskbarSpec() {
  return null;
}

function clockSize(theme) {
  return { stack: [360, 360], big: [620, 260], serif: [560, 240], mono: [400, 230], pixel: [380, 200], card: [440, 200], ring: [310, 310], paper: [380, 220], cat: [400, 360] }[theme.clock] || [420, 300];
}

/** Logical geometry {x,y,w,h} of a module on the primary work area. */
export function geometry(name, cfg, wa, dpr = 1) {
  const L = { x: wa.x / dpr, y: wa.y / dpr, w: wa.w / dpr, h: wa.h / dpr };
  const m = cfg.modules[name] || {};
  if (name === 'clock') {
    const [w, h] = clockSize(cfg.theme);
    return { x: m.x ?? L.x + (L.w - w) / 2, y: m.y ?? L.y + L.h * 0.3 - h / 2, w, h };
  }
  // Left column starts below GlassAI's desktop shortcuts.
  if (name === 'widgets') return { x: m.x ?? L.x + L.w - 330, y: m.y ?? L.y + 90, w: 300, h: 620 };
  if (name === 'weather') return { x: m.x ?? L.x + L.w - 470, y: m.y ?? L.y + L.h - 320, w: 440, h: 290 };
  return { x: 0, y: 0, w: 300, h: 300 };
}

export async function syncOverlays(cfg, visible = true) {
  if (!isTauri) return;
  const wa = await api.workArea();
  const wants = [];
  for (const name of ['clock', 'widgets', 'weather']) {
    if (!visible || !cfg.modules[name]?.on) continue;
    const g = geometry(name, cfg, wa);
    wants.push({ label: name, query: { w: name }, ...g, resize: name !== 'clock', click: !!cfg.layoutUnlocked });
  }
  if (visible) {
    let row = 0;
    for (const w of (cfg.deskWidgets || []).filter((x) => WIDGETS[x.type])) {
      const [ww, wh] = WIDGETS[w.type].size;
      const x = w.x ?? wa.x + wa.w - ww - 120 - Math.floor(row / 3) * (ww + 16);
      const y = w.y ?? wa.y + 90 + (row % 3) * 300;
      row++;
      wants.push({ label: `dw-${w.id}`, query: { w: 'dw', id: w.id }, x, y, w: ww, h: wh, resize: false, keep: true, click: true });
    }
  }
  await api.overlaySync(wants).catch((e) => console.warn('overlays', e));
}

/** True when the applied theme's wallpaper is an animated scene. */
export function liveWanted(cfg) {
  const th = cfg.theme;
  if (!th || cfg.applied !== th.id || cfg.modules.live?.on === false) return false;
  return !!cfg.weatherWall || /^(live|video):/.test(sourceFor(cfg, th));
}

/** Ctrl+Alt+Space launcher: GlassAI has its own start menu and search bar. */
export async function openLauncher() {}

export async function openStandby() {
  if (!isTauri) return;
  await api.overlayWin('standby').catch((e) => console.warn('standby', e));
}

export { findTheme };
