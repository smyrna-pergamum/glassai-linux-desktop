// Shared UI toolkit: formatting, tables, drawers, dialogs, charts.

export const esc = (v) =>
  v === null || v === undefined ? '' : String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ── Formatting ───────────────────────────────────────────────
export function bytes(n, d = 1) {
  if (n === null || n === undefined || isNaN(n)) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let i = 0; n = Number(n);
  while (Math.abs(n) >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i === 0 ? 0 : d)} ${u[i]}`;
}
export const rate = (n) => (n === null || n === undefined ? '—' : `${bytes(n)}/s`);
export const bits = (n) => {
  if (!n) return '0 bps';
  const b = n * 8; const u = ['bps', 'Kbps', 'Mbps', 'Gbps']; let i = 0, v = b;
  while (v >= 1000 && i < 3) { v /= 1000; i++; }
  return `${v.toFixed(v < 10 && i ? 1 : 0)} ${u[i]}`;
};
export const pct = (n, d = 0) => (n === null || n === undefined || isNaN(n) ? '—' : `${Number(n).toFixed(d)}%`);
export const num = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString());
export function date(v, withTime = true) {
  if (!v) return '—';
  const d = typeof v === 'number' ? new Date(v * 1000) : new Date(v);
  if (isNaN(d)) return esc(v);
  return withTime
    ? d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: '2-digit' });
}
export function ago(v) {
  if (!v) return '—';
  const d = typeof v === 'number' ? new Date(v * 1000) : new Date(v);
  const s = (Date.now() - d) / 1000;
  if (isNaN(s)) return '—';
  if (s < 0) { const f = -s; return f < 3600 ? `in ${Math.round(f / 60)} min` : f < 86400 ? `in ${Math.round(f / 3600)} h` : `in ${Math.round(f / 86400)} d`; }
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}
export function duration(sec) {
  sec = Math.floor(sec || 0);
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  return d ? `${d}d ${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m` : `${h}h ${String(m).padStart(2, '0')}m`;
}

// ── Small components ────────────────────────────────────────
const toneOf = (s) => {
  const v = String(s ?? '').toLowerCase();
  if (/^(ok|running|healthy|up|enabled|true|on|ready|online|signed|connected|success|active|yes|information|info)$/.test(v)) return 'good';
  if (/(error|fail|stopped unexpectedly|critical|bad|unhealthy|disconnected|degraded|off|disabled \(problem\))/.test(v)) return 'bad';
  if (/(warn|pending|degraded|paused|unknown|queued|starting|stopping|review|suspended)/.test(v)) return 'warn';
  if (/(stopped|disabled|false|not present|manual|demand|idle|no)/.test(v)) return 'muted';
  return 'info';
};
export const tag = (text, tone) => `<span class="tag ${tone || toneOf(text)}">${esc(text ?? '—')}</span>`;
export const dot = (tone) => `<i class="sdot ${tone}"></i>`;
export const kv = (pairs) =>
  `<dl class="kv">${pairs.filter(Boolean).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v === undefined || v === null || v === '' ? '<span class="faint">—</span>' : v}</dd>`).join('')}</dl>`;
export const bar = (p, tone = '') =>
  `<div class="bar ${tone}"><i style="width:${Math.max(0, Math.min(100, p || 0)).toFixed(1)}%"></i></div>`;
export const empty = (title, sub = '') => `<div class="empty"><div class="empty-ico">◌</div><b>${esc(title)}</b><small>${esc(sub)}</small></div>`;
export const skeleton = (rows = 6) => `<div class="skeleton">${'<i></i>'.repeat(rows)}</div>`;
export const icon = (name) => `<svg class="ico"><use href="#i-${name}"/></svg>`;

export function stat(label, value, sub = '', tone = '') {
  return `<div class="stat ${tone}"><span>${esc(label)}</span><b>${value}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
}

export function panel(title, body, { sub = '', tools = '', cls = '' } = {}) {
  return `<section class="panel ${cls}"><header class="panel-head"><div><h3>${esc(title)}</h3>${sub ? `<small>${sub}</small>` : ''}</div><div class="panel-tools">${tools}</div></header><div class="panel-body">${body}</div></section>`;
}

// ── Tabs ─────────────────────────────────────────────────────
export function tabs(root, defs, onChange) {
  root.innerHTML = `<div class="tabs" role="tablist">${defs.map((d, i) => `<button role="tab" data-tab="${d.id}" class="${i === 0 ? 'on' : ''}">${esc(d.label)}${d.count !== undefined ? `<span class="tcount">${esc(d.count)}</span>` : ''}</button>`).join('')}</div><div class="tab-body"></div>`;
  const body = root.querySelector('.tab-body');
  const select = (id) => {
    $$('.tabs button', root).forEach((b) => b.classList.toggle('on', b.dataset.tab === id));
    onChange(id, body);
  };
  root.querySelector('.tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) select(b.dataset.tab); });
  select(defs[0].id);
  return { select, body };
}

// ── Data table with search, filters, sorting, row actions ───
export function table(host, opt) {
  const st = { q: '', sort: opt.sort ?? null, dir: opt.dir || 1, filters: {}, limit: opt.pageSize || 300, rows: opt.rows || [] };
  const cols = opt.columns;
  host.innerHTML = `
    <div class="tbl-toolbar">
      <label class="tbl-search">${icon('search')}<input placeholder="${esc(opt.placeholder || 'Filter…')}" /></label>
      <div class="tbl-filters">${(opt.filters || []).map((f) => `<select data-f="${f.key}"><option value="">${esc(f.label)}: all</option>${f.options.map((o) => `<option>${esc(o)}</option>`).join('')}</select>`).join('')}</div>
      <div class="tbl-meta"></div>
      <div class="tbl-extra">${opt.toolbar || ''}</div>
      <button class="btn ghost sm" data-csv title="Export visible rows as CSV">${icon('download')} CSV</button>
    </div>
    <div class="tbl-wrap"><table class="grid ${opt.dense ? 'dense' : ''}"><thead><tr>${cols.map((c, i) => `<th data-i="${i}" style="${c.width ? `width:${c.width}` : ''}" class="${c.align || ''} ${c.sortable === false ? '' : 'sortable'}">${esc(c.label)}<i class="sort-ind"></i></th>`).join('')}${opt.rowActions ? '<th class="act-col"></th>' : ''}</tr></thead><tbody></tbody></table></div>
    <div class="tbl-more"></div>`;
  const tbody = host.querySelector('tbody');
  const val = (r, c) => (c.sort ? c.sort(r) : typeof c.key === 'function' ? c.key(r) : r[c.key]);
  let view = [];
  const compute = () => {
    const q = st.q.toLowerCase();
    view = st.rows.filter((r) => {
      for (const [k, v] of Object.entries(st.filters)) {
        if (!v) continue;
        const f = opt.filters.find((x) => x.key === k);
        const rv = f.get ? f.get(r) : r[k];
        if (String(rv) !== v) return false;
      }
      if (!q) return true;
      return (opt.searchKeys || cols.map((c) => c.key).filter((k) => typeof k === 'string')).some((k) => String(r[k] ?? '').toLowerCase().includes(q));
    });
    if (st.sort !== null) {
      const c = cols[st.sort];
      view.sort((a, b) => {
        const x = val(a, c), y = val(b, c);
        if (x === y) return 0;
        if (x === null || x === undefined || x === '') return 1;
        if (y === null || y === undefined || y === '') return -1;
        return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * st.dir;
      });
    }
  };
  const render = () => {
    compute();
    const shown = view.slice(0, st.limit);
    tbody.innerHTML = shown.length
      ? shown.map((r, i) => `<tr data-i="${i}" class="${opt.rowClass ? opt.rowClass(r) : ''}">${cols.map((c) => `<td class="${c.align || ''} ${c.mono ? 'mono' : ''} ${c.cls || ''}">${c.render ? c.render(r) : esc(r[c.key] ?? '—')}</td>`).join('')}${opt.rowActions ? `<td class="act-col"><button class="icon-btn sm row-menu" title="Actions">⋯</button></td>` : ''}</tr>`).join('')
      : `<tr><td colspan="${cols.length + (opt.rowActions ? 1 : 0)}">${empty(opt.emptyText || 'Nothing to show', st.q ? 'Try a different filter.' : '')}</td></tr>`;
    host.querySelector('.tbl-meta').textContent = `${num(view.length)} of ${num(st.rows.length)}`;
    host.querySelector('.tbl-more').innerHTML = view.length > st.limit ? `<button class="btn ghost sm">Show ${Math.min(500, view.length - st.limit)} more</button>` : '';
    $$('th', host).forEach((th) => { th.classList.toggle('sorted', +th.dataset.i === st.sort); th.classList.toggle('desc', +th.dataset.i === st.sort && st.dir < 0); });
  };
  host.querySelector('.tbl-search input').addEventListener('input', (e) => { st.q = e.target.value; render(); });
  $$('.tbl-filters select', host).forEach((s) => s.addEventListener('change', () => { st.filters[s.dataset.f] = s.value; render(); }));
  host.querySelector('thead').addEventListener('click', (e) => {
    const th = e.target.closest('th.sortable'); if (!th) return;
    const i = +th.dataset.i; st.dir = st.sort === i ? -st.dir : 1; st.sort = i; render();
  });
  host.querySelector('.tbl-more').addEventListener('click', () => { st.limit += 500; render(); });
  tbody.addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-i]'); if (!tr) return;
    const row = view[+tr.dataset.i];
    if (e.target.closest('.row-menu')) { menu(e.target.closest('.row-menu'), opt.rowActions(row)); return; }
    if (e.target.closest('button,a,input,select')) return;
    $$('tr.sel', tbody).forEach((t) => t.classList.remove('sel')); tr.classList.add('sel');
    opt.onRow && opt.onRow(row);
  });
  tbody.addEventListener('contextmenu', (e) => {
    const tr = e.target.closest('tr[data-i]'); if (!tr || !opt.rowActions) return;
    e.preventDefault(); menu({ getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX, bottom: e.clientY, top: e.clientY }) }, opt.rowActions(view[+tr.dataset.i]));
  });
  host.querySelector('[data-csv]').addEventListener('click', () => {
    const lines = [cols.map((c) => c.label), ...view.map((r) => cols.map((c) => { const v = val(r, c); return v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : v; }))];
    const csv = lines.map((l) => l.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    window.dispatchEvent(new CustomEvent('pb:export', { detail: { name: `${opt.exportName || 'table'}.csv`, content: '﻿' + csv } }));
  });
  if (opt.filters) opt.filters.forEach((f) => f.value && (st.filters[f.key] = f.value, host.querySelector(`select[data-f="${f.key}"]`).value = f.value));
  render();
  return { set(rows) { st.rows = rows || []; render(); }, get view() { return view; }, render, setFilter(k, v) { st.filters[k] = v; const s = host.querySelector(`select[data-f="${k}"]`); if (s) s.value = v; render(); }, search(q) { st.q = q; host.querySelector('.tbl-search input').value = q; render(); } };
}

// ── Context menu ────────────────────────────────────────────
export function menu(anchor, items) {
  closeMenu();
  const r = anchor.getBoundingClientRect();
  const m = document.createElement('div');
  m.className = 'ctx-menu';
  m.innerHTML = items.filter(Boolean).map((it, i) => (it === '-' ? '<hr/>' : `<button data-i="${i}" class="${it.danger ? 'danger' : ''}" ${it.disabled ? 'disabled' : ''}>${it.icon ? icon(it.icon) : '<span class="ico"></span>'}<span>${esc(it.label)}</span>${it.admin ? '<em title="Requires administrator">🛡</em>' : ''}</button>`)).join('');
  document.body.appendChild(m);
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = `${Math.min(r.right - w, window.innerWidth - w - 8) < 8 ? r.left : Math.min(r.right - w, window.innerWidth - w - 8)}px`;
  m.style.top = `${r.bottom + h + 8 > window.innerHeight ? r.top - h - 4 : r.bottom + 4}px`;
  const list = items.filter(Boolean);
  m.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; closeMenu(); list[+b.dataset.i].run(); });
  setTimeout(() => document.addEventListener('click', closeMenu, { once: true }), 0);
}
export function closeMenu() { $$('.ctx-menu').forEach((m) => m.remove()); }

// ── Drawer (detail pane) ────────────────────────────────────
export function drawer(title, html, { sub = '', actions = '', wide = false } = {}) {
  const d = $('#drawer');
  d.classList.toggle('wide', wide);
  d.innerHTML = `<header><div><small>${sub}</small><h2>${esc(title)}</h2></div><button class="icon-btn" data-close title="Close (Esc)">✕</button></header><div class="drawer-actions">${actions}</div><div class="drawer-body">${html}</div>`;
  d.classList.add('open');
  $('#scrim').classList.add('on');
  d.querySelector('[data-close]').onclick = closeDrawer;
  return d;
}
export function closeDrawer() { $('#drawer').classList.remove('open'); $('#scrim').classList.remove('on'); }

// ── Modal dialogs ───────────────────────────────────────────
export function dialog({ title, body, confirm = 'Confirm', cancel = 'Cancel', danger = false, impact = '', form = false }) {
  return new Promise((resolve) => {
    const m = $('#modal');
    m.innerHTML = `<div class="modal-card ${danger ? 'danger' : ''}"><h2>${esc(title)}</h2><div class="modal-body">${body}</div>${impact ? `<div class="impact">${icon('alert')}<div>${impact}</div></div>` : ''}<footer>${cancel ? `<button class="btn ghost" data-r="0">${esc(cancel)}</button>` : ''}<button class="btn ${danger ? 'danger' : 'primary'}" data-r="1">${esc(confirm)}</button></footer></div>`;
    m.classList.add('on');
    const first = m.querySelector('input,select,textarea'); if (first) setTimeout(() => first.focus(), 30);
    const done = (ok) => {
      const vals = {};
      $$('[name]', m).forEach((i) => (vals[i.name] = i.type === 'checkbox' ? i.checked : i.value));
      m.classList.remove('on'); m.innerHTML = '';
      document.removeEventListener('keydown', key);
      resolve(ok ? (form ? vals : true) : false);
    };
    const key = (e) => { if (e.key === 'Escape') done(false); if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') done(true); };
    document.addEventListener('keydown', key);
    m.querySelector('footer').addEventListener('click', (e) => { const b = e.target.closest('[data-r]'); if (b) done(b.dataset.r === '1'); });
  });
}

let toastTimer;
export function toast(msg, tone = 'info', ms = 4200) {
  const t = $('#toast');
  t.className = `toast on ${tone}`;
  t.innerHTML = `${icon(tone === 'bad' ? 'alert' : tone === 'good' ? 'check' : 'info')}<span>${esc(msg)}</span>`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), ms);
}

// ── Charts (pure SVG) ───────────────────────────────────────
export function spark(values, { max = 100, h = 36, w = 160, cls = '' } = {}) {
  if (!values.length) return '';
  const m = max || Math.max(1, ...values);
  const step = w / Math.max(1, values.length - 1);
  const pts = values.map((v, i) => `${(i * step).toFixed(1)},${(h - (Math.min(v, m) / m) * (h - 2) - 1).toFixed(1)}`);
  return `<svg class="spark ${cls}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><path class="fill" d="M0,${h} L${pts.join(' L')} L${w},${h}Z"/><path class="line" d="M${pts.join(' L')}"/></svg>`;
}

export function area(series, { max = 100, h = 190, w = 760, labels = [], unit = '%' } = {}) {
  const m = max || Math.max(1, ...series.flatMap((s) => s.values));
  const grid = [0, 0.25, 0.5, 0.75, 1].map((f) => `<line x1="0" x2="${w}" y1="${(h * f).toFixed(1)}" y2="${(h * f).toFixed(1)}"/>`).join('');
  const paths = series.map((s, si) => {
    const n = s.values.length; const step = w / Math.max(1, n - 1);
    const pts = s.values.map((v, i) => `${(i * step).toFixed(1)},${(h - (Math.min(v, m) / m) * (h - 4) - 2).toFixed(1)}`);
    return `<path class="a-fill s${si}" d="M0,${h} L${pts.join(' L')} L${w},${h}Z"/><path class="a-line s${si}" d="M${pts.join(' L')}"/>`;
  }).join('');
  const yl = [1, 0.75, 0.5, 0.25, 0].map((f) => `<span>${unit === '%' ? Math.round(m * f) + '%' : unit === 'B' ? bits(m * f) : Math.round(m * f)}</span>`).join('');
  return `<div class="area-chart"><div class="y-labels">${yl}</div><svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><g class="gridl">${grid}</g>${paths}</svg></div>${labels.length ? `<div class="x-labels">${labels.map((l) => `<span>${esc(l)}</span>`).join('')}</div>` : ''}`;
}

export function gauge(p, { size = 92, stroke = 9, tone = 'blue', label = '' } = {}) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, f = Math.max(0, Math.min(100, p || 0)) / 100;
  const arc = c * 0.75;
  return `<svg class="gauge ${tone}" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle class="g-track" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" stroke-dasharray="${arc} ${c}" transform="rotate(135 ${size / 2} ${size / 2})"/><circle class="g-val" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" stroke-dasharray="${arc * f} ${c}" transform="rotate(135 ${size / 2} ${size / 2})"/><text x="50%" y="50%" class="g-text">${Math.round(p || 0)}<tspan>%</tspan></text>${label ? `<text x="50%" y="${size - 6}" class="g-label">${esc(label)}</text>` : ''}</svg>`;
}

export function donut(parts, { size = 140, stroke = 16, center = '', sub = '' } = {}) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r; const total = parts.reduce((a, p) => a + (p.value || 0), 0) || 1;
  let off = 0;
  const segs = parts.map((p) => { const len = (p.value / total) * c; const s = `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" class="d-seg ${p.tone}" stroke-dasharray="${len} ${c - len}" stroke-dashoffset="${-off}"/>`; off += len; return s; }).join('');
  return `<div class="donut-wrap" style="width:${size}px;height:${size}px"><svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="transform:rotate(-90deg)"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" class="d-track"/>${segs}</svg><div class="donut-center"><b>${center}</b><small>${esc(sub)}</small></div></div>`;
}

export function bars(items, { fmt = (v) => v, tone = 'blue' } = {}) {
  const m = Math.max(1, ...items.map((i) => i.value));
  return `<div class="hbars">${items.map((i) => `<div class="hbar"><span class="hb-label" title="${esc(i.title || i.label)}">${esc(i.label)}</span><div class="hb-track"><i class="${i.tone || tone}" style="width:${((i.value / m) * 100).toFixed(1)}%"></i></div><b>${fmt(i.value)}</b></div>`).join('')}</div>`;
}

export function columns(items, { h = 120, keys = [{ k: 'value', tone: 'blue' }] } = {}) {
  const m = Math.max(1, ...items.map((i) => keys.reduce((a, k) => a + (i[k.k] || 0), 0)));
  return `<div class="cols" style="height:${h}px">${items.map((i) => `<div class="col" title="${esc(i.title || '')}">${keys.map((k) => `<i class="${k.tone}" style="height:${(((i[k.k] || 0) / m) * 100).toFixed(1)}%"></i>`).join('')}</div>`).join('')}</div>`;
}

export function busy(btn, on) {
  if (!btn) return;
  btn.disabled = on;
  btn.classList.toggle('busy', on);
}
