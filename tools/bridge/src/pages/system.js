import { api, isTauri } from '../api.js';

// Linux: "Enabled" units correspond to Windows "Automatic" ones.
const isAuto = (s) => /^(Auto|Enabled)/.test(s.start) && !/Delayed/.test(s.start);
import { esc, bytes, date, ago, panel, kv, tag, table, drawer, skeleton, icon, stat, num, toast, tabs, empty, columns, bars, dialog, duration } from '../ui.js';

const reload = (_root, _fn, mod) => { api.invalidate(mod); window.dispatchEvent(new Event('pb:refresh')); };

// ───────────────────────────── Services ─────────────────────────────
export async function services(root, params = {}) {
  root.innerHTML = skeleton(12);
  const list = await api.query('services', {}, { force: params.force });
  const running = list.filter((s) => s.state === 'Running').length;
  const autoStopped = list.filter((s) => isAuto(s) && s.state !== 'Running' && (!isTauri || s.state === 'Failed' || (s.type !== 'oneshot' && s.sub !== 'exited')));
  root.innerHTML = `<div class="grid g4">${[
    stat('Services', num(list.length), isTauri ? `${num(list.filter((s) => s.state === 'Failed').length)} failed` : `${num(list.filter((s) => /Share/.test(s.type || '')).length)} shared-process`, isTauri && list.some((s) => s.state === 'Failed') ? 'bad' : ''),
    stat('Running', num(running), `${num(list.length - running)} stopped`, 'good'),
    stat(isTauri ? 'Enabled, not running' : 'Automatic, not running', num(autoStopped.length), autoStopped.slice(0, 3).map((s) => s.name).join(', ') || 'none', autoStopped.length ? 'warn' : ''),
    stat('Disabled', num(list.filter((s) => s.start === 'Disabled' || s.start === 'Masked').length), isTauri ? `${num(list.filter((s) => s.start === 'Masked').length)} masked` : 'startup type disabled'),
  ].join('')}</div><div id="svTbl"></div>`;
  const t = table(root.querySelector('#svTbl'), {
    rows: list, exportName: 'services', placeholder: 'Search name, display name, account, path…', searchKeys: ['name', 'display', 'account', 'path', 'description'],
    filters: isTauri ? [{ key: 'state', label: 'State', options: ['Running', 'Stopped', 'Failed', 'Start Pending', 'Stop Pending'] }, { key: 'start', label: 'Enablement', options: ['Enabled', 'Disabled', 'Static', 'Masked', 'Indirect', 'Generated', 'Alias'] }] : [{ key: 'state', label: 'State', options: ['Running', 'Stopped', 'Paused', 'Start Pending', 'Stop Pending'] }, { key: 'start', label: 'Startup', options: ['Auto', 'Auto (Delayed)', 'Manual', 'Disabled', 'Boot', 'System'] }],
    sort: 0,
    columns: [
      { key: 'display', label: 'Service', render: (s) => `<b>${esc(s.display)}</b><small class="block mono">${esc(s.name)}</small>` },
      { key: 'state', label: 'State', width: isTauri ? '150px' : '110px', render: (s) => (isTauri ? `${tag(s.state, s.state === 'Failed' ? 'bad' : undefined)}${s.sub && !['running', 'dead'].includes(s.sub) ? ` <small class="faint">${esc(s.sub)}</small>` : ''}` : tag(s.state)) },
      { key: 'start', label: isTauri ? 'Enablement' : 'Startup type', width: '130px', render: (s) => `<span class="${s.start === 'Disabled' || s.start === 'Masked' ? 'faint' : ''}">${esc(s.start)}</span>` },
      { key: 'account', label: isTauri ? 'User' : 'Log on as', width: isTauri ? '120px' : '220px', cls: 'clip' },
      { key: 'pid', label: 'PID', width: '70px', align: 'r', mono: true, render: (s) => (s.pid ? s.pid : '—') },
      { key: 'description', label: 'Description', cls: 'clip faint', render: (s) => `<span title="${esc(s.description)}">${esc(s.description || '')}</span>` },
    ],
    rowClass: (s) => (s.state === 'Failed' ? 'row-bad' : autoStopped.includes(s) ? 'row-warn' : ''),
    onRow: (s) => detail(s),
    rowActions: (s) => [
      { label: 'Start', icon: 'play', admin: true, disabled: s.state === 'Running' || s.start === (isTauri ? 'Masked' : 'Disabled'), run: () => act('service.start', s) },
      { label: 'Stop', icon: 'stop', admin: true, danger: true, disabled: s.state !== 'Running' || !s.canStop, run: () => act('service.stop', s) },
      { label: 'Restart', icon: 'refresh', admin: true, disabled: s.state !== 'Running' || !s.canStop, run: () => act('service.restart', s) },
      '-',
      ...(isTauri
        ? ['enable', 'disable', s.start === 'Masked' ? 'unmask' : 'mask'].map((m) => ({ label: { enable: 'Enable at boot', disable: 'Disable at boot', mask: 'Mask (block every start)', unmask: 'Unmask' }[m], icon: 'gear', admin: true, danger: m === 'mask', disabled: s.start === 'Static' && m !== 'mask', run: () => startup(s, m) }))
        : ['auto', 'delayed-auto', 'demand', 'disabled'].map((m) => ({ label: `Startup: ${{ auto: 'Automatic', 'delayed-auto': 'Automatic (delayed)', demand: 'Manual', disabled: 'Disabled' }[m]}`, icon: 'gear', admin: true, run: () => startup(s, m) }))),
      '-', { label: 'Properties', icon: 'info', run: () => detail(s) },
    ],
  });
  if (params.pid) t.search(String(params.pid));
  if (params.q) t.search(params.q);

  async function act(kind, s) {
    const verb = kind.split('.')[1];
    const r = await api.act(kind, { name: s.name }, {
      title: `${verb[0].toUpperCase() + verb.slice(1)} “${s.display}”?`, admin: true, danger: verb === 'stop',
      body: `<p class="mono small">${esc(s.name)} · ${esc(s.path || '')}</p>`,
      impact: verb !== 'start' ? (isTauri ? 'Units that require it are stopped too. Stopping dbus, systemd-logind, NetworkManager or the display manager can end your session.' : 'Dependent services will also be stopped. Critical services (RPC, DCOM, Event Log) can destabilise Windows.') : '',
    });
    if (r?.ok) reload(root, services, 'services');
  }
  async function startup(s, mode) {
    const r = await api.act('service.startup', { name: s.name, mode }, { title: isTauri ? `systemctl ${mode} ${s.name}?` : `Change startup type of “${s.display}”`, admin: true, danger: mode === 'mask', body: `<p><b>${esc(s.start)}</b> → <b>${esc(mode)}</b></p>`, impact: isTauri ? (mode === 'mask' ? 'A masked unit cannot be started at all — not manually and not as a dependency.' : mode === 'disable' ? 'The unit no longer starts at boot; other units can still pull it in.' : '') : mode === 'disabled' ? 'A disabled service cannot be started by Windows or by other services that depend on it.' : '' });
    if (r?.ok) reload(root, services, 'services');
  }
  async function detail(s) {
    const d = drawer(s.display, skeleton(6), { sub: `<span class="mono">${esc(s.name)}</span> · ${esc(s.state)}`, actions: `<button class="btn sm" data-a="service.start">${icon('play')} Start</button><button class="btn sm" data-a="service.stop">${icon('stop')} Stop</button><button class="btn sm" data-a="service.restart">${icon('refresh')} Restart</button>` });
    d.querySelector('.drawer-actions').onclick = (e) => { const b = e.target.closest('[data-a]'); if (b) act(b.dataset.a, s); };
    try {
      const x = await api.query('service_details', { name: s.name }, { force: true });
      d.querySelector('.drawer-body').innerHTML = `<p class="muted">${esc(s.description)}</p>
        ${kv([['State', `${tag(s.state)}${s.sub ? ` <small class="faint">${esc(s.sub)}</small>` : ''}`], [isTauri ? 'Enablement' : 'Startup type', esc(s.start)], [isTauri ? 'User' : 'Log on as', esc(s.account)], ['Process ID', s.pid || '—'], ['Service type', esc(s.type)], ['Executable', `<span class="mono wrap">${esc(s.path)}</span>`], ...(isTauri ? [['Unit file', `<span class="mono wrap">${esc(s.unitFile)}</span>`]] : [])])}
        <h4>Dependencies</h4>${kv([[isTauri ? 'Requires / wants' : 'Depends on', (x.dependsOn || []).map((n) => tag(n, 'muted')).join(' ') || 'None'], [isTauri ? 'Required / wanted by' : 'Required by', (x.dependents || []).map((n) => tag(n, 'muted')).join(' ') || 'None']])}
        <h4>${isTauri ? 'Restart policy' : 'Recovery'}</h4><pre>${esc(x.recovery || 'Not configured')}</pre>
        <h4>${isTauri ? 'Unit file' : 'Security descriptor'}</h4><pre class="wrap">${esc(x.sddl)}</pre>`;
    } catch (e) { d.querySelector('.drawer-body').innerHTML = `<div class="err">${esc(e)}</div>`; }
  }
}

// ───────────────────────────── Users & Groups ─────────────────────────────
export async function users(root, params = {}) {
  root.innerHTML = skeleton(10);
  const u = await api.query('users', {}, { force: params.force });
  const admins = u.groups.find((g) => /^(Administrators|Administratoren|Yöneticiler|Administrateurs)$/i.test(g.name) || g.sid === 'S-1-5-32-544');
  const enabled = u.users.filter((x) => x.enabled);
  const staleCut = Date.now() - 90 * 86400e3;
  const stale = enabled.filter((x) => x.lastLogon && new Date(x.lastLogon) < staleCut);
  const oldPw = enabled.filter((x) => x.passwordLastSet && new Date(x.passwordLastSet) < Date.now() - 365 * 86400e3);
  root.innerHTML = `<div class="grid g4">${[
    stat('Local accounts', num(u.users.length), `${enabled.length} enabled`),
    stat('Administrators', num(admins?.members?.length || 0), (admins?.members || []).map((m) => m.name.split('\\').pop()).join(', ') || '—', (admins?.members?.length || 0) > 2 ? 'warn' : ''),
    stat('Inactive > 90 days', num(stale.length), stale.map((x) => x.name).join(', ') || 'none', stale.length ? 'warn' : 'good'),
    stat('Passwords > 1 year', num(oldPw.length), oldPw.map((x) => x.name).join(', ') || 'none', oldPw.length ? 'warn' : 'good'),
  ].join('')}</div><div id="usTabs"></div>`;
  tabs(root.querySelector('#usTabs'), [{ id: 'u', label: 'Users', count: u.users.length }, { id: 'g', label: 'Groups', count: u.groups.length }, { id: 'p', label: 'Account policy' }, { id: 's', label: 'Sessions', count: u.sessions?.length || 0 }], (id, body) => {
    if (id === 'u') table(body, {
      rows: u.users, exportName: 'local-users', sort: 0,
      columns: [
        { key: 'name', label: 'Account', render: (x) => `<span class="cell-ico">${icon('user')}<span><b>${esc(x.name)}</b><small>${esc(x.fullName || x.description || '')}</small></span></span>` },
        { key: 'enabled', label: 'Status', width: '100px', render: (x) => (x.enabled ? tag('Enabled', 'good') : tag('Disabled', 'muted')) },
        { key: 'groups', label: 'Groups', sort: (x) => groupsOf(x).length, render: (x) => groupsOf(x).map((g) => tag(g, /admin/i.test(g) ? 'warn' : 'muted')).join(' ') || '—' },
        { key: 'lastLogon', label: 'Last sign-in', width: '140px', render: (x) => (x.lastLogon ? ago(x.lastLogon) : '<span class="faint">never</span>') },
        { key: 'passwordLastSet', label: 'Password set', width: '130px', render: (x) => date(x.passwordLastSet, false) },
        { key: 'source', label: 'Source', width: '90px' },
      ],
      rowClass: (x) => (!x.enabled ? 'ghost' : ''),
      onRow: (x) => drawer(x.name, kv([['Full name', esc(x.fullName)], ['Description', esc(x.description)], ['Enabled', x.enabled ? 'Yes' : 'No'], ['SID', `<span class="mono">${esc(x.sid)}</span>`], ['Last sign-in', date(x.lastLogon)], ['Password last set', date(x.passwordLastSet)], ['Password expires', x.passwordExpires ? date(x.passwordExpires) : 'Never'], ['Password required', x.passwordRequired ? 'Yes' : tag('No', 'warn')], ['User may change password', x.canChangePassword ? 'Yes' : 'No'], ['Account expires', x.accountExpires ? date(x.accountExpires) : 'Never'], ['Groups', groupsOf(x).map((g) => tag(g, 'muted')).join(' ')]]), { sub: esc(x.source) }),
      rowActions: (x) => [
        x.enabled ? { label: 'Disable account', icon: 'stop', admin: true, danger: true, run: () => uact('user.disable', x) } : { label: 'Enable account', icon: 'play', admin: true, run: () => uact('user.enable', x) },
        { label: 'Add to group…', icon: 'plus', admin: true, run: () => addTo(x) },
        '-', { label: 'Open Local Users and Groups', icon: 'external', run: () => api.launch('lusrmgr') }, { label: 'Open Accounts settings', icon: 'external', run: () => api.launch('settings-accounts') },
      ],
    });
    if (id === 'g') table(body, {
      rows: u.groups, exportName: 'local-groups', sort: 0,
      columns: [
        { key: 'name', label: 'Group', render: (g) => `<b>${esc(g.name)}</b><small class="block">${esc(g.description || '')}</small>` },
        { key: 'members', label: 'Members', sort: (g) => g.members.length, render: (g) => (g.members.length ? g.members.slice(0, 5).map((m) => tag(m.name.split('\\').pop(), 'muted')).join(' ') + (g.members.length > 5 ? ` +${g.members.length - 5}` : '') : '<span class="faint">empty</span>') },
        { key: 'sid', label: 'SID', width: '160px', mono: true },
      ],
      onRow: (g) => groupDrawer(g),
    });
    if (id === 'p') body.innerHTML = panel('Local account policy', kv(Object.entries(u.policy || {}).map(([k, v]) => [k, esc(v)])), { sub: 'From <code>net accounts</code> · edit via Local Security Policy', tools: `<button class="btn ghost sm" data-l="secpol">${icon('external')} secpol.msc</button>` });
    if (id === 's') body.innerHTML = panel('Interactive sessions', u.sessions?.length ? `<pre>${esc(u.sessions.join('\n'))}</pre>` : empty('No sessions reported', 'quser.exe may be unavailable on Home editions'), { sub: 'From quser.exe' });
    body.querySelector('[data-l]')?.addEventListener('click', (e) => api.launch(e.target.closest('[data-l]').dataset.l));
  });
  function groupsOf(x) { return u.groups.filter((g) => g.members.some((m) => m.name.split('\\').pop().toLowerCase() === x.name.toLowerCase())).map((g) => g.name); }
  async function uact(kind, x) {
    const r = await api.act(kind, { name: x.name }, { title: `${kind === 'user.enable' ? 'Enable' : 'Disable'} account “${x.name}”?`, admin: true, danger: kind === 'user.disable', impact: kind === 'user.disable' ? 'The user can no longer sign in. Services or tasks running under this account will fail.' : '' });
    if (r?.ok) reload(root, users, 'users');
  }
  async function addTo(x) {
    const v = await dialog({ title: `Add ${x.name} to a group`, form: true, confirm: 'Add', body: `<label class="field"><span>Group</span><select name="group">${u.groups.map((g) => `<option>${esc(g.name)}</option>`).join('')}</select></label>` });
    if (!v) return;
    const r = await api.act('group.add', { group: v.group, member: x.name }, { title: `Add ${x.name} to ${v.group}`, admin: true, impact: /admin/i.test(v.group) ? 'Members of Administrators have full control of this computer.' : '' });
    if (r?.ok) reload(root, users, 'users');
  }
  function groupDrawer(g) {
    const d = drawer(g.name, `<p class="muted">${esc(g.description)}</p>${kv([['SID', `<span class="mono">${esc(g.sid)}</span>`], ['Members', num(g.members.length)]])}<h4>Members</h4><div class="list">${g.members.map((m) => `<div class="li row"><span>${icon(m.type === 'Group' ? 'users' : 'user')} <b>${esc(m.name)}</b> <small>${esc(m.type)} · ${esc(m.source)}</small></span><button class="btn ghost sm" data-rm="${esc(m.name)}">Remove</button></div>`).join('') || empty('No members')}</div>`, { sub: 'Local group' });
    d.querySelector('.drawer-body').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-rm]'); if (!b) return;
      const r = await api.act('group.remove', { group: g.name, member: b.dataset.rm }, { title: `Remove ${b.dataset.rm} from ${g.name}?`, admin: true, danger: true });
      if (r?.ok) reload(root, users, 'users');
    });
  }
}

// ───────────────────────────── Event Viewer ─────────────────────────────
export async function events(root, params = {}) {
  root.innerHTML = `<div class="grid g-1-2"><div id="evSum">${panel('Last 24 hours', skeleton(5))}</div><div id="evTop">${panel('Top sources (24 h)', skeleton(5))}</div></div>
    <div class="split"><aside class="tree-pane" id="evLogs">${skeleton(10)}</aside><div class="split-main"><div class="toolbar-row"><div class="seg" id="evLvl"><button data-l="0" class="on">All</button><button data-l="1">Critical</button><button data-l="2">Error</button><button data-l="3">Warning</button><button data-l="4">Information</button></div>
    <select id="evHours"><option value="1">Last hour</option><option value="24">Last 24 hours</option><option value="168" selected>Last 7 days</option><option value="720">Last 30 days</option></select><select id="evMax"><option>200</option><option selected>500</option><option>2000</option></select><button class="btn ghost sm" id="evReload">${icon('refresh')} Reload</button></div><div id="evTbl">${skeleton(10)}</div></div></div>`;
  const st = { log: params.log || 'System', level: '0', hours: '168', max: '500' };
  api.query('event_summary', {}, { force: params.force }).then((s) => {
    root.querySelector('#evSum').innerHTML = panel('Last 24 hours', `<div class="ev-counts"><span class="c bad"><b>${s.critical}</b>Critical</span><span class="c red"><b>${s.error}</b>Errors</span><span class="c warn"><b>${s.warning}</b>Warnings</span></div>${columns(s.hours.map((h) => ({ ...h, title: `${new Date(h.hour).getHours()}:00 · ${h.critical} critical, ${h.error} errors, ${h.warning} warnings` })), { h: 90, keys: [{ k: 'critical', tone: 'bad' }, { k: 'error', tone: 'red' }, { k: 'warning', tone: 'amber' }] })}<div class="x-labels"><span>-24 h</span><span>-18 h</span><span>-12 h</span><span>-6 h</span><span>now</span></div>`, { sub: isTauri ? 'Journal priorities 0–4 · per hour' : 'System + Application · per hour' });
    root.querySelector('#evTop').innerHTML = panel('Top sources (24 h)', bars(s.top.map((t) => ({ label: t.provider, value: t.count })), { tone: 'amber' }), { sub: 'Critical, error and warning events' });
  }).catch(() => {});
  api.query('event_logs').then((logs) => {
    const classic = logs.filter((l) => !l.name.includes('/'));
    const other = logs.filter((l) => l.name.includes('/'));
    root.querySelector('#evLogs').innerHTML = `<div class="tree-head"><b>${isTauri ? 'Journal' : 'Windows Logs'}</b>${isTauri && logs[0]?.usage ? `<small>${esc(logs[0].usage)}</small>` : ''}</div>${classic.map(node).join('')}<div class="tree-head"><b>${isTauri ? 'Running services' : 'Applications and Services'}</b><small>${other.length}</small></div><input class="tree-filter" placeholder="Filter logs…"/><div class="tree-scroll">${other.map(node).join('')}</div>`;
    root.querySelector('.tree-filter').oninput = (e) => root.querySelectorAll('.tree-scroll .tnode').forEach((n) => (n.style.display = n.dataset.log.toLowerCase().includes(e.target.value.toLowerCase()) ? '' : 'none'));
    mark();
  });
  const node = (l) => (isTauri
    ? `<button class="tnode" data-log="${esc(l.name)}" title="${esc(l.label || l.name)}">${icon('log')}<span>${esc(l.name.replace(/^unit\//, '').replace(/\.service$/, ''))}</span>${l.first ? `<em>${esc(new Date(l.first).toLocaleDateString())}</em>` : ''}</button>`
    : `<button class="tnode" data-log="${esc(l.name)}" title="${esc(l.name)} · ${bytes(l.size)} / ${bytes(l.max)}">${icon('log')}<span>${esc(l.name.replace(/^Microsoft-Windows-/, ''))}</span><em>${num(l.records)}</em></button>`);
  const mark = () => root.querySelectorAll('#evLogs .tnode').forEach((n) => n.classList.toggle('on', n.dataset.log === st.log));
  root.querySelector('#evLogs').addEventListener('click', (e) => { const n = e.target.closest('.tnode'); if (n) { st.log = n.dataset.log; mark(); load(); } });
  root.querySelector('#evLvl').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; st.level = b.dataset.l; root.querySelectorAll('#evLvl button').forEach((x) => x.classList.toggle('on', x === b)); load(); });
  root.querySelector('#evHours').onchange = (e) => { st.hours = e.target.value; load(); };
  root.querySelector('#evMax').onchange = (e) => { st.max = e.target.value; load(); };
  root.querySelector('#evReload').onclick = () => load(true);
  const LV = { 1: ['Critical', 'bad'], 2: ['Error', 'bad'], 3: ['Warning', 'warn'], 4: ['Information', 'info'], 0: ['Information', 'info'], 5: ['Verbose', 'muted'] };
  const tbl = table(root.querySelector('#evTbl'), {
    exportName: 'events', placeholder: 'Search message, source, event ID…', searchKeys: ['message', 'provider', 'id', 'task', 'user'], dense: true, pageSize: 200,
    columns: [
      { key: 'level', label: 'Level', width: '110px', render: (e) => tag(e.levelName || LV[e.level]?.[0], LV[e.level]?.[1]) },
      { key: 'time', label: 'Date and time', width: '160px', sort: (e) => e.time, render: (e) => date(e.time) },
      { key: 'provider', label: 'Source', width: '220px', cls: 'clip' },
      { key: 'id', label: isTauri ? 'PID' : 'Event ID', width: '80px', align: 'r', mono: true },
      { key: 'message', label: 'Message', cls: 'clip', render: (e) => `<span title="">${esc((e.message || '').split('\n')[0])}</span>` },
    ],
    rowClass: (e) => (e.level === 1 ? 'row-bad' : ''),
    onRow: (e) => drawer(isTauri ? `${e.provider}${e.id ? `[${e.id}]` : ''}` : `Event ${e.id} · ${e.provider}`, `${kv(isTauri ? [['Log', esc(st.log)], ['Priority', `${tag(e.levelName || LV[e.level]?.[0], LV[e.level]?.[1])} <small class="faint">${e.priority}</small>`], ['Logged', date(e.time)], ['Unit', `<span class="mono">${esc(e.task)}</span>`], ['Transport', esc(e.keywords)], ['PID', esc(e.id)], ['User', `<span class="mono">${esc(e.user)}</span>`], ['Host', esc(e.machine)], ['Cursor', `<span class="mono wrap small">${esc(e.record)}</span>`]] : [['Log', esc(st.log)], ['Level', tag(e.levelName || LV[e.level]?.[0], LV[e.level]?.[1])], ['Logged', date(e.time)], ['Record', num(e.record)], ['Task category', esc(e.task)], ['Keywords', esc(e.keywords)], ['User', `<span class="mono">${esc(e.user)}</span>`], ['Computer', esc(e.machine)]])}<h4>Message</h4><pre class="wrap">${esc(e.message)}</pre><div class="drawer-links">${isTauri ? '' : `<button class="btn ghost sm" data-filter-id="${e.id}">Show all ${e.id} events</button>`}<button class="btn ghost sm" data-filter-src="${esc(e.provider)}">Show all from source</button></div>`, { sub: esc(st.log), wide: true }),
  });
  document.getElementById('drawer').onclick = (e) => {
    const a = e.target.closest('[data-filter-id],[data-filter-src]'); if (!a) return;
    tbl.search(a.dataset.filterId || a.dataset.filterSrc);
  };
  async function load(force) {
    root.querySelector('#evTbl .tbl-meta').textContent = 'Loading…';
    try { tbl.set(await api.query('events', { log: st.log, level: st.level, hours: st.hours, max: st.max }, { force, ttl: 20_000 })); }
    catch (e) { tbl.set([]); toast(/Security/.test(st.log) ? 'Reading the Security log requires administrator rights' : String(e?.message || e), 'warn'); }
  }
  load(params.force);
}

// ───────────────────────────── Task Scheduler ─────────────────────────────
export async function tasks(root, params = {}) {
  root.innerHTML = skeleton(12);
  const list = await api.query('tasks', {}, { force: params.force });
  const failed = list.filter((t) => t.lastResult && !['0x0', '0x41301', '0x41300', '0x41303', '0x41325', '0x420'].includes(t.lastResult) && t.lastRun);
  const nonMs = list.filter((t) => !t.folder.startsWith('\\Microsoft'));
  const folders = [...new Set(list.map((t) => t.folder))].sort();
  root.innerHTML = `<div class="grid g4">${[
    stat('Scheduled tasks', num(list.length), `${folders.length} folders`), stat('Running now', num(list.filter((t) => t.state === 'Running').length), 'in progress', 'good'),
    stat('Last run failed', num(failed.length), failed.slice(0, 3).map((t) => t.name).join(', ') || 'none', failed.length ? 'bad' : 'good'),
    stat('Non-Microsoft', num(nonMs.length), 'third-party or custom tasks — review for persistence', nonMs.length ? 'warn' : ''),
  ].join('')}</div><div class="split"><aside class="tree-pane" id="tkTree"></aside><div class="split-main" id="tkTbl"></div></div>`;
  let folder = '';
  const tree = root.querySelector('#tkTree');
  const paint = () => (tree.innerHTML = `<div class="tree-head"><b>Task Scheduler Library</b></div><button class="tnode ${folder === '' ? 'on' : ''}" data-f="">${icon('folder')}<span>All tasks</span><em>${list.length}</em></button><button class="tnode ${folder === '*' ? 'on' : ''}" data-f="*">${icon('alert')}<span>Non-Microsoft</span><em>${nonMs.length}</em></button><div class="tree-scroll">${folders.map((f) => `<button class="tnode ${folder === f ? 'on' : ''}" data-f="${esc(f)}" style="padding-left:${10 + f.split('\\').filter(Boolean).length * 12}px" title="${esc(f)}">${icon('folder')}<span>${esc(f.split('\\').filter(Boolean).pop() || '\\ (root)')}</span><em>${list.filter((t) => t.folder === f).length}</em></button>`).join('')}</div>`);
  tree.addEventListener('click', (e) => { const b = e.target.closest('.tnode'); if (!b) return; folder = b.dataset.f; paint(); t.set(filtered()); });
  const filtered = () => (folder === '' ? list : folder === '*' ? nonMs : list.filter((x) => x.folder === folder));
  paint();
  const t = table(root.querySelector('#tkTbl'), {
    rows: list, exportName: 'scheduled-tasks', placeholder: 'Search task, action, author…', searchKeys: ['name', 'path', 'actions', 'author', 'triggers', 'runAs'],
    filters: [{ key: 'state', label: 'State', options: ['Ready', 'Running', 'Disabled', 'Queued'] }],
    columns: [
      { key: 'name', label: 'Task', render: (x) => `<b>${esc(x.name)}</b><small class="block mono">${esc(x.folder)}</small>` },
      { key: 'state', label: 'State', width: '95px', render: (x) => tag(x.state) },
      { key: 'triggers', label: 'Triggers', width: '170px', cls: 'clip', render: (x) => esc((x.triggers || '').split(' · ')[0] || '—') },
      { key: 'lastRun', label: 'Last run', width: '120px', render: (x) => (x.lastRun ? ago(x.lastRun) : '<span class="faint">never</span>') },
      { key: 'lastResult', label: 'Result', width: '100px', mono: true, render: (x) => (x.lastRun ? (x.lastResult === '0x0' ? tag('0x0', 'good') : failed.includes(x) ? tag(x.lastResult, 'bad') : tag(x.lastResult, 'muted')) : '—') },
      { key: 'nextRun', label: 'Next run', width: '120px', render: (x) => (x.nextRun ? ago(x.nextRun) : '—') },
      { key: 'actions', label: 'Action', cls: 'clip mono faint' },
    ],
    rowClass: (x) => (failed.includes(x) ? 'row-bad' : x.state === 'Disabled' ? 'ghost' : ''),
    onRow: (x) => drawer(x.name, `<p class="muted">${esc(x.description || '')}</p>${kv([['Folder', `<span class="mono">${esc(x.folder)}</span>`], ['State', tag(x.state)], ['Author', esc(x.author)], ['Run as', esc(x.runAs)], ['Highest privileges', x.highest ? tag('Yes', 'warn') : 'No'], ['Hidden', x.hidden ? tag('Yes', 'warn') : 'No'], ['Last run', date(x.lastRun)], ['Last result', `<span class="mono">${esc(x.lastResult)}</span>`], ['Next run', date(x.nextRun)], ['Missed runs', num(x.missed)]])}<h4>Triggers</h4><pre class="wrap">${esc((x.triggers || '').split(' | ').join('\n'))}</pre><h4>Actions</h4><pre class="wrap">${esc((x.actions || '').split(' | ').join('\n'))}</pre>`, { sub: 'Scheduled task' }),
    rowActions: (x) => [
      { label: 'Run now', icon: 'play', disabled: x.state === 'Disabled', run: () => tact('task.run', x) },
      { label: 'End', icon: 'stop', disabled: x.state !== 'Running', run: () => tact('task.end', x) },
      x.state === 'Disabled' ? { label: 'Enable', icon: 'check', run: () => tact('task.enable', x) } : { label: 'Disable', icon: 'stop', danger: true, run: () => tact('task.disable', x) },
      '-', { label: 'Open Task Scheduler', icon: 'external', run: () => api.launch('taskschd') },
    ],
  });
  async function tact(kind, x) {
    const r = await api.act(kind, { folder: x.folder, name: x.name }, { title: `${kind.split('.')[1][0].toUpperCase() + kind.split('.')[1].slice(1)} task “${x.name}”?`, body: `<p class="mono small">${esc(x.path)}</p><p class="small muted">Tasks under \\Microsoft usually require administrator rights; Windows will refuse otherwise.</p>`, danger: kind === 'task.disable' });
    if (r?.ok) reload(root, tasks, 'tasks');
  }
}

// ───────────────────────────── Computer Configuration ─────────────────────────────
export async function config(root, params = {}) {
  root.innerHTML = skeleton(12);
  const c = await api.query('config', {}, { force: params.force });
  root.innerHTML = `<div class="grid g3">
    ${panel('Identity', kv([['Computer name', `<b>${esc(c.hostname)}</b>`], ['DNS host name', esc(c.dnsHostname)], [c.partOfDomain ? 'Domain' : 'Workgroup', esc(c.partOfDomain ? c.domain : c.workgroup)], ['Primary DNS suffix', esc(c.primaryDnsSuffix)], ['Description', esc(c.description)]]), { tools: `<button class="btn ghost sm" data-x="rename">${icon('edit')} Rename</button><button class="btn ghost sm" data-x="desc">${icon('edit')} Description</button>` })}
    ${panel('Time & region', kv([['Time zone', esc(c.timezone)], ['Time source', `<span class="mono">${esc(c.timeSource)}</span>`], ['Locale', esc(c.locale)], ['Display language', esc(c.uiLanguage)], ['Up since', `${date(c.uptimeSince)}`]]) + `<pre class="small">${esc((c.timeStatus || []).join('\n'))}</pre>`, { tools: `<button class="btn ghost sm" data-l="timedate">${icon('external')} Date & time</button>` })}
    ${panel('Remote access', kv([['Remote Desktop', c.rdpEnabled ? tag('Enabled', 'warn') : tag('Disabled', 'muted')], ['Network Level Authentication', c.rdpNla ? tag('Required', 'good') : tag('Not required', 'bad')]]), { tools: `<button class="btn ghost sm" data-l="sysdm">${icon('external')} System properties</button>` })}
    ${panel('Virtual memory', kv([['Managed by Windows', c.pagefileAuto ? 'Yes' : 'No'], ...(c.pagefiles || []).map((p) => [p.name, `${num(p.allocated)} MB allocated · ${num(p.current)} MB used · peak ${num(p.peak)} MB`])]))}
    ${panel('Startup & recovery', kv([['Write debugging information', esc({ 0: 'None', 1: 'Complete memory dump', 2: 'Kernel memory dump', 3: 'Small memory dump', 7: 'Automatic memory dump' }[c.crashDump] || c.crashDump)], ['Dump file', `<span class="mono">${esc(c.dumpFile)}</span>`], ['Automatically restart', c.autoReboot ? 'Yes' : 'No']]))}
    ${panel('System restore', `<div class="list">${(c.restorePoints || []).map((r) => `<div class="li"><b>${esc(r.description)}</b><small>#${r.seq} · ${date(r.time)}</small></div>`).join('') || empty('No restore points', 'or administrator rights needed to list them')}</div>`, { tools: `<button class="btn ghost sm" data-x="rp">${icon('plus')} Create</button>` })}
  </div>
  <div class="grid g-2-1"><div id="cfEnv"></div><div>${panel('Enabled optional features', c.features?.length ? `<div class="chips">${c.features.map((f) => `<span class="chip">${esc(f)}</span>`).join('')}</div>` : empty('Not available', 'Requires administrator rights'))}
    ${panel('Power state', `<div class="btn-row"><button class="btn" data-x="restart">${icon('refresh')} Schedule restart (2 min)</button><button class="btn ghost" data-x="abort">Cancel scheduled restart</button></div>`, { sub: 'Uses shutdown.exe with a visible warning to signed-in users' })}</div></div>`;
  table(root.querySelector('#cfEnv'), { rows: c.environment, exportName: 'environment', dense: true, pageSize: 100, filters: [{ key: 'scope', label: 'Scope', options: ['System', 'User'] }], columns: [{ key: 'scope', label: 'Scope', width: '80px', render: (e) => tag(e.scope, 'muted') }, { key: 'name', label: 'Variable', width: '220px', render: (e) => `<b class="mono">${esc(e.name)}</b>` }, { key: 'value', label: 'Value', mono: true, cls: 'wrap', render: (e) => esc(e.value).replace(/;/g, ';<wbr>') }] });
  root.querySelector('#cfEnv').insertAdjacentHTML('afterbegin', '<h3 class="sec-title">Environment variables</h3>');
  root.addEventListener('click', async (e) => {
    const l = e.target.closest('[data-l]'); if (l) return api.launch(l.dataset.l);
    const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return;
    if (x === 'rename') {
      const v = await dialog({ title: 'Rename this computer', form: true, confirm: 'Continue', body: `<label class="field"><span>New name (max 15 characters)</span><input name="name" maxlength="15" value="${esc(c.hostname)}" pattern="[A-Za-z0-9-]+"/></label>` });
      if (v) api.act('config.rename', { name: v.name }, { title: `Rename to ${v.name}?`, admin: true, impact: 'Takes effect after restart. Domain-joined computers may need domain credentials and re-trust; SMB shares and RDP shortcuts using the old name will break.' });
    }
    if (x === 'desc') { const v = await dialog({ title: 'Computer description', form: true, confirm: 'Save', body: `<label class="field"><span>Description</span><input name="text" maxlength="256" value="${esc(c.description || '')}"/></label>` }); if (v) api.act('config.description', { text: v.text }, { title: 'Update description', admin: true, skipConfirm: true }); }
    if (x === 'rp') { const v = await dialog({ title: 'Create restore point', form: true, confirm: 'Create', body: '<label class="field"><span>Description</span><input name="text" value="Bridge Computer Management checkpoint" maxlength="200"/></label><p class="small muted">Windows allows one restore point per 24 h by default; System Protection must be enabled on C:.</p>' }); if (v) api.act('config.restorepoint', { text: v.text }, { skipConfirm: true }); }
    if (x === 'restart') api.act('system.restart', {}, { title: 'Restart this computer?', admin: true, danger: true, confirm: 'Schedule restart', impact: 'Windows restarts in 2 minutes. Unsaved work in all sessions will be lost. You can cancel from this page.' });
    if (x === 'abort') api.act('system.abort', {}, { skipConfirm: true });
  });
}
