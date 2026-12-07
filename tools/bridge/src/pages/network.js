import { api } from '../api.js';
import { esc, bytes, bits, date, ago, panel, kv, tag, table, drawer, skeleton, icon, stat, num, toast, tabs, empty, dialog, spark, busy } from '../ui.js';
import { live } from '../main.js';

// ───────────────────────────── Network Management ─────────────────────────────
export async function network(root, params = {}) {
  root.innerHTML = skeleton(12);
  const n = await api.query('network', {}, { force: params.force });
  const up = n.adapters.filter((a) => a.status === 'Up');
  const fwOff = n.firewall.filter((f) => !f.enabled);
  const listen = n.connections.filter((c) => c.state === 'Listen');
  root.innerHTML = `<div class="grid g4">${[
    stat('Adapters', `${up.length} / ${n.adapters.length}`, 'connected / total', up.length ? 'good' : 'bad'),
    stat('Live throughput', `<span id="nwRate">—</span>`, 'all interfaces'),
    stat('Listening ports', num(listen.length), `${num(n.connections.length - listen.length)} established`),
    stat('Firewall', fwOff.length ? `${fwOff.length} off` : 'All on', n.firewall.map((f) => `${f.name}: ${f.enabled ? 'on' : 'OFF'}`).join(' · '), fwOff.length ? 'bad' : 'good'),
  ].join('')}</div>
  <div class="adapter-grid">${n.adapters.map((a) => `<article class="adapter ${a.status === 'Up' ? 'up' : 'down'}" data-ad="${esc(a.name)}">
    <header>${icon(/wi-?fi|wlan|802\.11/i.test(a.name + a.media) ? 'wifi' : a.virtual ? 'chip' : 'network')}<div><b>${esc(a.name)}</b><small>${esc(a.description)}</small></div>${tag(a.status)}</header>
    ${kv([['IPv4', (a.ipv4 || []).map((x) => `<span class="mono">${esc(x)}</span>`).join('<br>') || '—'], ['Gateway', `<span class="mono">${esc((a.gateway || []).join(', ')) || '—'}</span>`], ['DNS', `<span class="mono">${esc((a.dns || []).join(', ')) || '—'}</span>`], ['Speed', esc(a.speed)], ['MAC', `<span class="mono">${esc(a.mac)}</span>`], ['Profile', a.profile ? `${esc(a.profile)} · ${tag(a.category, a.category === 'Public' ? 'info' : 'muted')}` : '—']])}
    <footer><button class="btn ghost sm" data-ad-x="detail">Details</button>${a.status === 'Disabled' ? '<button class="btn ghost sm" data-ad-x="enable">Enable</button>' : '<button class="btn ghost sm" data-ad-x="disable">Disable</button>'}</footer></article>`).join('')}</div>
  <div class="btn-row"><button class="btn" data-x="flush">${icon('refresh')} Flush DNS cache</button><button class="btn" data-x="renew">${icon('refresh')} Renew DHCP leases</button><button class="btn ghost" data-l="ncpa">${icon('external')} Network Connections</button><button class="btn ghost" data-l="wf">${icon('external')} Firewall (advanced)</button><button class="btn ghost" data-l="settings-network">${icon('external')} Network settings</button>${n.proxyEnabled ? tag(`Proxy: ${n.proxy}`, 'warn') : ''}</div>
  <div id="nwTabs"></div>`;
  const off = live.on((s) => { const el = root.querySelector('#nwRate'); if (el) el.innerHTML = `↓ ${bits(s.rx)} · ↑ ${bits(s.tx)}`; });

  root.addEventListener('click', async (e) => {
    const l = e.target.closest('[data-l]'); if (l) return api.launch(l.dataset.l);
    const x = e.target.closest('[data-x]')?.dataset.x;
    if (x === 'flush') api.act('network.flushdns', {}, { skipConfirm: true });
    if (x === 'renew') api.act('network.renew', {}, { title: 'Renew all DHCP leases?', admin: true, impact: 'Network connections drop briefly while addresses are renewed.' });
    const ad = e.target.closest('[data-ad-x]'); if (!ad) return;
    const a = n.adapters.find((z) => z.name === ad.closest('[data-ad]').dataset.ad);
    if (ad.dataset.adX === 'detail') drawer(a.name, kv([['Description', esc(a.description)], ['Status', tag(a.status)], ['Interface index', a.index], ['Media', esc(a.media)], ['Physical', a.physical ? 'Yes' : 'No'], ['Virtual', a.virtual ? 'Yes' : 'No'], ['Link speed', esc(a.speed)], ['MTU', a.mtu], ['MAC', esc(a.mac)], ['Driver', esc(a.driver)], ['DHCP', esc(a.dhcp)], ['IPv4', (a.ipv4 || []).join('<br>')], ['IPv6', (a.ipv6 || []).map(esc).join('<br>')], ['Gateway', esc((a.gateway || []).join(', '))], ['DNS servers', esc((a.dns || []).join(', '))], ['Network profile', esc(a.profile)], ['Category', esc(a.category)], ['Connectivity', esc(a.connectivity)]]), { sub: 'Network adapter' });
    else {
      const r = await api.act(`adapter.${ad.dataset.adX}`, { name: a.name }, { title: `${ad.dataset.adX === 'enable' ? 'Enable' : 'Disable'} adapter “${a.name}”?`, admin: true, danger: ad.dataset.adX === 'disable', impact: ad.dataset.adX === 'disable' ? 'All connections over this adapter are dropped. If you are connected remotely through it, you will lose access.' : '' });
      if (r?.ok) { api.invalidate('network'); window.dispatchEvent(new Event('pb:refresh')); }
    }
  });

  tabs(root.querySelector('#nwTabs'), [{ id: 'c', label: 'Connections', count: n.connections.length }, { id: 'f', label: 'Firewall' }, { id: 'r', label: 'Routes', count: n.routes.length }, { id: 'd', label: 'DNS cache', count: n.dnsCache.length }, { id: 's', label: 'Shares', count: n.shares.length }], (id, body) => {
    if (id === 'c') {
      const t = table(body, { rows: n.connections, exportName: 'connections', dense: true, placeholder: 'Search address, port, process…', searchKeys: ['local', 'remote', 'process', 'pid', 'state'],
        filters: [{ key: 'proto', label: 'Protocol', options: ['TCP', 'UDP'] }, { key: 'state', label: 'State', options: ['Listen', 'Established'] }],
        columns: [{ key: 'proto', label: 'Proto', width: '60px' }, { key: 'local', label: 'Local address', mono: true }, { key: 'remote', label: 'Remote address', mono: true }, { key: 'state', label: 'State', width: '110px', render: (c) => tag(c.state, c.state === 'Listen' ? 'info' : 'good') }, { key: 'process', label: 'Process', render: (c) => `<b>${esc(c.process || '?')}</b>` }, { key: 'pid', label: 'PID', width: '70px', align: 'r', mono: true }],
        rowClass: (c) => (c.state === 'Listen' && /^0\.0\.0\.0|^::/.test(c.local) && c.proto === 'TCP' ? 'row-warn' : '') });
      if (params.pid) t.search(String(params.pid));
    }
    if (id === 'f') {
      body.innerHTML = `<div class="fw-profiles">${n.firewall.map((f) => `<div class="fw ${f.enabled ? 'on' : 'off'}">${icon('shield')}<div><b>${esc(f.name)} profile</b><small>Inbound: ${esc(f.inbound)} · Outbound: ${esc(f.outbound)}</small></div>${f.enabled ? tag('On', 'good') : `<button class="btn primary sm" data-fw="${esc(f.name)}">Turn on</button>`}</div>`).join('')}</div><p class="small muted">Turning a firewall profile <b>off</b> is intentionally not offered here — use Windows Security if you really need it.</p><div id="fwRules">${skeleton(6)}</div>`;
      body.querySelectorAll('[data-fw]').forEach((b) => (b.onclick = async () => { const r = await api.act('firewall.enable', { profile: b.dataset.fw }, { title: `Enable ${b.dataset.fw} firewall profile`, admin: true }); if (r?.ok) { api.invalidate('network'); window.dispatchEvent(new Event('pb:refresh')); } }));
      api.query('firewall_rules').then((rules) => table(body.querySelector('#fwRules'), { rows: rules, exportName: 'firewall-rules', dense: true, pageSize: 200, placeholder: 'Search rules…', searchKeys: ['display', 'group', 'name'],
        filters: [{ key: 'direction', label: 'Direction', options: ['Inbound', 'Outbound'] }, { key: 'action', label: 'Action', options: ['Allow', 'Block'] }, { key: 'enabled', label: 'Enabled', options: ['true', 'false'] }],
        columns: [{ key: 'display', label: 'Rule', render: (r) => `<b>${esc(r.display)}</b><small class="block">${esc(r.group || '')}</small>` }, { key: 'direction', label: 'Direction', width: '100px' }, { key: 'action', label: 'Action', width: '80px', render: (r) => tag(r.action, r.action === 'Block' ? 'bad' : 'good') }, { key: 'enabled', label: 'Enabled', width: '90px', render: (r) => (r.enabled ? tag('Yes', 'good') : tag('No', 'muted')) }, { key: 'profile', label: 'Profile', width: '140px' }] }))
        .catch((e) => (body.querySelector('#fwRules').innerHTML = `<div class="err">${esc(e)}</div>`));
    }
    if (id === 'r') table(body, { rows: n.routes, exportName: 'routes', dense: true, columns: [{ key: 'destination', label: 'Destination', mono: true }, { key: 'nextHop', label: 'Next hop', mono: true }, { key: 'interface', label: 'Interface' }, { key: 'metric', label: 'Metric', align: 'r' }] });
    if (id === 'd') table(body, { rows: n.dnsCache, exportName: 'dns-cache', dense: true, columns: [{ key: 'name', label: 'Name', mono: true }, { key: 'type', label: 'Type', width: '80px' }, { key: 'data', label: 'Data', mono: true }, { key: 'ttl', label: 'TTL', align: 'r', width: '80px' }] });
    if (id === 's') table(body, { rows: n.shares, exportName: 'shares', columns: [{ key: 'name', label: 'Share', render: (s) => `<b>${esc(s.name)}</b>` }, { key: 'path', label: 'Path', mono: true }, { key: 'description', label: 'Description' }, { key: 'special', label: 'Type', render: (s) => (s.special ? tag('Administrative', 'muted') : tag('User share', 'warn')) }], toolbar: `<button class="btn ghost sm" onclick="void 0" data-l="fsmgmt">${icon('external')} Shared Folders</button>` });
    body.querySelector('[data-l]')?.addEventListener('click', (e) => api.launch(e.target.closest('[data-l]').dataset.l));
  });
  return off;
}

// ───────────────────────────── Remote Management ─────────────────────────────
export async function remote(root) {
  let hosts = (await api.remoteHosts()) || [];
  const status = {};
  root.innerHTML = `<div class="callout info">${icon('info')}<div><b>Consent-based, read-only by default</b><small>Probes use ICMP and TCP (135/445/3389) plus WinRM. Inventory uses CIM over WinRM with <i>your current Windows credentials</i> (Kerberos in a domain). Nothing is installed on the remote machine and no credentials are stored by Bridge Computer Management.</small></div></div>
    <div class="toolbar-row"><button class="btn primary" id="rmAdd">${icon('plus')} Add computer</button><button class="btn" id="rmProbe">${icon('radar')} Probe all</button><span class="faint small" id="rmMeta"></span></div>
    <div class="host-grid" id="rmGrid"></div>`;
  const grid = root.querySelector('#rmGrid');
  const save = async () => { hosts = await api.remoteHosts(hosts); paint(); };
  const paint = () => {
    root.querySelector('#rmMeta').textContent = `${hosts.length} computer(s) · stored locally in remote-hosts.json`;
    grid.innerHTML = hosts.length ? hosts.map((h, i) => { const s = status[h.host];
      return `<article class="host ${s ? (s.ping || s.winrm ? 'up' : 'down') : ''}" data-i="${i}"><header>${icon('pc')}<div><b>${esc(h.host)}</b><small>${esc(h.group || 'Ungrouped')} · ${esc(h.note || '')}</small></div><button class="icon-btn sm" data-x="del" title="Remove">✕</button></header>
        <div class="probe">${s ? [['Ping', s.ping], ['WinRM', s.winrm], ['RDP', s.rdp], ['SMB', s.smb], ['RPC', s.rpc]].map(([k, v]) => `<span class="${v ? 'ok' : 'no'}">${v ? '●' : '○'} ${k}</span>`).join('') : '<span class="faint">Not probed yet</span>'}</div>
        ${s ? `<small class="faint">${esc(s.ip || 'unresolved')} · checked ${ago(s.checked)}</small>` : ''}
        <footer><button class="btn ghost sm" data-x="probe">${icon('radar')} Probe</button><button class="btn ghost sm" data-x="inv" ${s && !s.winrm ? 'disabled title="WinRM not reachable"' : ''}>${icon('info')} Inventory</button><button class="btn ghost sm" data-x="rdp">${icon('monitor')} RDP</button><button class="btn ghost sm" data-x="cm">${icon('external')} Computer Mgmt</button><button class="btn ghost sm" data-x="ev">${icon('external')} Events</button></footer></article>`; }).join('') : empty('No computers added', 'Add a host name or IP address to begin.');
  };
  const probe = async (h, btn) => { busy(btn, true); try { status[h.host] = await api.query('remote_probe', { host: h.host }, { force: true }); } catch (e) { toast(String(e), 'bad'); } busy(btn, false); paint(); };
  grid.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-x]'); if (!b) return;
    const h = hosts[+b.closest('[data-i]').dataset.i];
    const x = b.dataset.x;
    if (x === 'del') { hosts = hosts.filter((z) => z !== h); save(); }
    if (x === 'probe') probe(h, b);
    if (x === 'rdp') api.launch('rdp', h.host);
    if (x === 'cm') api.launch('remote-compmgmt', h.host);
    if (x === 'ev') api.launch('remote-eventvwr', h.host);
    if (x === 'inv') {
      const d = drawer(h.host, skeleton(8), { sub: 'Remote inventory · CIM/WinRM' });
      try {
        const r = await api.query('remote_inventory', { host: h.host }, { force: true });
        d.querySelector('.drawer-body').innerHTML = kv([['Host name', esc(r.hostname)], ['Operating system', `${esc(r.os)} (build ${esc(r.build)})`], ['Model', esc(r.model)], ['Domain', esc(r.domain)], ['Signed-in user', esc(r.user)], ['Last boot', date(r.lastBoot)], ['Memory', `${bytes(r.memory - r.freeMemory)} used of ${bytes(r.memory)}`]]) +
          `<h4>Fixed volumes</h4>${kv(r.disks.map((v) => [v.drive, `${bytes(v.free)} free of ${bytes(v.size)}`]))}<h4>Automatic services not running</h4>${r.stoppedAutoServices.map((s) => tag(s, 'warn')).join(' ') || 'None'}`;
      } catch (err) { d.querySelector('.drawer-body').innerHTML = `<div class="err">${icon('alert')} ${esc(err)}</div><p class="small muted">Requirements: WinRM enabled on the target (<code>Enable-PSRemoting</code>), firewall rule “Windows Remote Management (HTTP-In)”, and your account must be an administrator there. Outside a domain, add the host to TrustedHosts.</p>`; }
    }
  });
  root.querySelector('#rmAdd').onclick = async () => {
    const v = await dialog({ title: 'Add computer', form: true, confirm: 'Add', body: '<label class="field"><span>Host name or IP address</span><input name="host" placeholder="FILESRV01 or 10.0.0.12"/></label><label class="field"><span>Group</span><input name="group" placeholder="Servers"/></label><label class="field"><span>Note</span><input name="note"/></label>' });
    if (!v || !v.host.trim()) return;
    if (!/^[A-Za-z0-9.:-]{1,253}$/.test(v.host.trim())) return toast('Invalid host name', 'bad');
    hosts.push({ host: v.host.trim(), group: v.group.trim(), note: v.note.trim() }); save();
  };
  root.querySelector('#rmProbe').onclick = async (e) => { busy(e.currentTarget, true); await Promise.all(hosts.map((h) => probe(h))); busy(e.currentTarget, false); };
  paint();
}
