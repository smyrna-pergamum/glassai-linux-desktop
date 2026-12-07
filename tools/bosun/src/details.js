// Device properties: General / Driver / Details / Hardware IDs / Relations.
import { api, isTauri } from './api.js';
import { esc, icon, kv, tag, tabs, toast, drawer, closeDrawer } from './ui.js';
import { kindIcon } from './tree.js';

const STATUS = {
  ok: ['Working properly', 'good'],
  problem: ['Problem', 'bad'],
  disabled: ['Disabled', 'muted'],
  notPresent: ['Not connected', 'muted'],
};

export const statusTag = (d) => tag(STATUS[d.status]?.[0] || d.status, STATUS[d.status]?.[1]);

function statusBlock(d) {
  if (d.status === 'ok') return `<div class="callout">${icon('check')}<div><b>This device is working properly.</b><small>No problem is reported by the ${esc(api.cached?.source || 'system')}.</small></div></div>`;
  const tone = d.status === 'problem' ? 'bad' : 'warn';
  return `<div class="callout ${tone}">${icon(d.status === 'disabled' ? 'ban' : 'alert')}<div><b>${esc(d.problemText || STATUS[d.status]?.[0])}</b>${d.problemRemedy ? `<small class="remedy">Suggested fix: ${esc(d.problemRemedy)}</small>` : ''}</div></div>`;
}

function chain(snap, d) {
  const up = [];
  let p = d.parent && snap.byId.get(d.parent);
  while (p) { up.unshift(p); p = p.parent && snap.byId.get(p.parent); }
  const kids = snap.children.get(d.id) || [];
  const btn = (x, depth = 0) => `<button data-goto="${esc(x.id)}" style="padding-left:${6 + depth * 14}px">${kindIcon(x.kind)}<span>${esc(x.name)}</span></button>`;
  return `<h4>Connected through</h4><div class="chain">${up.length ? up.map((x, i) => btn(x, i)).join('') : '<span class="faint small">This is the root of the device tree.</span>'}<button disabled style="padding-left:${6 + up.length * 14}px">${kindIcon(d.kind)}<span><b>${esc(d.name)}</b></span></button></div>
    <h4>Child devices <span class="tcount">${kids.length}</span></h4><div class="chain">${kids.length ? kids.map((x) => btn(x)).join('') : '<span class="faint small">No child devices.</span>'}</div>`;
}

function driverTab(d) {
  const v = d.driver;
  if (!v) return `<div class="empty"><div class="empty-ico">◌</div><b>No driver</b><small>${d.status === 'problem' ? 'No driver is installed or bound for this device.' : 'This device does not use a driver of its own.'}</small></div>`;
  const plat = api.cached?.platform;
  return kv([
    ['Driver', esc(v.name)],
    ['Provider', esc(v.provider)],
    ['Version', v.version ? `<span class="mono">${esc(v.version)}</span>` : ''],
    ['Date', esc(v.date)],
    [plat === 'windows' ? 'INF file' : 'Package', v.inf ? `<span class="mono">${esc(v.inf)}</span>` : ''],
    [plat === 'windows' ? 'INF section' : plat === 'macos' ? 'Bundle identifier' : 'Kernel module', v.module ? `<span class="mono">${esc(v.module)}</span>` : ''],
    [plat === 'windows' ? 'Service' : 'Bound driver', v.service ? `<span class="mono">${esc(v.service)}</span>` : ''],
  ]);
}

function idsTab(d) {
  const list = (xs) => (xs?.length ? `<div class="idlist">${xs.map((x) => `<code>${esc(x)}</code>`).join('')}</div>` : '<span class="faint">None reported</span>');
  return `<h4>Device instance path</h4><div class="idlist"><code>${esc(d.id)}</code></div><h4>Hardware IDs</h4>${list(d.hardwareIds)}<h4>Compatible IDs</h4>${list(d.compatibleIds)}`;
}

function detailsTab(d, body) {
  const props = d.props || [];
  body.innerHTML = props.length
    ? `<div class="prop-pick"><select aria-label="Property">${props.map(([k], i) => `<option value="${i}">${esc(k)}</option>`).join('')}<option value="all">— All properties —</option></select><button class="btn sm" data-copy>${icon('copy')} Copy</button></div><div class="prop-val"></div>`
    : '<div class="empty"><b>No properties</b></div>';
  if (!props.length) return;
  const sel = body.querySelector('select');
  const show = () => {
    const v = sel.value;
    body.querySelector('.prop-val').innerHTML = v === 'all'
      ? kv(props.map(([k, x]) => [k, `<span class="mono wrap">${esc(x)}</span>`]))
      : `<div class="idlist">${String(props[+v][1]).split('\n').map((l) => `<code>${esc(l)}</code>`).join('')}</div>`;
  };
  sel.onchange = show;
  body.querySelector('[data-copy]').onclick = () => {
    const v = sel.value;
    copy(v === 'all' ? props.map(([k, x]) => `${k}: ${x}`).join('\n') : props[+v][1]);
  };
  show();
}

export function copy(text) {
  navigator.clipboard?.writeText(text).then(() => toast('Copied to clipboard', 'good', 1800), () => toast('Copy failed', 'bad'));
}

/** Action buttons. Enable / disable only where the platform supports changes. */
export function deviceActions(d, snap) {
  const out = [];
  const can = snap.canModify && d.present && d.id !== snap.root.id && d.canToggle !== false;
  if (can && d.status === 'disabled') out.push({ label: 'Enable device', icon: 'play', run: () => setEnabled(d, true) });
  else if (can) out.push({ label: 'Disable device', icon: 'ban', danger: true, run: () => setEnabled(d, false) });
  out.push({ label: 'Copy instance path', icon: 'copy', run: () => copy(d.id) });
  if (d.hardwareIds?.length) out.push({ label: 'Copy hardware IDs', icon: 'copy', run: () => copy(d.hardwareIds.join('\n')) });
  out.push({ label: 'Export properties (JSON)', icon: 'download', run: () => window.dispatchEvent(new CustomEvent('pb:export', { detail: { name: `${d.name.replace(/[^\w.-]+/g, '_').slice(0, 60)}.json`, content: JSON.stringify(d, null, 2) } })) });
  return out;
}

async function setEnabled(d, enable) {
  const r = await api.act(enable ? 'device.enable' : 'device.disable', d.id, {
    title: `${enable ? 'Enable' : 'Disable'} “${d.name}”?`,
    body: `<p>${snap.platform === 'linux' ? (enable ? 'The kernel re-probes the device and binds a matching driver (polkit asks for authorization).' : 'The driver is unbound from the device (polkit asks for authorization). It stays unbound until you enable it again or restart.') : enable ? 'Windows will start the device and load its driver.' : 'Windows will stop the device and keep it disabled after restarts, until you enable it again.'}</p><p class="mono small faint">${esc(d.id)}</p>`,
    impact: enable ? '' : `Disabling ${esc(d.class.toLowerCase())} can cut off input, display, storage or network access. Do not disable the device you are using to control this computer.`,
    danger: !enable,
    confirm: enable ? 'Enable' : 'Disable',
  });
  if (r) window.dispatchEvent(new CustomEvent('pb:refresh'));
}

/** Renders a device into `host` (side pane or drawer body). */
export function renderDevice(host, snap, d, { onGoto } = {}) {
  const acts = deviceActions(d, snap);
  host.innerHTML = `
    <div class="dhead"><span class="dhead-ico">${kindIcon(d.kind)}</span><div><small>${esc(d.class)}</small><h2>${esc(d.name)}</h2>
      <div class="dtags">${statusTag(d)}${d.bus ? tag(d.bus, 'info') : ''}${d.hidden ? tag('Hidden', 'muted') : ''}${!isTauri ? tag('Demo', 'warn') : ''}</div></div></div>
    <div class="dactions">${acts.map((a, i) => `<button class="btn sm ${a.danger ? '' : ''}" data-act="${i}">${icon(a.icon)} ${esc(a.label)}</button>`).join('')}</div>
    <div class="dtabs"></div>`;
  host.querySelectorAll('[data-act]').forEach((b) => (b.onclick = () => acts[+b.dataset.act].run()));
  tabs(host.querySelector('.dtabs'), [
    { id: 'general', label: 'General' }, { id: 'driver', label: 'Driver' }, { id: 'details', label: 'Details' },
    { id: 'ids', label: 'Hardware IDs' }, { id: 'rel', label: 'Relations' },
  ], (id, body) => {
    if (id === 'general') {
      body.innerHTML = `${statusBlock(d)}<h4>Device</h4>${kv([
        ['Device type', esc(d.class)], ['Manufacturer', esc(d.manufacturer)], ['Description', d.description !== d.name ? esc(d.description) : ''],
        ['Location', esc(d.location)], ['Bus / enumerator', esc(d.bus)], ['Present', d.present ? 'Yes' : 'No — not connected'],
        ['Problem code', d.problemCode != null ? `<span class="mono">${d.problemCode}</span>` : ''], ['Driver', d.driver ? esc(`${d.driver.name}${d.driver.version ? ` · ${d.driver.version}` : ''}`) : '<span class="faint">None</span>'],
      ])}`;
    } else if (id === 'driver') body.innerHTML = driverTab(d);
    else if (id === 'details') detailsTab(d, body);
    else if (id === 'ids') body.innerHTML = idsTab(d);
    else {
      body.innerHTML = chain(snap, d);
      body.querySelectorAll('[data-goto]').forEach((b) => (b.onclick = () => onGoto && onGoto(b.dataset.goto)));
    }
  });
}

/** Opens a device in the slide-over drawer (narrow windows, tables, search results). */
export function openDevice(snap, d, { onGoto } = {}) {
  const el = drawer(d.name, '', { sub: esc(d.class), wide: false });
  const body = el.querySelector('.drawer-body');
  renderDevice(body, snap, d, { onGoto: onGoto || ((id) => { const x = snap.byId.get(id); if (x) openDevice(snap, x); }) });
  // The drawer header already shows name and class.
  body.querySelectorAll('.dhead h2, .dhead small').forEach((x) => x.remove());
  return () => closeDrawer();
}
