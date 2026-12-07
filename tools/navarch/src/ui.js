// Formatting helpers and reusable UI pieces (glass cards, rings, sparklines, tables).
import { icon } from './icons.js';

export const esc = (x) =>
  String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function bytes(n, digits = 1) {
  if (n == null || isNaN(n)) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let i = 0;
  let v = Number(n);
  while (v >= 1000 && i < u.length - 1) { v /= 1024; i++; }
  return i === 0 ? `${Math.round(v)} B` : `${v.toFixed(v >= 100 ? 0 : digits)} ${u[i]}`;
}
export const rate = (bps) => (bps == null ? '—' : `${bytes(bps)}/s`);
export function mbps(bps) {
  if (bps == null) return '—';
  const bits = bps * 8;
  if (bits >= 1e9) return `${(bits / 1e9).toFixed(2)} Gbps`;
  if (bits >= 1e6) return `${(bits / 1e6).toFixed(1)} Mbps`;
  return `${Math.round(bits / 1e3)} Kbps`;
}
export const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
export const clamp = (v, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));

export function duration(secs) {
  if (!secs) return '—';
  const d = Math.floor(secs / 86400), h = Math.floor((secs % 86400) / 3600), m = Math.floor((secs % 3600) / 60);
  const parts = [];
  if (d) parts.push(`${d} day${d > 1 ? 's' : ''}`);
  if (h || d) parts.push(`${h} hr`);
  parts.push(`${m} min`);
  return parts.join(' ');
}
export const date = (secs) => (secs ? new Date(secs * 1000).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—');
export const dateTime = (secs) => (secs ? new Date(secs * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');

/** Glass panel. */
export function card(title, body, { cls = '', action = '', sub = '' } = {}) {
  return `<section class="card ${cls}">
    ${title ? `<header class="card-h"><div><h2>${title}</h2>${sub ? `<p>${sub}</p>` : ''}</div>${action}</header>` : ''}
    ${body}
  </section>`;
}

export const btn = (label, attrs = '', cls = '') => `<button class="btn ${cls}" ${attrs}>${label}${icon('chevron', 'sm')}</button>`;
export const ghost = (label, ic, attrs = '') => `<button class="btn ghost" ${attrs}>${icon(ic, 'sm')}${label}</button>`;

/** Key/value list, optionally with icons. */
export function kv(items, cls = '') {
  return `<dl class="kv ${cls}">${items
    .filter((r) => r && r[1] !== undefined)
    .map(([k, v, ic]) => `<dt>${ic ? icon(ic, 'sm') : ''}<span>${esc(k)}</span></dt><dd>${v === null || v === '' ? '<span class="muted">—</span>' : esc(v)}</dd>`)
    .join('')}</dl>`;
}

/** Circular gauge. `value` 0–100 or null. */
export function ring(value, color, { size = 120, stroke = 10, label } = {}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = value == null ? 0 : clamp(value);
  return `<div class="ring" style="--c:${color};width:${size}px;height:${size}px">
    <svg viewBox="0 0 ${size} ${size}">
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="ring-track" stroke-width="${stroke}"/>
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="ring-val" stroke-width="${stroke}"
        stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - v / 100)).toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
    </svg>
    <strong>${label ?? (value == null ? '—' : `${Math.round(v)}<small>%</small>`)}</strong>
  </div>`;
}

/**
 * Sparkline with gradient fill.
 * By default it scales to its own min/max (with a minimum span) so small
 * changes stay visible; pass `max` for a fixed 0..max scale.
 */
export function spark(values, color, { w = 160, h = 48, max, minSpan = 4, fill = true, id } = {}) {
  const pts = values.length > 1 ? values : [0, ...(values.length ? values : [0])];
  let lo = 0, hi = max;
  if (max == null) {
    lo = Math.min(...pts);
    hi = Math.max(...pts);
    const span = Math.max(hi - lo, minSpan, hi * 0.08);
    const mid = (hi + lo) / 2;
    lo = Math.max(0, mid - span * 0.62);
    hi = lo + span * 1.24;
  }
  const range = hi - lo || 1;
  const step = w / Math.max(1, pts.length - 1);
  const xy = pts.map((v, i) => [i * step, h - 3 - ((Math.min(hi, Math.max(lo, v)) - lo) / range) * (h - 8)]);
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
  const gid = id || `sg${color.replace(/[^a-z0-9]/gi, '')}`;
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="--c:${color}">
    <defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".45"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
    ${fill ? `<path d="${line}L${w} ${h}L0 ${h}Z" fill="url(#${gid})"/>` : ''}
    <path d="${line}" fill="none" stroke="${color}" stroke-width="1.6" vector-effect="non-scaling-stroke"/>
  </svg>`;
}

/** Horizontal usage bar. */
export const bar = (value, color) => `<div class="bar" style="--c:${color}"><i style="width:${clamp(value)}%"></i></div>`;

/** Status pill. Picks a tone from the text. */
export function tone(text) {
  const s = String(text).toLowerCase();
  if (/^(ok|running|run|on|enabled|ready|active|auto|up|healthy|automatic)\b/.test(s) || s.startsWith('ok ')) return 'good';
  if (/(error|fail|critical|fault|off\b|disabled|dead|degraded|zombie)/.test(s)) return /disabled|off/.test(s) ? 'mute' : 'bad';
  if (/(warn|partial|pending|suspend|start|unknown|degrad)/.test(s)) return 'warn';
  return 'mute';
}
export const pill = (text, t = tone(text)) => `<span class="pill ${t}">${esc(text)}</span>`;

const STATE_TEXT = { on: 'On', off: 'Off', partial: 'Attention', unknown: 'Unknown', info: 'Info' };
const STATE_TONE = { on: 'good', off: 'bad', partial: 'warn', unknown: 'mute', info: 'mute' };
export const stateTone = (s) => STATE_TONE[s] || 'mute';
export const statePill = (s) => pill(STATE_TEXT[s] || s, STATE_TONE[s] || 'mute');

export const loading = (text = 'Loading…') => `<div class="loading"><span class="spinner"></span>${esc(text)}</div>`;
export const empty = (text) => `<div class="empty">${icon('info')}<span>${esc(text)}</span></div>`;

/** Columns whose cells render as pills. */
const PILL_COLS = /^(status|level|startup|state)$/i;

/**
 * Sortable, filterable table. `view` holds { sort, dir, filter } for this table.
 * Clicking a header dispatches data-sort; the filter input dispatches data-filter.
 */
export function table(t, view, { id, max = 1500, onRow } = {}) {
  if (!t) return loading();
  const q = (view.filter || '').toLowerCase();
  let rows = q ? t.rows.filter((r) => r.some((c) => String(c).toLowerCase().includes(q))) : t.rows.slice();
  if (view.sort != null && view.sort < t.columns.length) {
    const i = view.sort, d = view.dir === 'desc' ? -1 : 1;
    rows.sort((a, b) => {
      const x = a[i] ?? '', y = b[i] ?? '';
      const nx = parseFloat(x), ny = parseFloat(y);
      if (!isNaN(nx) && !isNaN(ny) && /^[\d.]/.test(x) && /^[\d.]/.test(y)) return (nx - ny) * d;
      return String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: 'base' }) * d;
    });
  }
  const shown = rows.slice(0, max);
  return `
    <div class="tbl-tools">
      <label class="filter">${icon('search', 'sm')}<input data-filter="${id}" value="${esc(view.filter || '')}" placeholder="Filter ${t.rows.length} rows…" spellcheck="false"></label>
      <span class="muted count">${rows.length === t.rows.length ? `${t.rows.length} items` : `${rows.length} of ${t.rows.length}`}</span>
      <button class="icon-btn" data-reload="${id}" title="Refresh">${icon('refresh', 'sm')}</button>
    </div>
    ${t.note ? `<p class="note">${icon('info', 'sm')}${esc(t.note)}</p>` : ''}
    <div class="tbl-wrap"><table class="tbl">
      <thead><tr>${t.columns.map((c, i) => `<th data-sort="${id}:${i}" class="${view.sort === i ? 'sorted ' + (view.dir || 'asc') : ''}">${esc(c)}</th>`).join('')}</tr></thead>
      <tbody>${shown.length ? shown.map((r, ri) => `<tr ${onRow ? onRow(r, ri) : ''}>${r.map((c, i) => `<td>${PILL_COLS.test(t.columns[i]) && c ? pill(c) : esc(c)}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${t.columns.length}" class="muted center">No matching rows</td></tr>`}</tbody>
    </table></div>
    ${rows.length > max ? `<p class="muted small">Showing the first ${max} rows. Use the filter to narrow down.</p>` : ''}`;
}

/** Minimal DOM morph so live updates keep scroll, focus and CSS transitions. */
export function morph(from, to) {
  if (from.nodeType !== to.nodeType || from.nodeName !== to.nodeName) {
    from.replaceWith(to.cloneNode(true));
    return;
  }
  if (from.nodeType === 3 || from.nodeType === 8) {
    if (from.nodeValue !== to.nodeValue) from.nodeValue = to.nodeValue;
    return;
  }
  if (from.nodeType !== 1) return;
  for (const { name } of [...from.attributes]) if (!to.hasAttribute(name)) from.removeAttribute(name);
  for (const { name, value } of [...to.attributes]) if (from.getAttribute(name) !== value) from.setAttribute(name, value);
  if (from.tagName === 'INPUT') {
    if (document.activeElement !== from && from.value !== to.getAttribute('value')) from.value = to.getAttribute('value') ?? '';
    return;
  }
  const a = [...from.childNodes], b = [...to.childNodes];
  for (let i = 0; i < b.length; i++) {
    if (i < a.length) morph(a[i], b[i]);
    else from.appendChild(b[i].cloneNode(true));
  }
  for (let i = a.length - 1; i >= b.length; i--) a[i].remove();
}
