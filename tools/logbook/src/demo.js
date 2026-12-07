// Browser preview ONLY (npm run dev). The desktop build never uses this file.
// A tiny in-memory registry so the UI can be tried without Windows; every result
// is marked [simulated] and the top bar shows a permanent "SIMULATED DATA" badge.

const K = (path, subkeys, values) => ({ path, subkeys, values });
const sz = (name, s) => ({ name, kind: 'REG_SZ', data: s, display: s, size: (s.length + 1) * 2, binary: false });
const dw = (name, n) => ({ name, kind: 'REG_DWORD', data: String(n), display: `0x${n.toString(16).padStart(8, '0')} (${n})`, size: 4, binary: false });

const tree = new Map([
  K('HKEY_CLASSES_ROOT', ['.txt', 'txtfile'], []),
  K('HKEY_CURRENT_USER', ['Control Panel', 'Environment', 'Software'], []),
  K('HKEY_CURRENT_USER\\Software', ['Logbook', 'Microsoft'], []),
  K('HKEY_CURRENT_USER\\Software\\Logbook', [], [sz('', 'Simulated key'), dw('Count', 10), sz('Theme', 'dark')]),
  K('HKEY_CURRENT_USER\\Environment', [], [sz('TEMP', '%USERPROFILE%\\AppData\\Local\\Temp')]),
  K('HKEY_LOCAL_MACHINE', ['SAM', 'SECURITY', 'SOFTWARE', 'SYSTEM'], []),
  K('HKEY_LOCAL_MACHINE\\SOFTWARE', ['Microsoft', 'Policies'], []),
  K('HKEY_LOCAL_MACHINE\\SYSTEM', ['CurrentControlSet'], []),
  K('HKEY_USERS', ['.DEFAULT'], []),
  K('HKEY_CURRENT_CONFIG', ['Software', 'System'], []),
].map((k) => [k.path.toUpperCase(), k]));

const ALIASES = { HKCR: 'HKEY_CLASSES_ROOT', HKCU: 'HKEY_CURRENT_USER', HKLM: 'HKEY_LOCAL_MACHINE', HKU: 'HKEY_USERS', HKCC: 'HKEY_CURRENT_CONFIG' };
function canon(p) {
  const parts = String(p || '').replace(/\//g, '\\').replace(/^computer\\/i, '').split('\\').filter(Boolean);
  if (!parts.length) throw 'Empty registry path';
  const h = ALIASES[parts[0].toUpperCase()] || parts[0].toUpperCase();
  if (!Object.values(ALIASES).includes(h)) throw `Unknown hive “${parts[0]}”. Use HKCR, HKCU, HKLM, HKU or HKCC.`;
  return [h, ...parts.slice(1)].join('\\');
}
const blocked = (c) => /^HKEY_LOCAL_MACHINE\\(SAM|SECURITY|BCD00000000)(\\|$)/i.test(c);
const critical = (c) => /^HKEY_LOCAL_MACHINE\\(SYSTEM|SOFTWARE\\Policies)(\\|$)/i.test(c);
const backups = [];
const log = [];
const audit = (action, args, message) => log.unshift({ ts: Date.now() / 1000, action, args, ok: true, message: `[simulated] ${message}`, elevated: false, user: 'demo' });

export const demo = {
  async call(cmd, args = {}) {
    await new Promise((r) => setTimeout(r, 120));
    switch (cmd) {
      case 'app_info':
        return { name: 'Logbook Registry Editor', version: 'preview', platform: 'browser', registry: true, elevated: false, hostname: 'browser-preview', os: 'simulated', user: 'demo' };
      case 'registry_read': {
        const c = canon(args.path);
        if (blocked(c)) return { path: c, values: [], subkeys: [], errors: [], blocked: true, message: 'Protected area (SAM / SECURITY / BCD): Logbook neither reads nor modifies it.' };
        const k = tree.get(c.toUpperCase());
        if (!k) throw `${c} does not exist`;
        return { path: k.path, values: k.values, subkeys: k.subkeys, errors: [], blocked: false, critical: critical(c), needsAdmin: !c.startsWith('HKEY_CURRENT_USER') };
      }
      case 'registry_write':
      case 'registry_delete': {
        const c = canon(args.path);
        if (blocked(c)) throw `${c} is protected: SAM, SECURITY and BCD are read-only by policy`;
        if (!c.startsWith('HKEY_CURRENT_USER')) throw 'ELEVATION_REQUIRED: changes outside HKEY_CURRENT_USER need administrator rights';
        const k = tree.get(c.toUpperCase());
        if (!k) throw `${c} does not exist`;
        const file = `simulated-${Date.now()}.reg`;
        backups.unshift({ file, size: 120, ts: Date.now() / 1000 });
        const i = k.values.findIndex((v) => v.name === args.name);
        if (cmd === 'registry_delete') {
          if (i < 0) throw `Value ${args.name || '(Default)'} does not exist under ${c}`;
          k.values.splice(i, 1);
          audit('registry.delete', { path: c, name: args.name }, 'Value deleted');
          return { ok: true, message: `[simulated] ${args.name || '(Default)'} deleted under ${c}`, backup: file };
        }
        const v = args.kind === 'REG_DWORD' ? dw(args.name, Number(args.data) >>> 0) : { ...sz(args.name, args.data), kind: args.kind };
        if (i < 0) k.values.push(v); else k.values[i] = v;
        audit('registry.write', { path: c, name: args.name, kind: args.kind, data: args.data }, 'Value saved');
        return { ok: true, message: `[simulated] ${args.name || '(Default)'} saved under ${c}`, backup: file };
      }
      case 'registry_export': {
        const c = canon(args.path);
        const k = tree.get(c.toUpperCase());
        if (!k) throw `${c} does not exist`;
        const q = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
        return `Windows Registry Editor Version 5.00\r\n\r\n; simulated browser-preview export\r\n[${k.path}]\r\n` + k.values.map((v) => `${v.name ? q(v.name) : '@'}=${v.kind === 'REG_DWORD' ? `dword:${(Number(v.data) >>> 0).toString(16).padStart(8, '0')}` : q(v.data)}`).join('\r\n') + '\r\n';
      }
      case 'registry_backups': return backups;
      case 'registry_restore': return { ok: true, message: `[simulated] Nothing is restored in the browser preview (${args.file})` };
      case 'backup_text': return `; [simulated] ${args.file}\r\n`;
      case 'audit_log': return log;
      case 'reg_import': {
        const text = String(args.text || '').replace(/^\uFEFF/, '');
        const first = text.split(/\r?\n/).find((l) => l.trim());
        if (!first || !/^(Windows Registry Editor Version 5\.00|REGEDIT4)$/i.test(first.trim())) throw 'Not a registry file: the first line must be “Windows Registry Editor Version 5.00” or “REGEDIT4”';
        const keys = [...text.matchAll(/^\[(-?)([^\]]+)\]/gm)].map((m) => ({ path: m[2], deleted: !!m[1], values: [] }));
        return { ok: true, legacy: /^REGEDIT4/i.test(first.trim()), ops: keys.length, keys, errors: [{ line: 0, message: '[simulated] the browser preview only lists keys; the desktop app decodes every value' }] };
      }
      case 'save_report': return args.name;
      case 'relaunch_elevated': throw '[simulated] No UAC in the browser preview';
      default: throw new Error(`Unknown command ${cmd}`);
    }
  },
};
