import { api, isTauri, askElevation, exportFile } from './api.js';
import { $, $$, esc, icon, toast, closeDrawer, closeMenu, ago } from './ui.js';
import { kindIcon, matches } from './tree.js';
import { openDevice } from './details.js';

const P = () => import('./pages.js');
export const MODULES = [
  { id: 'overview', group: 'Workspace', label: 'Overview', icon: 'overview', desc: 'Health of every device in this computer: problems, disabled and hidden devices, device types and buses.', load: () => P().then((m) => m.overview) },
  { id: 'by-type', group: 'Devices', label: 'By type', icon: 'list', desc: 'Every device grouped by class, with status, properties, driver details and hardware IDs.', load: () => P().then((m) => m.devices('type')) },
  { id: 'by-connection', group: 'Devices', label: 'By connection', icon: 'tree', desc: 'The physical device tree built natively from the system: root, ACPI, PCI bridges, USB hubs and interfaces.', load: () => P().then((m) => m.devices('connection')) },
  { id: 'drivers', group: 'Devices', label: 'Drivers', icon: 'drivers', desc: 'Driver packages in use, with provider, version, date, INF / module and the devices bound to each.', load: () => P().then((m) => m.drivers) },
  { id: 'problems', group: 'Devices', label: 'Problems', icon: 'alert', desc: 'Devices that report a problem code or are disabled, with the explanation and a suggested fix.', load: () => P().then((m) => m.problems) },
  { id: 'hidden', group: 'Devices', label: 'Hidden devices', icon: 'eyeoff', desc: 'Devices the system hides by default: disconnected (phantom), virtual and software devices.', load: () => P().then((m) => m.hidden) },
  { id: 'activity', group: 'System', label: 'Activity log', icon: 'audit', desc: 'Every enable, disable and rescan request made through Bosun, with result and privilege level.', load: () => P().then((m) => m.activity) },
  { id: 'settings', group: 'System', label: 'Settings & about', icon: 'settings', desc: 'Theme, density, the safety model, credits and license.', load: () => P().then((m) => m.settings) },
];

// ── Navigation ──────────────────────────────────────────────
let current = null; let cleanup = null; let currentParams = {};
function renderNav() {
  let g = '';
  $('#nav').innerHTML = MODULES.map((m, i) => {
    const head = m.group !== g ? `<div class="nav-cap">${(g = m.group)}</div>` : '';
    return `${head}<a class="nav-item" href="#${m.id}" data-id="${m.id}" title="${esc(m.label)} (Alt+${i + 1})">${icon(m.icon)}<span>${esc(m.label)}</span><em class="nav-badge" id="nb-${m.id}"></em></a>`;
  }).join('');
}

export async function go(id, params = {}, force = false) {
  const m = MODULES.find((x) => x.id === id) || MODULES[0];
  if (location.hash.slice(1) !== m.id) history.replaceState(null, '', `#${m.id}`);
  current = m; currentParams = params;
  $$('.nav-item').forEach((a) => a.classList.toggle('on', a.dataset.id === m.id));
  $('#crumbGroup').textContent = m.group; $('#crumb').textContent = m.label;
  $('#title').textContent = m.label; $('#desc').textContent = m.desc;
  $('#eyebrow').innerHTML = `${esc(m.group)} <span class="live-tag"><i></i>${isTauri ? 'THIS COMPUTER' : 'DEMO DATA'}</span>`;
  closeDrawer(); closeMenu();
  if (typeof cleanup === 'function') cleanup();
  cleanup = null;
  const fresh = document.createElement('div'); fresh.className = 'page'; $('#page').replaceWith(fresh); fresh.id = 'page';
  fresh.innerHTML = '<div class="page-loading"><i></i><i></i><i></i></div>';
  $('#content').scrollTop = 0;
  try {
    const [render, snap] = await Promise.all([m.load(), api.snapshot(force)]);
    if (current !== m) return;
    cleanup = await render(fresh, snap, params);
    $('#updated').textContent = `Read ${ago(snap.collectedAt)} · ${snap.devices.length} nodes`;
    badges(snap);
  } catch (e) {
    console.error(e);
    if (current === m) fresh.innerHTML = `<div class="err big">${icon('alert')}<div><b>Could not load ${esc(m.label)}</b><small>${esc(e?.message || e)}</small><button class="btn sm" id="retry">Retry</button></div></div>`;
    $('#retry')?.addEventListener('click', () => go(m.id, params, true));
  }
}
window.addEventListener('pb:go', (e) => go(e.detail.id, e.detail.params || {}));
window.addEventListener('pb:refresh', () => current && go(current.id, currentParams, true));
window.addEventListener('hashchange', () => { const id = location.hash.slice(1); if (id && id !== current?.id) go(id); });

function badges(snap) {
  const set = (id, n, tone) => { const b = $(`#nb-${id}`); if (b) { b.textContent = n || ''; b.className = `nav-badge ${n ? tone : ''}`; } };
  set('problems', snap.devices.filter((d) => d.status === 'problem').length, 'bad');
  set('hidden', snap.devices.filter((d) => d.hidden).length, '');
  $('#mHost').textContent = snap.host;
  $('#mOs').textContent = snap.os;
  $('#srcText').textContent = `${snap.source} · ${snap.devices.length} devices`;
}

// ── Theme & preferences ─────────────────────────────────────
const pref = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
let shellDark = window.glassTool ? window.glassTool.dark !== false : true;
const setPref = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } };
function applyPrefs() {
  const t = pref('pb-theme', 'system');
  // Under GlassAI "system" means the shell's light/dark setting.
  const sysDark = window.glassTool ? shellDark : matchMedia('(prefers-color-scheme: dark)').matches;
  const dark = t === 'dark' || (t === 'system' && sysDark);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.density = pref('pb-density', 'compact');
  $('#themeBtn use').setAttribute('href', dark ? '#i-sun' : '#i-moon');
}
window.addEventListener('pb:prefs', applyPrefs);
window.glassTool?.onTheme?.((theme) => { shellDark = theme !== 'light'; applyPrefs(); });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyPrefs);
$('#themeBtn').onclick = () => { setPref('pb-theme', document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); applyPrefs(); };
$('#collapse').onclick = () => { $('#app').classList.toggle('collapsed'); setPref('pb-collapsed', $('#app').classList.contains('collapsed') ? '1' : ''); };
if (pref('pb-collapsed', '')) $('#app').classList.add('collapsed');

// ── Command palette: pages, devices and actions ─────────────
let palItems = []; let palSel = 0;
function openPalette() { $('#palette').classList.add('on'); $('#palInput').value = ''; paintPalette(''); $('#palInput').focus(); }
function closePalette() { $('#palette').classList.remove('on'); }
function paintPalette(q) {
  q = q.trim().toLowerCase();
  const snap = api.cached;
  const fuzzy = (s) => !q || q.split(/\s+/).every((w) => s.toLowerCase().includes(w));
  palItems = [
    ...MODULES.filter((m) => fuzzy(m.label + ' ' + m.desc)).map((m) => ({ k: 'Page', label: m.label, sub: m.desc, ico: icon(m.icon), run: () => go(m.id) })),
    ...[['Refresh device list', () => window.dispatchEvent(new Event('pb:refresh'))], ['Export device inventory (JSON)', () => exportAll('json')], ['Export device inventory (CSV)', () => exportAll('csv')], ['Toggle dark / light theme', () => $('#themeBtn').click()]]
      .filter(([l]) => fuzzy(l)).map(([l, f]) => ({ k: 'Action', label: l, ico: icon('bolt'), run: f })),
  ];
  if (snap && q.length > 1) {
    const devs = snap.devices.filter((d) => matches(d, q)).slice(0, 40);
    palItems.push(...devs.map((d) => ({ k: d.class, label: d.name, sub: d.id, ico: kindIcon(d.kind), run: () => openDevice(snap, d) })));
  }
  palSel = 0;
  $('#palList').innerHTML = palItems.map((it, i) => `<button class="pal-item ${i === 0 ? 'sel' : ''}" data-i="${i}">${it.ico}<span><b>${esc(it.label)}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</span><em>${esc(it.k)}</em></button>`).join('') || '<div class="faint pad">No matches</div>';
}
$('#palInput').addEventListener('input', (e) => paintPalette(e.target.value));
$('#palInput').addEventListener('keydown', (e) => {
  if (!palItems.length) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); palSel = (palSel + (e.key === 'ArrowDown' ? 1 : -1) + palItems.length) % palItems.length; $$('.pal-item').forEach((b, i) => b.classList.toggle('sel', i === palSel)); $$('.pal-item')[palSel]?.scrollIntoView({ block: 'nearest' }); }
  if (e.key === 'Enter' && palItems[palSel]) { closePalette(); palItems[palSel].run(); }
});
$('#palList').addEventListener('click', (e) => { const b = e.target.closest('.pal-item'); if (b) { closePalette(); palItems[+b.dataset.i].run(); } });
$('#palette').addEventListener('click', (e) => e.target.id === 'palette' && closePalette());
$('#cmdOpen').onclick = openPalette;

// ── Export ──────────────────────────────────────────────────
async function exportAll(kind) {
  const s = await api.snapshot();
  const stamp = new Date().toISOString().slice(0, 10);
  const strip = ({ byId, children, root, ...rest }) => rest;
  if (kind === 'json') return exportFile(`bosun-devices-${s.host}-${stamp}.json`, JSON.stringify(strip(s), null, 2));
  const cols = ['name', 'class', 'status', 'problemCode', 'manufacturer', 'bus', 'location', 'id', 'parent'];
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [[...cols, 'driver', 'driverVersion', 'driverProvider', 'hardwareIds'].map(q).join(',')];
  for (const d of s.devices) lines.push([...cols.map((c) => q(d[c])), q(d.driver?.name), q(d.driver?.version), q(d.driver?.provider), q((d.hardwareIds || []).join(' | '))].join(','));
  return exportFile(`bosun-devices-${s.host}-${stamp}.csv`, '﻿' + lines.join('\r\n'));
}

// ── Keyboard ───────────────────────────────────────────────
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); }
  else if (e.key === 'Escape') { closePalette(); closeDrawer(); closeMenu(); }
  else if (e.key === 'F5') { e.preventDefault(); window.dispatchEvent(new Event('pb:refresh')); }
  else if (e.altKey && /^[1-8]$/.test(e.key)) { e.preventDefault(); go(MODULES[+e.key - 1].id); }
  else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'l') { e.preventDefault(); $('#themeBtn').click(); }
});
$('#scrim').onclick = closeDrawer;
$('#refreshBtn').onclick = () => window.dispatchEvent(new Event('pb:refresh'));
$('#reportBtn').onclick = (e) => {
  import('./ui.js').then(({ menu }) => menu(e.currentTarget || $('#reportBtn'), [
    { label: 'Device inventory (JSON)', icon: 'file', run: () => exportAll('json') },
    { label: 'Device inventory (CSV)', icon: 'file', run: () => exportAll('csv') },
  ]));
};

// ── Boot ───────────────────────────────────────────────────
(async function boot() {
  // Optional URL parameters (used for screenshots): ?theme=light|dark&select=<device id>&hidden=1
  const qs = new URLSearchParams(location.search);
  if (/^(light|dark)$/.test(qs.get('theme') || '')) setPref('pb-theme', qs.get('theme'));
  if (qs.get('hidden')) setPref('bosun-hidden', qs.get('hidden') === '1' ? '1' : '');
  applyPrefs(); renderNav();
  if (!isTauri) $('#demoBadge').hidden = false;
  go(location.hash.slice(1) || 'overview', qs.get('select') ? { select: qs.get('select') } : {});
  try {
    const info = await api.info();
    const priv = $('#priv');
    priv.classList.toggle('admin', info.elevated);
    if (info.canModify && info.platform === 'linux') {
      $('#privTitle').textContent = info.elevated ? 'Root' : 'Standard user';
      $('#privSub').textContent = info.elevated ? 'Changes allowed' : 'Changes ask via polkit';
      priv.classList.toggle('admin', true); priv.onclick = null;
    } else if (!info.canModify) {
      $('#privTitle').textContent = info.elevated ? 'Root' : 'Read-only';
      $('#privSub').textContent = 'Changes are Windows-only';
      priv.classList.add('admin'); priv.onclick = null;
    } else {
      $('#privTitle').textContent = info.elevated ? 'Administrator' : 'Standard user';
      $('#privSub').textContent = info.elevated ? 'Enable / disable allowed' : 'Click to restart as administrator';
      priv.onclick = info.elevated ? null : () => askElevation();
    }
  } catch (e) { toast(String(e?.message || e), 'bad'); }
})();
