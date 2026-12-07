import { api, isTauri } from '../api.js';
import { esc, bytes, date, ago, panel, kv, tag, table, drawer, skeleton, icon, stat, num, toast, tabs, empty, dialog, gauge, bar, busy } from '../ui.js';

const refresh = (mod) => { api.invalidate(mod); window.dispatchEvent(new Event('pb:refresh')); };

// ───────────────────────────── Security Center ─────────────────────────────
export async function security(root, params = {}) {
  root.innerHTML = skeleton(12);
  const s = await api.query('security', {}, { force: params.force });
  const d = s.defender;
  const sigAge = d?.signatureUpdated ? (Date.now() - new Date(d.signatureUpdated)) / 86400e3 : null;
  const checks = [
    ['Antivirus real-time protection', d ? d.realtime : s.antivirus.some((a) => a.enabled), d ? 'Microsoft Defender' : s.antivirus.map((a) => a.name).join(', '), 'winsec'],
    ['Antivirus signatures current', sigAge !== null ? sigAge < 3 : s.antivirus.some((a) => a.upToDate), sigAge !== null ? `Updated ${ago(d.signatureUpdated)}` : '', 'winsec'],
    ['Tamper protection', d?.tamper, '', 'winsec'],
    ['Firewall — all profiles on', s.firewall.length > 0 && s.firewall.every((f) => f.enabled), s.firewall.map((f) => `${f.name} ${f.enabled ? 'on' : 'OFF'}`).join(' · '), 'wf'],
    ['User Account Control', s.uac.enabled, s.uac.enabled ? `Admin prompt level ${s.uac.consentAdmin}${s.uac.secureDesktop ? ' · secure desktop' : ''}` : 'UAC is disabled', null],
    ['BitLocker on system drive', /^On/.test(s.bitlocker.find((b) => /^C:/i.test(b.drive))?.state || ''), s.bitlocker.map((b) => `${b.drive} ${b.state}`).join(' · '), null],
    ['TPM present and ready', s.tpm ? !!(s.tpm.present && (s.tpm.ready ?? s.tpm.enabled)) : null, s.tpm ? '' : 'Requires administrator to read', null],
    ['Secure Boot', s.secureBoot === 1, s.secureBoot === null ? 'Legacy BIOS or unknown' : '', null],
    ['Virtualization-based security', s.deviceGuard ? s.deviceGuard.vbs === 2 : null, s.deviceGuard ? `${s.deviceGuard.running.includes(1) ? 'Credential Guard · ' : ''}${s.deviceGuard.running.includes(2) ? 'HVCI (memory integrity)' : ''}` : '', null],
    ['LSA protection (RunAsPPL)', s.lsaPpl === 1 || s.lsaPpl === 2, '', null],
    ['SMBv1 server disabled', s.smb1 === null ? null : !s.smb1, '', null],
    ['Recent Windows update (≤ 30 d)', s.lastUpdate ? (Date.now() - new Date(s.lastUpdate)) / 86400e3 <= 30 : null, s.lastUpdate ? `Last install ${date(s.lastUpdate, false)}` : '', 'settings-update'],
    ['Remote Desktop disabled or NLA', !s.rdp, s.rdp ? 'RDP is enabled' : 'RDP disabled', 'sysdm'],
  ];
  const known = checks.filter((c) => c[1] !== null && c[1] !== undefined);
  const score = Math.round((known.filter((c) => c[1]).length / Math.max(1, known.length)) * 100);
  root.innerHTML = `<div class="grid g-1-2"><section class="panel score-panel"><div class="score-big">${gauge(score, { size: 150, stroke: 13, tone: score >= 85 ? 'green' : score >= 65 ? 'amber' : 'red' })}</div><h3>Security posture</h3><p class="muted">${known.filter((c) => c[1]).length} of ${known.length} controls in place${!s.elevated ? '<br><span class="warn-t">Some controls (TPM, BitLocker details, SMB) need administrator rights to read.</span>' : ''}</p>
      <div class="btn-row center"><button class="btn" data-x="scan">${icon('shield')} Quick scan</button><button class="btn" data-x="upd">${icon('refresh')} Update signatures</button><button class="btn ghost" data-l="winsec">${icon('external')} Windows Security</button></div></section>
    ${panel('Security controls', `<div class="controls">${checks.map(([n, ok, sub, l]) => `<div class="ctl ${ok === null || ok === undefined ? 'unk' : ok ? 'ok' : 'bad'}"><span class="ctl-ico">${ok === null || ok === undefined ? '?' : ok ? '✓' : '✕'}</span><div><b>${esc(n)}</b><small>${esc(sub || '')}</small></div>${l ? `<button class="icon-btn sm" data-l="${l}" title="Open">${icon('external')}</button>` : ''}</div>`).join('')}</div>`)}</div>
  <div class="grid g3">
    ${panel('Microsoft Defender', d ? kv([['Mode', esc(d.mode)], ['Real-time', tag(d.realtime ? 'On' : 'Off')], ['Behavior monitoring', tag(d.behavior ? 'On' : 'Off')], ['Download scanning (IOAV)', tag(d.ioav ? 'On' : 'Off')], ['Network inspection', tag(d.network ? 'On' : 'Off')], ['Tamper protection', tag(d.tamper ? 'On' : 'Off')], ['Signatures', `<span class="mono">${esc(d.signatureVersion)}</span> · ${ago(d.signatureUpdated)}`], ['Engine / platform', `<span class="mono">${esc(d.engine)} / ${esc(d.product)}</span>`], ['Last quick scan', ago(d.quickScan)], ['Last full scan', ago(d.fullScan)]]) : empty('Defender status unavailable', 'A third-party antivirus may be active'))}
    ${panel('Encryption & hardware', `<h4>BitLocker</h4>${s.bitlocker.map((b) => `<div class="bl"><b>${esc(b.drive)}</b>${tag(b.state, /^On/.test(b.state) ? 'good' : b.state === 'Off' ? 'warn' : 'info')}${b.percent !== undefined ? `<small>${b.percent}% · ${esc(b.method || '')}</small>` : ''}${b.protectors ? `<small>${esc(b.protectors)}</small>` : ''}</div>`).join('')}<h4>TPM</h4>${s.tpm ? kv([['Present', s.tpm.present ? 'Yes' : 'No'], ['Ready', s.tpm.ready === undefined ? '—' : s.tpm.ready ? 'Yes' : 'No'], ['Enabled / activated', `${s.tpm.enabled ? 'Yes' : 'No'} / ${s.tpm.activated ? 'Yes' : 'No'}`], ['Spec version', esc(s.tpm.version || '')]]) : '<p class="muted small">Run as administrator to read TPM state.</p>'}`)}
    ${panel('System hardening', kv([['UAC', s.uac.enabled ? tag('Enabled', 'good') : tag('Disabled', 'bad')], ['Admin consent behaviour', esc({ 0: 'Elevate without prompting', 1: 'Credentials on secure desktop', 2: 'Consent on secure desktop', 3: 'Prompt for credentials', 4: 'Prompt for consent', 5: 'Consent for non-Windows binaries (default)' }[s.uac.consentAdmin] ?? s.uac.consentAdmin)], ['Secure desktop', s.uac.secureDesktop ? 'Yes' : tag('No', 'warn')], ['SmartScreen', esc(s.smartScreen || 'Default')], ['AutoRun policy', s.autorun === 255 ? tag('Disabled on all drives', 'good') : esc(s.autorun ?? 'Default')], ['SMBv1 server', s.smb1 === null ? '—' : s.smb1 ? tag('Enabled', 'bad') : tag('Disabled', 'good')], ['LSA protection', s.lsaPpl ? tag('Enabled', 'good') : tag('Off', 'warn')], ['VBS', s.deviceGuard ? ['Off', 'Configured', 'Running'][s.deviceGuard.vbs] || s.deviceGuard.vbs : '—']]))}
  </div>
  ${panel('Threat detection history', '<div id="scThreats"></div>', { sub: 'Microsoft Defender · last 25' })}`;
  table(root.querySelector('#scThreats'), { rows: s.threats, exportName: 'threats', emptyText: 'No threats detected', columns: [{ key: 'time', label: 'Detected', width: '160px', render: (t) => date(t.time) }, { key: 'id', label: 'Threat ID', mono: true, width: '120px' }, { key: 'resources', label: 'Resources', mono: true, cls: 'clip' }, { key: 'process', label: 'Process', cls: 'clip' }, { key: 'action', label: 'Remediated', width: '110px', render: (t) => (t.action ? tag('Yes', 'good') : tag('No', 'bad')) }] });
  root.addEventListener('click', (e) => {
    const l = e.target.closest('[data-l]'); if (l) return api.launch(l.dataset.l);
    const x = e.target.closest('[data-x]')?.dataset.x;
    if (x === 'scan') api.act('defender.quickscan', {}, { title: 'Run a Defender quick scan?', admin: true, body: '<p>The scan runs in the background and usually takes 2–10 minutes. You will be notified when it completes.</p>' });
    if (x === 'upd') api.act('defender.update', {}, { title: 'Update Defender signatures', admin: true, skipConfirm: false });
  });
}

// ───────────────────────────── Software ─────────────────────────────
export async function software(root, params = {}) {
  root.innerHTML = skeleton(12);
  const s = await api.query('software', {}, { force: params.force });
  const totalSize = s.apps.reduce((a, x) => a + (x.size || 0), 0);
  const pubs = {}; s.apps.forEach((a) => (pubs[a.publisher || 'Unknown'] = (pubs[a.publisher || 'Unknown'] || 0) + 1));
  const recent = s.apps.filter((a) => a.installDate && /^\d{8}$/.test(a.installDate) && Date.now() - new Date(`${a.installDate.slice(0, 4)}-${a.installDate.slice(4, 6)}-${a.installDate.slice(6)}`) < 30 * 86400e3);
  root.innerHTML = `<div class="grid g4">${[
    stat('Desktop applications', num(s.apps.length), `${bytes(totalSize)} estimated`), stat('Store / MSIX packages', num(s.store.length), 'current user'),
    stat('Installed in last 30 days', num(recent.length), recent.slice(0, 3).map((a) => a.name).join(', ') || 'none', recent.length ? 'info' : ''),
    stat('Startup programs', num(s.startup.length), 'run at sign-in', s.startup.length > 8 ? 'warn' : ''),
  ].join('')}</div><div id="swTabs"></div>`;
  const idate = (a) => (a.installDate && /^\d{8}$/.test(a.installDate) ? `${a.installDate.slice(0, 4)}-${a.installDate.slice(4, 6)}-${a.installDate.slice(6)}` : '');
  tabs(root.querySelector('#swTabs'), [{ id: 'a', label: 'Applications', count: s.apps.length }, { id: 's', label: 'Store apps', count: s.store.length }, { id: 'st', label: 'Startup', count: s.startup.length }, { id: 'u', label: 'Windows updates', count: s.hotfixes.length }], (id, body) => {
    if (id === 'a') table(body, {
      rows: s.apps, exportName: 'installed-software', placeholder: 'Search name, publisher, version…', searchKeys: ['name', 'publisher', 'version', 'location'],
      filters: [{ key: 'scope', label: 'Scope', options: ['Machine', 'User'] }, { key: 'arch', label: 'Arch', options: ['64-bit', '32-bit'] }, { key: 'publisher', label: 'Publisher', options: Object.keys(pubs).sort() }],
      columns: [
        { key: 'name', label: 'Name', render: (a) => `<span class="cell-ico"><i class="pico">${esc((a.name || '?')[0])}</i><span><b>${esc(a.name)}</b><small>${esc(a.publisher || '')}</small></span></span>` },
        { key: 'version', label: 'Version', width: '150px', mono: true },
        { key: 'installDate', label: 'Installed', width: '110px', sort: idate, render: (a) => (idate(a) ? date(idate(a), false) : '—') },
        { key: 'size', label: 'Size', width: '90px', align: 'r', render: (a) => (a.size ? bytes(a.size) : '—') },
        { key: 'scope', label: 'Scope', width: '80px', render: (a) => tag(a.scope, 'muted') }, { key: 'arch', label: 'Arch', width: '70px' },
      ],
      onRow: (a) => drawer(a.name, kv([['Publisher', esc(a.publisher)], ['Version', `<span class="mono">${esc(a.version)}</span>`], ['Installed', idate(a) ? date(idate(a), false) : '—'], ['Estimated size', a.size ? bytes(a.size) : '—'], ['Location', `<span class="mono wrap">${esc(a.location)}</span>`], ['Source', `<span class="mono wrap">${esc(a.source)}</span>`], ['Windows Installer', a.msi ? 'Yes (MSI)' : 'No'], ['Silent uninstall available', a.quiet ? 'Yes' : 'No'], ['Registry key', `<span class="mono wrap">${esc(a.key)}</span>`], ['Support', a.help ? esc(a.help) : '—']]), { sub: `${esc(a.scope)} · ${esc(a.arch)}`, actions: a.uninstall ? `<button class="btn danger sm" id="unBtn">${icon('trash')} Uninstall…</button>` : '' })?.querySelector('#unBtn')?.addEventListener('click', () => uninstall(a)),
      rowActions: (a) => [{ label: 'Uninstall…', icon: 'trash', danger: true, disabled: !a.uninstall, run: () => uninstall(a) }, { label: 'Copy name', icon: 'copy', run: () => navigator.clipboard?.writeText(a.name) }, '-', { label: 'Open Installed apps', icon: 'external', run: () => api.launch('settings-apps') }],
    });
    if (id === 's') table(body, { rows: s.store, exportName: 'store-apps', columns: [{ key: 'name', label: 'Package', render: (a) => `<b>${esc(a.name)}</b><small class="block mono">${esc(a.family)}</small>` }, { key: 'version', label: 'Version', mono: true, width: '140px' }, { key: 'publisher', label: 'Publisher', width: '200px' }, { key: 'arch', label: 'Arch', width: '70px' }, { key: 'signature', label: 'Signature', width: '100px', render: (a) => tag(a.signature, 'muted') }, { key: 'nonRemovable', label: 'Removable', width: '100px', render: (a) => (a.nonRemovable ? tag('System', 'muted') : 'Yes') }] });
    if (id === 'st') table(body, { rows: s.startup, exportName: 'startup', columns: [{ key: 'name', label: 'Name', render: (a) => `<b>${esc(a.name)}</b>` }, { key: 'command', label: 'Command', mono: true, cls: 'wrap' }, { key: 'location', label: 'Location', mono: true, cls: 'clip' }, { key: 'user', label: 'User', width: '170px' }],
      rowActions: (a) => [{ label: 'Open location in Registry Manager', icon: 'reg', disabled: !/^HK/.test(a.location), run: () => import('../main.js').then((m) => m.go('registry', { path: a.location.replace(/^HKU\\[^\\]+/, 'HKCU').replace(/^HKLM\\SOFTWARE/i, 'HKLM\\SOFTWARE') })) }, { label: 'Open Task Manager (Startup apps)', icon: 'external', run: () => api.launch('taskmgr') }] });
    if (id === 'u') { table(body, { rows: s.hotfixes, exportName: 'hotfixes', sort: 2, dir: -1, columns: [{ key: 'id', label: 'Update', render: (h) => `<b class="mono">${esc(h.id)}</b>` }, { key: 'description', label: 'Type' }, { key: 'installedOn', label: 'Installed', render: (h) => date(h.installedOn, false) }, { key: 'by', label: 'Installed by' }], toolbar: `<button class="btn ghost sm" data-wu>${icon('external')} Windows Update</button>` }); body.querySelector('[data-wu]').onclick = () => api.launch('settings-update'); }
  });
  async function uninstall(a) {
    const r = await api.act('software.uninstall', { key: a.key }, { title: `Uninstall ${a.name}?`, danger: true, confirm: 'Launch uninstaller', body: `<p>Bridge Computer Management launches the application's own uninstaller (read from its registry entry). Follow its prompts to finish.</p><p class="mono small">${esc(a.key)}</p>`, impact: 'Removing runtimes (Visual C++, .NET, drivers) can break other applications.' });
    if (r?.ok) setTimeout(() => refresh('software'), 15000);
  }
}

// ───────────────────────────── Registry Manager ─────────────────────────────
const FAV = [
  ['Run (machine)', 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run'], ['Run (user)', 'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run'], ['RunOnce (machine)', 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\RunOnce'],
  ['Uninstall entries', 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall'], ['Windows version', 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion'], ['Winlogon', 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon'],
  ['UAC policy', 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System'], ['Services', 'HKLM\\SYSTEM\\CurrentControlSet\\Services'], ['LSA', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa'],
  ['Group Policy (machine)', 'HKLM\\SOFTWARE\\Policies'], ['Environment (user)', 'HKCU\\Environment'], ['Image File Execution Options', 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options'],
];
export async function registry(root, params = {}) {
  let path = params.path || 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion';
  const hist = [];
  root.innerHTML = `<div class="callout warn">${icon('alert')}<div><b>Guarded editing</b><small>Every change exports the key to a <code>.reg</code> backup first and is recorded in the audit log. HKLM changes need administrator rights. SAM, SECURITY and BCD are read-only by policy. Keys cannot be deleted here.</small></div></div>
    <div class="toolbar-row"><button class="btn ghost sm" id="rgBack" title="Back">←</button><button class="btn ghost sm" id="rgUp" title="Parent key">↑</button><label class="path-input grow">${icon('reg')}<input id="rgPath" spellcheck="false"/></label><button class="btn sm" id="rgGo">Go</button><button class="btn ghost sm" id="rgCopy">${icon('copy')}</button></div>
    <div class="split"><aside class="tree-pane"><div class="tree-head"><b>Hives</b></div>${['HKLM', 'HKCU', 'HKCR', 'HKU', 'HKCC'].map((h) => `<button class="tnode" data-p="${h}">${icon('reg')}<span>${h}</span></button>`).join('')}<div class="tree-head"><b>Favorites</b></div><div class="tree-scroll">${FAV.map(([l, p]) => `<button class="tnode" data-p="${esc(p)}" title="${esc(p)}">${icon('star')}<span>${esc(l)}</span></button>`).join('')}</div><div class="tree-head"><b>Backups</b></div><div id="rgBk"></div></aside>
    <div class="split-main"><div class="grid g-1-2"><div id="rgKeys"></div><div id="rgVals"></div></div></div></div>`;
  const keysEl = root.querySelector('#rgKeys'); const valsEl = root.querySelector('#rgVals');
  const loadBackups = async () => { const b = await api.backups(); root.querySelector('#rgBk').innerHTML = (b.length ? b.slice(0, 8).map((x) => `<button class="tnode" data-bk="${esc(x.file)}" title="Restore ${esc(x.file)}">${icon('file')}<span>${esc(x.file.replace(/^\d+-/, ''))}</span><em>${bytes(x.size, 0)}</em></button>`).join('') : '<p class="faint small pad">No backups yet</p>') + `<button class="btn ghost sm full" data-bkdir>${icon('folder')} Open backup folder</button>`; };
  const load = async (p, push = true) => {
    if (push && path !== p) hist.push(path);
    path = p.replace(/\\+$/, ''); root.querySelector('#rgPath').value = path;
    keysEl.innerHTML = panel('Subkeys', skeleton(8)); valsEl.innerHTML = panel('Values', skeleton(6));
    try {
      const r = await api.query('registry', { path }, { force: true });
      keysEl.innerHTML = panel('Subkeys', `<input class="tree-filter" placeholder="Filter ${r.count} subkeys…"/><div class="keylist">${r.subkeys.map((k) => `<button data-p="${esc(path + '\\' + k)}">${icon('folder')}<span>${esc(k)}</span></button>`).join('') || empty('No subkeys')}</div>`, { sub: `${num(r.count)} subkeys` });
      keysEl.querySelector('.tree-filter').oninput = (e) => keysEl.querySelectorAll('.keylist button').forEach((b) => (b.style.display = b.textContent.toLowerCase().includes(e.target.value.toLowerCase()) ? '' : 'none'));
      valsEl.innerHTML = panel('Values', '<div id="rgTbl"></div>', { sub: esc(path), tools: `<button class="btn primary sm" id="rgNew">${icon('plus')} New value</button>` });
      table(valsEl.querySelector('#rgTbl'), { rows: r.values, exportName: 'registry-values', dense: true, pageSize: 300, columns: [{ key: 'name', label: 'Name', width: '220px', render: (v) => `<span class="cell-ico">${icon(/String/.test(v.kind) ? 'text' : 'hex')}<b>${esc(v.name || '(Default)')}</b></span>` }, { key: 'kind', label: 'Type', width: '120px', render: (v) => `<span class="mono">REG_${esc(v.kind.toUpperCase().replace('STRING', '_SZ').replace('DWORD', 'DWORD').replace('EXPAND_SZ', 'EXPAND_SZ').replace('MULTI_SZ', 'MULTI_SZ'))}</span>` }, { key: 'data', label: 'Data', mono: true, cls: 'wrap', render: (v) => esc(v.data).replace(/\n/g, '<br>') }],
        onRow: (v) => edit(v),
        rowActions: (v) => [{ label: 'Modify…', icon: 'edit', disabled: v.kind === 'Binary' || v.kind === 'Unknown', run: () => edit(v) }, { label: 'Delete value', icon: 'trash', danger: true, disabled: !v.name, run: () => del(v) }, { label: 'Copy data', icon: 'copy', run: () => navigator.clipboard?.writeText(v.data) }] });
      valsEl.querySelector('#rgNew').onclick = () => edit(null);
    } catch (e) { keysEl.innerHTML = panel('Subkeys', `<div class="err">${icon('alert')} ${esc(e)}</div>`); valsEl.innerHTML = ''; }
  };
  const rawData = (v) => (v.kind === 'DWord' || v.kind === 'QWord' ? (v.data.match(/^0x[0-9A-F]+/i) || [''])[0] : v.data);
  async function edit(v) {
    const f = await dialog({ title: v ? `Edit “${v.name || '(Default)'}”` : 'New value', form: true, confirm: 'Review change', body: `<label class="field"><span>Name</span><input name="name" value="${esc(v?.name || '')}" ${v ? 'readonly' : ''}/></label><label class="field"><span>Type</span><select name="type" ${v ? 'disabled' : ''}>${['String', 'ExpandString', 'DWord', 'QWord', 'MultiString'].map((t) => `<option ${v?.kind === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label><label class="field"><span>Data <small>(DWORD/QWORD: decimal or 0x hex · Multi-string: one per line)</small></span><textarea name="data" rows="4" class="mono">${esc(v ? rawData(v) : '')}</textarea></label>` });
    if (!f) return;
    const type = v ? v.kind : f.type;
    if ((type === 'DWord' || type === 'QWord') && !/^(0x[0-9a-f]+|\d+)$/i.test(f.data.trim())) return toast('Numeric value expected', 'bad');
    const r = await api.act('registry.set', { path, name: f.name, type, data: f.data.trim() }, { title: 'Apply registry change?', admin: !/^HKCU/i.test(path), danger: /^HKLM\\SYSTEM/i.test(path), confirm: 'Back up & apply', body: `<pre class="wrap">${esc(path)}\n${esc(f.name || '(Default)')} [${type}]\n${v ? `- ${esc(v.data)}\n` : ''}+ ${esc(f.data)}</pre>`, impact: 'A .reg backup of this key is written before the change. Incorrect values under HKLM\\SYSTEM can prevent Windows from starting.' });
    if (r?.ok) { load(path, false); loadBackups(); }
  }
  async function del(v) {
    const r = await api.act('registry.delete', { path, name: v.name }, { title: `Delete value “${v.name}”?`, danger: true, admin: !/^HKCU/i.test(path), confirm: 'Back up & delete', body: `<pre class="wrap">${esc(path)}\\${esc(v.name)}</pre>` });
    if (r?.ok) { load(path, false); loadBackups(); }
  }
  root.addEventListener('click', async (e) => {
    const p = e.target.closest('[data-p]'); if (p) return load(p.dataset.p);
    const bk = e.target.closest('[data-bk]');
    if (bk) { const r = await api.act('registry.restore', { file: bk.dataset.bk }, { title: 'Restore registry backup?', admin: true, danger: true, confirm: 'Import backup', body: `<p class="mono small">${esc(bk.dataset.bk)}</p>`, impact: 'Values in the backup overwrite current values (reg import). Values created after the backup are not removed.' }); if (r?.ok) load(path, false); }
    if (e.target.closest('[data-bkdir]')) api.openData('registry-backups');
  });
  root.querySelector('#rgGo').onclick = () => load(root.querySelector('#rgPath').value.trim());
  root.querySelector('#rgPath').onkeydown = (e) => e.key === 'Enter' && load(e.target.value.trim());
  root.querySelector('#rgUp').onclick = () => path.includes('\\') && load(path.slice(0, path.lastIndexOf('\\')));
  root.querySelector('#rgBack').onclick = () => hist.length && load(hist.pop(), false);
  root.querySelector('#rgCopy').onclick = () => { navigator.clipboard?.writeText(path); toast('Path copied'); };
  loadBackups(); load(path, false);
}

// ───────────────────────────── Power Management ─────────────────────────────
export async function power(root, params = {}) {
  root.innerHTML = skeleton(10);
  const p = await api.query('power', {}, { force: params.force });
  const fmt = (s) => (s === null || s === undefined ? '—' : s === 0 ? 'Never' : s >= 3600 ? `${+(s / 3600).toFixed(1)} h` : `${Math.round(s / 60)} min`);
  const b = p.batteries?.[0];
  const healthP = p.designCapacity && p.fullCapacity ? (p.fullCapacity / p.designCapacity) * 100 : null;
  const ACT = { 0: 'Do nothing', 1: 'Sleep', 2: 'Hibernate', 3: 'Shut down', 4: 'Turn off display' };
  root.innerHTML = `<div class="plan-grid">${p.plans.map((pl) => `<button class="plan ${pl.active ? 'on' : ''}" data-g="${esc(pl.guid)}">${icon(/high|ultimate/i.test(pl.name) ? 'bolt' : /saver/i.test(pl.name) ? 'leaf' : 'power')}<b>${esc(pl.name)}</b><small class="mono">${esc(pl.guid)}</small>${pl.active ? tag('Active', 'good') : '<span class="plan-act">Activate</span>'}</button>`).join('')}</div>
  <div class="grid g-2-1">
    ${panel('Active plan timeouts', `<table class="grid dense"><thead><tr><th>Setting</th><th class="r">Plugged in</th><th class="r">On battery</th><th style="width:70px"></th></tr></thead><tbody>${[['monitor', 'Turn off display', 'monitor'], ['sleep', 'Sleep after', 'standby'], ['hibernate', 'Hibernate after', 'hibernate'], ['disk', 'Turn off hard disk', 'disk']].map(([k, l, set]) => `<tr><td>${l}</td><td class="r">${fmt(p.settings[k]?.ac)}</td><td class="r">${fmt(p.settings[k]?.dc)}</td><td class="r"><button class="btn ghost sm" data-set="${set}" data-k="${k}">Edit</button></td></tr>`).join('')}
      <tr><td>Lid close action</td><td class="r">${ACT[p.settings.lid?.ac] ?? '—'}</td><td class="r">${ACT[p.settings.lid?.dc] ?? '—'}</td><td></td></tr><tr><td>Power button action</td><td class="r">${ACT[p.settings.button?.ac] ?? '—'}</td><td class="r">${ACT[p.settings.button?.dc] ?? '—'}</td><td></td></tr><tr><td>Processor state min / max</td><td class="r">${p.settings.cpuMin?.ac ?? '—'}% / ${p.settings.cpuMax?.ac ?? '—'}%</td><td class="r">${p.settings.cpuMin?.dc ?? '—'}% / ${p.settings.cpuMax?.dc ?? '—'}%</td><td></td></tr></tbody></table>`, { tools: `<button class="btn ghost sm" data-l="powercfg">${icon('external')} Power Options</button>` })}
    ${panel('Battery', b ? `<div class="batt"><div class="batt-body"><i style="width:${b.charge}%"></i><b>${b.charge}%</b></div><small>${esc({ 1: 'Discharging', 2: 'On AC power', 3: 'Fully charged', 4: 'Low', 5: 'Critical', 6: 'Charging', 7: 'Charging (high)', 8: 'Charging (low)', 9: 'Charging (critical)' }[b.status] || 'Unknown')}${b.runtime && b.runtime < 71582788 ? ` · ${Math.floor(b.runtime / 60)} h ${b.runtime % 60} min remaining` : ''}</small></div>${kv([['Name', esc(b.name)], ['Design capacity', p.designCapacity ? `${num(p.designCapacity)} mWh` : '—'], ['Full charge capacity', p.fullCapacity ? `${num(p.fullCapacity)} mWh` : '—'], ['Battery health', healthP ? `${bar(healthP, healthP < 70 ? 'red' : 'green')} ${healthP.toFixed(0)}%` : '—']])}<button class="btn sm" data-x="batt">${icon('file')} Generate battery report</button>` : empty('No battery', 'Desktop system or battery not reported'), { sub: p.onAC === null ? '' : p.onAC ? 'On AC power' : 'On battery' })}
  </div>
  <div class="grid g2">
    ${panel('Sleep & startup', kv([['Hibernation', p.hibernate ? tag('Enabled', 'info') : tag('Disabled', 'muted')], ['Fast startup', p.fastStartup ? tag('Enabled', 'info') : tag('Disabled', 'muted')]]) + `<div class="btn-row"><button class="btn ghost sm" data-hib="${p.hibernate ? 'off' : 'on'}">${p.hibernate ? 'Disable' : 'Enable'} hibernation</button></div><h4>Available sleep states</h4><pre class="small">${esc(p.sleepStates)}</pre>`)}
    ${panel('Active power requests', `<pre class="small">${esc(p.requests || 'Requires administrator rights (powercfg /requests)')}</pre>`, { sub: 'Processes and drivers currently preventing sleep or display-off' })}
  </div>`;
  root.addEventListener('click', async (e) => {
    const l = e.target.closest('[data-l]'); if (l) return api.launch(l.dataset.l);
    const g = e.target.closest('[data-g]');
    if (g && !g.classList.contains('on')) { const r = await api.act('power.activate', { guid: g.dataset.g }, { skipConfirm: true }); if (r?.ok) refresh('power'); }
    const s = e.target.closest('[data-set]');
    if (s) {
      const cur = p.settings[s.dataset.k] || {};
      const v = await dialog({ title: `Edit: ${s.closest('tr').firstChild.textContent}`, form: true, confirm: 'Apply', body: `<div class="grid g2"><label class="field"><span>Plugged in (minutes, 0 = never)</span><input type="number" min="0" max="1440" name="ac" value="${Math.round((cur.ac || 0) / 60)}"/></label><label class="field"><span>On battery (minutes)</span><input type="number" min="0" max="1440" name="dc" value="${Math.round((cur.dc || 0) / 60)}"/></label></div>` });
      if (!v) return;
      const a = await api.act('power.timeout', { setting: s.dataset.set, source: 'ac', minutes: String(v.ac) }, { skipConfirm: true });
      const d = await api.act('power.timeout', { setting: s.dataset.set, source: 'dc', minutes: String(v.dc) }, { skipConfirm: true });
      if (a?.ok && d?.ok) refresh('power');
    }
    if (e.target.closest('[data-x="batt"]')) api.act('power.batteryreport', {}, { skipConfirm: true });
    const h = e.target.closest('[data-hib]');
    if (h) { const r = await api.act('power.hibernate', { state: h.dataset.hib }, { title: `${h.dataset.hib === 'on' ? 'Enable' : 'Disable'} hibernation?`, admin: true, impact: h.dataset.hib === 'off' ? 'Also disables Fast Startup and deletes hiberfil.sys.' : 'Creates hiberfil.sys (≈40% of RAM) on the system drive.' }); if (r?.ok) refresh('power'); }
  });
}

// ───────────────────────────── Activity / audit log ─────────────────────────────
export async function audit(root) {
  const [log, info] = await Promise.all([api.audit(), api.info()]);
  root.innerHTML = `<div class="grid g4">${[stat('Recorded actions', num(log.length), 'most recent 500'), stat('Succeeded', num(log.filter((l) => l.ok).length), '', 'good'), stat('Failed', num(log.filter((l) => !l.ok).length), '', log.some((l) => !l.ok) ? 'bad' : ''), stat('Log file', 'audit.log', esc(info.dataDir))].join('')}</div><div id="auTbl"></div>`;
  table(root.querySelector('#auTbl'), { rows: log, exportName: 'audit-log', sort: 0, dir: -1, filters: [{ key: 'ok', label: 'Result', options: ['true', 'false'] }],
    columns: [{ key: 'ts', label: 'Time', width: '160px', render: (l) => date(l.ts) }, { key: 'action', label: 'Action', width: '170px', mono: true }, { key: 'args', label: 'Target', sort: (l) => JSON.stringify(l.args), cls: 'clip mono', render: (l) => esc(Object.entries(l.args || {}).map(([k, v]) => `${k}=${v}`).join('  ')) }, { key: 'ok', label: 'Result', width: '90px', render: (l) => (l.ok ? tag('OK', 'good') : tag('Failed', 'bad')) }, { key: 'message', label: 'Message', cls: 'clip' }, { key: 'elevated', label: isTauri ? 'pkexec' : 'Elevated', width: '80px', render: (l) => (l.elevated ? tag(isTauri ? 'root' : 'admin', 'warn') : '') }, { key: 'user', label: 'User', width: '100px' }],
    onRow: (l) => drawer(l.action, `${kv([['Time', date(l.ts)], ['Result', l.ok ? tag('OK', 'good') : tag('Failed', 'bad')], ['Message', esc(l.message)], ['Elevated', l.elevated ? 'Yes' : 'No'], ['User', esc(l.user)]])}<h4>Arguments</h4><pre class="wrap">${esc(JSON.stringify(l.args, null, 2))}</pre>`, { sub: 'Audit record' }) });
}

// ───────────────────────────── Settings / About ─────────────────────────────
export async function settings(root) {
  const info = await api.info();
  const theme = document.documentElement.dataset.theme;
  const dens = document.documentElement.dataset.density || 'compact';
  root.innerHTML = `<div class="grid g2">
    ${panel('Appearance', `<div class="field"><span>Theme</span><div class="seg" data-pref="theme">${['dark', 'light', 'system'].map((t) => `<button data-v="${t}" class="${(localStorage.getItem('pb-theme') || 'system') === t ? 'on' : ''}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</div></div><div class="field"><span>Density</span><div class="seg" data-pref="density">${['compact', 'comfortable'].map((t) => `<button data-v="${t}" class="${dens === t ? 'on' : ''}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</div></div><div class="field"><span>Live telemetry interval</span><div class="seg" data-pref="interval">${['1000', '2000', '5000'].map((t) => `<button data-v="${t}" class="${(localStorage.getItem('pb-interval') || '2000') === t ? 'on' : ''}">${t / 1000} s</button>`).join('')}</div></div>`)}
    ${panel('About Bridge Computer Management', `<div class="about">${document.getElementById('brandLogo').outerHTML}<div><b>Bridge Computer Management</b><small>Computer Management Center · v${esc(info.version)}</small></div></div>${kv([['Mode', isTauri ? 'GlassAI (live Linux data)' : tag('Browser preview — demo data', 'warn')], ['Privileges', isTauri ? (info.elevated ? tag('root', 'warn') : tag(info.pkexec ? 'Standard user · pkexec for changes' : 'Standard user · pkexec missing', info.pkexec ? 'good' : 'warn')) : info.elevated ? tag('Administrator', 'good') : tag('Standard user', 'warn')], ['Signed in as', esc(info.user)], ['Data folder', `<span class="mono wrap">${esc(info.dataDir)}</span>`]])}<div class="btn-row"><button class="btn ghost sm" data-od>${icon('folder')} Open data folder</button></div>`)}
    ${panel('Safety model', isTauri ? `<ul class="bul"><li>Inventory is read-only and runs with your current rights (/proc, /sys, systemctl, journalctl, lsblk …).</li><li>Every change shows an impact summary first and is written to the audit log.</li><li>System-wide changes run one command through <b>pkexec</b> (polkit asks for your password); Bridge itself never runs as root.</li><li>dconf settings are edited in Logbook, which backs up before every change.</li><li>Destructive disk operations (format, delete partition) are not implemented.</li><li>Remote probes only open TCP connections and send one ping; nothing is logged in to or installed.</li></ul>` : `<ul class="bul"><li>Inventory is read-only and runs with your current rights.</li><li>Every change shows an impact summary and is written to the audit log.</li><li>System-wide changes require running as administrator — elevation always goes through the Windows UAC prompt.</li><li>Registry edits export a .reg backup first; SAM, SECURITY and BCD are locked.</li><li>Destructive disk operations (format, delete partition) are not implemented — Disk Management is opened instead.</li><li>Remote management uses your Windows credentials over WinRM; nothing is installed remotely and no credentials are stored.</li></ul>`)}
    ${panel('Keyboard shortcuts', kv([['Command palette', '<kbd>Ctrl</kbd> <kbd>K</kbd>'], ['Refresh current module', '<kbd>F5</kbd>'], ['Jump to module 1–9', '<kbd>Alt</kbd> <kbd>1</kbd>…<kbd>9</kbd>'], ['Toggle theme', '<kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>L</kbd>'], ['Close panel / dialog', '<kbd>Esc</kbd>']]))}
  </div>`;
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pref] button');
    if (b) { const k = b.parentElement.dataset.pref; localStorage.setItem(`pb-${k}`, b.dataset.v); b.parentElement.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); window.dispatchEvent(new Event('pb:prefs')); }
    if (e.target.closest('[data-od]')) api.openData();
    if (e.target.closest('[data-el]')) import('../api.js').then((m) => m.askElevation());
  });
}
