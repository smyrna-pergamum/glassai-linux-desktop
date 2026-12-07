import '@fontsource-variable/inter';
import './style.css';
import '../glassai.css';
import { icon, logo } from './icons.js';
import { esc, morph } from './ui.js';
import { VIEWS, viewTitle, issues } from './views.js';
import { demoInvoke } from './demo.js';

// GlassAI: the Linux backend lives in electron/tools/navarch.js and is reached
// through window.glassTool (preload-tool.js). Without it (plain browser) the demo data is used.
const GT = typeof window !== 'undefined' ? window.glassTool : null;
const IS_TAURI = !!GT; // "native backend available" (name kept so the rest of the UI is unchanged)
const appWindow = null; // Openbox draws the window frame under GlassAI

async function call(cmd, args) {
  if (!GT) return demoInvoke(cmd, args);
  return GT.invoke(cmd, args || {});
}

const REPO = 'https://github.com/smyrna-pergamum/NAVARCH-system-properties';
const HIST = 60;
const DEFAULTS = { theme: GT ? (GT.dark ? 'dark' : 'light') : 'dark', interval: 2000, online: true, unit: 'c', start: 'overview' };

function loadSettings() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('navarch.settings') || '{}'); } catch { /* ignore */ }
  // ?theme=light|dark overrides the saved theme (used for screenshots).
  const forced = new URLSearchParams(location.search).get('theme');
  return { ...DEFAULTS, ...saved, ...(forced ? { theme: forced } : {}) };
}

const S = {
  route: 'overview',
  info: null,
  live: null,
  hist: { cpu: [], mem: [], disk: [], gpu: [], rx: [], tx: [], dio: [] },
  procs: null,
  checks: {},
  software: null,
  users: null,
  tools: null,
  tables: {},
  // The demo opens a deeper key so the preview shows values.
  tree: { path: IS_TAURI ? '' : 'HKEY_LOCAL_MACHINE/SOFTWARE/Microsoft/Windows NT/CurrentVersion', data: null, error: null },
  online: null,
  settings: loadSettings(),
  tv: {}, // per-table view state: { filter, sort, dir }
  toolTab: 'tools',
  lastReport: null,
  updated: null,
  menu: null, // 'bell' | 'search' | null
  query: '',
};
['software', 'procs', 'allprocs', 'environment', 'devices', 'services', 'events', 'tasks', 'groups', 'disks', 'tree'].forEach((k) => (S.tv[k] = {}));
S.tv.procs = { sort: 2, dir: 'desc' };
S.tv.allprocs = { sort: 2, dir: 'desc' };

const $ = (sel) => document.querySelector(sel);
const ORDER = Object.keys(VIEWS);

// ---------------------------------------------------------------------------
// Theme
// ---------------------------------------------------------------------------

const media = window.matchMedia('(prefers-color-scheme: light)');
function applyTheme() {
  const t = S.settings.theme === 'system' ? (media.matches ? 'light' : 'dark') : S.settings.theme;
  document.documentElement.dataset.theme = t;
}
media.addEventListener?.('change', applyTheme);

function saveSettings() {
  localStorage.setItem('navarch.settings', JSON.stringify(S.settings));
  applyTheme();
}

// ---------------------------------------------------------------------------
// Shell
// ---------------------------------------------------------------------------

function shell() {
  const isMac = S.info?.platform === 'macos';
  const controls = false; // no custom window controls: Openbox provides the title bar
  document.body.classList.toggle('mac', IS_TAURI && isMac);
  $('#app').innerHTML = `
    <header class="top">
      <div class="brand">${logo(34)}<span><b>NAVARCH</b> System Properties</span></div>
      <div class="search-wrap">
        <label class="search">${icon('search')}<input id="search" placeholder="Search… (Ctrl+F)" autocomplete="off" spellcheck="false"></label>
        <div id="search-menu" class="menu"></div>
      </div>
      <div class="top-r">
        <button class="theme-sw" data-act="theme" title="Toggle theme">${icon('sun', 'sun')}<span class="sw"><i></i></span>${icon('moon', 'moon')}</button>
        <button class="icon-btn" data-act="refresh" title="Refresh all data">${icon('refresh')}</button>
        <div class="bell-wrap"><button class="icon-btn" data-act="bell" title="Notifications">${icon('bell')}<span id="bell-dot" class="badge"></span></button><div id="bell-menu" class="menu right"></div></div>
        <div class="who">${icon('user')}<span id="who"></span></div>
        ${controls ? `<div class="winctl"><button data-win="min" title="Minimize">${icon('min')}</button><button data-win="max" title="Maximize">${icon('max')}</button><button data-win="close" class="x" title="Close">${icon('close')}</button></div>` : ''}
      </div>
    </header>
    <nav class="side"><div id="nav"></div>
      <div class="side-brand">${logo(36)}<div><b>NAVARCH</b><span id="ver">v—</span><small>Know your machine</small></div></div>
    </nav>
    <main id="content"></main>
    <footer class="bottom">
      <div class="f-l">${logo(18)}<span>NAVARCH System Properties</span><span class="sep">|</span><span id="fver"></span>${IS_TAURI ? '' : '<span class="demo">Demo data</span>'}</div>
      <div class="f-r">
        <span id="updated"></span>
        <button data-act="help">${icon('help', 'sm')}Help</button>
        <button data-act="feedback">${icon('message', 'sm')}Feedback</button>
        <button data-act="about">${icon('info', 'sm')}About</button>
      </div>
    </footer>
    <dialog id="modal"><div id="modal-body"></div><button class="btn" data-act="close-modal">Close</button></dialog>
    <div id="toast"></div>`;
}

function renderNav() {
  $('#nav').innerHTML = ORDER.map((id) => {
    const v = VIEWS[id];
    return `<button class="nav ${S.route === id ? 'on' : ''}" data-nav="${id}"><span class="nav-ic">${icon(v.icon)}</span><span class="nav-t"><b>${esc(viewTitle(id, S))}</b><small>${esc(v.sub)}</small></span></button>`;
  }).join('');
}

function renderChrome() {
  const i = S.info;
  $('#who').textContent = i?.username || 'User';
  $('#ver').textContent = `v${i?.app_version || '0.2.0'}`;
  $('#fver').textContent = `v${i?.app_version || '0.2.0'}`;
  $('#updated').innerHTML = S.updated ? `<i class="dot good"></i>Last update: ${S.updated.toLocaleTimeString()}` : '';
  const n = issues(S).length;
  const dot = $('#bell-dot');
  dot.textContent = n ? String(n) : '';
  dot.classList.toggle('show', n > 0);
}

function renderMenus() {
  const bell = $('#bell-menu');
  bell.classList.toggle('open', S.menu === 'bell');
  if (S.menu === 'bell') {
    const list = issues(S);
    bell.innerHTML = `<h4>Notifications</h4>${list.length ? list.map((x) => `<button data-nav="${x.nav}" class="note-item ${x.tone}">${icon(x.tone === 'bad' ? 'alert' : 'info', 'sm')}<span>${esc(x.text)}</span></button>`).join('') : `<p class="muted">${icon('check', 'sm ok')} No issues found</p>`}`;
  }
  const sm = $('#search-menu');
  const q = S.query.trim().toLowerCase();
  sm.classList.toggle('open', S.menu === 'search' && !!q);
  if (S.menu === 'search' && q) {
    const hits = ORDER.filter((id) => `${viewTitle(id, S)} ${VIEWS[id].sub}`.toLowerCase().includes(q));
    const tblHits = [];
    for (const [kind, t] of Object.entries(S.tables)) {
      const page = { environment: 'tools', groups: 'users' }[kind] || kind;
      const n = t.rows.filter((r) => r.some((c) => String(c).toLowerCase().includes(q))).length;
      if (n) tblHits.push([page, kind, n]);
    }
    if (S.software) {
      const n = S.software.apps.filter((a) => a.name.toLowerCase().includes(q)).length;
      if (n) tblHits.push(['software', 'software', n]);
    }
    sm.innerHTML = (hits.map((id) => `<button data-nav="${id}">${icon(VIEWS[id].icon, 'sm')}<span>${esc(viewTitle(id, S))}</span><small>${esc(VIEWS[id].sub)}</small></button>`).join('') +
      tblHits.map(([page, kind, n]) => `<button data-nav="${page}" data-find="${kind}">${icon('search', 'sm')}<span>${n} match${n > 1 ? 'es' : ''} in ${esc(viewTitle(page, S))}</span><small>${esc(kind)}</small></button>`).join('')) ||
      '<p class="muted">No results</p>';
  }
}

let lastRoute = null;
function render() {
  const v = VIEWS[S.route];
  const content = $('#content');
  const html = `<div class="page ${S.route}">${v.render(S)}</div>`;
  if (lastRoute !== S.route) {
    content.innerHTML = html;
    content.scrollTop = 0;
    content.firstElementChild?.classList.add('enter');
    lastRoute = S.route;
  } else {
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    if (content.firstElementChild && tpl.content.firstElementChild) morph(content.firstElementChild, tpl.content.firstElementChild);
    else content.innerHTML = html;
  }
  renderChrome();
}

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

function push(arr, v) {
  arr.push(v ?? 0);
  if (arr.length > HIST) arr.shift();
}

async function loadNeeds(route, force = false) {
  const needs = VIEWS[route]?.needs || [];
  await Promise.all(needs.map(async (n) => {
    try {
      if (n.startsWith('t:')) {
        const kind = n.slice(2);
        if (!S.tables[kind] || force) S.tables[kind] = await call('get_table', { kind, force });
      } else if (['security', 'remote', 'protection'].includes(n)) {
        if (!S.checks[n] || force) S.checks[n] = await call('get_checks', { kind: n, force });
      } else if (n === 'software') {
        if (!S.software || force) S.software = await call('get_software', { force });
      } else if (n === 'users') {
        if (!S.users || force) S.users = await call('get_users');
      } else if (n === 'procs') {
        S.procs = await call('get_processes');
      } else if (n === 'tree') {
        if (!S.tree.data || force) await openTree(S.tree.path);
      }
    } catch (e) {
      console.warn(n, e);
      if (n.startsWith('t:')) S.tables[n.slice(2)] = { columns: ['Error'], rows: [], note: String(e) };
    }
    if (S.route === route) render();
  }));
}

async function openTree(path) {
  S.tree.path = path;
  S.tree.error = null;
  S.tv.tree.filter = '';
  try {
    S.tree.data = await call('get_tree', { path });
  } catch (e) {
    S.tree.error = String(e);
    S.tree.data = S.tree.data || { keys: [], values: [] };
  }
  render();
}

let timer = null;
let tickBusy = false;
async function tick() {
  clearTimeout(timer);
  if (!tickBusy) {
    tickBusy = true;
    try {
      const L = await call('get_live');
      S.live = L;
      S.updated = new Date();
      // The first native sample covers the whole startup period, so keep it out of the charts.
      const first = !S.primed;
      S.primed = true;
      if (!first || !IS_TAURI) {
      push(S.hist.cpu, L.cpu_usage);
      push(S.hist.mem, (L.mem_used / L.mem_total) * 100);
      push(S.hist.dio, L.disk_read_bps + L.disk_write_bps);
      push(S.hist.disk, (L.disk_read_bps + L.disk_write_bps) / 1e6);
      push(S.hist.gpu, L.gpus[0]?.usage ?? 0);
      push(S.hist.rx, L.net_rx_bps);
      push(S.hist.tx, L.net_tx_bps);
      }
      if (VIEWS[S.route].needs?.includes('procs')) S.procs = await call('get_processes');
      if (VIEWS[S.route].live || VIEWS[S.route].needs?.includes('procs')) render();
      else renderChrome();
      if (S.menu === 'bell') renderMenus();
    } catch (e) {
      console.warn('live', e);
    }
    tickBusy = false;
  }
  timer = setTimeout(tick, S.settings.interval);
}

let onlineTimer = null;
async function checkOnline() {
  clearTimeout(onlineTimer);
  if (!S.settings.online) { S.online = null; return; }
  try { S.online = await call('check_online'); } catch { S.online = null; }
  onlineTimer = setTimeout(checkOnline, 30000);
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

function go(route) {
  if (!VIEWS[route]) route = 'overview';
  S.route = route;
  S.menu = null;
  if (location.hash !== `#/${route}`) history.replaceState(null, '', `#/${route}`);
  renderNav();
  renderMenus();
  render();
  loadNeeds(route);
}

function toast(text, tone = '') {
  const el = $('#toast');
  el.className = `show ${tone}`;
  el.textContent = text;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (el.className = ''), 3200);
}

function modal(html) {
  $('#modal-body').innerHTML = html;
  $('#modal').showModal();
}

async function exportReport() {
  toast('Collecting report…');
  const [security, remote, protection, software, users, procs] = await Promise.all([
    call('get_checks', { kind: 'security', force: false }), call('get_checks', { kind: 'remote', force: false }),
    call('get_checks', { kind: 'protection', force: false }), call('get_software', { force: false }), call('get_users'), call('get_processes'),
  ]);
  const report = {
    generator: `NAVARCH System Properties ${S.info?.app_version}`,
    generated_at: new Date().toISOString(),
    source: IS_TAURI ? 'local system' : 'demo data',
    system: S.info, live: S.live, security, remote, protection, software, users, top_processes: procs.slice(0, 25),
  };
  const json = JSON.stringify(report, null, 2);
  if (IS_TAURI) {
    try {
      S.lastReport = await call('save_report', { contents: json });
      toast('Report saved', 'good');
    } catch (e) { toast(`Could not save: ${e}`, 'bad'); }
  } else {
    const a = document.createElement('a');
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    a.href = url; a.download = 'navarch-report.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    S.lastReport = 'your downloads folder';
  }
  render();
}

async function openTool(id) {
  try {
    await call('open_tool', { id });
    const t = S.tools?.find((x) => x.id === id);
    toast(IS_TAURI ? `Opening ${t?.label || id}…` : `Demo mode: would open ${t?.label || id}`);
  } catch (e) { toast(String(e), 'bad'); }
}

async function openLink(which) {
  if (IS_TAURI) {
    try { await call('open_link', { which }); } catch (e) { toast(String(e), 'bad'); }
  } else window.open(which === 'issues' ? `${REPO}/issues` : REPO, '_blank', 'noopener');
}

const HELP = `<h2>${icon('help')} Help</h2>
  <ul class="help">
    <li><kbd>Ctrl</kbd>+<kbd>F</kbd> search pages and lists</li>
    <li><kbd>Ctrl</kbd>+<kbd>R</kbd> or <kbd>F5</kbd> refresh all data</li>
    <li><kbd>Alt</kbd>+<kbd>↑</kbd>/<kbd>↓</kbd> previous / next page</li>
    <li>Click a column header to sort a table, click again to reverse.</li>
    <li>Quick Access tiles open the operating system's own tools.</li>
    <li>Everything is read-only: NAVARCH never changes system settings.</li>
  </ul>`;

function about() {
  const i = S.info;
  modal(`<div class="about">${logo(64)}<h2>NAVARCH System Properties</h2><p>Version ${esc(i?.app_version || '')} · ${IS_TAURI ? esc(`${i?.os_name} · ${i?.arch}`) : 'browser demo'}</p>
    <p class="muted">A cross-platform, read-only system information dashboard for Windows, macOS and Linux. Built with Rust, Tauri 2 and sysinfo.</p>
    <p class="muted">MIT License · <a href="#" data-act="repo">Source on GitHub</a></p></div>`);
}

document.addEventListener('click', async (e) => {
  const el = e.target.closest('button, a, th[data-sort]');
  if (!el) {
    if (S.menu && !e.target.closest('.menu, .search')) { S.menu = null; renderMenus(); }
    return;
  }
  const d = el.dataset;
  if (el.tagName === 'A') e.preventDefault();
  if (d.nav) {
    if (d.find) {
      const id = d.find === 'software' ? 'software' : d.find;
      if (S.tv[id]) S.tv[id].filter = S.query;
      if (d.find === 'environment') S.toolTab = 'env';
    }
    go(d.nav);
  } else if (d.tool) openTool(d.tool);
  else if (d.sort) {
    const [id, col] = d.sort.split(':');
    const v = S.tv[id];
    if (v.sort === Number(col)) v.dir = v.dir === 'desc' ? 'asc' : 'desc';
    else { v.sort = Number(col); v.dir = 'asc'; }
    render();
  } else if (d.reload) {
    const kind = d.reload;
    if (kind === 'software') { S.software = null; render(); S.software = await call('get_software', { force: true }); }
    else if (kind === 'procs' || kind === 'allprocs') S.procs = await call('get_processes');
    else { S.tables[kind] = null; render(); S.tables[kind] = await call('get_table', { kind, force: true }); }
    render();
  } else if (d.recheck) {
    S.checks[d.recheck] = null; render();
    S.checks[d.recheck] = await call('get_checks', { kind: d.recheck, force: true });
    render();
  } else if (d.tree !== undefined) openTree(d.tree);
  else if (d.tab) { S.toolTab = d.tab; render(); }
  else if (d.set) {
    let v = d.val;
    if (v === 'true' || v === 'false') v = v === 'true';
    else if (/^\d+$/.test(v)) v = Number(v);
    S.settings[d.set] = v;
    saveSettings();
    if (d.set === 'interval') tick();
    if (d.set === 'online') checkOnline();
    render();
  } else if (d.win && appWindow) {
    if (d.win === 'min') appWindow.minimize();
    else if (d.win === 'max') appWindow.toggleMaximize();
    else appWindow.close();
  } else if (d.act) {
    switch (d.act) {
      case 'theme': {
        const cur = document.documentElement.dataset.theme;
        S.settings.theme = cur === 'light' ? 'dark' : 'light';
        saveSettings();
        render();
        break;
      }
      case 'refresh':
        toast('Refreshing…');
        S.checks = {}; S.tables = {}; S.software = null; S.users = null;
        await Promise.all([loadNeeds(S.route, true), call('get_checks', { kind: 'security', force: true }).then((v) => (S.checks.security = v)), checkOnline()]);
        render();
        break;
      case 'bell': S.menu = S.menu === 'bell' ? null : 'bell'; renderMenus(); break;
      case 'help': modal(HELP); break;
      case 'about': about(); break;
      case 'feedback': openLink('issues'); break;
      case 'repo': openLink('repo'); break;
      case 'close-modal': $('#modal').close(); break;
      case 'export': exportReport(); break;
      case 'reveal': if (IS_TAURI) call('reveal_report').catch((err) => toast(String(err), 'bad')); break;
    }
  }
});

document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.id === 'search') {
    S.query = el.value;
    S.menu = 'search';
    renderMenus();
  } else if (el.dataset.filter) {
    S.tv[el.dataset.filter].filter = el.value;
    render();
  }
});

document.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); $('#search').focus(); $('#search').select(); }
  else if ((mod && e.key.toLowerCase() === 'r') || e.key === 'F5') { e.preventDefault(); document.querySelector('[data-act="refresh"]').click(); }
  else if (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault();
    const i = ORDER.indexOf(S.route) + (e.key === 'ArrowDown' ? 1 : -1);
    go(ORDER[(i + ORDER.length) % ORDER.length]);
  } else if (e.key === 'Escape' && S.menu) { S.menu = null; renderMenus(); }
  else if (e.key === 'Enter' && e.target.id === 'search') {
    const first = $('#search-menu button');
    if (first) first.click();
  }
});

window.addEventListener('hashchange', () => {
  const r = location.hash.replace(/^#\/?/, '');
  if (r && r !== S.route && VIEWS[r]) go(r);
});

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

async function start() {
  applyTheme();
  // Follow the GlassAI shell's light/dark switch.
  GT?.onTheme?.((t) => { S.settings.theme = t === 'light' ? 'light' : 'dark'; saveSettings(); if (S.info) render(); });
  try { S.info = await call('get_static'); } catch (e) { console.error(e); }
  shell();
  const fromHash = location.hash.replace(/^#\/?/, '');
  S.route = VIEWS[fromHash] ? fromHash : S.settings.start;
  // Demo mode: pre-fill history so charts are not empty in the preview.
  if (!IS_TAURI) for (let k = 0; k < HIST - 1; k++) { const L = await call('get_live'); push(S.hist.cpu, L.cpu_usage); push(S.hist.mem, (L.mem_used / L.mem_total) * 100); push(S.hist.dio, L.disk_read_bps + L.disk_write_bps); push(S.hist.disk, (L.disk_read_bps + L.disk_write_bps) / 1e6); push(S.hist.gpu, L.gpus[0]?.usage); push(S.hist.rx, L.net_rx_bps); push(S.hist.tx, L.net_tx_bps); }
  go(S.route);
  call('get_tools').then((t) => { S.tools = t; render(); }).catch(() => {});
  call('get_checks', { kind: 'security', force: false }).then((v) => { S.checks.security = v; render(); }).catch(() => {});
  checkOnline().then(render);
  tick();
}

start();
