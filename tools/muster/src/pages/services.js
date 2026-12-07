import { api, runAction } from '../api.js';
import { esc, dialog, panel, table, tag } from '../ui.js';

export async function services(root) {
  root.innerHTML = '<div id="svcRoot"></div>';
  const host = root.querySelector('#svcRoot');
  host.innerHTML = panel('Services', '<div id="svcTbl"></div>', { sub: 'Services with state, startup type and start / stop / restart — right-click a row for actions' });
  const reload = async () => tbl.set(await api.services());
  const control = async (s, action) => {
    if (action !== 'start') {
      const ok = await dialog({
        title: `${action === 'stop' ? 'Stop' : 'Restart'} ${s.displayName || s.name}?`,
        danger: true,
        confirm: action === 'stop' ? 'Stop service' : 'Restart service',
        impact: '<p>Programs that depend on this service may stop working until it runs again.</p>',
        body: `<p class="muted">${esc(s.name)}</p>`,
      });
      if (!ok) return;
    }
    const r = await runAction(() => api.serviceControl(s.name, action));
    if (r) await reload().catch(() => {});
  };
  const tbl = table(host.querySelector('#svcTbl'), {
    pageSize: 100, exportName: 'services', placeholder: 'Filter services…',
    filters: [{ key: 'state', label: 'State', options: ['Running', 'Stopped'] }],
    columns: [
      { key: 'name', label: 'Name', render: (s) => `<span class="pname"><i class="pico">${esc((s.name || '?')[0].toUpperCase())}</i><b>${esc(s.name)}</b></span>` },
      { key: 'displayName', label: 'Display name', render: (s) => esc(s.displayName || s.name) },
      { key: 'state', label: 'State', render: (s) => tag(s.state) },
      { key: 'startMode', label: 'Start type', render: (s) => tag(s.startMode || 'Manual') },
      { key: 'pid', label: 'PID', align: 'r', mono: true, render: (s) => esc(s.pid ?? '—') },
      { key: 'account', label: 'Account', render: (s) => esc(s.account || '') },
    ],
    rowActions: (s) => [
      { label: 'Start', icon: 'play', disabled: s.state === 'Running', run: () => control(s, 'start') },
      { label: 'Stop', icon: 'stop', danger: true, disabled: s.state !== 'Running', run: () => control(s, 'stop') },
      { label: 'Restart', icon: 'refresh', disabled: s.state !== 'Running', run: () => control(s, 'restart') },
    ],
  });
  await reload(); // errors surface in the page's "Could not load" banner
  return () => {};
}
