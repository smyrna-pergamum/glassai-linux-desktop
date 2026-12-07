import { api } from '../api.js';
import { esc, panel, table, tag } from '../ui.js';

export async function startup(root) {
  root.innerHTML = '<div id="stList"></div>';
  const listEl = root.querySelector('#stList');
  listEl.innerHTML = panel('Startup entries', '<div id="stTbl"></div>', { sub: 'Registry Run keys and Startup folders (Windows), XDG autostart (Linux), LaunchAgents / LaunchDaemons (macOS)' });
  const tbl = table(listEl.querySelector('#stTbl'), {
    pageSize: 100, exportName: 'startup', placeholder: 'Filter startup entries…',
    columns: [
      { key: 'name', label: 'Name', render: (r) => `<span class="pname"><i class="pico">${esc((r.name || '?')[0].toUpperCase())}</i><b>${esc(r.name)}</b></span>` },
      { key: 'command', label: 'Command / path', render: (r) => `<span class="mono">${esc(r.command || '')}</span>` },
      { key: 'source', label: 'Source', render: (r) => tag(r.source || '—', 'info') },
      { key: 'scope', label: 'Scope', render: (r) => tag(r.scope || '—', 'muted') },
      { key: 'enabled', label: 'State', render: (r) => (r.enabled === null || r.enabled === undefined ? tag('Unknown', 'muted') : tag(r.enabled ? 'Enabled' : 'Disabled')) },
      { key: 'location', label: 'Location', render: (r) => `<span class="mono faint">${esc(r.location || '')}</span>` },
    ],
  });
  tbl.set(await api.startupItems());
  return () => {};
}
