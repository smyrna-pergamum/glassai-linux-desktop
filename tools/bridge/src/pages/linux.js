// Linux renderers used inside GlassAI (window.glassTool present). The Windows pages stay
// untouched for the browser demo; main.js picks these with pick(win, lin).
import { api } from '../api.js';
import { esc, bytes, date, ago, panel, kv, tag, table, drawer, skeleton, icon, stat, num, pct, bar, toast, tabs, empty, dialog, busy } from '../ui.js';

export { events, services } from './system.js';

const reload = (mod) => { api.invalidate(mod); window.dispatchEvent(new Event('pb:refresh')); };
const go = (id, params) => import('../main.js').then((m) => m.go(id, params));
const yes = (v, good = 'good', bad = 'warn') => (v ? tag('Yes', good) : tag('No', bad));
const mono = (v) => `<span class="mono">${esc(v)}</span>`;

// ───────────────────────────── Disks ─────────────────────────────
export async function disks(root, params = {}) {
  root.innerHTML = skeleton(10);
  const { disks: dk, partitions, volumes, smart, lsblk } = await api.query('disks', {}, { force: params.force });
  const total = dk.reduce((a, d) => a + (d.size || 0), 0);
  const bad = dk.filter((d) => d.health === 'Failing');
  const known = dk.filter((d) => d.health !== 'Unknown');
  const volOf = (p) => volumes.find((v) => p.mounts.includes(v.mount));
  root.innerHTML = `${lsblk ? '' : `<div class="callout warn">${icon('alert')}<div><b>lsblk is not available</b><small>Install util-linux to list disks and partitions.</small></div></div>`}
  <div class="grid g4">${[
    stat('Block devices', num(dk.length), `${bytes(total)} raw capacity`),
    stat('Mounted file systems', num(volumes.length), `${partitions.filter((p) => p.encrypted).length} LUKS container(s)`),
    stat('Free space', bytes(volumes.reduce((a, v) => a + (v.free || 0), 0)), `of ${bytes(volumes.reduce((a, v) => a + (v.size || 0), 0))} mounted`),
    stat('SMART health', bad.length ? `${bad.length} failing` : known.length ? 'All passed' : 'Unknown', !smart ? 'smartmontools not installed' : known.length ? `${known.length} of ${dk.length} disk(s) read` : 'smartctl needs root to read most disks', bad.length ? 'bad' : known.length ? 'good' : ''),
  ].join('')}</div>
  <div class="disk-maps">${dk.map((d) => {
    const parts = partitions.filter((p) => p.disk === d.number && p.depth === 0).sort((a, b) => (a.offset ?? 0) - (b.offset ?? 0));
    const unalloc = Math.max(0, d.size - parts.reduce((a, p) => a + p.size, 0));
    const seg = (p) => {
      const kids = partitions.filter((c) => c.disk === d.number && c.depth > 0 && c.dev !== p.dev && partitions.indexOf(c) > partitions.indexOf(p) && partitions.indexOf(c) <= partitions.indexOf(p) + 4);
      const m = p.mounts[0] || kids.flatMap((k) => k.mounts)[0] || '';
      const v = volOf({ mounts: [m] });
      const used = v && v.size ? (v.used / v.size) * 100 : 0;
      return `<div class="pseg ${m ? 'lettered' : 'sys'}" style="flex:${Math.max(p.size / (d.size || 1), 0.06)}" title="${esc(p.dev)} · ${esc(p.type)} · ${bytes(p.size)}"><b>${esc(m || p.label || p.type || p.name)}</b><small>${bytes(p.size)} ${esc(p.fs || '')}${p.encrypted ? ' · LUKS' : ''}</small>${v ? `<div class="pfill"><i style="width:${used}%"></i></div><small>${bytes(v.free)} free</small>` : `<small>${p.system ? 'EFI System' : p.fs === 'swap' ? 'Swap' : esc(p.name)}</small>`}</div>`;
    };
    return `<section class="panel disk-row"><div class="disk-id">${icon(d.media === 'HDD' ? 'disk' : 'ssd')}<div><b>${esc(d.kname)}</b><small>${esc(d.bus || '—')} · ${esc(d.media)} · ${esc(d.style)}</small><small>${bytes(d.size)}</small>${tag(d.health, d.health === 'Unknown' ? 'muted' : undefined)} ${d.readOnly ? tag('Read-only', 'muted') : ''}</div></div>
      <div class="pmap">${parts.length ? parts.map(seg).join('') : `<div class="pseg ${d.mounts.length ? 'lettered' : 'sys'}" style="flex:1"><b>${esc(d.mounts[0] || d.fstype || 'Whole disk')}</b><small>${bytes(d.size)} ${esc(d.fstype)}</small></div>`}
        ${parts.length && unalloc > 1024 ** 3 ? `<div class="pseg unalloc" style="flex:${unalloc / d.size}"><b>Unallocated</b><small>${bytes(unalloc)}</small></div>` : ''}</div></section>`;
  }).join('') || empty('No block devices found')}</div>
  <div id="dkTabs"></div>`;
  tabs(root.querySelector('#dkTabs'), [{ id: 'vol', label: 'File systems', count: volumes.length }, { id: 'phys', label: 'Disks', count: dk.length }, { id: 'part', label: 'Partitions', count: partitions.length }], (id, body) => {
    if (id === 'vol') table(body, {
      exportName: 'filesystems', rows: volumes, sort: 0,
      columns: [
        { key: 'mount', label: 'Mount point', render: (v) => `<b class="mono">${esc(v.mount)}</b> <small class="faint">${esc(v.label)}</small>` },
        { key: 'source', label: 'Source', mono: true, cls: 'clip' }, { key: 'fs', label: 'Type', width: '90px' },
        { key: 'size', label: 'Size', align: 'r', render: (v) => bytes(v.size) }, { key: 'free', label: 'Available', align: 'r', render: (v) => bytes(v.free) },
        { key: 'used', label: 'Used', width: '170px', sort: (v) => (v.size ? v.used / v.size : 0), render: (v) => (v.size ? `<span class="inline-bar">${bar((v.used / v.size) * 100, v.free / v.size < 0.1 ? 'red' : 'teal')}<small>${pct((v.used / v.size) * 100)}</small></span>` : '—') },
      ],
      onRow: (v) => drawer(v.mount, kv([['Source', mono(v.source)], ['File system', esc(v.fs)], ['Label', esc(v.label)], ['Size', bytes(v.size)], ['Used', bytes(v.used)], ['Available', bytes(v.free)], ['Mount options', `<span class="mono wrap">${esc(v.options)}</span>`]]), { sub: 'findmnt --real' }),
      rowActions: (v) => [{ label: 'Analyze storage', icon: 'chart', run: () => go('storage', { path: v.mount }) }, { label: 'Open in Files', icon: 'external', run: () => api.launch('files') }],
    });
    if (id === 'phys') table(body, {
      exportName: 'disks', rows: dk,
      columns: [
        { key: 'kname', label: 'Device', width: '90px', mono: true }, { key: 'name', label: 'Model', render: (d) => `<b>${esc(d.name)}</b><small class="block mono">${esc(d.serial)}</small>` }, { key: 'media', label: 'Media', width: '70px' }, { key: 'bus', label: 'Bus', width: '70px' },
        { key: 'size', label: 'Size', align: 'r', render: (d) => bytes(d.size) }, { key: 'health', label: 'SMART', render: (d) => tag(d.health, d.health === 'Unknown' ? 'muted' : undefined) }, { key: 'temperature', label: 'Temp', align: 'r', render: (d) => (d.temperature ? `${d.temperature} °C` : '—') },
        { key: 'wear', label: 'Wear', align: 'r', render: (d) => (d.wear !== null && d.wear !== undefined ? pct(d.wear) : '—') }, { key: 'powerOnHours', label: 'Power-on', align: 'r', render: (d) => (d.powerOnHours ? `${num(d.powerOnHours)} h` : '—') }, { key: 'firmware', label: 'Firmware', mono: true },
      ],
      onRow: (d) => drawer(`${d.dev} · ${d.name}`, kv([['Serial', mono(d.serial)], ['Bus', esc(d.bus)], ['Media', esc(d.media)], ['Partition table', esc(d.style)], ['Capacity', bytes(d.size)], ['Removable', d.removable ? 'Yes' : 'No'], ['Read-only', d.readOnly ? 'Yes' : 'No'], ['Firmware', esc(d.firmware)], ['SMART health', tag(d.health, d.health === 'Unknown' ? 'muted' : undefined)], ['Temperature', d.temperature ? `${d.temperature} °C` : '—'], ['Wear', d.wear !== null && d.wear !== undefined ? pct(d.wear) : '—'], ['Power-on hours', num(d.powerOnHours)]]), { sub: smart ? 'SMART via smartctl (most disks need root to read)' : 'Install smartmontools for SMART data' }),
    });
    if (id === 'part') table(body, {
      exportName: 'partitions', rows: partitions,
      columns: [
        { key: 'dev', label: 'Device', render: (p) => `<span class="mono" style="padding-left:${p.depth * 14}px">${p.depth ? '└ ' : ''}${esc(p.dev)}</span>` },
        { key: 'type', label: 'Type' }, { key: 'fs', label: 'File system', width: '110px' }, { key: 'label', label: 'Label', width: '130px' },
        { key: 'size', label: 'Size', align: 'r', render: (p) => bytes(p.size) },
        { key: 'mounts', label: 'Mounted at', sort: (p) => p.mounts[0] || '', render: (p) => p.mounts.map((m) => `<span class="mono">${esc(m)}</span>`).join(', ') || '<span class="faint">—</span>' },
        { key: 'flags', label: 'Flags', sortable: false, render: (p) => [p.boot && 'Boot', p.system && 'EFI', p.encrypted && 'LUKS', p.kind === 'crypt' && 'Unlocked', p.kind === 'lvm' && 'LVM'].filter(Boolean).map((x) => tag(x, 'muted')).join(' ') || '—' },
      ],
      onRow: (p) => drawer(p.dev, kv([['Kind', esc(p.kind)], ['Partition type', esc(p.type)], ['File system', esc(p.fs)], ['Label', esc(p.label)], ['UUID', mono(p.uuid)], ['Offset', p.offset !== null ? bytes(p.offset) : '—'], ['Size', bytes(p.size)], ['Used', p.used !== null ? bytes(p.used) : '—'], ['Available', p.avail !== null ? bytes(p.avail) : '—'], ['Mounted at', esc(p.mounts.join(', '))]]), { sub: 'lsblk' }),
    });
  });
  root.insertAdjacentHTML('beforeend', `<p class="small faint">Formatting, resizing and deleting partitions is deliberately not offered here — use GNOME Disks or GParted.</p>`);
}

// ───────────────────────────── Users & Groups ─────────────────────────────
export async function users(root, params = {}) {
  root.innerHTML = skeleton(10);
  const u = await api.query('users', {}, { force: params.force });
  const humans = u.users.filter((x) => x.human);
  const admins = humans.filter((x) => x.admin && x.uid !== 0);
  const shells = u.users.filter((x) => x.system && x.loginShell && x.uid !== 0);
  let showSystem = false;
  root.innerHTML = `<div class="grid g4">${[
    stat('Human accounts', num(humans.length), `${num(u.users.length - humans.length)} system accounts`),
    stat('Administrators', num(admins.length), `${esc(u.adminGroups.join(', ') || 'sudo/wheel')}: ${esc(admins.map((a) => a.name).join(', ') || 'none')}`, admins.length > 2 ? 'warn' : ''),
    stat('Signed-in sessions', num(u.sessions.length), esc([...new Set(u.sessions.map((s) => s.user))].join(', ') || 'none')),
    stat('System accounts with a shell', num(shells.length), esc(shells.map((x) => x.name).slice(0, 4).join(', ') || 'none'), shells.length ? 'warn' : 'good'),
  ].join('')}</div><div id="usTabs"></div>`;
  tabs(root.querySelector('#usTabs'), [{ id: 'u', label: 'Users', count: u.users.length }, { id: 'g', label: 'Groups', count: u.groups.length }, { id: 'p', label: 'Login policy' }, { id: 's', label: 'Sessions', count: u.sessions.length }], (id, body) => {
    if (id === 'u') {
      const t = table(body, {
        rows: humans, exportName: 'users', sort: 1, placeholder: 'Search account, name, group…', searchKeys: ['name', 'fullName', 'home', 'shell'],
        toolbar: '<label class="chk small"><input type="checkbox" data-sys/> System accounts</label>',
        columns: [
          { key: 'name', label: 'Account', render: (x) => `<span class="cell-ico">${icon('user')}<span><b>${esc(x.name)}</b><small>${esc(x.fullName || '')}</small></span></span>` },
          { key: 'uid', label: 'UID', width: '70px', align: 'r', mono: true },
          { key: 'groups', label: 'Groups', sort: (x) => x.groups.length, render: (x) => x.groups.slice(0, 6).map((g) => tag(g, u.adminGroups.includes(g) ? 'warn' : 'muted')).join(' ') + (x.groups.length > 6 ? ` +${x.groups.length - 6}` : '') },
          { key: 'shell', label: 'Shell', width: '150px', mono: true, render: (x) => (x.loginShell ? esc(x.shell) : `<span class="faint">${esc(x.shell)}</span>`) },
          { key: 'lastLogon', label: 'Last login', width: '130px', render: (x) => (x.lastLogon ? ago(x.lastLogon) : '<span class="faint">never</span>') },
        ],
        rowClass: (x) => (!x.loginShell ? 'ghost' : ''),
        onRow: (x) => drawer(x.name, kv([['Full name', esc(x.fullName)], ['UID / GID', mono(`${x.uid} / ${x.gid}`)], ['Home', mono(x.home)], ['Shell', mono(x.shell)], ['Can log in', x.loginShell ? 'Yes' : 'No (nologin shell)'], ['Administrator', x.admin ? tag('Yes', 'warn') : 'No'], ['Last login', date(x.lastLogon)], ['Groups', x.groups.map((g) => tag(g, 'muted')).join(' ')]]), { sub: x.system ? 'System account' : 'Local account (/etc/passwd)' }),
        rowActions: (x) => [
          { label: 'Lock password', icon: 'stop', admin: true, danger: true, disabled: x.uid === 0, run: () => uact('user.lock', x) },
          { label: 'Unlock password', icon: 'play', admin: true, run: () => uact('user.unlock', x) },
          { label: 'Add to group…', icon: 'plus', admin: true, run: () => addTo(x) },
          '-', { label: 'Open Users settings', icon: 'external', run: () => api.launch('settings') },
        ],
      });
      body.querySelector('[data-sys]').addEventListener('change', (e) => { showSystem = e.target.checked; t.set(showSystem ? u.users : humans); });
    }
    if (id === 'g') table(body, {
      rows: u.groups, exportName: 'groups', sort: 0,
      filters: [{ key: 'system', label: 'Kind', options: ['false', 'true'], get: (g) => String(g.system) }],
      columns: [
        { key: 'name', label: 'Group', render: (g) => `<b>${esc(g.name)}</b>${u.adminGroups.includes(g.name) ? ` ${tag('admin', 'warn')}` : ''}${g.system ? ' <small class="faint">system</small>' : ''}` },
        { key: 'gid', label: 'GID', width: '80px', align: 'r', mono: true },
        { key: 'members', label: 'Members', sort: (g) => g.members.length + g.primaryOf.length, render: (g) => [...g.members.map((m) => tag(m, 'muted')), ...g.primaryOf.filter((m) => !g.members.includes(m)).map((m) => `<span class="tag muted" title="primary group">${esc(m)}*</span>`)].slice(0, 8).join(' ') || '<span class="faint">empty</span>' },
      ],
      onRow: (g) => groupDrawer(g),
    });
    if (id === 'p') body.innerHTML = panel('Login and password policy', Object.keys(u.policy).length ? kv(Object.entries(u.policy).map(([k, v]) => [k, mono(v)])) : empty('No /etc/login.defs found'), { sub: 'From <code>/etc/login.defs</code> · per-user ageing: <code>chage -l &lt;user&gt;</code>' });
    if (id === 's') table(body, { rows: u.sessions, exportName: 'sessions', columns: [{ key: 'user', label: 'User', render: (s) => `<b>${esc(s.user)}</b>` }, { key: 'line', label: 'Terminal', mono: true }, { key: 'since', label: 'Since' }, { key: 'from', label: 'From', mono: true }], emptyText: 'No sessions reported by who' });
  });
  async function uact(kind, x) {
    const lock = kind === 'user.lock';
    const r = await api.act(kind, { name: x.name }, { title: `${lock ? 'Lock' : 'Unlock'} the password of “${x.name}”?`, admin: true, danger: lock, body: `<p class="mono small">usermod ${lock ? '-L' : '-U'} ${esc(x.name)}</p>`, impact: lock ? 'Password logins stop working for this account. SSH keys and running sessions are not affected.' : '' });
    if (r?.ok) reload('users');
  }
  async function addTo(x) {
    const v = await dialog({ title: `Add ${x.name} to a group`, form: true, confirm: 'Add', body: `<label class="field"><span>Group</span><select name="group">${u.groups.filter((g) => !x.groups.includes(g.name)).map((g) => `<option>${esc(g.name)}</option>`).join('')}</select></label>` });
    if (!v) return;
    const r = await api.act('group.add', { group: v.group, member: x.name }, { title: `Add ${x.name} to ${v.group}`, admin: true, impact: u.adminGroups.includes(v.group) ? `Members of ${esc(v.group)} can run any command as root.` : 'Takes effect at the next login of that user.' });
    if (r?.ok) reload('users');
  }
  function groupDrawer(g) {
    const d = drawer(g.name, `${kv([['GID', mono(g.gid)], ['Members', num(g.members.length)], ['Primary group of', esc(g.primaryOf.join(', '))]])}<h4>Supplementary members</h4><div class="list">${g.members.map((m) => `<div class="li row"><span>${icon('user')} <b>${esc(m)}</b></span><button class="btn ghost sm" data-rm="${esc(m)}">Remove</button></div>`).join('') || empty('No members')}</div>`, { sub: g.system ? 'System group' : 'Group (/etc/group)' });
    d.querySelector('.drawer-body').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-rm]'); if (!b) return;
      const r = await api.act('group.remove', { group: g.name, member: b.dataset.rm }, { title: `Remove ${b.dataset.rm} from ${g.name}?`, admin: true, danger: true, impact: u.adminGroups.includes(g.name) ? 'The user loses sudo rights at the next login. Do not remove the last administrator.' : '' });
      if (r?.ok) reload('users');
    });
  }
}

// ───────────────────────────── Task Scheduler (timers + cron) ─────────────────────────────
export async function tasks(root, params = {}) {
  root.innerHTML = skeleton(12);
  const { timers, cron, cronInstalled } = await api.query('tasks', {}, { force: params.force });
  const failed = timers.filter((t) => t.result && t.result !== 'success');
  root.innerHTML = `<div class="grid g4">${[
    stat('systemd timers', num(timers.length), `${timers.filter((t) => t.user).length} user timer(s)`),
    stat('Active', num(timers.filter((t) => t.state === 'Ready').length), 'waiting for their next run', 'good'),
    stat('Last result not success', num(failed.length), esc(failed.slice(0, 3).map((t) => t.name).join(', ') || 'none'), failed.length ? 'bad' : 'good'),
    stat('cron jobs', num(cron.length), cronInstalled ? `${cron.filter((c) => c.editable).length} in your crontab` : 'cron is not installed', cron.some((c) => c.editable) ? 'warn' : ''),
  ].join('')}</div><div id="tkTabs"></div>`;
  tabs(root.querySelector('#tkTabs'), [{ id: 't', label: 'Timers', count: timers.length }, { id: 'c', label: 'cron', count: cron.length }], (id, body) => {
    if (id === 't') table(body, {
      rows: timers, exportName: 'timers', sort: 3, placeholder: 'Search timer, unit, description…', searchKeys: ['name', 'activates', 'description', 'schedule'],
      filters: [{ key: 'state', label: 'State', options: ['Ready', 'Inactive', 'Disabled'] }, { key: 'source', label: 'Scope', options: ['systemd', 'systemd --user'] }],
      columns: [
        { key: 'name', label: 'Timer', render: (x) => `<b>${esc(x.name.replace(/\.timer$/, ''))}</b><small class="block">${esc(x.description || '')}</small>` },
        { key: 'state', label: 'State', width: '95px', render: (x) => tag(x.state, x.state === 'Ready' ? 'good' : 'muted') },
        { key: 'schedule', label: 'Schedule', width: '170px', mono: true, cls: 'clip' },
        { key: 'nextRun', label: 'Next run', width: '120px', render: (x) => (x.nextRun ? ago(x.nextRun) : '—') },
        { key: 'lastRun', label: 'Last run', width: '120px', render: (x) => (x.lastRun ? ago(x.lastRun) : '<span class="faint">never</span>') },
        { key: 'result', label: 'Result', width: '90px', render: (x) => (x.result ? tag(x.result, x.result === 'success' ? 'good' : 'bad') : '—') },
        { key: 'activates', label: 'Starts', cls: 'clip mono faint' },
      ],
      rowClass: (x) => (failed.includes(x) ? 'row-bad' : x.state !== 'Ready' ? 'ghost' : ''),
      onRow: (x) => drawer(x.name, `<p class="muted">${esc(x.description)}</p>${kv([['Scope', esc(x.source)], ['State', tag(x.state)], ['Enablement', esc(x.enabled)], ['Schedule', mono(x.schedule)], ['Starts unit', mono(x.activates)], ['Last run', date(x.lastRun)], ['Last result', esc(x.result)], ['Next run', date(x.nextRun)]])}<div class="drawer-links"><button class="btn ghost sm" data-log="${esc(x.activates)}">${icon('log')} Journal of ${esc(x.activates)}</button></div>`, { sub: 'systemd timer' }).querySelector('[data-log]')?.addEventListener('click', (e) => go('events', { log: `unit/${e.currentTarget.dataset.log}` })),
      rowActions: (x) => [
        { label: 'Run now', icon: 'play', admin: !x.user, disabled: !x.activates || x.user, run: () => tact('task.run', x, x.activates) },
        x.state === 'Disabled' || x.enabled === 'disabled' ? { label: 'Enable', icon: 'check', admin: true, disabled: x.user, run: () => tact('task.enable', x, x.unit) } : { label: 'Disable', icon: 'stop', admin: true, danger: true, disabled: x.user || x.enabled === 'static', run: () => tact('task.disable', x, x.unit) },
      ],
    });
    if (id === 'c') table(body, {
      rows: cron, exportName: 'cron', sort: 0, searchKeys: ['source', 'command', 'schedule', 'user'],
      columns: [
        { key: 'source', label: 'Source', width: '200px', mono: true },
        { key: 'schedule', label: 'Schedule', width: '140px', mono: true },
        { key: 'user', label: 'User', width: '90px' },
        { key: 'command', label: 'Command', mono: true, cls: 'wrap' },
      ],
      emptyText: cronInstalled ? 'No cron jobs' : 'cron is not installed',
    });
  });
  async function tact(kind, x, unit) {
    const verb = kind.split('.')[1];
    const r = await api.act(kind, { name: unit }, { title: `${verb[0].toUpperCase() + verb.slice(1)} ${unit}?`, admin: true, danger: verb === 'disable', body: `<p class="mono small">systemctl ${verb === 'run' ? 'start' : `${verb} --now`} ${esc(unit)}</p>`, impact: verb === 'disable' ? 'The scheduled job stops running until it is enabled again (e.g. updates, log rotation, fstrim).' : '' });
    if (r?.ok) reload('tasks');
  }
}

// ───────────────────────────── Computer Configuration ─────────────────────────────
export async function config(root, params = {}) {
  root.innerHTML = skeleton(12);
  const c = await api.query('config', {}, { force: params.force });
  const sched = c.shutdownScheduled;
  root.innerHTML = `<div class="grid g3">
    ${panel('Identity', kv([['Host name', `<b>${esc(c.hostname)}</b>`], ['Static host name', esc(c.staticHostname)], ['Pretty name', esc(c.prettyHostname)], ['Chassis', esc(c.chassis)], ['Virtualization', esc(c.virtualization || 'none')], ['Machine ID', `<span class="mono small">${esc(c.machineId)}</span>`]]), { sub: 'hostnamectl', tools: `<button class="btn ghost sm" data-x="rename">${icon('edit')} Rename</button>` })}
    ${panel('Time & region', kv([['Time zone', esc(c.timezone)], ['Network time (NTP)', c.ntp ? tag(c.ntpSynced ? 'On · synchronized' : 'On · not synced', c.ntpSynced ? 'good' : 'warn') : tag(c.canNtp ? 'Off' : 'Unavailable', 'muted')], ['RTC in local time', c.rtcLocal ? tag('Yes', 'warn') : 'No'], ['Locale', esc(c.locale)], ['Keymap', esc([c.keymap, c.x11Layout].filter(Boolean).join(' · '))], ['Up since', date(c.uptimeSince)]]), { sub: 'timedatectl · localectl', tools: `<button class="btn ghost sm" data-x="tz">${icon('edit')} Time zone</button>${c.canNtp ? `<button class="btn ghost sm" data-x="ntp">${c.ntp ? 'Disable' : 'Enable'} NTP</button>` : ''}` })}
    ${panel('Operating system', kv([['System', esc(c.os)], ['Kernel', mono(c.kernel)], ['Firmware', esc(c.firmware)], ['Deployment', esc(c.deployment)], ['Boot ID', `<span class="mono small">${esc(c.bootId)}</span>`]]), { tools: `<button class="btn ghost sm" data-l="navarch">${icon('external')} NAVARCH</button>` })}
    ${panel('Swap', c.swaps.length ? kv(c.swaps.map((s) => [s.name, `${esc(s.type)} · ${bytes(s.used)} used of ${bytes(s.size)} · priority ${esc(s.priority)}`])) : empty('No swap configured', 'zram or a swap file improves stability under memory pressure'))}
    ${panel('Kernel command line', `<pre class="wrap small">${esc(c.cmdline)}</pre>`, { sub: '/proc/cmdline' })}
    ${panel('Power state', `${sched ? `<div class="callout warn">${icon('alert')}<div><b>A ${esc(sched.MODE || 'shutdown')} is scheduled</b><small>${sched.USEC ? date(new Date(Number(sched.USEC) / 1000).toISOString()) : ''}</small></div></div>` : ''}<div class="btn-row"><button class="btn" data-x="restart">${icon('refresh')} Schedule restart (2 min)</button><button class="btn ghost" data-x="abort">Cancel scheduled restart</button></div>`, { sub: 'shutdown -r +2 warns all signed-in users' })}
  </div><div id="cfEnv"></div>`;
  table(root.querySelector('#cfEnv'), { rows: c.environment, exportName: 'environment', dense: true, pageSize: 100, filters: [{ key: 'scope', label: 'Scope', options: ['System', 'Session'] }], columns: [{ key: 'scope', label: 'Scope', width: '90px', render: (e) => tag(e.scope, 'muted') }, { key: 'name', label: 'Variable', width: '240px', render: (e) => `<b class="mono">${esc(e.name)}</b>` }, { key: 'value', label: 'Value', mono: true, cls: 'wrap', render: (e) => esc(e.value).replace(/:/g, ':<wbr>') }] });
  root.querySelector('#cfEnv').insertAdjacentHTML('afterbegin', '<h3 class="sec-title">Environment variables <small class="faint">(/etc/environment and this session; secrets hidden)</small></h3>');
  root.addEventListener('click', async (e) => {
    const l = e.target.closest('[data-l]'); if (l) return api.launch(l.dataset.l);
    const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return;
    if (x === 'rename') {
      const v = await dialog({ title: 'Change the host name', form: true, confirm: 'Continue', body: `<label class="field"><span>New host name (letters, digits, -)</span><input name="name" maxlength="63" value="${esc(c.staticHostname || c.hostname)}"/></label>` });
      if (v && v.name.trim()) { const r = await api.act('config.hostname', { name: v.name.trim() }, { title: `Rename to ${v.name.trim()}?`, admin: true, body: `<p class="mono small">hostnamectl set-hostname ${esc(v.name.trim())}</p>`, impact: 'Takes effect immediately. SSH known_hosts entries and network shares that use the old name stop matching.' }); if (r?.ok) reload('config'); }
    }
    if (x === 'tz') {
      const v = await dialog({ title: 'Time zone', form: true, confirm: 'Continue', body: `<label class="field"><span>Time zone</span><input name="tz" list="tzList" value="${esc(c.timezone)}"/><datalist id="tzList">${c.timezones.map((z) => `<option>${esc(z)}</option>`).join('')}</datalist></label>` });
      if (v && v.tz.trim() && v.tz.trim() !== c.timezone) { const r = await api.act('config.timezone', { tz: v.tz.trim() }, { title: `Set time zone to ${v.tz.trim()}?`, admin: true, body: `<p class="mono small">timedatectl set-timezone ${esc(v.tz.trim())}</p>` }); if (r?.ok) reload('config'); }
    }
    if (x === 'ntp') { const r = await api.act('config.ntp', { state: c.ntp ? 'off' : 'on' }, { title: `${c.ntp ? 'Disable' : 'Enable'} network time synchronization?`, admin: true, impact: c.ntp ? 'The clock drifts without NTP; TLS certificates and Kerberos fail when it is off by minutes.' : '' }); if (r?.ok) reload('config'); }
    if (x === 'restart') api.act('system.restart', {}, { title: 'Restart this computer?', admin: true, danger: true, confirm: 'Schedule restart', impact: 'Linux restarts in 2 minutes. Unsaved work in all sessions will be lost. You can cancel from this page.' });
    if (x === 'abort') api.act('system.abort', {}, { title: 'Cancel the scheduled restart?', admin: true });
  });
}

// ───────────────────────────── Network ─────────────────────────────
export async function network(root, params = {}) {
  root.innerHTML = skeleton(12);
  const n = await api.query('network', {}, { force: params.force });
  const up = n.adapters.filter((a) => a.status === 'Up' && a.media !== 'Loopback');
  const listen = n.connections.filter((c) => c.state === 'Listen');
  const fw = n.firewall || [];
  const fwOn = fw.some((f) => f.enabled);
  root.innerHTML = `<div class="grid g4">${[
    stat('Interfaces up', `${num(up.length)} / ${num(n.adapters.filter((a) => a.media !== 'Loopback').length)}`, esc(up.map((a) => a.name).join(', ') || 'none'), up.length ? 'good' : 'bad'),
    stat('Connectivity', esc(n.nm ? n.nm.connectivity || n.nm.state || '—' : up.length ? 'up' : 'offline'), n.nm ? `NetworkManager ${n.nm.running ? 'running' : 'stopped'}` : 'NetworkManager not installed', n.nm && n.nm.connectivity === 'full' ? 'good' : ''),
    stat('Listening sockets', num(listen.length), n.ssMissing ? 'ss (iproute2) missing' : `${num(n.connections.filter((c) => c.state === 'Established').length)} established`, listen.some((c) => !/^(127\.|\[::1\]|::1|localhost)/.test(c.local)) ? 'warn' : ''),
    stat('Firewall', fw.length ? (fwOn ? 'On' : 'Off') : 'None', esc(fw.map((f) => `${f.name}${f.inbound ? ` · in: ${f.inbound}` : ''}`).join(' · ') || 'install ufw or firewalld'), fwOn ? 'good' : 'bad'),
  ].join('')}</div>
  <div class="toolbar-row"><button class="btn ghost sm" data-x="flush">${icon('refresh')} Flush DNS cache</button>${fw.some((f) => f.name === 'ufw' && !f.enabled) ? `<button class="btn sm" data-x="fwon">${icon('shield')} Enable ufw</button>` : ''}<span class="faint small">DNS: ${esc(n.dns.join(', ') || '—')}${n.proxy ? ` · proxy ${esc(n.proxy)}` : ''}</span></div>
  <div id="nwTabs"></div>`;
  tabs(root.querySelector('#nwTabs'), [{ id: 'a', label: 'Interfaces', count: n.adapters.length }, { id: 'c', label: 'Sockets', count: n.connections.length }, { id: 'r', label: 'Routes', count: n.routes.length }, { id: 'f', label: 'Firewall' }, ...(n.nm ? [{ id: 'p', label: 'Connection profiles', count: n.nm.connections.length }] : [])], async (id, body) => {
    if (id === 'a') table(body, {
      rows: n.adapters, exportName: 'interfaces', sort: 0,
      columns: [
        { key: 'name', label: 'Interface', render: (a) => `<span class="cell-ico">${icon(a.wireless ? 'wifi' : 'network')}<span><b>${esc(a.name)}</b><small>${esc([a.media, a.virtual && a.media !== 'Loopback' ? 'virtual' : '', a.driver].filter(Boolean).join(' · '))}</small></span></span>` },
        { key: 'status', label: 'Status', width: '110px', render: (a) => tag(a.status, a.status === 'Up' ? 'good' : a.status === 'Disabled' ? 'muted' : 'warn') },
        { key: 'ipv4', label: 'IPv4', mono: true, render: (a) => esc(a.ipv4.join(', ') || '—') },
        { key: 'gateway', label: 'Gateway', mono: true, width: '130px', render: (a) => esc(a.gateway.join(', ') || '—') },
        { key: 'speed', label: 'Speed', width: '90px' }, { key: 'mac', label: 'MAC', mono: true, width: '150px' },
      ],
      rowClass: (a) => (a.status === 'Disabled' ? 'ghost' : ''),
      onRow: (a) => drawer(a.name, kv([['Status', `${tag(a.status)} <small class="faint">${esc(a.operstate)}</small>`], ['Type', esc(a.media)], ['Driver', esc(a.driver)], ['MAC', mono(a.mac)], ['MTU', esc(a.mtu)], ['Speed', esc(a.speed)], ['IPv4', mono(a.ipv4.join('\n'))], ['IPv6', `<span class="mono wrap">${esc(a.ipv6.join(' '))}</span>`], ['Gateway', mono(a.gateway.join(', '))], ['Addressing', esc(a.dhcp)], ['DNS', mono((a.dns || []).join(', '))], ['NetworkManager profile', esc(a.profile)], ['NM state', esc(a.category)]]), { sub: a.physical ? 'Physical interface' : 'Virtual interface' }),
      rowActions: (a) => [
        { label: n.nm ? 'Connect' : 'Bring up', icon: 'play', admin: !n.nm, disabled: a.status === 'Up' || a.media === 'Loopback', run: () => aact('adapter.up', a) },
        { label: n.nm ? 'Disconnect' : 'Bring down', icon: 'stop', admin: !n.nm, danger: true, disabled: a.status !== 'Up' || a.media === 'Loopback', run: () => aact('adapter.down', a) },
      ],
    });
    if (id === 'c') table(body, {
      rows: n.connections, exportName: 'sockets', placeholder: 'Search address, process…', searchKeys: ['local', 'remote', 'process', 'state'],
      filters: [{ key: 'proto', label: 'Protocol', options: ['TCP', 'UDP'] }, { key: 'state', label: 'State', options: ['Listen', 'Established', 'Time-wait', 'Close-wait'] }],
      columns: [{ key: 'proto', label: 'Proto', width: '70px' }, { key: 'state', label: 'State', width: '110px', render: (c) => tag(c.state, c.state === 'Listen' ? 'blue' : 'muted') }, { key: 'local', label: 'Local', mono: true }, { key: 'remote', label: 'Remote', mono: true }, { key: 'process', label: 'Process', render: (c) => (c.process ? `${esc(c.process)} <small class="faint">${esc(c.pid)}</small>` : '<span class="faint">other user</span>') }],
      emptyText: n.ssMissing ? 'ss (iproute2) is not installed' : 'No sockets',
    });
    if (id === 'r') table(body, { rows: n.routes, exportName: 'routes', dense: true, columns: [{ key: 'destination', label: 'Destination', mono: true }, { key: 'nextHop', label: 'Gateway', mono: true }, { key: 'interface', label: 'Interface', width: '120px' }, { key: 'metric', label: 'Metric', width: '80px', align: 'r' }, { key: 'protocol', label: 'Protocol', width: '90px' }, { key: 'source', label: 'Source', mono: true }] });
    if (id === 'f') {
      body.innerHTML = `<div class="grid g3">${fw.map((f) => panel(f.name, kv([['State', f.enabled ? tag('Active', 'good') : tag('Inactive', 'bad')], [f.name === 'firewalld' ? 'Default zone' : 'Incoming', esc(f.inbound)], ['Outgoing', esc(f.outbound)]]))).join('') || panel('Firewall', empty('No firewall tool found', 'Install ufw (Ubuntu/Debian) or firewalld (Fedora).'))}</div><div id="fwRules">${skeleton(4)}</div>`;
      const host = body.querySelector('#fwRules');
      const show = (r) => {
        host.innerHTML = `${r.note ? `<div class="callout info">${icon('info')}<div><small>${esc(r.note)}</small></div>${r.tool === 'ufw' ? `<button class="btn sm" data-x="rules">${icon('shield')} Load rules (admin)</button>` : ''}</div>` : ''}<div id="fwTbl"></div>`;
        table(host.querySelector('#fwTbl'), { rows: r.rules, exportName: 'firewall-rules', columns: [{ key: 'to', label: 'To / service', mono: true }, { key: 'action', label: 'Action', width: '100px', render: (x) => tag(x.action, x.action === 'ALLOW' ? 'good' : 'bad') }, { key: 'direction', label: 'Direction', width: '90px' }, { key: 'from', label: 'From', mono: true }], emptyText: r.tool ? 'No rules' : 'No firewall' });
      };
      try { show(await api.query('firewall_rules', {}, { force: true })); } catch (e) { host.innerHTML = `<div class="err">${icon('alert')} ${esc(e?.message || e)}</div>`; }
      host.addEventListener('click', async (e) => {
        if (!e.target.closest('[data-x="rules"]')) return;
        const r = await api.act('firewall.rules', {}, { title: 'Read ufw rules as root?', admin: true, body: '<p class="mono small">ufw status verbose</p><p class="small muted">Read-only; nothing is changed.</p>' });
        if (r?.ok) show({ tool: 'ufw', rules: r.rules || [] });
      });
    }
    if (id === 'p') table(body, { rows: n.nm.connections, exportName: 'nm-profiles', columns: [{ key: 'name', label: 'Profile', render: (c) => `<b>${esc(c.name)}</b>` }, { key: 'type', label: 'Type', width: '170px' }, { key: 'device', label: 'Device', width: '120px', render: (c) => (c.device ? tag(c.device, 'good') : '<span class="faint">inactive</span>') }, { key: 'autoconnect', label: 'Auto-connect', width: '110px', render: (c) => (c.autoconnect ? 'Yes' : 'No') }, { key: 'uuid', label: 'UUID', mono: true, cls: 'faint' }] });
  });
  root.addEventListener('click', async (e) => {
    const x = e.target.closest('.toolbar-row [data-x]')?.dataset.x; if (!x) return;
    if (x === 'flush') api.act('network.flushdns', {}, { skipConfirm: true });
    if (x === 'fwon') { const r = await api.act('firewall.enable', {}, { title: 'Enable the ufw firewall?', admin: true, body: '<p class="mono small">ufw --force enable</p>', impact: 'Incoming connections are blocked by the default policy. Allow SSH first (ufw allow ssh) if you manage this machine remotely.' }); if (r?.ok) reload('network'); }
  });
  async function aact(kind, a) {
    const upA = kind === 'adapter.up';
    const r = await api.act(kind, { name: a.name }, { title: `${upA ? 'Connect' : 'Disconnect'} ${a.name}?`, admin: !n.nm, danger: !upA, impact: upA ? '' : 'Network connections over this interface are dropped. If you are connected remotely you will lose access.' });
    if (r?.ok) reload('network');
  }
}

// ───────────────────────────── Software ─────────────────────────────
export async function software(root, params = {}) {
  root.innerHTML = skeleton(12);
  const s = await api.query('software', {}, { force: params.force });
  const pk = s.packages;
  root.innerHTML = `<div class="grid g4">${[
    stat('Packages', num(pk.length), s.manager ? `${esc(s.manager)} · ${bytes(pk.reduce((a, p) => a + (p.size || 0), 0))}` : 'no dpkg / rpm found'),
    stat('Flatpak apps', s.hasFlatpak ? num(s.flatpak.length) : '—', s.hasFlatpak ? 'flatpak list --app' : 'Flatpak not installed'),
    stat('Snaps', s.hasSnap ? num(s.snap.length) : '—', s.hasSnap ? 'snap list' : 'snapd not installed'),
    stat('Pending updates', s.updateCount === null ? '—' : num(s.updateCount), s.updateCount === null ? 'unknown' : `${num(s.securityCount || 0)} security`, s.securityCount ? 'bad' : s.updateCount ? 'warn' : 'good'),
  ].join('')}</div><div id="swTabs"></div>`;
  tabs(root.querySelector('#swTabs'), [{ id: 'p', label: 'Packages', count: pk.length }, ...(s.hasFlatpak ? [{ id: 'f', label: 'Flatpak', count: s.flatpak.length }] : []), ...(s.hasSnap ? [{ id: 's', label: 'Snap', count: s.snap.length }] : []), { id: 'a', label: 'Autostart', count: s.autostart.length }, { id: 'u', label: 'Updates', count: s.updateCount ?? '?' }], (id, body) => {
    if (id === 'p') table(body, {
      rows: pk, exportName: 'packages', sort: 0, pageSize: 200, placeholder: 'Search package, description, maintainer…', searchKeys: ['name', 'description', 'publisher', 'section'],
      filters: [{ key: 'section', label: 'Section', options: [...new Set(pk.map((p) => p.section).filter(Boolean))].sort() }],
      columns: [
        { key: 'name', label: 'Package', render: (p) => `<b>${esc(p.name)}</b><small class="block">${esc(p.description)}</small>` },
        { key: 'version', label: 'Version', width: '180px', mono: true, cls: 'clip' }, { key: 'arch', label: 'Arch', width: '70px' }, { key: 'section', label: 'Section', width: '110px' },
        { key: 'size', label: 'Size', width: '90px', align: 'r', render: (p) => (p.size ? bytes(p.size) : '—') }, { key: 'publisher', label: 'Maintainer', width: '200px', cls: 'clip' },
      ],
      rowActions: (p) => [{ label: 'Remove package…', icon: 'trash', admin: true, danger: true, run: () => remove(p) }],
    });
    if (id === 'f') table(body, { rows: s.flatpak, exportName: 'flatpak', sort: 0, columns: [{ key: 'name', label: 'Application', render: (a) => `<b>${esc(a.name)}</b><small class="block mono">${esc(a.id)}</small>` }, { key: 'version', label: 'Version', width: '120px' }, { key: 'origin', label: 'Remote', width: '110px' }, { key: 'scope', label: 'Installation', width: '110px' }, { key: 'sizeText', label: 'Size', width: '90px', align: 'r' }], rowActions: (a) => [{ label: 'Uninstall…', icon: 'trash', danger: true, run: () => remove({ ...a, name: a.id }) }] });
    if (id === 's') table(body, { rows: s.snap, exportName: 'snap', sort: 0, columns: [{ key: 'name', label: 'Snap', render: (a) => `<b>${esc(a.name)}</b>` }, { key: 'version', label: 'Version', width: '150px', mono: true }, { key: 'rev', label: 'Rev', width: '70px', align: 'r' }, { key: 'tracking', label: 'Channel', width: '140px' }, { key: 'publisher', label: 'Publisher', width: '140px' }, { key: 'notes', label: 'Notes', width: '100px' }], rowActions: (a) => [{ label: 'Remove…', icon: 'trash', admin: true, danger: true, disabled: /base|core|snapd/.test(a.notes + a.name), run: () => remove(a) }] });
    if (id === 'a') table(body, { rows: s.autostart, exportName: 'autostart', sort: 0, filters: [{ key: 'scope', label: 'Scope', options: ['User', 'System'] }], columns: [{ key: 'name', label: 'Entry', render: (a) => `<b>${esc(a.name)}</b>${a.hidden ? ` ${tag('disabled', 'muted')}` : ''}${a.onlyIn ? ` <small class="faint">only in ${esc(a.onlyIn)}</small>` : ''}` }, { key: 'scope', label: 'Scope', width: '80px' }, { key: 'command', label: 'Command', mono: true, cls: 'clip' }, { key: 'location', label: 'File', mono: true, cls: 'clip faint' }], rowClass: (a) => (a.hidden ? 'ghost' : ''), emptyText: 'No XDG autostart entries' });
    if (id === 'u') {
      if (s.updateCount === null) { body.innerHTML = empty('Update state unknown', 'apt / update-notifier not available'); return; }
      if (!s.updates.length) { body.innerHTML = s.updateCount ? `<div class="callout info">${icon('info')}<div><b>${num(s.updateCount)} update(s) pending</b><small>Count reported by update-notifier. Install them with Software Updater or <code>sudo apt upgrade</code>.</small></div></div>` : empty('System is up to date'); return; }
      table(body, { rows: s.updates, exportName: 'updates', sort: 0, columns: [{ key: 'name', label: 'Package', render: (u) => `<b>${esc(u.name)}</b>${u.security ? ` ${tag('security', 'bad')}` : ''}` }, { key: 'from', label: 'Installed', mono: true }, { key: 'version', label: 'Available', mono: true }, { key: 'suite', label: 'Suite', width: '200px' }] });
      body.insertAdjacentHTML('afterbegin', `<p class="small muted">Install updates with the Software Updater or <code>sudo apt upgrade</code>. Bridge does not upgrade packages itself.</p>`);
    }
  });
  async function remove(p) {
    const cmd = p.source === 'flatpak' ? `flatpak uninstall ${p.name}` : p.source === 'snap' ? `snap remove ${p.name}` : `apt-get remove ${p.name}`;
    const r = await api.act('software.remove', { name: p.name, source: p.source }, { title: `Remove ${p.name}?`, admin: p.source !== 'flatpak', danger: true, confirm: 'Remove', body: `<p class="mono small">${esc(cmd)}</p>`, impact: p.source === 'apt' || p.source === 'rpm' ? 'Packages that depend on it are removed too. Removing core packages (libc, systemd, the desktop) can leave the system unbootable.' : 'The application and its sandbox are removed; your data in ~/.var or ~/snap is kept.' });
    if (r?.ok) reload('software');
  }
}

// ───────────────────────────── Security Center ─────────────────────────────
export async function security(root, params = {}) {
  root.innerHTML = skeleton(12);
  const s = await api.query('security', {}, { force: params.force });
  const fwOn = (s.firewall || []).some((f) => f.enabled);
  const mac = s.apparmor.enabled ? 'AppArmor' : /enforc/i.test(s.selinux) ? 'SELinux' : '';
  const checks = [
    ['Firewall', fwOn, fwOn ? s.firewall.filter((f) => f.enabled).map((f) => f.name).join(', ') : s.firewall.length ? 'installed but inactive' : 'no firewall tool', 'network'],
    ['Mandatory access control', !!mac, mac ? `${mac}${s.apparmor.profiles ? ` · ${s.apparmor.profiles.enforce} enforcing profiles` : ''}` : s.selinux ? `SELinux ${s.selinux}` : 'AppArmor / SELinux off'],
    ['Secure Boot', s.secureBoot === true, s.secureBoot === null ? (s.uefi ? 'state unknown' : 'legacy BIOS boot') : s.secureBoot ? 'enabled' : 'disabled'],
    ['Disk encryption', s.rootEncrypted, s.rootEncrypted ? 'root file system on LUKS' : s.luks.length ? `${s.luks.length} LUKS volume(s), root not encrypted` : 'no LUKS volumes'],
    ['Security updates', s.updates ? !s.updates.security : null, s.updates ? `${s.updates.count} pending · ${s.updates.security} security` : 'unknown', 'software'],
    ['Automatic updates', s.autoUpdates, s.autoUpdates ? 'unattended-upgrades on' : 'off or not configured'],
    ['Kernel ASLR', s.aslr === '2', `randomize_va_space = ${s.aslr || '?'}`],
    ['Reboot', !s.rebootRequired, s.rebootRequired ? 'reboot required to finish updates' : 'not required'],
  ];
  const good = checks.filter((c) => c[1] === true).length;
  root.innerHTML = `<div class="grid g4">${[
    stat('Score', `${good} / ${checks.length}`, 'checks passed', good >= checks.length - 1 ? 'good' : good >= checks.length / 2 ? 'warn' : 'bad'),
    stat('Firewall', fwOn ? 'On' : 'Off', '', fwOn ? 'good' : 'bad'),
    stat('MAC', mac || 'None', s.apparmor.profiles ? `${s.apparmor.profiles.total} profiles` : '', mac ? 'good' : 'warn'),
    stat('Root encrypted', s.rootEncrypted ? 'Yes' : 'No', `${s.luks.length} LUKS container(s)`, s.rootEncrypted ? 'good' : 'warn'),
  ].join('')}</div>
  <div class="grid g2">${panel('Posture', `<div class="list">${checks.map(([k, ok, d, link]) => `<div class="li row"><span>${ok === true ? tag('OK', 'good') : ok === false ? tag('Check', 'warn') : tag('?', 'muted')} <b>${esc(k)}</b> <small class="faint">${esc(d)}</small></span>${link ? `<button class="btn ghost sm" data-go="${link}">Open</button>` : ''}</div>`).join('')}</div>`)}
  ${panel('Kernel hardening', kv([['Lockdown', esc(s.lockdown || 'none')], ['kptr_restrict', mono(s.kptrRestrict)], ['dmesg_restrict', mono(s.dmesgRestrict)], ['Yama ptrace_scope', mono(s.ptraceScope)], ['Unprivileged user namespaces', mono(s.unprivUserns)], ['TPM', s.tpm.present ? `Present · TPM ${esc(s.tpm.version)}` : 'Not found'], ['Boot mode', s.uefi ? `UEFI · Secure Boot via ${esc(s.secureBootSource)}` : 'Legacy BIOS']]), { sub: '/proc/sys · /sys/kernel/security' })}
  ${panel('SSH server', kv([['sshd', s.ssh.active ? tag('Running', 'warn') : tag('Not running', 'muted')], ['PermitRootLogin', mono(s.ssh.permitRootLogin)], ['PasswordAuthentication', mono(s.ssh.passwordAuth)]]), { sub: '/etc/ssh/sshd_config' })}
  ${panel('Encrypted volumes', s.luks.length ? kv(s.luks.map((l) => [l.device, `${bytes(l.size)} · ${l.opened ? tag('Unlocked', 'good') : tag('Locked', 'muted')}`])) : empty('No LUKS volumes'))}</div>`;
  root.addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) go(b.dataset.go); });
}

// ───────────────────────────── Registry → Logbook ─────────────────────────────
export async function registry(root, params = {}) {
  root.innerHTML = `<div class="callout info">${icon('info')}<div><b>Linux has no registry</b><small>Desktop and application settings live in <b>dconf</b> (GSettings); system settings live in text files under /etc. GlassAI's own settings are a hive in Logbook too.</small></div></div>
    <div class="grid g2">${panel('Logbook · dconf Editor', `<p>Browse and edit dconf keys with GVariant type checking. Every change is backed up first (<code>dconf dump</code>), can be restored, and is written to an audit log.</p><div class="btn-row"><button class="btn primary" id="rgOpen">${icon('external')} Open Logbook</button></div>`)}
    ${panel('Where Windows settings live on Linux', kv([['HKCU\\Software', 'dconf (<code>/org/gnome/…</code>), ~/.config'], ['HKLM\\SOFTWARE', '/etc, /usr/share/glib-2.0/schemas'], ['Services', 'systemd units → Services'], ['Run keys', 'XDG autostart → Software · Autostart'], ['Policies', 'dconf locks in /etc/dconf/db']]))}</div>`;
  const open = () => api.launch('logbook').catch((e) => toast(String(e?.message || e), 'bad'));
  root.querySelector('#rgOpen').onclick = open;
  if (!params.noAuto && !registry.opened) { registry.opened = true; open(); }
}

// ───────────────────────────── Power ─────────────────────────────
export async function power(root, params = {}) {
  root.innerHTML = skeleton(10);
  const p = await api.query('power', {}, { force: params.force });
  const b = p.batteries[0];
  const health = (x) => (x.designCapacity && x.fullCapacity ? (x.fullCapacity / x.designCapacity) * 100 : null);
  const active = p.profiles.find((x) => x.active);
  root.innerHTML = `<div class="grid g4">${[
    stat('Power source', p.onAC === null ? '—' : p.onAC ? 'AC power' : 'Battery', b ? `${esc(b.status)}` : 'no battery'),
    stat('Battery', b ? pct(b.charge) : '—', b && health(b) !== null ? `health ${pct(health(b))}` : b ? esc(b.model) : 'desktop / VM', b && b.charge !== null && b.charge < 20 ? 'bad' : ''),
    stat('Power profile', esc(active?.name || '—'), p.hasProfiles ? 'power-profiles-daemon' : 'power-profiles-daemon not installed'),
    stat('CPU governor', esc(p.governor || '—'), esc(p.epp ? `EPP: ${p.epp}` : '')),
  ].join('')}</div>
  <div class="grid g2">
  ${panel('Power profile', p.hasProfiles && p.profiles.length ? `<div class="seg">${p.profiles.map((x) => `<button class="btn ${x.active ? 'primary' : 'ghost'} sm" data-prof="${esc(x.name)}">${esc(x.name)}</button>`).join('')}</div><p class="small muted">Applies immediately; no password needed.</p>` : empty('No power profiles', 'Install power-profiles-daemon (or tuned-ppd)'), { sub: 'powerprofilesctl' })}
  ${panel('Buttons and lid', kv([['Lid closed (battery)', mono(p.lid.dc)], ['Lid closed (AC)', mono(p.lid.ac)], ['Lid closed (docked)', mono(p.lid.docked)], ['Power key', mono(p.powerKey)], ['Idle action', mono(p.idleAction)]]), { sub: 'systemd-logind (/etc/systemd/logind.conf)' })}
  ${panel('Sleep states', kv([['Supported', mono(p.sleepStates)], ['Suspend mode', mono(p.memSleep)], ['Hibernate mode', mono(p.disk)], ['Swap for hibernation', p.hibernateSwap ? 'Swap present' : tag('No swap', 'muted')], ['Available governors', mono(p.governors)]]), { sub: '/sys/power' })}
  ${panel('Batteries', p.batteries.length ? p.batteries.map((x) => `<h4>${esc(x.name)} <small class="faint">${esc(x.model)}</small></h4>${bar(x.charge, x.charge < 20 ? 'red' : 'teal')}${kv([['Charge', pct(x.charge)], ['Status', esc(x.status)], ['Technology', esc(x.technology)], ['Cycles', num(x.cycles)], ['Design capacity', x.designCapacity ? `${num(Math.round(x.designCapacity))} mWh` : '—'], ['Full charge capacity', x.fullCapacity ? `${num(Math.round(x.fullCapacity))} mWh` : '—'], ['Health', health(x) !== null ? pct(health(x)) : '—'], ['Power draw', x.powerNow ? `${x.powerNow.toFixed(1)} W` : '—']])}`).join('') : empty('No battery', 'Desktop, server or virtual machine'))}
  </div><div id="pwInh"></div>`;
  table(root.querySelector('#pwInh'), { rows: p.inhibitors, exportName: 'inhibitors', columns: [{ key: 'who', label: 'Who', render: (i) => `<b>${esc(i.who)}</b>` }, { key: 'what', label: 'Blocks', mono: true }, { key: 'why', label: 'Why' }, { key: 'mode', label: 'Mode', width: '80px' }, { key: 'comm', label: 'Process', width: '120px' }], emptyText: 'Nothing is blocking sleep or shutdown' });
  root.querySelector('#pwInh').insertAdjacentHTML('afterbegin', '<h3 class="sec-title">Sleep / shutdown inhibitors <small class="faint">(systemd-inhibit --list)</small></h3>');
  root.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-prof]'); if (!btn) return;
    busy(btn, true);
    const r = await api.act('power.profile', { profile: btn.dataset.prof }, { skipConfirm: true });
    busy(btn, false);
    if (r?.ok) reload('power');
  });
}

// ───────────────────────────── Remote ─────────────────────────────
const PORTS = [['Ping', 'ping'], ['SSH', 'ssh'], ['HTTP', 'http'], ['HTTPS', 'https'], ['SMB', 'smb'], ['RDP', 'rdp'], ['VNC', 'vnc'], ['Cockpit', 'cockpit']];
export async function remote(root) {
  let hosts = (await api.remoteHosts()) || [];
  const status = {};
  root.innerHTML = `<div class="callout info">${icon('info')}<div><b>Probe only — nothing is logged in to</b><small>Each probe sends one ping and opens a TCP connection to SSH (22), HTTP (80/443), SMB (445), RDP (3389), VNC (5900) and Cockpit (9090), then closes it. No credentials are used or stored. Hosts are kept in remote-hosts.json in Bridge's data folder.</small></div></div>
    <div class="toolbar-row"><button class="btn primary" id="rmAdd">${icon('plus')} Add computer</button><button class="btn" id="rmProbe">${icon('radar')} Probe all</button><span class="faint small" id="rmMeta"></span></div>
    <div class="host-grid" id="rmGrid"></div>`;
  const grid = root.querySelector('#rmGrid');
  const save = async () => { hosts = await api.remoteHosts(hosts); paint(); };
  const paint = () => {
    root.querySelector('#rmMeta').textContent = `${hosts.length} computer(s)`;
    grid.innerHTML = hosts.length ? hosts.map((h, i) => { const s = status[h.host]; const anyOpen = s && PORTS.some(([, k]) => s[k]);
      return `<article class="host ${s ? (anyOpen ? 'up' : 'down') : ''}" data-i="${i}"><header>${icon('pc')}<div><b>${esc(h.host)}</b><small>${esc(h.group || 'Ungrouped')}${h.note ? ` · ${esc(h.note)}` : ''}</small></div><button class="icon-btn sm" data-x="del" title="Remove">✕</button></header>
        <div class="probe">${s ? PORTS.map(([l, k]) => `<span class="${s[k] ? 'ok' : 'no'}">${s[k] ? '●' : '○'} ${l}</span>`).join('') : '<span class="faint">Not probed yet</span>'}</div>
        ${s ? `<small class="faint">${esc(s.ip || 'unresolved')}${s.rtt !== null ? ` · ${s.rtt} ms` : ''}${s.pingMissing ? ' · ping not installed' : ''} · checked ${ago(s.checked)}</small>` : ''}
        <footer><button class="btn ghost sm" data-x="probe">${icon('radar')} Probe</button>${s?.cockpit ? `<button class="btn ghost sm" data-x="cockpit">${icon('external')} Cockpit</button>` : ''}${s?.https ? `<button class="btn ghost sm" data-x="web">${icon('external')} Web</button>` : ''}<button class="btn ghost sm" data-x="ssh">${icon('copy')} Copy ssh</button></footer></article>`; }).join('') : empty('No computers added', 'Add a host name or IP address to begin.');
  };
  const probe = async (h, btn) => { busy(btn, true); try { status[h.host] = await api.query('remote_probe', { host: h.host }, { force: true }); } catch (e) { toast(String(e?.message || e), 'bad'); } busy(btn, false); paint(); };
  grid.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-x]'); if (!b) return;
    const h = hosts[+b.closest('[data-i]').dataset.i];
    const x = b.dataset.x;
    if (x === 'del') { hosts = hosts.filter((z) => z !== h); save(); }
    if (x === 'probe') probe(h, b);
    if (x === 'cockpit') window.glassTool?.openExternal(`https://${h.host}:9090/`);
    if (x === 'web') window.glassTool?.openExternal(`https://${h.host}/`);
    if (x === 'ssh') { try { await navigator.clipboard.writeText(`ssh ${h.host}`); toast('Copied: ssh ' + h.host, 'good'); } catch { toast(`ssh ${h.host}`, 'info'); } }
  });
  root.querySelector('#rmAdd').onclick = async () => {
    const v = await dialog({ title: 'Add computer', form: true, confirm: 'Add', body: '<label class="field"><span>Host name or IP address</span><input name="host" placeholder="nas.local or 10.0.0.12"/></label><label class="field"><span>Group</span><input name="group" placeholder="Servers"/></label><label class="field"><span>Note</span><input name="note"/></label>' });
    if (!v || !v.host.trim()) return;
    if (!/^[A-Za-z0-9.:-]{1,253}$/.test(v.host.trim()) || v.host.trim().startsWith('-')) return toast('Invalid host name', 'bad');
    hosts.push({ host: v.host.trim(), group: v.group.trim(), note: v.note.trim() }); save();
  };
  root.querySelector('#rmProbe').onclick = async (e) => { const btn = e.currentTarget; busy(btn, true); await Promise.all(hosts.map((h) => probe(h))); busy(btn, false); };
  paint();
}
