// Backend calls. Inside GlassAI every call goes to electron/tools/spinnaker.js
// through window.glassTool (the Tauri bridge of the Windows app is gone).
// In a plain browser (vite dev) every call falls back to harmless demo data
// so the UI can still be developed.
const host = typeof window !== 'undefined' ? window.glassTool : null;

/** True when a real backend is present (GlassAI). Kept under the old name. */
export const isTauri = !!host;
export const isGlass = !!host;

async function inv(cmd, args) {
  if (!host) return demo(cmd, args);
  return host.invoke(cmd, args || {});
}

function demo(cmd) {
  switch (cmd) {
    case 'config_get': return JSON.parse(localStorage.getItem('sp-config') || 'null');
    case 'config_set': return null;
    case 'work_area': return { x: 0, y: 0, w: 1920, h: 1032, screenW: 1920, screenH: 1080 };
    case 'sys_stats': return { cpu: 12 + Math.random() * 20, memUsed: 7.1e9, memTotal: 16e9, uptime: 93000, dark: true };
    case 'media_state': return { title: 'Northern Lights', artist: 'Open Sea Ensemble', playing: true, position: 74, duration: 212, thumb: null };
    case 'backup_info': return { exists: false };
    case 'volume_get': return { level: 0.42, muted: false };
    case 'fullscreen_active': return false;
    case 'apply_system': return { wallpaper: 'ok', mode: 'ok', accent: 'ok' };
    default: return null;
  }
}

export const api = {
  configGet: () => inv('config_get'),
  configSet: (value) => inv('config_set', { value }),
  applySystem: (req) => inv('apply_system', { req }),
  setWallpaperFile: (path, style) => inv('set_wallpaper_file', { path, style }),
  backupInfo: () => inv('backup_info'),
  backupCreate: () => inv('backup_create'),
  backupRestore: () => inv('backup_restore'),
  workArea: () => inv('work_area'),
  sysStats: () => inv('sys_stats'),
  launch: (path) => (host && /^https?:\/\//.test(path) ? host.openExternal(path) : inv('launch', { path })),
  mediaState: (withThumb) => inv('media_state', { withThumb }),
  mediaControl: (action) => inv('media_control', { action }),
  downloadPhoto: (url, width) => inv('download_photo', { url, width }),
  downloadVideo: (url, id) => inv('download_video', { url, id }),
  httpGet: (url) => (host ? inv('http_get', { url }) : fetch(url).then((r) => r.text())),
  bundledWallpaper: () => Promise.resolve(null), // the 325 MB photo pack is not shipped with GlassAI
  fullscreenActive: () => inv('fullscreen_active'),
  volumeGet: () => inv('volume_get'),
  volumeSet: (level, muted) => inv('volume_set', { level, muted }),
  /** Native file picker (replaces @tauri-apps/plugin-dialog). */
  startup: () => inv('startup'),
  pickFile: (filters) => inv('pick_file', { filters }),
  /** Desktop module windows (clock, widgets, weather, standby), see overlays.js. */
  overlaySync: (wants) => inv('overlay_sync', { wants }),
  overlayWin: (op, args = {}) => inv('overlay_win', { op, ...args }),
  // Windows-only features: GlassAI has its own panel, window frames and session.
  taskbarGet: () => Promise.resolve({ alignLeft: false, autohide: false }),
  taskbarSet: () => Promise.reject(new Error('GlassAI')),
  desktopIconsGet: () => Promise.resolve(true),
  desktopIconsSet: () => Promise.resolve(null),
  windowStyle: () => Promise.resolve(null),
  fileIcon: () => Promise.resolve(null),
  startMenuApps: () => Promise.resolve([]),
  dockActivate: () => Promise.resolve(null),
  taskbarShape: () => Promise.resolve(null),
  pinToDesktop: () => Promise.resolve(null),
  refreshWallpaper: () => Promise.resolve(null),
};

/** file:// URL for a local path (replaces Tauri's convertFileSrc). */
export const fileSrc = (p) => 'file://' + String(p).split('/').map(encodeURIComponent).join('/');

export async function listen(name, fn) {
  if (!host) return () => {};
  return host.on(name, fn);
}

/** Event to the other SPINNAKER windows (studio and desktop modules). */
export async function emit(name, payload) {
  if (!host) return;
  return inv('emit', { name, payload });
}
