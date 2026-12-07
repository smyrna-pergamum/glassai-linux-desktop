import { api, appInfo, isTauri, askElevation, exportFile } from './api.js';
import { $, $$, esc, icon, toast, closeDrawer, closeMenu } from './ui.js';
import '../glassai.css'; // GlassAI skin: imported last, only active under html[data-glassai]

const G = () => import('./pages/registry.js');
export const MODULES = [
  { id: 'registry', group: 'Workspace', label: 'dconf Editor', icon: 'reg', desc: 'Browse dconf directories and GlassAI settings, read GVariant values, edit with an automatic dconf dump backup before every change.', load: () => G().then((m) => m.registry) },
  { id: 'backups', group: 'Workspace', label: 'Backups', icon: 'folder', desc: 'The dconf dump backups written before every change — view and restore them (dconf load).', load: () => G().then((m) => m.backups) },
  { id: 'audit', group: 'Workspace', label: 'Activity Log', icon: 'audit', desc: 'Every dconf / settings change with arguments, result and user.', load: () => G().then((m) => m.audit) },
];

let current = null; let cleanup = null; let currentParams = {};
function renderNav() {
  let g = '';
  $('#nav').innerHTML = MODULES.map((m, i) => {
    const head = m.group !== g ? `<div class="nav-cap">${(g = m.group)}</div>` : '';
    return `${head}<a class="nav-item" href="#${m.id}" data-id="${m.id}" title="${esc(m.label)}">${icon(m.icon)}<span>${esc(m.label)}</span><em class="nav-badge" id="nb-${m.id}"></em></a>`;
  }).join('');
}
export async function go(id, params = {}) {
  const m = MODULES.find((x) => x.id === id) || MODULES[0];
  if (location.hash.slice(1) !== m.id) history.replaceState(null, '', `#${m.id}`);
  current = m; currentParams = params;
  $$('.nav-item').forEach((a) => a.classList.toggle('on', a.dataset.id === m.id));
  $('#crumbGroup').textContent = m.group; $('#crumb').textContent = m.label;
  $('#title').textContent = m.label; $('#desc').textContent = m.desc;
  const mode = !isTauri ? ['warn', 'SIMULATED'] : appInfo.dconf ? ['', 'LOCAL DCONF'] : ['warn', 'DCONF YOK — GlassAI settings only'];
  $('#eyebrow').innerHTML = `${esc(m.group)} <span class="live-tag ${mode[0]}"><i></i>${mode[1]}</span>`;
  closeDrawer(); closeMenu();
  if (typeof cleanup === 'function') cleanup();
  cleanup = null;
  const fresh = document.createElement('div'); fresh.className = 'page'; $('#page').replaceWith(fresh); fresh.id = 'page';
  fresh.innerHTML = '<div class="page-loading"><i></i><i></i><i></i></div>';
  $('#content').scrollTop = 0;
  try {
    const render = await m.load();
    if (current !== m) return;
    cleanup = await render(fresh, params);
    $('#updated').textContent = `Updated ${new Date().toLocaleTimeString()}`;
  } catch (e) {
    console.error(e);
    if (current === m) fresh.innerHTML = `<div class="err big">${icon('alert')}<div><b>Could not load ${esc(m.label)}</b><small>${esc(e?.message || e)}</small><button class="btn sm" data-retry>Retry</button></div></div>`;
      fresh.querySelector('[data-retry]')?.addEventListener('click', () => window.dispatchEvent(new Event('mt:refresh')));
  }
}
window.addEventListener('mt:refresh', () => current && go(current.id, { ...currentParams, force: true }));
window.addEventListener('hashchange', () => { const id = location.hash.slice(1); if (id && id !== current?.id) go(id); });

// Theme & preferences.
// Inside GlassAI the theme follows the shell (glassTool.onTheme) unless the user picked one here.
let glassDark = window.glassTool ? !!window.glassTool.dark : null;
window.glassTool?.onTheme?.((th) => { glassDark = th !== 'light'; applyPrefs(); });
function applyPrefs() {
  const t = localStorage.getItem('mt-theme') || 'system';
  const sys = glassDark ?? matchMedia('(prefers-color-scheme: dark)').matches;
  const dark = t === 'dark' || (t === 'system' && sys);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.density = localStorage.getItem('mt-density') || 'compact';
  $('#themeBtn use').setAttribute('href', dark ? '#i-sun' : '#i-moon');
}
window.addEventListener('mt:prefs', applyPrefs);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyPrefs);
$('#themeBtn').onclick = () => { localStorage.setItem('mt-theme', document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); applyPrefs(); };
$('#collapse').onclick = () => { $('#app').classList.toggle('collapsed'); localStorage.setItem('mt-collapsed', $('#app').classList.contains('collapsed') ? '1' : ''); };
if (localStorage.getItem('mt-collapsed')) $('#app').classList.add('collapsed');

// Command palette: pages and hive shortcuts (no fake actions).
const HIVES = () => (appInfo.hives?.length ? appInfo.hives : ['HKEY_CLASSES_ROOT', 'HKEY_CURRENT_USER', 'HKEY_LOCAL_MACHINE', 'HKEY_USERS', 'HKEY_CURRENT_CONFIG']);
let palItems = []; let palSel = 0;
function openPalette() { $('#palette').classList.add('on'); $('#palInput').value = ''; paintPalette(''); $('#palInput').focus(); }
function closePalette() { $('#palette').classList.remove('on'); }
function paintPalette(q) {
  q = q.toLowerCase();
  const fuzzy = (s) => !q || s.toLowerCase().includes(q) || q.split(/\s+/).every((w) => s.toLowerCase().includes(w));
  palItems = [
    ...MODULES.filter((m) => fuzzy(m.label + ' ' + m.desc)).map((m) => ({ k: 'Module', label: m.label, sub: m.desc, ico: m.icon, run: () => go(m.id) })),
    ...HIVES().filter((h) => fuzzy(h)).map((h) => ({ k: 'Hive', label: h, ico: 'folder', run: () => go('registry', { path: h }) })),
  ];
  palSel = 0;
  $('#palList').innerHTML = palItems.map((it, i) => `<button class="pal-item ${i === 0 ? 'sel' : ''}" data-i="${i}">${icon(it.ico)}<span><b>${esc(it.label)}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</span><em>${it.k}</em></button>`).join('') || '<div class="faint pad">No matches</div>';
}
$('#palInput').addEventListener('input', (e) => paintPalette(e.target.value));
$('#palInput').addEventListener('keydown', (e) => {
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && palItems.length) { e.preventDefault(); palSel = (palSel + (e.key === 'ArrowDown' ? 1 : -1) + palItems.length) % palItems.length; $$('.pal-item').forEach((b, i) => b.classList.toggle('sel', i === palSel)); $$('.pal-item')[palSel]?.scrollIntoView({ block: 'nearest' }); }
  if (e.key === 'Enter' && palItems[palSel]) { closePalette(); palItems[palSel].run(); }
});
$('#palList').addEventListener('click', (e) => { const b = e.target.closest('.pal-item'); if (b) { closePalette(); palItems[+b.dataset.i].run(); } });
$('#palette').addEventListener('click', (e) => e.target.id === 'palette' && closePalette());
$('#cmdOpen').onclick = openPalette;

// Keyboard shortcuts.
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); }
  else if (e.key === 'Escape') { closePalette(); closeDrawer(); closeMenu(); }
  else if (e.key === 'F5') { e.preventDefault(); window.dispatchEvent(new Event('mt:refresh')); }
  else if (e.altKey && /^[1-9]$/.test(e.key) && MODULES[+e.key - 1]) { e.preventDefault(); go(MODULES[+e.key - 1].id); }
  else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'l') { e.preventDefault(); $('#themeBtn').click(); }
});
$('#scrim').onclick = closeDrawer;
$('#refreshBtn').onclick = () => window.dispatchEvent(new Event('mt:refresh'));
$('#reportBtn').onclick = () => report();
$('#priv').onclick = () => askElevation();


// "Export report": HTML snapshot of the key currently open in the Registry page.
async function report() {
  const path = sessionStorage.getItem('lb-path') || currentParams.path || appInfo.hives?.[0] || 'HKEY_CURRENT_USER\\Software';
  let data;
  try { data = await api.registryRead(path); } catch (e) { toast(String(e), 'bad', 8000); return; }
  const rows = (data.values || []).map((v) => `<tr><th>${esc(v.name || '(Default)')}</th><td>${esc(v.kind)}</td><td>${esc(v.display)}</td></tr>`).join('');
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Logbook report</title><style>body{font:13px/1.5 'Segoe UI',system-ui,sans-serif;color:#1b2430;max-width:1000px;margin:32px auto;padding:0 24px}h1{font-size:22px;margin:0}h2{font-size:15px;margin:28px 0 8px;border-bottom:2px solid #1b4fd8;padding-bottom:4px}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:5px 8px;border-bottom:1px solid #e3e8ef;vertical-align:top}th{width:240px;color:#5b6778;font-weight:600}</style></head><body><h1>Logbook — ${isTauri ? 'dconf directory' : 'key'} snapshot</h1><small>${esc(appInfo.hostname || '')} · generated ${esc(new Date().toLocaleString())}${isTauri ? '' : ' · SIMULATED browser preview data'}</small><h2>${esc(data.path)}</h2><table>${rows || '<tr><td>(no values)</td></tr>'}</table><h2>Subkeys (${(data.subkeys || []).length})</h2><p>${(data.subkeys || []).map(esc).join(', ') || '—'}</p></body></html>`;
  await exportFile(`Logbook-Registry-${new Date().toISOString().slice(0, 10)}.html`, html, 'text/html');
}

(async function boot() {
  applyPrefs(); renderNav();
  if (!isTauri) $('#demoBadge').hidden = false;
  try { Object.assign(appInfo, await api.info()); } catch (e) { console.warn(e); }
  $('#mHost').textContent = appInfo.hostname || '—';
  $('#mOs').textContent = appInfo.os || appInfo.platform || '—';
  const priv = $('#priv');
  $('#reportBtn').hidden = false;
  if (isTauri) {
    priv.classList.add('admin');
    $('#privTitle').textContent = appInfo.dconf ? 'Per-user settings' : 'dconf yok';
    $('#privSub').textContent = appInfo.dconf ? 'dconf needs no administrator rights' : 'Install dconf-cli to edit GNOME settings';
    priv.onclick = null;
  } else if (!appInfo.registry) {
    priv.classList.add('admin');
    $('#privTitle').textContent = 'No elevation needed';
    $('#privSub').textContent = 'Registry is N/A on this OS';
    priv.onclick = null;
  } else {
    priv.classList.toggle('admin', !!appInfo.elevated);
    $('#privTitle').textContent = appInfo.elevated ? 'Administrator' : 'Standard user';
    $('#privSub').textContent = appInfo.elevated ? 'Elevated session — HKLM changes allowed' : 'Click to restart as administrator (UAC)';
    if (appInfo.elevated) priv.onclick = null;
  }
  go(location.hash.slice(1) || 'registry');
})();
