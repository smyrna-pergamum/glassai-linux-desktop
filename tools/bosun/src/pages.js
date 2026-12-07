// Page renderers. Each takes (root, snap, params) and may return a cleanup function.
import { api, isTauri } from './api.js';
import logoUrl from './assets/logo.svg';
import { esc, icon, panel, stat, tag, table, kv, bars, empty, date, ago, num, menu, drawer, $ } from './ui.js';
import { deviceTree, kindIcon } from './tree.js';
import { renderDevice, openDevice, statusTag, deviceActions } from './details.js';

const go = (id, params) => window.dispatchEvent(new CustomEvent('pb:go', { detail: { id, params } }));
const ls = { get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };

function counts(snap) {
  const c = { all: 0, problem: 0, disabled: 0, hidden: 0, notPresent: 0 };
  for (const d of snap.devices) {
    if (d === snap.root) continue;
    c.all++;
    if (d.status === 'problem') c.problem++;
    if (d.status === 'disabled') c.disabled++;
    if (d.status === 'notPresent') c.notPresent++;
    if (d.hidden) c.hidden++;
  }
  return c;
}

export function driverGroups(snap) {
  const m = new Map();
  for (const d of snap.devices) {
    const v = d.driver; if (!v) continue;
    const key = [v.name || v.service, v.provider, v.version, v.inf || v.module].join('|');
    if (!m.has(key)) m.set(key, { ...v, label: v.name || v.service || v.module, devices: [] });
    m.get(key).devices.push(d);
  }
  return [...m.values()];
}

// ── Overview ──────────────────────────────────────────────────
export function overview(root, snap) {
  const c = counts(snap);
  const drivers = driverGroups(snap);
  const classes = new Map();
  const buses = new Map();
  for (const d of snap.devices) {
    if (d === snap.root || d.hidden) continue;
    classes.set(d.class, (classes.get(d.class) || 0) + 1);
    buses.set(d.bus || '—', (buses.get(d.bus || '—') || 0) + 1);
  }
  const attn = snap.devices.filter((d) => d.status === 'problem' || d.status === 'disabled').slice(0, 12);
  const top = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([label, value]) => ({ label, value }));
  root.innerHTML = `
    <section class="hero"><div class="hero-id"><span class="hero-pc">${icon('pc')}</span><div><small>${esc(snap.os)}</small><h2>${esc(snap.host)}</h2>
      <div class="hero-src">${tag(snap.source, isTauri ? 'info' : 'warn')}${tag(snap.canModify ? (snap.elevated ? 'Administrator · changes allowed' : 'Standard user · changes need admin') : 'Read-only platform', snap.canModify && snap.elevated ? 'good' : 'muted')}</div></div></div>
      <div class="hero-stats">${stat('Collected', esc(date(snap.collectedAt)))}${stat('Scan time', `${num(snap.elapsedMs)} ms`)}${stat('Device classes', num(classes.size))}</div></section>
    ${snap.warnings?.length ? `<div class="callout warn">${icon('alert')}<div><b>Some information is limited</b><small>${snap.warnings.map(esc).join('<br>')}</small></div></div>` : ''}
    <div class="ov-stats">
      <div class="stat info click" data-go="by-type"><span>Devices</span><b>${num(c.all - c.hidden)}</b><small>visible in the tree</small></div>
      <div class="stat ${c.problem ? 'bad' : 'good'} click" data-go="problems"><span>Problems</span><b>${num(c.problem)}</b><small>need attention</small></div>
      <div class="stat ${c.disabled ? 'warn' : ''} click" data-go="problems"><span>Disabled</span><b>${num(c.disabled)}</b><small>turned off</small></div>
      <div class="stat click" data-go="hidden"><span>Hidden</span><b>${num(c.hidden)}</b><small>${num(c.notPresent)} not connected</small></div>
      <div class="stat click" data-go="drivers"><span>Drivers</span><b>${num(drivers.length)}</b><small>distinct packages</small></div>
      <div class="stat click" data-go="by-connection"><span>Buses</span><b>${num(buses.size)}</b><small>enumerators</small></div>
    </div>
    <div class="grid g-2-1">
      <div>${panel('Devices that need attention', attn.length ? `<div class="attn">${attn.map((d) => `<button data-dev="${esc(d.id)}">${icon(d.status === 'disabled' ? 'ban' : 'alert')}<span><b>${esc(d.name)}</b><small>${esc(d.problemText || d.class)}</small></span>${statusTag(d)}</button>`).join('')}</div>` : empty('Everything is working', 'No device reports a problem.'), { sub: 'Problem codes and disabled devices' })}</div>
      <div>${panel('By device type', bars(top(classes, 9), { tone: 'blue' }), { sub: 'Visible devices per class' })}${panel('By bus', bars(top(buses, 8), { tone: 'violet' }), { sub: 'PCI, USB, ACPI, HID, …' })}</div>
    </div>`;
  root.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
  root.querySelectorAll('[data-dev]').forEach((b) => (b.onclick = () => go('by-type', { select: b.dataset.dev })));
}

// ── Device tree (by type / by connection) ─────────────────────
export function devices(mode) {
  return (root, snap, params = {}) => {
    const wide = () => matchMedia('(min-width: 1181px)').matches;
    let showHidden = ls.get('bosun-hidden', '') === '1';
    root.innerHTML = `<div class="dm">
      <section class="panel dm-tree"><header class="panel-head"><div><h3>${mode === 'type' ? 'Devices by type' : 'Devices by connection'}</h3><small>${mode === 'type' ? 'Grouped by device class, like the classic Device Manager' : 'Physical topology: root → ACPI / PCI → bridges → USB → interfaces'}</small></div>
        <div class="panel-tools"><button class="icon-btn sm" data-x="expand" title="Expand all">${icon('expand')}</button><button class="icon-btn sm" data-x="collapse" title="Collapse all">${icon('collapse')}</button></div></header>
        <div class="panel-body">
          <div class="dm-tools">
            <label class="tbl-search">${icon('search')}<input placeholder="Filter by name, hardware ID, driver…" value="${esc(params.q || '')}" /></label>
            <div class="seg" role="group" aria-label="View"><button data-mode="type" class="${mode === 'type' ? 'on' : ''}">By type</button><button data-mode="connection" class="${mode === 'connection' ? 'on' : ''}">By connection</button></div>
            <button class="btn sm ${showHidden ? 'primary' : ''}" data-x="hidden" title="Show hidden devices (Ctrl+H)">${icon(showHidden ? 'eye' : 'eyeoff')} Hidden</button>
            ${snap.canModify ? `<button class="btn sm" data-x="rescan" title="Scan for hardware changes">${icon('radar')} Scan</button>` : ''}
          </div>
          <div class="tree" id="tree"></div>
          <div class="tree-foot"><span id="treeCount"></span><span>↑ ↓ ← → navigate · Enter opens · right-click for actions</span></div>
        </div></section>
      <section class="panel dm-detail"><div class="panel-body" id="detail"><div class="empty detail-empty"><div class="empty-ico">◌</div><b>Select a device</b><small>Properties, driver, hardware IDs and relations appear here.</small></div></div></section>
    </div>`;
    const detail = $('#detail', root);
    // Wide windows show the selection in the side pane; narrow ones open the drawer on click.
    const show = (d, via) => {
      if (wide()) renderDevice(detail, snap, d, { onGoto: (id) => t.reveal(id) });
      else if (via === 'click') openDevice(snap, d, { onGoto: (id) => t.reveal(id) });
    };
    const t = deviceTree($('#tree', root), snap, {
      mode, showHidden, selected: params.select || null,
      onSelect: show,
      onOpen: (d) => openDevice(snap, d, { onGoto: (id) => t.reveal(id) }),
      onCount: (n) => { $('#treeCount', root).textContent = `${num(n)} devices shown`; },
      onMenu: (d, e) => menu({ getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY }) }, [
        { label: 'Properties', icon: 'info', run: () => openDevice(snap, d, { onGoto: (id) => t.reveal(id) }) }, '-', ...deviceActions(d, snap)]),
    });
    if (params.q) t.search(params.q);
    $('.tbl-search input', root).addEventListener('input', (e) => t.search(e.target.value));
    root.querySelectorAll('[data-mode]').forEach((b) => (b.onclick = () => go(b.dataset.mode === 'type' ? 'by-type' : 'by-connection', {})));
    const toggleHidden = () => { showHidden = !showHidden; ls.set('bosun-hidden', showHidden ? '1' : ''); go(mode === 'type' ? 'by-type' : 'by-connection', { q: $('.tbl-search input', root).value }); };
    root.querySelector('[data-x="hidden"]').onclick = toggleHidden;
    root.querySelector('[data-x="expand"]').onclick = () => t.expandAll();
    root.querySelector('[data-x="collapse"]').onclick = () => t.collapseAll();
    const rescan = root.querySelector('[data-x="rescan"]');
    if (rescan) rescan.onclick = async () => {
      const r = await api.act('devices.rescan', '', { title: 'Scan for hardware changes?', body: snap.platform === 'linux' ? '<p>The kernel rescans the PCI bus (<span class="mono">/sys/bus/pci/rescan</span>) and binds drivers to newly found devices. polkit asks for authorization.</p>' : '<p>Windows re-enumerates every bus and installs drivers for newly found devices.</p>', confirm: 'Scan now' });
      if (r) window.dispatchEvent(new Event('pb:refresh'));
    };
    const key = (e) => { if (e.ctrlKey && e.key.toLowerCase() === 'h') { e.preventDefault(); toggleHidden(); } };
    document.addEventListener('keydown', key);
    if (!params.select) $('#tree', root).focus({ preventScroll: true });
    return () => document.removeEventListener('keydown', key);
  };
}

// ── Drivers ───────────────────────────────────────────────────
export function drivers(root, snap) {
  const rows = driverGroups(snap).map((g) => ({ ...g, count: g.devices.length, firstDevice: g.devices[0]?.name || '' }));
  const providers = [...new Set(rows.map((r) => r.provider).filter(Boolean))].sort();
  const plat = snap.platform;
  root.innerHTML = '<div id="t"></div>';
  table($('#t', root), {
    rows, exportName: 'bosun-drivers', placeholder: 'Filter drivers…', sort: 0,
    searchKeys: ['label', 'provider', 'version', 'inf', 'module', 'service', 'firstDevice'],
    filters: [{ key: 'provider', label: 'Provider', options: providers }],
    columns: [
      { label: 'Driver', key: 'label', render: (r) => `<div class="cell-ico">${icon('drivers')}<span><b>${esc(r.label)}</b><small>${esc(r.firstDevice)}${r.count > 1 ? ` +${r.count - 1}` : ''}</small></span></div>`, width: '34%' },
      { label: 'Provider', key: 'provider' },
      { label: 'Version', key: 'version', mono: true },
      { label: 'Date', key: 'date', width: '100px' },
      { label: plat === 'windows' ? 'INF' : plat === 'macos' ? 'Bundle' : 'Module', key: (r) => r.inf || r.module, mono: true, render: (r) => esc(r.inf || r.module || '—') },
      { label: 'Devices', key: 'count', align: 'r', width: '80px' },
    ],
    onRow: (r) => {
      drawer(r.label, `${kv([['Provider', esc(r.provider)], ['Version', esc(r.version)], ['Date', esc(r.date)], ['INF / package', esc(r.inf)], ['Module / bundle', esc(r.module)], ['Service', esc(r.service)]])}<h4>Devices using this driver</h4><div class="attn">${r.devices.map((d) => `<button data-dev="${esc(d.id)}">${kindIcon(d.kind)}<span><b>${esc(d.name)}</b><small>${esc(d.class)}</small></span>${statusTag(d)}</button>`).join('')}</div>`, { sub: 'Driver package' });
      document.querySelectorAll('#drawer [data-dev]').forEach((b) => (b.onclick = () => openDevice(snap, snap.byId.get(b.dataset.dev))));
    },
  });
}

// ── Problems ──────────────────────────────────────────────────
export function problems(root, snap) {
  const rows = snap.devices.filter((d) => d.status === 'problem' || d.status === 'disabled');
  root.innerHTML = `${rows.length ? '' : `<div class="callout">${icon('check')}<div><b>No problems found</b><small>Every present device reports that it is working, and none is disabled.</small></div></div>`}<div id="t"></div>`;
  table($('#t', root), {
    rows, exportName: 'bosun-problems', placeholder: 'Filter problem devices…', emptyText: 'No problem devices',
    searchKeys: ['name', 'class', 'problemText', 'id'],
    filters: [{ key: 'status', label: 'Status', options: ['problem', 'disabled'] }],
    rowClass: (d) => (d.status === 'problem' ? 'row-bad' : 'row-warn'),
    columns: [
      { label: 'Device', key: 'name', render: (d) => `<div class="cell-ico">${kindIcon(d.kind)}<span><b>${esc(d.name)}</b><small>${esc(d.class)}</small></span></div>`, width: '30%' },
      { label: 'Code', key: 'problemCode', align: 'r', width: '70px', render: (d) => esc(d.problemCode ?? '—') },
      { label: 'Problem', key: 'problemText', cls: 'wrap', render: (d) => `${esc(d.problemText)}${d.problemRemedy ? `<small class="block">${esc(d.problemRemedy)}</small>` : ''}` },
      { label: 'Status', key: 'status', width: '120px', render: statusTag },
    ],
    onRow: (d) => openDevice(snap, d),
    rowActions: (d) => deviceActions(d, snap),
  });
}

// ── Hidden devices ────────────────────────────────────────────
export function hidden(root, snap) {
  const reason = (d) => (!d.present ? 'Not connected' : snap.platform === 'linux' ? 'Virtual device' : snap.platform === 'macos' ? 'No matched driver' : 'Hidden by the system');
  const rows = snap.devices.filter((d) => d.hidden).map((d) => ({ ...d, reason: reason(d) }));
  const note = snap.platform === 'windows'
    ? 'Phantom devices were connected at some point and still have a driver configuration; software devices that Windows marks “do not show” are included too.'
    : snap.platform === 'linux' ? 'Linux virtual devices (/sys/devices/virtual) and ACPI nodes whose _STA reports “not present”.' : 'IOKit nubs that no driver has matched (inactive device-tree nodes).';
  root.innerHTML = `<div class="callout">${icon('eyeoff')}<div><b>${num(rows.length)} hidden devices</b><small>${esc(note)}</small></div></div><div id="t"></div>`;
  table($('#t', root), {
    rows, exportName: 'bosun-hidden', placeholder: 'Filter hidden devices…',
    searchKeys: ['name', 'class', 'id', 'bus'],
    filters: [{ key: 'reason', label: 'Reason', options: [...new Set(rows.map((r) => r.reason))] }],
    rowClass: () => 'ghost',
    columns: [
      { label: 'Device', key: 'name', render: (d) => `<div class="cell-ico">${kindIcon(d.kind)}<span><b>${esc(d.name)}</b><small>${esc(d.class)}</small></span></div>`, width: '34%' },
      { label: 'Reason', key: 'reason', width: '160px' },
      { label: 'Bus', key: 'bus', width: '100px' },
      { label: 'Instance path', key: 'id', mono: true },
    ],
    onRow: (d) => openDevice(snap, snap.byId.get(d.id)),
  });
}

// ── Activity log ──────────────────────────────────────────────
export async function activity(root, snap) {
  const rows = await api.audit();
  root.innerHTML = `<div class="callout">${icon('audit')}<div><b>Every change is recorded</b><small>Enable, disable and rescan requests are appended to <span class="mono">audit.log</span> in the app data folder, whether they succeed or not.${snap.canModify ? '' : ' This platform is read-only, so the log stays empty.'}</small></div></div><div id="t"></div>`;
  table($('#t', root), {
    rows, exportName: 'bosun-activity', placeholder: 'Filter activity…', emptyText: 'No changes recorded yet',
    searchKeys: ['action', 'target', 'message', 'user'],
    columns: [
      { label: 'When', key: 'ts', width: '170px', render: (r) => `${esc(date(r.ts))}<small class="block">${esc(ago(r.ts))}</small>` },
      { label: 'Action', key: 'action', mono: true, width: '150px' },
      { label: 'Device', key: 'target', mono: true, render: (r) => esc(snap.byId.get(r.target)?.name || r.target || 'All devices') },
      { label: 'Result', key: 'ok', width: '90px', render: (r) => tag(r.ok ? 'OK' : 'Failed', r.ok ? 'good' : 'bad') },
      { label: 'Message', key: 'message', cls: 'wrap' },
      { label: 'Admin', key: 'elevated', width: '70px', render: (r) => (r.elevated ? 'Yes' : 'No') },
    ],
  });
}

// ── Settings & about ──────────────────────────────────────────
export async function settings(root, snap) {
  const info = await api.info();
  const theme = ls.get('pb-theme', 'system');
  const density = ls.get('pb-density', 'compact');
  root.innerHTML = `<div class="grid g2">
    <div>${panel('Appearance', `
      <div class="field"><span>Theme</span><div class="seg" data-pref="pb-theme">${['system', 'dark', 'light'].map((t) => `<button data-v="${t}" class="${t === theme ? 'on' : ''}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</div></div>
      <div class="field"><span>Density</span><div class="seg" data-pref="pb-density">${['compact', 'comfortable'].map((t) => `<button data-v="${t}" class="${t === density ? 'on' : ''}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</div></div>
      <label class="chk"><input type="checkbox" id="hidPref" ${ls.get('bosun-hidden', '') === '1' ? 'checked' : ''}/> Show hidden devices in the tree by default</label>`)}
    ${panel('Safety model', `<ul class="bul">
      <li>Reading the device tree never changes anything and needs no administrator rights.</li>
      <li>Enable, disable and “scan for hardware changes” exist on Windows and, under GlassAI, on Linux (driver bind / unbind and PCI rescan). Each one asks for confirmation and states its impact first.</li>
      <li>Changes need administrator rights. Bosun never elevates silently: on Windows it offers a restart through the UAC prompt, on Linux each change is authorized through polkit (pkexec).</li>
      <li>Every requested change is written to an append-only activity log, successful or not.</li>
      <li>Reading uses sysfs on Linux and the IOKit registry on macOS (read-only there).</li>
      <li>No network access, no telemetry. The device data stays on this computer.</li></ul>`)}</div>
    <div>${panel('About', `<div class="about-card"><img src="${logoUrl}" alt=""/><div><b>Bosun Device Manager</b><small class="muted">Version ${esc(info.version)} · ${esc(info.platform)} · MIT License</small></div></div>
      <p class="muted">Bosun looks after the ship's gear: it lists every device in this computer, how it is connected, which driver runs it and what is wrong with it.</p>
      ${kv([['Data source', esc(snap.source)], ['Platform', esc(snap.os)], ['Privileges', info.elevated ? 'Administrator / root' : 'Standard user'], ['Changes supported', info.canModify ? (info.platform === 'linux' ? 'Yes (pkexec / polkit)' : 'Yes (Windows)') : 'No — read-only'], ['App data', `<span class="mono">${esc(info.dataDir)}</span>`]])}
      <h4>Credits</h4><p class="muted small">The device-tree views and problem-code behaviour follow the familiar Windows Device Manager and the ReactOS <span class="mono">devmgr</span> component, used only as a reference for user experience. ReactOS is GPL-licensed; no ReactOS code is included in Bosun, which is written from scratch and released under the MIT License.</p>
      <p class="muted small">Part of a family of system tools with Bridge Computer Management and Binnacle Resource Manager.</p>`)}</div></div>`;
  root.querySelectorAll('[data-pref]').forEach((seg) => seg.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    ls.set(seg.dataset.pref, b.dataset.v);
    seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    window.dispatchEvent(new Event('pb:prefs'));
  }));
  $('#hidPref', root).onchange = (e) => ls.set('bosun-hidden', e.target.checked ? '1' : '');
}
