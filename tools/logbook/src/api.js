// Backend bridge. Inside GlassAI every call goes to the Linux backend (electron/tools/logbook.js)
// through window.glassTool. In a plain browser a clearly labelled, in-memory simulation is used instead.
import { demo } from './demo.js';
import { dialog, toast, esc } from './ui.js';

export const isGlass = typeof window !== 'undefined' && !!window.glassTool;
export const isTauri = isGlass; // name kept for the vendored pages: "real backend present"
const call = (cmd, args = {}) => (isGlass ? window.glassTool.invoke(cmd, args) : demo.call(cmd, args));

// Filled once at boot (see main.js). `dconf` is false when the dconf CLI is missing ("dconf yok").
export const appInfo = { platform: '', registry: false, elevated: false, dconf: false, dconfMessage: '', hives: [] };

export const api = {
  info: () => call('app_info'),
  registryRead: (path) => call('registry_read', { path }),
  registryWrite: (path, name, kind, data, confirmCritical = false) => call('registry_write', { path, name, kind, data, confirmCritical }),
  registryDelete: (path, name, confirmCritical = false) => call('registry_delete', { path, name, confirmCritical }),
  registryExport: (path) => call('registry_export', { path }),
  registryBackups: () => call('registry_backups'),
  registryRestore: (file, confirmCritical = false) => call('registry_restore', { file, confirmCritical }),
  backupText: (file) => call('backup_text', { file }),
  auditLog: () => call('audit_log'),
  regImport: (text) => call('reg_import', { text }),
  saveReport: (name, content) => call('save_report', { name, content }),
  relaunchElevated: () => call('relaunch_elevated'),
};

export const errText = (e) => String(e?.message ?? e ?? 'Unknown error');

/**
 * Run a guarded registry change. The backend answers with coded errors:
 *  ELEVATION_REQUIRED: → offer the UAC restart
 *  CONFIRM_CRITICAL:   → ask the user once more, then retry with confirmCritical = true
 * Returns the backend result, or null if the change did not happen.
 */
export async function guarded(op, what) {
  try {
    return await op(false);
  } catch (e) {
    const msg = errText(e);
    if (msg.startsWith('ELEVATION_REQUIRED')) { await askElevation(); return null; }
    if (msg.startsWith('DCONF_MISSING')) { toast(msg.replace(/^DCONF_MISSING:\s*/, ''), 'bad', 9000); return null; }
    if (msg.startsWith('CONFIRM_CRITICAL')) {
      const ok = await dialog({
        title: 'System-critical area',
        danger: true,
        confirm: 'I understand, apply the change',
        body: `<p>${esc(msg.replace(/^CONFIRM_CRITICAL:\s*/, ''))}</p><p>${esc(what)}</p><p>A dconf dump backup is still created first and can be restored from the Backups page.</p>`,
      });
      if (!ok) return null;
      try { return await op(true); } catch (e2) { toast(errText(e2), 'bad', 9000); return null; }
    }
    toast(msg, 'bad', 9000);
    return null;
  }
}

export async function askElevation() {
  if (isGlass) { toast('dconf is per-user — Logbook never needs administrator rights.', 'info', 6000); return; }
  const ok = await dialog({
    title: 'Administrator rights required',
    body: '<p>This change is outside HKEY_CURRENT_USER and needs administrator rights.</p><p>Restart Logbook as administrator? Windows will show a UAC consent prompt — nothing is elevated silently.</p>',
    confirm: 'Restart as administrator',
  });
  if (!ok) return;
  try { await api.relaunchElevated(); } catch (e) { toast(errText(e), 'warn', 7000); }
}

export async function exportFile(name, content, mime = 'text/plain') {
  if (isTauri) {
    try {
      const p = await api.saveReport(name, content);
      toast(`Saved to ${p}`, 'good', 6000);
    } catch (e) { toast(errText(e), 'bad', 8000); }
  } else {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: mime }));
    a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
}
window.addEventListener('pb:export', (e) => exportFile(e.detail.name, e.detail.content));
