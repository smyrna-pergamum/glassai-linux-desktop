import { api, appInfo, isTauri, guarded, errText, exportFile } from '../api.js';
import { esc, icon, toast, dialog, drawer, panel, table, tag, empty, date } from '../ui.js';

// GlassAI port: the store is dconf (GVariant values) plus GlassAI's own settings hive.
// The browser preview (no window.glassTool) still talks to the simulated Windows registry in demo.js.
const WIN_HIVES = [['HKEY_CLASSES_ROOT', 'HKCR'], ['HKEY_CURRENT_USER', 'HKCU'], ['HKEY_LOCAL_MACHINE', 'HKLM'], ['HKEY_USERS', 'HKU'], ['HKEY_CURRENT_CONFIG', 'HKCC']];
const KINDS = isTauri ? ['string', 'boolean', 'int32', 'uint32', 'int64', 'double', 'gvariant'] : ['REG_SZ', 'REG_EXPAND_SZ', 'REG_MULTI_SZ', 'REG_DWORD', 'REG_QWORD', 'REG_BINARY'];
const HINT = {
  string: 'Text, entered without quotes.',
  boolean: 'true or false.',
  int32: 'Signed 32-bit integer (-2147483648 – 2147483647).',
  uint32: 'Unsigned 32-bit integer (0 – 4294967295).',
  int64: 'Signed 64-bit integer.',
  double: 'Floating-point number, e.g. 1.5.',
  gvariant: "Any GVariant text: ['a', 'b'], (1, 'x'), {'k': <1>}, @as [] …",
  REG_SZ: 'Text.',
  REG_EXPAND_SZ: 'Text with %VARIABLES% that Windows expands.',
  REG_MULTI_SZ: 'One string per line; empty lines are not allowed.',
  REG_DWORD: 'Unsigned 32-bit number, decimal or 0x hex (0 – 4294967295).',
  REG_QWORD: 'Unsigned 64-bit number, decimal or 0x hex.',
  REG_BINARY: 'Hex bytes, e.g. "de ad be ef".',
};
const isStorePath = (p) => p.startsWith('/') || p.startsWith('glassai:');
const vname = (n) => (n ? n : '(Default)');
const hiveLabel = (h) => (h.startsWith('glassai:') ? 'GlassAI' : h);
/** Parent directory: `/org/gnome/` → `/org/`; registry paths use backslashes. */
const parentOf = (p) => {
  if (!isStorePath(p)) return p.includes('\\') ? p.slice(0, p.lastIndexOf('\\')) : null;
  const pre = p.startsWith('glassai:') ? 'glassai:' : '';
  const rest = p.slice(pre.length).replace(/\/$/, '');
  if (!rest) return null;
  return pre + rest.slice(0, rest.lastIndexOf('/') + 1);
};
const childOf = (p, sub) => (isStorePath(p) ? `${p}${sub}/` : `${p}\\${sub}`);
const leafOf = (p) => (isStorePath(p) ? p.replace(/\/$/, '').split('/').pop() || p : p.split('\\').pop());
/** Values of kinds without their own editor (string[], tuple, dict …) are edited as GVariant text. */
const editKind = (v) => (KINDS.includes(v.kind) ? v.kind : isTauri ? 'gvariant' : v.kind);

/** Open a `dconf dump` keyfile (or, in the browser preview, a .reg file) and show it read-only. */
export function openRegFile() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = isTauri ? '.dconf,.ini,.txt,.conf,text/plain' : '.reg,text/plain';
  input.onchange = async () => {
    const f = input.files?.[0];
    if (!f) return;
    if (f.size > 32 * 1024 * 1024) { toast('File is larger than 32 MB', 'bad'); return; }
    const buf = new Uint8Array(await f.arrayBuffer());
    const text = buf[0] === 0xff && buf[1] === 0xfe ? new TextDecoder('utf-16le').decode(buf.subarray(2)) : new TextDecoder('utf-8').decode(buf);
    try {
      showRegFile(f.name, await api.regImport(text));
    } catch (e) { toast(errText(e), 'bad', 9000); }
  };
  input.click();
}

function showRegFile(name, r) {
  const keys = r.keys || [];
  const errs = r.errors || [];
  const fmt = isTauri ? 'Format: dconf keyfile ([section] + key=GVariant).' : r.legacy ? 'Format: REGEDIT4 (legacy).' : 'Format: Version 5.00.';
  const html = `
    <div class="callout">${icon('info')}<div><b>Read-only offline view</b><small>Nothing from this file is written. ${fmt} ${keys.length} section(s). Sections are relative to the directory the dump was taken from.</small></div></div>
    ${errs.length ? `<h4>Problems (${errs.length})</h4><div class="list">${errs.map((e) => `<div class="li"><b>${e.line ? `Line ${esc(e.line)}` : 'Value'}</b><small>${esc(e.message)}</small></div>`).join('')}</div>` : ''}
    ${keys.map((k) => `<h4 class="mono">${k.deleted ? '<span class="bad-t">DELETE KEY</span> ' : ''}[${esc(k.path)}]</h4>
      ${k.values.length ? `<dl class="kv">${k.values.map((v) => `<dt class="mono">${esc(vname(v.name))}</dt><dd>${tag(v.kind, v.kind === '(delete)' ? 'bad' : 'info')} <span class="mono">${esc(v.display)}</span></dd>`).join('')}</dl>` : '<div class="faint small">No values</div>'}`).join('')}`;
  drawer(name, html, { sub: isTauri ? 'dconf dump' : '.reg file', wide: true });
}

export async function registry(root, params = {}) {
  if (!isTauri && !appInfo.registry) return unsupported(root);
  const hives = isTauri ? (appInfo.hives || []).map((h) => [h, hiveLabel(h)]) : WIN_HIVES;
  const fallback = isTauri ? (appInfo.dconf ? (hives.find(([h]) => h === '/org/')?.[0] || hives[0]?.[0]) : 'glassai:/') : 'HKEY_CURRENT_USER\\Software';
  let path = params.path || sessionStorage.getItem('lb-path') || fallback || '/';
  if (isTauri && !isStorePath(path)) path = fallback || '/';
  root.innerHTML = `
    ${isTauri && !appInfo.dconf ? `<div class="callout bad">${icon('alert')}<div><b>dconf yok</b><small>${esc(appInfo.dconfMessage || 'The dconf command is not available.')} Only the GlassAI settings hive can be edited until it is installed.</small></div></div>` : ''}
    <div class="toolbar-row">
      <form class="path-input grow" id="pathForm">${icon('folder')}<input id="pathBox" spellcheck="false" autocomplete="off" aria-label="${isTauri ? 'dconf path' : 'Registry path'}" /><button class="btn ghost sm" type="submit">Go</button></form>
      <button class="btn sm" id="upBtn" title="Parent directory">↑ Up</button>
      <div class="chips">${hives.map(([h, s]) => `<button class="btn ghost sm" data-hive="${esc(h)}" title="${esc(h)}">${esc(s)}</button>`).join('')}</div>
    </div>
    <div id="regNote"></div>
    <div class="grid g-1-2">
      <div id="regKeys"></div>
      <div id="regVals"></div>
    </div>`;
  const $r = (s) => root.querySelector(s);
  const keysHost = $r('#regKeys');
  const valsHost = $r('#regVals');
  let current = null;
  const backupWord = isTauri ? 'dconf dump' : '.reg';

  valsHost.innerHTML = panel('Values', '<div id="valTbl"></div>', {
    sub: '<span id="valSub"></span>',
    tools: `<button class="btn ghost sm" data-act="new">${icon('plus')} New value</button>
      <button class="btn ghost sm" data-act="export">${icon('download')} ${isTauri ? 'Export dump' : 'Export .reg'}</button>
      <button class="btn ghost sm" data-act="open">${icon('file')} ${isTauri ? 'Open dump file' : 'Open .reg file'}</button>`,
  });
  const tbl = table(valsHost.querySelector('#valTbl'), {
    pageSize: 300,
    exportName: isTauri ? 'dconf-values' : 'registry-values',
    emptyText: isTauri ? 'This directory has no values' : 'This key has no values',
    columns: [
      { key: 'name', label: isTauri ? 'Key' : 'Name', render: (v) => `<span class="pname"><i class="pico">${v.name ? esc(v.name[0].toUpperCase()) : '@'}</i><b>${esc(vname(v.name))}</b></span>` },
      { key: 'kind', label: isTauri ? 'GVariant type' : 'Type', render: (v) => tag(v.kind, v.secret ? 'warn' : 'info') },
      { key: 'display', label: isTauri ? 'Value' : 'Data', render: (v) => `<span class="mono">${esc(v.display)}</span>` },
      { key: 'size', label: 'Bytes', align: 'r', render: (v) => String(v.size ?? 0) },
    ],
    rowActions: (v) => [
      { label: 'Modify…', icon: 'edit', run: () => editValue(v) },
      { label: isTauri ? 'Copy value' : 'Copy data', icon: 'copy', disabled: !!v.secret, run: () => navigator.clipboard?.writeText(v.data ?? '').then(() => toast('Copied', 'good')) },
      '-',
      { label: isTauri ? (current?.hive === 'glassai' ? 'Reset to default…' : 'Reset (delete)…') : 'Delete…', icon: 'trash', danger: true, run: () => delValue(v) },
    ],
    onRow: (v) => editValue(v),
  });

  const paint = async (p) => {
    $r('#pathBox').value = p;
    keysHost.innerHTML = panel(isTauri ? 'Directories' : 'Keys', '<div class="page-loading"><i></i><i></i><i></i></div>');
    let data;
    try {
      data = await api.registryRead(p);
    } catch (e) {
      const msg = errText(e).replace(/^DCONF_MISSING:\s*/, '');
      keysHost.innerHTML = panel(isTauri ? 'Directories' : 'Keys', `<div class="err"><div><b>Could not open ${esc(p)}</b><br><small>${esc(msg)}</small></div></div>`);
      $r('#regNote').innerHTML = '';
      current = null; tbl.set([]); $r('#valSub').textContent = '';
      return;
    }
    current = data; path = data.path;
    sessionStorage.setItem('lb-path', path);
    $r('#pathBox').value = path;
    $r('#upBtn').disabled = !parentOf(path);
    $r('#valSub').textContent = path;
    root.querySelectorAll('[data-hive]').forEach((b) => b.classList.toggle('on', path.startsWith(b.dataset.hive)));
    const notes = [];
    if (data.blocked) notes.push(`<div class="callout bad">${icon('shield')}<div><b>Protected area</b><small>${esc(data.message)}</small></div></div>`);
    if (data.critical) notes.push(`<div class="callout warn">${icon('alert')}<div><b>${isTauri ? 'Critical area' : 'System-critical area'}</b><small>${isTauri ? (data.hive === 'glassai' ? 'These settings decide which programs GlassAI starts and what its system agent may do.' : 'Changes here can lock the screen, break sign-in or the desktop shell.') : 'Changes here can stop Windows from booting or signing in.'} Every change needs an extra confirmation and is backed up first.</small></div></div>`);
    if (data.hive === 'glassai') notes.push(`<div class="callout">${icon('info')}<div><b>GlassAI settings</b><small>Values from settings.json, shown as GVariant. Saving applies them to the running desktop immediately; “Reset” restores the built-in default. Secret values are never displayed.</small></div></div>`);
    if (data.needsAdmin && !appInfo.elevated && !data.blocked) notes.push(`<div class="callout">${icon('info')}<div><b>Read-only without administrator rights</b><small>Changes outside HKEY_CURRENT_USER need an elevated session (UAC restart from the sidebar).</small></div></div>`);
    if (data.errors?.length) notes.push(`<div class="callout warn">${icon('alert')}<div><b>${data.errors.length} entr${data.errors.length === 1 ? 'y' : 'ies'} could not be read</b><small>${data.errors.map(esc).join(' · ')}</small></div></div>`);
    $r('#regNote').innerHTML = notes.join('');
    const subs = data.subkeys || [];
    keysHost.innerHTML = panel(isTauri ? 'Directories' : 'Keys', subs.length
      ? `<div class="list">${subs.map((s, i) => `<button class="btn ghost sm full" style="justify-content:flex-start" data-sub="${i}">${icon('folder')}<span class="mono">${esc(s)}</span></button>`).join('')}</div>`
      : empty(isTauri ? 'No subdirectories' : 'No subkeys', data.blocked ? 'Protected area' : ''), { sub: `${subs.length} ${isTauri ? 'subdirectory(ies)' : 'subkey(s)'}` });
    keysHost.querySelectorAll('[data-sub]').forEach((b) => (b.onclick = () => paint(childOf(path, subs[+b.dataset.sub]))));
    tbl.set(data.values || []);
    valsHost.querySelector('[data-act="new"]').disabled = !!data.blocked || (isTauri && path === '/');
    valsHost.querySelector('[data-act="export"]').disabled = !!data.blocked;
  };

  const valueDialog = (v) => dialog({
    title: v ? `Modify ${vname(v.name)}` : `New value in ${leafOf(path)}`,
    form: true,
    confirm: v ? 'Save value' : 'Create value',
    impact: `<p>A ${backupWord} backup of the current state is written before the change${current?.critical ? `. This is a <b>${isTauri ? 'critical' : 'system-critical'}</b> area` : ''}.${isTauri ? '' : ' Changes outside HKEY_CURRENT_USER need administrator rights.'}</p>`,
    body: `<label class="field"><span>${isTauri ? 'Key name (letters, digits, - _ .)' : 'Name (leave empty for the default value)'}</span><input name="name" spellcheck="false" value="${esc(v ? v.name : '')}" ${v ? 'readonly' : ''} /></label>
      <label class="field"><span>Type</span><select name="kind">${KINDS.map((k) => `<option ${k === (v ? editKind(v) : KINDS[0]) ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
      <label class="field"><span>${isTauri ? 'Value' : 'Data'} — <i class="faint" id="kindHint">${esc(HINT[v ? editKind(v) : KINDS[0]] || '')}</i></span><textarea name="data" rows="5" spellcheck="false" ${v?.secret ? 'placeholder="(hidden — enter a new value to replace it)"' : ''}>${esc(v ? (KINDS.includes(v.kind) || !isTauri ? v.data : v.display) : '')}</textarea></label>`,
  });

  const save = async (name, kind, data) => {
    const r = await guarded((cc) => api.registryWrite(path, name, kind, data, cc), `${isTauri ? path + name : `${path}\\${vname(name)}`} = ${kind}`);
    if (r) { toast(`${r.message} · backup ${r.backup}`, 'good', 6000); paint(path); }
  };

  const editValue = async (v) => {
    if (current?.blocked) return;
    if (v && !isTauri && !KINDS.includes(v.kind)) { toast(`${v.kind} values can be viewed and exported but not edited here`, 'warn', 6000); return; }
    const pending = valueDialog(v);
    const sel = document.querySelector('#modal select[name="kind"]');
    if (sel) sel.onchange = () => { document.querySelector('#kindHint').textContent = HINT[sel.value] || ''; };
    const r = await pending;
    if (!r) return;
    if (v && r.kind !== editKind(v)) {
      const ok = await dialog({ title: 'Change the value type?', danger: true, confirm: `Change to ${r.kind}`, body: `<p><b>${esc(vname(v.name))}</b> is ${esc(v.kind)}. ${isTauri ? 'GSettings schemas reject values of the wrong type; the application may ignore or reset it.' : 'Programs that read it may expect the old type.'}</p>` });
      if (!ok) return;
    }
    await save(v ? v.name : r.name, r.kind, r.data ?? '');
  };

  const delValue = async (v) => {
    const glass = current?.hive === 'glassai';
    const verb = isTauri ? (glass ? 'Reset' : 'Reset') : 'Delete';
    const ok = await dialog({ title: `${verb} ${vname(v.name)}?`, danger: true, confirm: isTauri ? (glass ? 'Reset to default' : 'Reset value') : 'Delete value', impact: `<p>A ${backupWord} backup is written first; restore it from the Backups page.</p>`, body: `<p>${isTauri ? (glass ? 'Reset' : 'Reset (dconf reset)') : 'Delete'} <b>${esc(vname(v.name))}</b> (${esc(v.kind)}) ${isTauri ? 'in' : 'from'} <span class="mono">${esc(path)}</span>?${isTauri && !glass ? ' The application falls back to its schema default.' : ''}</p>` });
    if (!ok) return;
    const r = await guarded((cc) => api.registryDelete(path, v.name, cc), `${verb} ${isTauri ? path + v.name : `${path}\\${vname(v.name)}`}`);
    if (r) { toast(`${r.message} · backup ${r.backup}`, 'good', 6000); paint(path); }
  };

  valsHost.querySelector('[data-act="new"]').onclick = () => editValue(null);
  valsHost.querySelector('[data-act="open"]').onclick = openRegFile;
  valsHost.querySelector('[data-act="export"]').onclick = async () => {
    try {
      const text = await api.registryExport(path);
      const base = path.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 100) || 'root';
      // dconf dumps are plain UTF-8; regedit accepts UTF-8 with BOM as well as UTF-16LE.
      await exportFile(isTauri ? `${base}.dconf` : `${base}.reg`, isTauri ? text : '﻿' + text);
    } catch (e) { toast(errText(e), 'bad', 8000); }
  };
  $r('#pathForm').onsubmit = (e) => { e.preventDefault(); paint($r('#pathBox').value.trim()); };
  $r('#upBtn').onclick = () => { const p = parentOf(path); if (p) paint(p); };
  root.querySelectorAll('[data-hive]').forEach((b) => (b.onclick = () => paint(b.dataset.hive)));

  await paint(path);
}

/** Browser preview without a registry. */
function unsupported(root) {
  root.innerHTML = `
    <div class="callout warn">${icon('alert')}<div><b>Settings store: N/A on ${esc(appInfo.platform)}</b><small>Logbook does not simulate it here. You can still open exported files read-only, and browse earlier backups and the activity log.</small></div></div>
    ${panel('Offline viewer', `<p class="muted">Opens exported files and lists problems by line. Nothing is written anywhere.</p><button class="btn primary" id="openReg">${icon('file')} Open file</button>`)}`;
  root.querySelector('#openReg').onclick = openRegFile;
}

export async function backups(root) {
  root.innerHTML = '<div id="bkList"></div>';
  const host = root.querySelector('#bkList');
  host.innerHTML = panel('Backups', '<div id="bkTbl"></div>', { sub: isTauri ? 'A dconf dump (.dconf) or GlassAI settings snapshot (.json) of the previous state is written before every change; restoring one (dconf load) first backs up the current state again.' : 'A .reg file with the previous state is written before every change; restoring one first backs up the current state again.' });
  const restore = async (b) => {
    if (!appInfo.registry) { toast('Restore needs the settings store (N/A on this platform)', 'warn', 6000); return; }
    const ok = await dialog({ title: `Restore ${b.file}?`, confirm: 'Restore', body: `<p>The values in this backup are written back${isTauri ? (b.file.endsWith('.json') ? ' to the GlassAI settings' : ' with <code>dconf load</code>; keys that did not exist at backup time are reset') : ' to the registry'}. The current state is backed up first, so this can be undone.</p>` });
    if (!ok) return;
    const r = await guarded((cc) => api.registryRestore(b.file, cc), `Restore ${b.file}`);
    if (r) { toast(r.message, 'good', 7000); load(); }
  };
  const preview = async (b) => {
    try { drawer(b.file, `<pre class="mono" style="white-space:pre-wrap">${esc(await api.backupText(b.file))}</pre>`, { sub: 'Backup content', wide: true }); } catch (e) { toast(errText(e), 'bad'); }
  };
  const tbl = table(host.querySelector('#bkTbl'), {
    pageSize: 100,
    sort: 2, dir: -1,
    emptyText: 'No backups yet',
    columns: [
      { key: 'file', label: 'File', render: (b) => `<span class="mono">${esc(b.file)}</span>` },
      { key: 'size', label: 'Bytes', align: 'r', render: (b) => String(b.size || 0) },
      { key: 'ts', label: 'Created', render: (b) => date(b.ts) },
    ],
    rowActions: (b) => [
      { label: 'View content', icon: 'file', run: () => preview(b) },
      { label: 'Restore…', icon: 'refresh', run: () => restore(b), disabled: !appInfo.registry },
    ],
    onRow: preview,
  });
  const load = async () => tbl.set(await api.registryBackups().catch((e) => { toast(errText(e), 'bad'); return []; }));
  await load();
}

export async function audit(root) {
  root.innerHTML = '<div id="auList"></div>';
  const host = root.querySelector('#auList');
  host.innerHTML = panel('Activity log', '<div id="auTbl"></div>', { sub: 'Every change attempt with arguments, result and user (data truncated to 120 characters).' });
  const tbl = table(host.querySelector('#auTbl'), {
    pageSize: 100,
    exportName: 'logbook-activity',
    emptyText: 'No activity yet',
    columns: [
      { key: 'ts', label: 'Time', render: (a) => date(a.ts) },
      { key: 'action', label: 'Action', render: (a) => tag(a.action, 'info') },
      { key: 'ok', label: 'Result', render: (a) => tag(a.ok ? 'ok' : 'failed') },
      { key: 'message', label: 'Message', render: (a) => esc(a.message) },
      { key: 'elevated', label: 'Rights', render: (a) => tag(a.elevated ? 'root' : 'user', a.elevated ? 'warn' : 'muted') },
      { key: 'user', label: 'User', render: (a) => esc(a.user) },
    ],
  });
  tbl.set(await api.auditLog().catch((e) => { toast(errText(e), 'bad'); return []; }));
}
