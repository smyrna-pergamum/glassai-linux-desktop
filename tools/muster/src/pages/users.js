import { api } from '../api.js';
import { esc, panel, table, tag, bytes, rate, pct, num } from '../ui.js';

export async function users(root) {
  root.innerHTML = '<div class="grid g-2-1"><div id="usSess"></div><div id="usAcc"></div></div>';
  const sessEl = root.querySelector('#usSess');
  const accEl = root.querySelector('#usAcc');
  sessEl.innerHTML = panel('Resource use per user', '<div id="usSessTbl"></div>', { sub: 'CPU, memory and disk I/O summed over each user’s processes (refreshes every 5 s)' });
  accEl.innerHTML = panel('Local accounts', '<div id="usAccTbl"></div>', { sub: 'Accounts known to the operating system' });
  const sess = table(sessEl.querySelector('#usSessTbl'), {
    pageSize: 100, exportName: 'user-sessions',
    columns: [
      { key: 'user', label: 'User', render: (s) => `<b>${esc(s.user)}</b>` },
      { key: 'processes', label: 'Processes', align: 'r', render: (s) => num(s.processes) },
      { key: 'cpu', label: 'CPU', align: 'r', render: (s) => pct(s.cpu, 1) },
      { key: 'mem', label: 'Memory', align: 'r', render: (s) => bytes(s.mem) },
      { key: 'readBps', label: 'Disk read', align: 'r', render: (s) => rate(s.readBps) },
      { key: 'writeBps', label: 'Disk write', align: 'r', render: (s) => rate(s.writeBps) },
    ],
  });
  const acc = table(accEl.querySelector('#usAccTbl'), {
    pageSize: 200, exportName: 'accounts',
    columns: [
      { key: 'name', label: 'Account', render: (a) => `<b>${esc(a.name)}</b>` },
      { key: 'active', label: 'Signed in', render: (a) => tag(a.active ? 'Active' : 'Idle') },
      { key: 'groups', label: 'Groups', sort: (a) => (a.groups || []).join(', '), render: (a) => esc((a.groups || []).slice(0, 4).join(', ') + ((a.groups || []).length > 4 ? ' …' : '')) },
    ],
  });
  const load = async () => { const d = await api.users(); sess.set(d?.sessions || []); acc.set(d?.accounts || []); };
  await load();
  const t = setInterval(() => load().catch(() => {}), 5000);
  return () => clearInterval(t);
}
