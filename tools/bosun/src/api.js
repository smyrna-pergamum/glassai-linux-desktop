// Backend bridge. Under GlassAI every call goes to electron/tools/bosun.js through
// window.glassTool (preload-tool.js). In a plain browser a clearly labelled demo dataset is used.
import { dialog, toast, esc } from './ui.js';

const GT = typeof window !== 'undefined' ? window.glassTool : null;
/** True when a native backend is available (name kept from the Tauri app). */
export const isTauri = !!GT;
export const isGlassAI = !!GT;
async function invoke(cmd, args) {
  return GT.invoke(cmd, args);
}
let _demo;
async function demoCall(cmd, args) {
  if (!_demo) _demo = (await import('./demo.js')).demo;
  return _demo.call(cmd, args);
}
const call = (cmd, args = {}) => (isTauri ? invoke(cmd, args) : demoCall(cmd, args));

let snap = null;
let pending = null;

export const api = {
  info: () => call('app_info'),
  audit: () => call('audit_log'),
  saveReport: (name, content) => call('save_report', { name, content }),
  relaunchElevated: () => call('relaunch_elevated'),

  /** The current device snapshot; `force` re-reads the system. */
  async snapshot(force = false) {
    if (snap && !force) return snap;
    if (!pending) {
      pending = call('snapshot').then((s) => { snap = index(s); return snap; }).finally(() => { pending = null; });
    }
    return pending;
  },
  get cached() { return snap; },

  /**
   * Runs a state-changing action after a confirmation dialog that states the impact.
   * ELEVATION_REQUIRED errors offer a UAC relaunch instead of failing silently.
   */
  async act(kind, id, { title, body = '', impact = '', danger = false, confirm = 'Apply' } = {}) {
    const ok = await dialog({
      title, danger, confirm, impact,
      body: `${body}<div class="act-meta"><code>${esc(kind)}</code><span class="tag warn">Requires administrator</span><span class="tag muted">Recorded in activity log</span></div>`,
    });
    if (!ok) return null;
    try {
      const r = await call('action', { kind, id });
      toast(r?.message || 'Done', 'good');
      return r;
    } catch (e) {
      const msg = String(e?.message || e);
      if (msg.includes('ELEVATION_REQUIRED')) { await askElevation(); return null; }
      toast(msg, 'bad', 7000);
      return null;
    }
  },
};

/** Adds lookup maps used by every view: byId, children, classes, drivers. */
function index(s) {
  const byId = new Map();
  const children = new Map();
  for (const d of s.devices) byId.set(d.id, d);
  for (const d of s.devices) {
    const p = d.parent && byId.has(d.parent) ? d.parent : null;
    if (!p) continue;
    if (!children.has(p)) children.set(p, []);
    children.get(p).push(d);
  }
  for (const list of children.values()) list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const root = s.devices.find((d) => !d.parent) || s.devices[0];
  return { ...s, byId, children, root };
}

export async function askElevation() {
  const ok = await dialog({
    title: 'Administrator rights required',
    body: snap?.platform === 'linux'
      ? '<p>Changing a device\'s state needs root. Bosun asks through polkit (pkexec) for each change: the request was cancelled, or no polkit authentication agent is running in this session.</p>'
      : '<p>Changing a device\'s state needs administrator rights. Bosun is running with standard privileges.</p><p>Restart Bosun as administrator? Windows shows a UAC consent prompt — nothing is elevated silently.</p>',
    confirm: 'Restart as administrator',
  });
  if (!ok) return;
  try { await api.relaunchElevated(); } catch (e) { toast(String(e), 'warn'); }
}

export async function exportFile(name, content) {
  if (isTauri) {
    const p = await api.saveReport(name, content);
    toast(`Saved to ${p}`, 'good', 6000);
  } else {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: 'text/plain' }));
    a.download = name; a.click(); URL.revokeObjectURL(a.href);
  }
}
window.addEventListener('pb:export', (e) => exportFile(e.detail.name, e.detail.content));
