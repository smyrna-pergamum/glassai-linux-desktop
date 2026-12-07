// Device tree: "by type" (class groups, like the classic Device Manager view) and
// "by connection" (the real parent/child hierarchy: ACPI → PCI → USB → HID ...).
import { esc, icon } from './ui.js';

export const KIND_ICON = {
  computer: 'pc', display: 'gpu', net: 'network', storage: 'ssd', disk: 'disk', usb: 'usb', hid: 'hid', mouse: 'mouse',
  keyboard: 'keyboard', audio: 'audio', bluetooth: 'bt', camera: 'camera', battery: 'battery', cpu: 'cpu', monitor: 'monitor',
  printer: 'printer', firmware: 'firmware', sensor: 'sensor', serial: 'serial', security: 'shield', software: 'software',
  system: 'chip', memory: 'memory', bridge: 'bridge', unknown: 'unknown',
};
export const kindIcon = (k) => icon(KIND_ICON[k] || 'chip');

/** Kind shown for a class group: the most common kind among its devices. */
function groupKind(devs) {
  const c = {};
  for (const d of devs) c[d.kind] = (c[d.kind] || 0) + 1;
  return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] || 'system';
}

export function matches(d, q) {
  if (!q) return true;
  const hay = [d.name, d.id, d.class, d.manufacturer, d.bus, d.driver?.name, d.driver?.service, d.driver?.inf, d.driver?.module, ...(d.hardwareIds || []), ...(d.compatibleIds || [])];
  return hay.some((h) => h && String(h).toLowerCase().includes(q));
}

/** Builds the node tree for one mode. Nodes: { id, label, kind, dev?, kids }. */
function build(snap, mode, showHidden) {
  const visible = (d) => showHidden || !d.hidden;
  const root = snap.root;
  const rootNode = { id: root.id, label: root.name, kind: 'computer', dev: root, kids: [] };
  if (mode === 'type') {
    const groups = new Map();
    for (const d of snap.devices) {
      if (d === root || !visible(d)) continue;
      const k = d.class || 'Other devices';
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(d);
    }
    rootNode.kids = [...groups.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([cls, devs]) => ({
        id: `class:${cls}`, label: cls, kind: groupKind(devs), group: true,
        kids: devs.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })).map((d) => ({ id: d.id, label: d.name, kind: d.kind, dev: d, kids: [] })),
      }));
    return rootNode;
  }
  // Connection view. A hidden parent stays if any descendant is visible.
  const make = (d) => {
    const kids = (snap.children.get(d.id) || []).map(make).filter(Boolean);
    if (!visible(d) && !kids.length && d !== root) return null;
    return { id: d.id, label: d.name, kind: d.kind, dev: d, kids };
  };
  return make(root) || rootNode;
}

function hasProblem(n) {
  return (n.dev && (n.dev.status === 'problem' || n.dev.status === 'disabled')) || n.kids.some(hasProblem);
}

export function deviceTree(host, snap, opt) {
  const st = { mode: opt.mode || 'type', showHidden: !!opt.showHidden, q: '', sel: opt.selected || null, open: new Set(), tree: null, rows: [] };
  const parentOf = new Map();

  const rebuild = () => {
    st.tree = build(snap, st.mode, st.showHidden);
    parentOf.clear();
    const walk = (n, p, depth) => {
      if (p) parentOf.set(n.id, p.id);
      // Default expansion: the root, plus everything on the way to a problem device;
      // in the connection view also the first two levels.
      if (depth === 0 || (st.mode === 'connection' && depth < 2) || (n.kids.length && hasProblem(n) && !n.dev?.status?.match(/problem|disabled/))) st.open.add(n.id);
      n.kids.forEach((k) => walk(k, n, depth + 1));
    };
    walk(st.tree, null, 0);
    if (st.sel) reveal(st.sel);
  };

  const reveal = (id) => {
    let p = parentOf.get(id);
    while (p) { st.open.add(p); p = parentOf.get(p); }
  };

  const hl = (text) => {
    if (!st.q) return esc(text);
    const i = text.toLowerCase().indexOf(st.q);
    if (i < 0) return esc(text);
    return `${esc(text.slice(0, i))}<mark>${esc(text.slice(i, i + st.q.length))}</mark>${esc(text.slice(i + st.q.length))}`;
  };

  const render = () => {
    const rows = [];
    let shown = 0;
    const q = st.q;
    // With a query: keep nodes that match or have matching descendants, fully expanded.
    const keep = (n) => (n.dev && n.dev !== snap.root && matches(n.dev, q)) || n.kids.some(keep);
    const walk = (n, depth) => {
      if (q && depth > 0 && !keep(n)) return;
      const open = q ? true : st.open.has(n.id);
      const kids = q ? n.kids.filter(keep) : n.kids;
      rows.push({ n, depth, open, leaf: !kids.length });
      if (n.dev) shown++;
      if (open) kids.forEach((k) => walk(k, depth + 1));
    };
    walk(st.tree, 0);
    st.rows = rows;
    host.innerHTML = rows.map(({ n, depth, open, leaf }, i) => {
      const d = n.dev;
      const status = d?.status || 'ok';
      const badge = status === 'problem' ? '<i class="badge problem">!</i>' : status === 'disabled' ? '<i class="badge disabled">↓</i>' : '';
      const cls = ['trow', n.group ? 'group' : '', d && (d.hidden || !d.present) ? 'ghost' : '', status === 'problem' ? 'problem' : '', n.id === st.sel ? 'sel' : ''].join(' ');
      return `<div class="${cls}" data-i="${i}" role="treeitem" aria-level="${depth + 1}" ${leaf ? '' : `aria-expanded="${open}"`} style="padding-left:${4 + depth * 18}px" title="${esc(d ? `${d.name}\n${d.id}` : n.label)}"><button class="tw ${open ? 'open' : ''} ${leaf ? 'leaf' : ''}" tabindex="-1" aria-hidden="true">${icon('chev')}</button><span class="dico">${kindIcon(n.kind)}${badge}</span><span class="tname">${hl(n.label)}</span>${n.group ? `<span class="tcnt">${n.kids.length}</span>` : ''}</div>`;
    }).join('') || '<div class="empty"><b>No devices match</b><small>Try another search, or show hidden devices.</small></div>';
    opt.onCount && opt.onCount(shown);
  };

  const select = (id, scroll = true, via = 'key') => {
    st.sel = id;
    host.querySelectorAll('.trow.sel').forEach((r) => r.classList.remove('sel'));
    const i = st.rows.findIndex((r) => r.n.id === id);
    if (i >= 0) {
      const el = host.querySelector(`.trow[data-i="${i}"]`);
      el?.classList.add('sel');
      if (scroll) el?.scrollIntoView({ block: 'nearest' });
      const n = st.rows[i].n;
      if (n.dev) opt.onSelect && opt.onSelect(n.dev, via);
    }
  };

  const toggle = (i) => {
    const { n } = st.rows[i];
    if (!n.kids.length || st.q) return;
    st.open.has(n.id) ? st.open.delete(n.id) : st.open.add(n.id);
    render();
    select(st.sel, false);
  };

  host.setAttribute('role', 'tree');
  host.tabIndex = 0;
  host.addEventListener('click', (e) => {
    const r = e.target.closest('.trow'); if (!r) return;
    const i = +r.dataset.i;
    if (e.target.closest('.tw')) { toggle(i); return; }
    select(st.rows[i].n.id, false, 'click');
  });
  host.addEventListener('dblclick', (e) => {
    const r = e.target.closest('.trow'); if (!r) return;
    const i = +r.dataset.i;
    if (st.rows[i].n.dev && st.rows[i].leaf) opt.onOpen && opt.onOpen(st.rows[i].n.dev); else toggle(i);
  });
  host.addEventListener('contextmenu', (e) => {
    const r = e.target.closest('.trow'); if (!r) return;
    const n = st.rows[+r.dataset.i].n;
    if (!n.dev || !opt.onMenu) return;
    e.preventDefault(); select(n.id, false); opt.onMenu(n.dev, e);
  });
  host.addEventListener('keydown', (e) => {
    const i = st.rows.findIndex((r) => r.n.id === st.sel);
    const go = (j) => { if (st.rows[j]) select(st.rows[j].n.id); };
    if (e.key === 'ArrowDown') { e.preventDefault(); go(Math.min(st.rows.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); go(Math.max(0, i - 1)); }
    else if (e.key === 'ArrowRight' && i >= 0) { e.preventDefault(); const r = st.rows[i]; if (!r.leaf && !r.open) toggle(i); else go(i + 1); }
    else if (e.key === 'ArrowLeft' && i >= 0) { e.preventDefault(); const r = st.rows[i]; if (!r.leaf && r.open && !st.q) toggle(i); else { const p = parentOf.get(r.n.id); if (p) select(p); } }
    else if (e.key === 'Enter' && i >= 0 && st.rows[i].n.dev) { e.preventDefault(); opt.onOpen && opt.onOpen(st.rows[i].n.dev); }
    else if (e.key === 'Home') { e.preventDefault(); go(0); }
    else if (e.key === 'End') { e.preventDefault(); go(st.rows.length - 1); }
  });

  rebuild();
  render();
  if (st.sel) select(st.sel);

  return {
    setMode(m) { st.mode = m; st.open = new Set(); rebuild(); render(); if (st.sel) select(st.sel); },
    setHidden(v) { st.showHidden = v; rebuild(); render(); if (st.sel) select(st.sel, false); },
    search(q) { st.q = q.trim().toLowerCase(); render(); if (st.sel) select(st.sel, false); },
    expandAll() { const all = (n) => { if (n.kids.length) st.open.add(n.id); n.kids.forEach(all); }; all(st.tree); render(); select(st.sel, false); },
    collapseAll() { st.open = new Set([st.tree.id]); render(); },
    reveal(id) { reveal(id); render(); select(id); },
    get mode() { return st.mode; },
  };
}
