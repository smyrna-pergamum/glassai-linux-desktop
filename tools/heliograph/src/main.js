// Heliograph on-screen keyboard for GlassAI (HTML/JS rewrite of the
// Rust/Win32 app). The window never takes focus; keys go to the focused
// window through the backend (electron/tools/heliograph.js → xdotool).
import { keys as gridKeys, size } from './grid.mjs';
import { Keyboard, isLatch } from './keyboard.mjs';
import { THEMES, indexOf, vars, css, isDark } from './themes.mjs';
import { face, formOf, hasAltGr } from './labels.mjs';

const host = window.glassTool || null;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Demo layout for a plain browser (vite dev): enough to see labels.
const DEMO = {
  settings: { theme: 'Abyssal Glass', grid: 'auto', layouts: ['us'] },
  layout: { name: 'us', short: 'ENG', keys: {} },
  layouts: ['us'], current: 'us', caps: false, missing: [],
};
'qwertyuiop'.split('').forEach((c, i) => { DEMO.layout.keys[0x10 + i] = { normal: { text: c }, shift: { text: c.toUpperCase() }, caps: { text: c.toUpperCase() }, shiftcaps: { text: c } }; });

let st = null; // backend state
let kb = new Keyboard();
let caps = false;
let themeIndex = 2;
let panelOpen = false;
let statusTimer = null;

async function call(cmd, args) {
  if (!host) return cmd === 'state' || cmd === 'next_layout' ? DEMO : null;
  return host.invoke(cmd, args);
}

function status(text, err = false) {
  const el = $('#status');
  el.textContent = text || '';
  el.classList.toggle('err', !!err);
  clearTimeout(statusTimer);
  if (text) statusTimer = setTimeout(() => (el.textContent = ''), 4000);
}

// ------------------------------------------------------------------ theme
function applyTheme() {
  const t = THEMES[themeIndex];
  const root = $('#kb');
  for (const [k, v] of Object.entries(vars(t))) root.style.setProperty(k, v);
  root.classList.toggle('brackets', t.brackets);
  document.documentElement.style.colorScheme = isDark(t) ? 'dark' : 'light';
  renderPanel();
}

function renderPanel() {
  const p = $('#panel');
  p.hidden = !panelOpen;
  $('[data-act="helm"]').classList.toggle('on', panelOpen);
  if (!panelOpen) return;
  p.innerHTML = THEMES.map((t, i) => `<button class="chip ${i === themeIndex ? 'on' : ''}" data-theme="${i}"
    style="background:${css(t.bg)};color:${css(t.text)};border:1px solid ${css(t.border || t.keyBorder)}">
    <i style="background:${css(t.accent)}"></i>${esc(t.name)}</button>`).join('');
}

// ------------------------------------------------------------------ keys
const ICONS = {
  backspace: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 5H9l-6 7 6 7h12z"/><path d="m16 9-6 6M10 9l6 6"/></svg>',
  enter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 5v7a3 3 0 0 1-3 3H5"/><path d="m9 11-4 4 4 4"/></svg>',
  shift: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3 3 12h5v8h8v-8h5z"/></svg>',
  left: '◀', right: '▶', up: '▲', down: '▼',
};
const WORDS = { esc: 'Esc', tab: 'Tab', delete: 'Del', caps: 'Caps', ctrl: 'Ctrl', win: '⚓', alt: 'Alt', space: '' };

let layoutKeys = [];

function gridForm() {
  const g = st?.settings?.grid || 'auto';
  return g === 'auto' ? formOf(st?.layout) : g;
}

function specialLabel(k) {
  if (k.kind === 'altgr') return hasAltGr(st?.layout) ? 'AltGr' : 'Alt';
  if (k.kind === 'language') return `<span class="lang">${esc(st?.layout?.short || '—')}</span>`;
  return ICONS[k.kind] || WORDS[k.kind] || '';
}

function renderKeys() {
  layoutKeys = gridKeys(gridForm());
  const show = kb.showState(caps);
  $('#keys').innerHTML = layoutKeys.map((k, i) => {
    const pos = `left:${k.x}px;top:${k.y}px;width:${k.w}px;height:${k.h}px`;
    if (k.kind === 'char') {
      const f = face(st?.layout, k.scan, show);
      return `<div class="key ${f.main?.dead ? 'dead' : ''}" data-i="${i}" style="${pos}">
        ${f.shiftHint ? `<span class="sh">${esc(f.shiftHint)}</span>` : ''}
        <span class="main">${esc(f.main?.text || '')}</span>
        ${f.altgrHint ? `<span class="ag">${esc(f.altgrHint)}</span>` : ''}</div>`;
    }
    const cls = ['key', 'mod', kb.isLatched(k.kind) ? 'latched' : '', k.kind === 'caps' && caps ? 'caps-on' : ''].join(' ');
    return `<div class="${cls}" data-i="${i}" data-kind="${k.kind}" style="${pos}">${specialLabel(k)}</div>`;
  }).join('');
  $('[data-grid]').textContent = (st?.settings?.grid || 'auto') === 'auto' ? `Auto · ${gridForm().toUpperCase()}` : gridForm().toUpperCase();
}

async function press(k) {
  const [next, strokes] = kb.press(k);
  const relabel = isLatch(k.kind) || JSON.stringify(next.mods) !== JSON.stringify(kb.mods);
  kb = next;
  if (relabel) renderKeys();
  for (const s of strokes) {
    try {
      if (s.type === 'next-language') {
        st = await call('next_layout');
        caps = !!st.caps;
        renderKeys();
        status(st.layout.name);
      } else {
        const r = await call('press', { stroke: s });
        if (r && typeof r.caps === 'boolean' && r.caps !== caps) { caps = r.caps; renderKeys(); }
      }
    } catch (e) {
      status(e.message || String(e), true);
    }
  }
}

// Press on pointer down like a real key; held keys repeat (not latches).
let repeat = null;
function stopRepeat() { clearTimeout(repeat); clearInterval(repeat); repeat = null; document.querySelectorAll('.key.pressed').forEach((e) => e.classList.remove('pressed')); }
$('#keys').addEventListener('pointerdown', (e) => {
  const el = e.target.closest('.key');
  if (!el || e.button !== 0) return;
  e.preventDefault();
  const k = layoutKeys[Number(el.dataset.i)];
  el.classList.add('pressed');
  press(k);
  if (!isLatch(k.kind) && !['language', 'caps'].includes(k.kind)) {
    repeat = setTimeout(() => { repeat = setInterval(() => press(k), 60); }, 450);
  }
});
window.addEventListener('pointerup', stopRepeat);
window.addEventListener('pointerleave', stopRepeat);

// ------------------------------------------------------------------ toolbar
$('#toolbar').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'helm') { panelOpen = !panelOpen; renderPanel(); }
  if (act === 'grid') {
    const order = ['auto', 'ansi', 'iso'];
    const g = order[(order.indexOf(st.settings.grid || 'auto') + 1) % order.length];
    st.settings = (await call('set_settings', { grid: g })) || { ...st.settings, grid: g };
    renderKeys();
  }
  if (act === 'min') call('minimize');
  if (act === 'close') call('close');
});
$('#panel').addEventListener('click', async (e) => {
  const c = e.target.closest('[data-theme]');
  if (!c) return;
  themeIndex = Number(c.dataset.theme);
  panelOpen = false;
  applyTheme();
  await call('set_settings', { theme: THEMES[themeIndex].name });
});

// ------------------------------------------------------------------ fit
const [W, H] = size();
function fit() {
  const s = Math.min(innerWidth / (W + 16), innerHeight / (H + 10));
  $('#kb').style.transform = `scale(${Math.max(0.3, s)})`;
}
window.addEventListener('resize', fit);

// ------------------------------------------------------------------ start
(async () => {
  fit();
  applyTheme();
  try {
    st = await call('state');
    themeIndex = indexOf(st.settings.theme) ?? 2;
    caps = !!st.caps;
    applyTheme();
    if (st.missing?.length) status(`Eksik: ${st.missing.join(', ')}`, true);
  } catch (e) {
    st = DEMO;
    status(e.message || String(e), true);
  }
  renderKeys();
  // Layout switched elsewhere (panel, setxkbmap): relabel every few seconds.
  setInterval(async () => {
    if (!host) return;
    try {
      const n = await call('state');
      if (n.layout.name !== st.layout.name || n.caps !== caps) { st = n; caps = !!n.caps; renderKeys(); }
    } catch { /* ignore */ }
  }, 4000);
})();
