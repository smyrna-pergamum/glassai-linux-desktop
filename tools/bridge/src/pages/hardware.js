import { api, isTauri } from '../api.js';
import { esc, bytes, pct, date, ago, panel, kv, tag, table, drawer, skeleton, icon, bar, bars, donut, stat, num, toast, tabs, empty, busy } from '../ui.js';

const PROBLEM = isTauri ? { 28: 'No kernel driver is bound to this device' } : { 1: 'Not configured correctly', 3: 'Driver may be corrupted', 10: 'Device cannot start', 12: 'Not enough free resources', 14: 'Restart required', 18: 'Reinstall drivers', 19: 'Registry information incomplete', 21: 'Windows is removing this device', 22: 'Device is disabled', 24: 'Device not present / not working', 28: 'Drivers not installed', 31: 'Not working properly', 39: 'Driver corrupted or missing', 43: 'Device reported problems (code 43)', 45: 'Not connected', 47: 'Prepared for safe removal', 48: 'Driver blocked', 52: 'Driver signature cannot be verified' };
const CLASS_ICON = { Keyboard: 'mouse', Display: 'monitor', Net: 'network', DiskDrive: 'disk', USB: 'usb', HIDClass: 'mouse', Keyboard: 'mouse', Mouse: 'mouse', AudioEndpoint: 'audio', MEDIA: 'audio', Bluetooth: 'bt', Monitor: 'monitor', Camera: 'camera', Processor: 'cpu', System: 'chip', SecurityDevices: 'shield', Battery: 'power', SCSIAdapter: 'disk', Biometric: 'user', Printer: 'printer', SoftwareDevice: 'chip' };

// ───────────────────────────── Device Manager ─────────────────────────────
export async function devices(root, params = {}) {
  root.innerHTML = `<div class="grid g4" id="dvStats"></div><div class="split"><aside class="tree-pane" id="dvTree">${skeleton(12)}</aside><div class="split-main" id="dvTbl">${skeleton(10)}</div></div>`;
  const all = await api.query('devices', {}, { force: params.force });
  const present = all.filter((d) => d.present);
  const problems = all.filter((d) => d.present && d.problem && d.problem !== 22);
  const disabled = all.filter((d) => d.problem === 22);
  root.querySelector('#dvStats').innerHTML = [
    stat('Present devices', num(present.length), `${num(all.length - present.length)} hidden / disconnected`),
    stat('Device classes', num(new Set(present.map((d) => d.class)).size), 'hardware categories'),
    stat('Problems', num(problems.length), problems.length ? 'needs attention' : 'none detected', problems.length ? 'bad' : 'good'),
    stat('Disabled', num(disabled.length), 'by user or policy', disabled.length ? 'warn' : ''),
  ].join('');
  let showHidden = false; let cls = '';
  const counts = () => { const m = {}; (showHidden ? all : present).forEach((d) => (m[d.class || 'Other'] = (m[d.class || 'Other'] || 0) + 1)); return Object.entries(m).sort((a, b) => a[0].localeCompare(b[0])); };
  const tree = root.querySelector('#dvTree');
  const paintTree = () => {
    tree.innerHTML = `<div class="tree-head"><b>Classes</b><label class="chk"><input type="checkbox" ${showHidden ? 'checked' : ''} id="dvHidden"/> Hidden</label></div><button class="tnode ${cls === '' ? 'on' : ''}" data-c="">${icon('pc')}<span>All devices</span><em>${(showHidden ? all : present).length}</em></button>${counts().map(([c, n]) => `<button class="tnode ${cls === c ? 'on' : ''}" data-c="${esc(c)}">${icon(CLASS_ICON[c] || 'chip')}<span>${esc(c)}</span>${(showHidden ? all : present).some((d) => d.class === c && d.problem && d.problem !== 22) ? '<i class="sdot bad"></i>' : ''}<em>${n}</em></button>`).join('')}`;
    tree.querySelector('#dvHidden').onchange = (e) => { showHidden = e.target.checked; paintTree(); refresh(); };
  };
  tree.addEventListener('click', (e) => { const b = e.target.closest('.tnode'); if (!b) return; cls = b.dataset.c; paintTree(); refresh(); });
  const t = table(root.querySelector('#dvTbl'), {
    exportName: 'devices', placeholder: 'Search name, manufacturer, instance ID…', searchKeys: ['name', 'manufacturer', 'id', 'class', 'service'],
    filters: [{ key: 'status', label: 'Status', options: ['OK', 'Error', 'Degraded', 'Unknown'] }],
    columns: [
      { key: 'name', label: 'Device', render: (d) => `<span class="cell-ico">${icon(CLASS_ICON[d.class] || 'chip')}<span><b>${esc(d.name)}</b><small>${esc(d.manufacturer || '')}</small></span></span>` },
      { key: 'class', label: 'Class', width: '120px' },
      { key: 'status', label: 'Status', width: '110px', render: (d) => (d.problem === 22 ? tag('Disabled', 'muted') : d.problem && d.present ? tag(`Code ${d.problem}`, 'bad') : tag(d.present ? d.status : 'Not present', d.present ? undefined : 'muted')) },
      { key: 'service', label: isTauri ? 'Kernel driver' : 'Driver service', width: '130px', mono: true },
      { key: 'id', label: isTauri ? 'Device ID' : 'Instance ID', mono: true, cls: 'clip', render: (d) => `<span title="${esc(d.id)}">${esc(d.id)}</span>` },
    ],
    rowClass: (d) => (!d.present ? 'ghost' : d.problem && d.problem !== 22 ? 'row-bad' : ''),
    onRow: (d) => detail(d),
    rowActions: (d) => [
      { label: 'Properties', icon: 'info', run: () => detail(d) },
      ...(isTauri ? [] : [d.problem === 22 ? { label: 'Enable device', icon: 'play', admin: true, run: () => act('device.enable', d) } : { label: 'Disable device', icon: 'stop', admin: true, danger: true, run: () => act('device.disable', d) }]),
      '-', { label: isTauri ? 'Rescan PCI bus' : 'Scan for hardware changes', icon: 'refresh', admin: true, run: () => api.act('device.rescan', {}, { title: isTauri ? 'Rescan the PCI bus' : 'Scan for hardware changes', admin: true, body: isTauri ? '<p>Writes <code>1</code> to <code>/sys/bus/pci/rescan</code> (through pkexec) so the kernel re-enumerates PCI devices.</p>' : '<p>Runs <code>pnputil /scan-devices</code> to re-enumerate Plug and Play devices.</p>' }) },
      { label: isTauri ? 'Copy device ID' : 'Copy instance ID', icon: 'copy', run: () => { navigator.clipboard?.writeText(d.id); toast('Copied'); } },
    ],
  });
  const refresh = () => t.set((showHidden ? all : present).filter((d) => !cls || d.class === cls));
  paintTree(); refresh();

  async function act(kind, d) {
    const r = await api.act(kind, { id: d.id }, {
      title: kind === 'device.disable' ? `Disable ${d.name}?` : `Enable ${d.name}?`, admin: true, danger: kind === 'device.disable',
      body: `<p class="mono small">${esc(d.id)}</p>`, impact: kind === 'device.disable' ? 'The device stops working immediately. Disabling storage, display or input controllers can make the system unusable until re-enabled.' : '',
    });
    if (r?.ok) { api.invalidate('devices'); window.dispatchEvent(new Event('pb:refresh')); }
  }
  async function detail(d) {
    const dr = drawer(d.name, skeleton(8), { sub: `${esc(d.class)} · ${d.present ? 'present' : 'not present'}` });
    try {
      const p = await api.query('device_details', { id: d.id });
      dr.querySelector('.drawer-body').innerHTML = `
        ${d.problem && d.problem !== 22 ? `<div class="callout bad">${icon('alert')}<div><b>Code ${d.problem}</b><small>${esc(PROBLEM[d.problem] || 'Device problem')}</small></div></div>` : ''}
        <h4>General</h4>${kv([['Name', esc(d.name)], ['Manufacturer', esc(d.manufacturer)], ['Class', esc(d.class)], ['Status', tag(d.status)], ['Location', esc(p.LocationInfo)], ['Enumerator', esc(p.EnumeratorName)]])}
        ${isTauri ? `<h4>Driver</h4>${kv([['Kernel driver', `<span class="mono">${esc(d.service || 'none')}</span>`], ['Provider', esc(p.DriverProvider)], ['Version', `<span class="mono">${esc(p.DriverVersion)}</span>`], ['Module file', `<span class="mono wrap">${esc(p.DriverInfPath)}</span>`], ['Description', esc(p.Description)], ['License', esc(p.License)], ['Signer', esc(p.Signer)]])}
        <h4>Identification</h4>${kv([['Device ID', `<span class="mono wrap">${esc(d.id)}</span>`], ['Vendor:device', `<pre>${esc(p.HardwareIds)}</pre>`], ['Kernel modules', p.CompatibleIds ? `<pre>${esc(p.CompatibleIds)}</pre>` : ''], ['sysfs parent', `<span class="mono wrap">${esc(p.Parent)}</span>`]])}` : `<h4>Driver</h4>${kv([['Provider', esc(p.DriverProvider)], ['Version', `<span class="mono">${esc(p.DriverVersion)}</span>`], ['Date', date(p.DriverDate, false)], ['INF', `<span class="mono">${esc(p.DriverInfPath)}</span>`], ['Service', `<span class="mono">${esc(d.service)}</span>`]])}
        <h4>Identification</h4>${kv([['Instance ID', `<span class="mono wrap">${esc(d.id)}</span>`], ['Hardware IDs', `<pre>${esc(p.HardwareIds)}</pre>`], ['Compatible IDs', p.CompatibleIds ? `<pre>${esc(p.CompatibleIds)}</pre>` : ''], ['Parent', `<span class="mono wrap">${esc(p.Parent)}</span>`]])}
        <h4>History</h4>${kv([['First installed', date(p.FirstInstallDate)], ['Installed', date(p.InstallDate)], ['Last arrival', date(p.LastArrivalDate)]])}`}`;
    } catch (e) { dr.querySelector('.drawer-body').innerHTML = `<div class="err">${esc(e)}</div>`; }
  }
}

// ───────────────────────────── Drivers Center ─────────────────────────────
export async function drivers(root, params = {}) {
  root.innerHTML = `<div class="grid g4" id="drStats">${skeleton(2)}</div><div class="grid g-2-1"><div id="drTbl">${skeleton(10)}</div><div id="drSide"></div></div>`;
  const list = await api.query('drivers', {}, { force: params.force });
  const now = Date.now();
  const age = (d) => (d.date ? (now - new Date(d.date)) / 86400e3 / 365 : null);
  const unsigned = list.filter((d) => d.signed === false);
  const old = list.filter((d) => age(d) > 5 && d.provider !== 'Microsoft');
  const providers = {}; list.forEach((d) => (providers[d.provider || 'Unknown'] = (providers[d.provider || 'Unknown'] || 0) + 1));
  root.querySelector('#drStats').innerHTML = [
    stat(isTauri ? 'Loaded modules' : 'Installed drivers', num(list.length), `${Object.keys(providers).length} providers`),
    stat('Third-party', num(list.filter((d) => d.provider && !/^(Microsoft|Linux kernel)$/.test(d.provider)).length), isTauri ? 'out-of-tree modules (DKMS, vendor)' : 'non-inbox drivers', isTauri && list.some((d) => d.provider === 'Third-party') ? 'warn' : ''),
    stat('Unsigned', num(unsigned.length), unsigned.length ? (isTauri ? 'no module signature (fine unless Secure Boot / lockdown)' : 'review immediately') : 'all drivers signed', unsigned.length ? (isTauri ? 'warn' : 'bad') : 'good'),
    stat('Older than 5 years', num(old.length), 'third-party, candidates for update', old.length ? 'warn' : ''),
  ].join('');
  table(root.querySelector('#drTbl'), {
    exportName: 'drivers', placeholder: 'Search device, provider, INF…', searchKeys: ['device', 'provider', 'inf', 'version', 'class', 'manufacturer'],
    filters: [{ key: 'provider', label: 'Provider', options: Object.keys(providers).sort() }, { key: 'class', label: 'Class', options: [...new Set(list.map((d) => d.class).filter(Boolean))].sort() }],
    sort: 3, dir: 1,
    columns: [
      { key: 'device', label: 'Device', render: (d) => `<b>${esc(d.device)}</b><small class="block">${esc(d.class || '')}</small>` },
      { key: 'provider', label: 'Provider', width: '120px' },
      { key: 'version', label: 'Version', width: '140px', mono: true },
      isTauri ? { key: 'usedBy', label: 'Used by', width: '140px', cls: 'clip mono' } : { key: 'date', label: 'Date', width: '120px', sort: (d) => d.date || '', render: (d) => `${date(d.date, false)}${age(d) > 5 && d.provider !== 'Microsoft' ? ' <span class="tag warn">old</span>' : ''}` },
      { key: 'inf', label: isTauri ? 'Module file' : 'INF', width: '130px', mono: true },
      { key: 'signed', label: 'Signature', width: '100px', render: (d) => (d.signed === false ? tag('Unsigned', isTauri ? 'warn' : 'bad') : d.signed === null ? tag('Built-in', 'muted') : tag('Signed', 'good')) },
    ],
    onRow: (d) => drawer(d.device, isTauri ? kv([['Module', `<span class="mono">${esc(d.id)}</span>`], ['Description', esc(d.description)], ['Provider', esc(d.provider)], ['Version', esc(d.version)], ['File', `<span class="mono wrap">${esc(d.path)}</span>`], ['Signed', d.signed ? 'Yes' : d.signed === null ? 'Built into the kernel' : 'No'], ['Signer', esc(d.signer)], ['Author', esc(d.manufacturer)], ['License', esc(d.license)], ['Size', bytes(d.size)], ['Used by', `<span class="mono wrap">${esc(d.usedBy || '—')}</span>`]]) : kv([['Provider', esc(d.provider)], ['Version', esc(d.version)], ['Date', date(d.date, false)], ['INF', esc(d.inf)], ['Signed', d.signed ? 'Yes' : 'No'], ['Signer', esc(d.signer)], ['Manufacturer', esc(d.manufacturer)], ['Device ID', `<span class="mono wrap">${esc(d.id)}</span>`]]), { sub: esc(d.class) }),
  });
  const side = root.querySelector('#drSide');
  side.innerHTML = panel('Providers', bars(Object.entries(providers).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([label, value]) => ({ label, value })))) +
    panel(isTauri ? 'Firmware updates' : 'Driver updates', isTauri ? `<p class="muted small">Linux drivers ship with the kernel and update with the system packages. Device firmware is checked through fwupd (LVFS).</p><button class="btn primary sm" id="drUpd">${icon('refresh')} Check fwupd</button><div id="drUpdRes"></div>` : `<p class="muted small">Queries Windows Update for applicable driver packages. This can take a minute.</p><button class="btn primary sm" id="drUpd">${icon('refresh')} Check Windows Update</button><div id="drUpdRes"></div>`, { sub: isTauri ? 'fwupdmgr get-updates' : 'Microsoft Update catalogue' });
  side.querySelector('#drUpd').onclick = async (e) => {
    busy(e.currentTarget, true);
    try {
      const u = await api.query('driver_updates', {}, { force: true });
      side.querySelector('#drUpdRes').innerHTML = u.length ? `<div class="list">${u.map((x) => `<div class="li"><b>${esc(x.title)}</b><small>${esc(x.model || '')} · ${bytes(x.size)}</small></div>`).join('')}</div>${isTauri ? '<p class="small muted">Install with <code>fwupdmgr update</code>.</p>' : `<button class="btn ghost sm" data-u>${icon('external')} Install via Windows Update</button>`}` : empty(isTauri ? 'No firmware updates offered' : 'No driver updates offered');
      side.querySelector('[data-u]')?.addEventListener('click', () => api.launch('settings-update'));
    } catch (x) { toast(String(x), 'bad'); }
    busy(e.currentTarget, false);
  };
}

// ───────────────────────────── Disk Management ─────────────────────────────
export async function disks(root, params = {}) {
  root.innerHTML = skeleton(10);
  const { disks: dk, partitions, volumes } = await api.query('disks', {}, { force: params.force });
  const total = dk.reduce((a, d) => a + (d.size || 0), 0);
  const volBy = (l) => volumes.find((v) => v.letter && v.letter === l);
  root.innerHTML = `<div class="grid g4">${[
    stat('Physical disks', num(dk.length), bytes(total) + ' raw capacity'),
    stat('Volumes', num(volumes.length), `${volumes.filter((v) => v.letter).length} with drive letters`),
    stat('Free space', bytes(volumes.reduce((a, v) => a + (v.free || 0), 0)), `of ${bytes(volumes.reduce((a, v) => a + (v.size || 0), 0))} formatted`),
    stat('Health', dk.every((d) => /healthy|ok/i.test(d.health)) ? 'All healthy' : 'Attention', `${dk.filter((d) => !/healthy|ok/i.test(d.health)).length} issue(s)`, dk.every((d) => /healthy|ok/i.test(d.health)) ? 'good' : 'bad'),
  ].join('')}</div>
  <div class="disk-maps">${dk.map((d) => {
    const parts = partitions.filter((p) => p.disk === d.number).sort((a, b) => a.offset - b.offset);
    const unalloc = Math.max(0, d.size - parts.reduce((a, p) => a + p.size, 0));
    return `<section class="panel disk-row"><div class="disk-id">${icon(d.media === 'HDD' ? 'disk' : 'ssd')}<div><b>Disk ${d.number}</b><small>${esc(d.bus)} · ${esc(d.media || '')} · ${esc(d.style)}</small><small>${bytes(d.size)}</small>${tag(d.health)} ${d.offline ? tag('Offline', 'warn') : ''}</div></div>
      <div class="pmap">${parts.map((p) => { const v = p.letter ? volBy(p.letter) : null; const used = v ? ((v.size - v.free) / v.size) * 100 : 0;
        return `<div class="pseg ${p.letter ? 'lettered' : 'sys'}" style="flex:${Math.max(p.size / d.size, 0.06)}" title="${esc(p.type)} · ${bytes(p.size)}"><b>${p.letter ? `${p.letter}: ${esc(v?.label || '')}` : esc(p.type)}</b><small>${bytes(p.size)} ${v ? esc(v.fs) : ''}</small>${v ? `<div class="pfill"><i style="width:${used}%"></i></div><small>${bytes(v.free)} free</small>` : `<small>${p.boot ? 'Boot · ' : ''}${p.system ? 'System' : p.hidden ? 'Hidden' : ''}</small>`}</div>`; }).join('')}
        ${unalloc > 1024 ** 3 ? `<div class="pseg unalloc" style="flex:${unalloc / d.size}"><b>Unallocated</b><small>${bytes(unalloc)}</small></div>` : ''}</div></section>`;
  }).join('')}</div>
  <div id="dkTabs"></div>`;
  tabs(root.querySelector('#dkTabs'), [{ id: 'vol', label: 'Volumes', count: volumes.length }, { id: 'phys', label: 'Physical disks', count: dk.length }, { id: 'part', label: 'Partitions', count: partitions.length }], (id, body) => {
    if (id === 'vol') table(body, {
      exportName: 'volumes', rows: volumes,
      columns: [
        { key: 'letter', label: 'Volume', render: (v) => `<b>${v.letter ? v.letter + ':' : '—'}</b> ${esc(v.label || '')}` }, { key: 'fs', label: 'File system', width: '100px' }, { key: 'type', label: 'Type', width: '90px' },
        { key: 'health', label: 'Health', width: '100px', render: (v) => tag(v.health) }, { key: 'size', label: 'Capacity', align: 'r', render: (v) => bytes(v.size) }, { key: 'free', label: 'Free', align: 'r', render: (v) => bytes(v.free) },
        { key: 'used', label: 'Used', width: '170px', sort: (v) => (v.size ? 1 - v.free / v.size : 0), render: (v) => (v.size ? `<span class="inline-bar">${bar((1 - v.free / v.size) * 100, v.free / v.size < 0.1 ? 'red' : 'teal')}<small>${pct((1 - v.free / v.size) * 100)}</small></span>` : '—') },
      ],
      rowActions: (v) => [
        { label: 'Analyze storage', icon: 'chart', disabled: !v.letter, run: () => import('../main.js').then((m) => m.go('storage', { path: `${v.letter}:\\` })) },
        { label: 'Optimize (TRIM / defragment)', icon: 'bolt', admin: true, disabled: !v.letter, run: () => api.act('volume.optimize', { letter: v.letter }, { title: `Optimize ${v.letter}:`, admin: true, body: '<p>Runs <code>Optimize-Volume</code>: retrim on SSDs, defragmentation on HDDs. Can take a while.</p>' }) },
        { label: 'Online file system scan', icon: 'check', admin: true, disabled: !v.letter, run: () => api.act('volume.scan', { letter: v.letter }, { title: `Scan ${v.letter}: for errors`, admin: true, body: '<p>Runs <code>Repair-Volume -Scan</code> (online, read-only, like chkdsk /scan). No repairs are made.</p>' }) },
        '-', { label: 'Partition / format in Disk Management…', icon: 'external', run: () => api.launch('diskmgmt') },
      ],
    });
    if (id === 'phys') table(body, {
      exportName: 'physical-disks', rows: dk,
      columns: [
        { key: 'number', label: '#', width: '40px' }, { key: 'name', label: 'Model', render: (d) => `<b>${esc(d.name)}</b><small class="block mono">${esc(d.serial)}</small>` }, { key: 'media', label: 'Media', width: '70px' }, { key: 'bus', label: 'Bus', width: '70px' },
        { key: 'size', label: 'Size', align: 'r', render: (d) => bytes(d.size) }, { key: 'health', label: 'Health', render: (d) => tag(d.health) }, { key: 'temperature', label: 'Temp', align: 'r', render: (d) => (d.temperature ? `${d.temperature} °C` : '—') },
        { key: 'wear', label: 'Wear', align: 'r', render: (d) => (d.wear !== null && d.wear !== undefined ? pct(d.wear) : '—') }, { key: 'powerOnHours', label: 'Power-on', align: 'r', render: (d) => (d.powerOnHours ? `${num(d.powerOnHours)} h` : '—') }, { key: 'firmware', label: 'Firmware', mono: true },
      ],
      onRow: (d) => drawer(`Disk ${d.number} · ${d.name}`, kv([['Serial', esc(d.serial)], ['Bus', esc(d.bus)], ['Media', esc(d.media)], ['Partition style', esc(d.style)], ['Capacity', bytes(d.size)], ['Allocated', bytes(d.allocated)], ['Operational status', esc(d.status)], ['Health', tag(d.health)], ['Boot / System', `${d.boot ? 'Boot ' : ''}${d.system ? 'System' : ''}` || 'No'], ['Read-only', d.readOnly ? 'Yes' : 'No'], ['Firmware', esc(d.firmware)], ['Temperature', d.temperature ? `${d.temperature} °C` : '—'], ['Wear', d.wear !== null ? pct(d.wear) : '—'], ['Power-on hours', num(d.powerOnHours)], ['Read errors', num(d.readErrors)]]), { sub: 'Storage reliability counters require administrator rights on some systems' }),
    });
    if (id === 'part') table(body, {
      exportName: 'partitions', rows: partitions,
      columns: [{ key: 'disk', label: 'Disk', width: '60px' }, { key: 'number', label: '#', width: '50px' }, { key: 'letter', label: 'Letter', width: '70px' }, { key: 'type', label: 'Type' }, { key: 'offset', label: 'Offset', align: 'r', render: (p) => bytes(p.offset) }, { key: 'size', label: 'Size', align: 'r', render: (p) => bytes(p.size) }, { key: 'flags', label: 'Flags', render: (p) => [p.boot && 'Boot', p.system && 'System', p.active && 'Active', p.hidden && 'Hidden'].filter(Boolean).map((x) => tag(x, 'muted')).join(' ') || '—' }],
    });
  });
}

// ───────────────────────────── Storage Analyzer ─────────────────────────────
export async function storage(root, params = {}) {
  const vols = (await api.volumes()) || [];
  let path = params.path || (isTauri ? '/home' : '') || vols[0]?.mount || 'C:\\';
  root.innerHTML = `
    <div class="toolbar-row"><div class="seg" id="stVols">${vols.map((v) => `<button data-p="${esc(v.mount)}">${esc(v.mount)} <small>${bytes(v.free)} free</small></button>`).join('')}</div>
      <label class="path-input">${icon('folder')}<input id="stPath" value="${esc(path)}"/></label><button class="btn primary" id="stGo">${icon('search')} Analyze</button></div>
    <div id="stRes"></div>
    <div id="stClean"></div>`;
  const res = root.querySelector('#stRes');
  const run = async (p) => {
    path = p; root.querySelector('#stPath').value = p;
    root.querySelectorAll('#stVols button').forEach((b) => b.classList.toggle('on', p.toUpperCase() === b.dataset.p.toUpperCase()));
    res.innerHTML = panel(`Scanning ${p}`, `<div class="scan-anim">${icon('radar')}<b>Walking the folder tree…</b><small>${isTauri ? 'Symbolic links and other file systems are skipped.' : 'Junctions and symbolic links are skipped.'} Scans stop after 25 s and report partial results.</small></div>`);
    try {
      const r = await api.storageScan(p, 25);
      const posix = p.startsWith('/');
      const crumbs = posix ? ['/', ...p.split('/').filter(Boolean)] : p.replace(/\\$/, '').split('\\');
      const crumbPath = (i) => (posix ? (i === 0 ? '/' : '/' + crumbs.slice(1, i + 1).join('/')) : crumbs.slice(0, i + 1).join('\\') + (i === 0 ? '\\' : ''));
      const parent = crumbs.length > 1 ? crumbPath(crumbs.length - 2) : null;
      const top = r.children.slice(0, 12);
      res.innerHTML = `<div class="grid g4">${[stat('Scanned size', bytes(r.total), esc(r.root)), stat('Files', num(r.files), `${num(r.dirs)} folders`), stat('Inaccessible', num(r.errors), isTauri ? 'permission denied' : 'permission denied / in use', r.errors ? 'warn' : ''), stat('Scan time', `${(r.elapsedMs / 1000).toFixed(1)} s`, r.truncated ? 'partial — time budget reached' : 'complete', r.truncated ? 'warn' : 'good')].join('')}</div>
        <div class="grid g-2-1"><div>${panel('Folders & files', `<div class="crumbs">${parent ? `<button class="btn ghost sm" data-p="${esc(parent)}">↑ Up</button>` : ''}${crumbs.map((c, i) => `<button class="crumb" data-p="${esc(crumbPath(i))}">${esc(c)}</button>`).join('<i>›</i>')}</div>
          <div class="treemap">${top.map((c, i) => `<button class="tm t${i % 8}" style="flex-grow:${Math.max(c.size / (r.total || 1), 0.02)}" ${c.dir ? `data-p="${esc(c.path)}"` : ''} title="${esc(c.path)}"><b>${esc(c.name)}</b><small>${bytes(c.size)} · ${pct((c.size / (r.total || 1)) * 100, 1)}</small></button>`).join('')}</div>
          <div id="stList"></div>`)}</div>
          <div>${panel('By file type', bars(r.extensions.map((e) => ({ label: '.' + e.ext.replace(/^\(none\)$/, '—'), value: e.size, title: `${num(e.count)} files` })), { fmt: (v) => bytes(v), tone: 'violet' }))}</div></div>
        ${panel('Largest files', '<div id="stBig"></div>', { sub: 'Top 60 by size' })}`;
      table(res.querySelector('#stList'), { rows: r.children, exportName: 'folders', dense: true, pageSize: 40, sort: 1, dir: -1,
        columns: [{ key: 'name', label: 'Name', render: (c) => `${icon(c.dir ? 'folder' : 'file')} ${c.dir ? `<a data-p="${esc(c.path)}">${esc(c.name)}</a>` : esc(c.name)}${c.mount ? ' ' + tag('other file system', 'muted') : c.link ? ' ' + tag('link', 'muted') : ''}` }, { key: 'size', label: 'Size', align: 'r', render: (c) => bytes(c.size) }, { key: 'share', label: 'Share', width: '160px', sort: (c) => c.size, render: (c) => `<span class="inline-bar">${bar((c.size / (r.total || 1)) * 100, 'blue')}<small>${pct((c.size / (r.total || 1)) * 100, 1)}</small></span>` }, { key: 'items', label: 'Files', align: 'r', render: (c) => num(c.items) }] });
      table(res.querySelector('#stBig'), { rows: r.largest, exportName: 'largest-files', dense: true, pageSize: 20, sort: 1, dir: -1,
        columns: [{ key: 'path', label: 'Path', mono: true, cls: 'clip' }, { key: 'size', label: 'Size', align: 'r', width: '110px', render: (f) => bytes(f.size) }, { key: 'modified', label: 'Modified', width: '160px', render: (f) => date(f.modified) }] });
    } catch (e) { res.innerHTML = `<div class="err">${icon('alert')} ${esc(e)}</div>`; }
  };
  root.addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (b && root.contains(b)) run(b.dataset.p); });
  root.querySelector('#stGo').onclick = () => run(root.querySelector('#stPath').value.trim());
  root.querySelector('#stPath').onkeydown = (e) => e.key === 'Enter' && run(e.target.value.trim());

  const clean = root.querySelector('#stClean');
  clean.innerHTML = panel('Cleanup candidates', skeleton(5), { sub: 'Known cache and temporary locations' });
  api.cleanup().then((c) => {
    const total = c.reduce((a, x) => a + x.size, 0);
    clean.innerHTML = panel('Cleanup candidates', `<div class="clean-list">${c.map((x) => `<div class="clean"><div><b>${esc(x.label)}</b><small class="mono">${esc(x.path)}</small></div><span>${bytes(x.size)}${x.partial ? '+' : ''}<small>${num(x.files)} files</small></span>${x.action ? `<button class="btn sm" data-clean="${x.action}">Clean</button>` : '<span></span>'}</div>`).join('')}</div>
      ${isTauri ? '' : `<div class="clean-foot"><button class="btn ghost sm" data-recycle>${icon('trash')} Empty Recycle Bin</button><button class="btn ghost sm" data-cm>${icon('external')} Disk Cleanup (cleanmgr)</button><button class="btn ghost sm" data-ss>${icon('external')} Storage Sense</button></div>`}`, { sub: `${bytes(total)} in known locations`, tools: '' });
    const CLEAN = {
      'storage.clean_temp': ['Clean temporary files', isTauri ? '<p>Deletes <b>your</b> files and folders in <code>/tmp</code> that are older than 24 hours. Files of other users are never touched.</p>' : '<p>Deletes files older than 24 hours from <code>%TEMP%</code>. Files that are in use are skipped.</p>', isTauri ? 'Deleted files do not go to the Trash.' : 'Deleted files do not go to the Recycle Bin.'],
      'storage.clean_thumbs': ['Clear the thumbnail cache', '<p>Deletes <code>~/.cache/thumbnails</code>. File managers regenerate thumbnails on demand.</p>', ''],
      'storage.empty_recycle': ['Empty the Trash?', '<p>Permanently deletes everything in <code>~/.local/share/Trash</code>.</p>', 'This cannot be undone.'],
    };
    clean.querySelectorAll('[data-clean]').forEach((b) => b.addEventListener('click', async () => { const [title, body, impact] = CLEAN[b.dataset.clean] || [b.dataset.clean, '', '']; const r = await api.act(b.dataset.clean, {}, { title, body, impact, danger: true, confirm: 'Delete files' }); if (r?.ok) setTimeout(() => window.dispatchEvent(new Event('pb:refresh')), 300); }));
    if (isTauri) return;
    clean.querySelector('[data-recycle]').onclick = () => api.act('storage.empty_recycle', {}, { title: 'Empty the Recycle Bin?', danger: true, confirm: 'Empty', impact: 'Items in the Recycle Bin are permanently deleted on all drives.' });
    clean.querySelector('[data-cm]').onclick = () => api.launch('cleanmgr');
    clean.querySelector('[data-ss]').onclick = () => api.launch('settings-storage');
  });
  run(path);
}
