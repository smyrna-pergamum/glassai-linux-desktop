// The sixteen pages. Each view: { title, sub, icon, live?, load?(S), render(S) }.
import { icon } from './icons.js';
import { bloom, tower, globe, emblem } from './art.js';
import {
  esc, bytes, rate, mbps, pct, clamp, duration, date, card, btn, ghost, kv, ring, spark, bar, pill, statePill, stateTone,
  loading, empty, table,
} from './ui.js';

export const COLORS = { cpu: '#1ea7ff', mem: '#b45cff', disk: '#22d67e', gpu: '#ff9a2e', rx: '#2fb8ff', tx: '#22d67e' };

const OS_LABEL = { windows: 'Windows', macos: 'macOS', linux: 'Linux', other: 'Unix' };
const TREE_TITLE = { windows: 'Registry', macos: 'Preferences', linux: 'Kernel Parameters' };

const sysVolume = (S) => {
  const d = S.live?.disks || [];
  return d.find((x) => /^[A-Z]:\\?$/i.test(x.mount) && x.mount.toUpperCase().startsWith((S.info?.platform === 'windows' ? 'C' : ''))) ||
    d.find((x) => x.mount === '/') || d.find((x) => x.mount === '/System/Volumes/Data') || d[0];
};
const volLabel = (d) => (d ? (/^[A-Z]:/i.test(d.mount) ? d.mount.replace(/\\$/, '') : d.mount) : '—');
const primaryIface = (S) => {
  const l = S.live?.interfaces || [];
  const real = l.filter((i) => i.up && i.ips.length && !/loopback|pseudo|^lo$|vethernet|virtual|vmware|docker|br-|veth|tailscale|utun|awdl|llw/i.test(i.name));
  return real.find((i) => i.ips.some((ip) => ip.includes('.'))) || real[0] || l[0];
};
const ipv4 = (i) => i?.ips.find((ip) => ip.includes('.')) || i?.ips[0] || '—';
const ghz = (mhz) => (mhz ? `${(mhz / 1000).toFixed(2)} GHz` : '—');
const osVersion = (i) => [i.display_version, i.build ? `(Build ${i.build})` : ''].filter(Boolean).join(' ') || i.os_version || '—';
const bits = (arch) => (/64|aarch64|arm64/.test(arch) ? '64-bit operating system' : '32-bit operating system');
const archLabel = (a) => ({ x86_64: 'x64', aarch64: 'ARM64', arm64: 'ARM64', x86: 'x86' }[a] || a);
const checks = (S, k) => S.checks[k];

function issues(S) {
  const list = [];
  (checks(S, 'security') || []).forEach((c) => { if (c.state === 'off' || c.state === 'partial') list.push({ tone: c.state === 'off' ? 'bad' : 'warn', text: `${c.label}: ${c.detail}`, nav: 'security' }); });
  (S.live?.disks || []).forEach((d) => { const p = pct(d.total - d.available, d.total); if (p >= 90) list.push({ tone: 'bad', text: `${volLabel(d)} is ${p}% full`, nav: 'disks' }); });
  if (S.live && pct(S.live.mem_used, S.live.mem_total) >= 90) list.push({ tone: 'warn', text: 'Memory usage above 90%', nav: 'performance' });
  (S.live?.temps || []).forEach((t) => { if (t.temp >= (t.critical ? t.critical - 10 : 90)) list.push({ tone: 'bad', text: `${t.label} at ${Math.round(t.temp)} °C`, nav: 'hardware' }); });
  if (S.online === false) list.push({ tone: 'warn', text: 'No internet connection', nav: 'remote' });
  return list;
}
export { issues };

// ---------------------------------------------------------------------------
// System Properties (overview)
// ---------------------------------------------------------------------------

function gauges(S) {
  const L = S.live, H = S.hist;
  const vol = sysVolume(S);
  const gpu = L?.gpus?.[0];
  const cols = [
    ['CPU', COLORS.cpu, L?.cpu_usage, ghz(L?.cpu_mhz), H.cpu],
    ['Memory (RAM)', COLORS.mem, L && pct(L.mem_used, L.mem_total), L ? `${bytes(L.mem_used)} / ${bytes(L.mem_total)}` : '—', H.mem],
    [`Disk (${volLabel(vol)})`, COLORS.disk, vol && pct(vol.total - vol.available, vol.total), vol ? `${bytes(vol.total - vol.available)} / ${bytes(vol.total)}` : '—', H.disk, undefined],
    ['GPU', COLORS.gpu, gpu?.usage ?? null, gpu ? (gpu.mem_total ? `${bytes(gpu.mem_used || 0)} / ${bytes(gpu.mem_total)}` : esc(gpu.model).slice(0, 26)) : 'Not detected', H.gpu],
  ];
  return `<section class="card gauges">${cols.map(([t, c, v, sub, h, max]) => `
    <div class="gauge">
      <h3>${t}</h3>
      ${ring(v ?? null, c, { size: 108, stroke: 9 })}
      <p class="gsub">${sub}</p>
      ${spark(h, c, { w: 150, h: 44, max, minSpan: t.startsWith('Disk') ? 0.5 : 4 })}
    </div>`).join('')}</section>`;
}

function overview(S) {
  const i = S.info, L = S.live;
  if (!i) return loading('Reading system information…');
  const sec = checks(S, 'security');
  const iss = issues(S);
  const healthy = sec && !iss.length;
  const vol = sysVolume(S);
  const ni = primaryIface(S);
  const tools = (S.tools || []).filter((t) => t.available).slice(0, 8);
  return `<div class="ov">
    <div class="ov-row r1">
      <section class="card hero">
        <header class="card-h"><div><h1>System Properties</h1><p>Detailed information and management for this computer</p></div></header>
        <div class="hero-body">
          <div class="hero-art">${bloom()}</div>
          <div class="hero-info">
            ${kv([
              ['Computer name', i.hostname, 'monitor'],
              ['Operating system', i.os_name, 'windowsys'],
              ['Version', osVersion(i), 'tag'],
              ['Architecture', archLabel(i.arch), 'chip'],
              ['System type', bits(i.arch), 'layers'],
              ['User', i.username, 'user'],
              ['Uptime', duration(L?.uptime), 'clock'],
            ], 'icons')}
            <div class="hero-act">${btn('System details', 'data-nav="software"')}</div>
          </div>
        </div>
      </section>
      ${gauges(S)}
    </div>
    <div class="ov-row r2">
      ${card('Hardware Summary', `<div class="hw-sum"><div class="hw-art">${tower()}</div>${kv([
        ['Processor', `${i.cpu.brand}${i.cpu.physical_cores ? ` (${i.cpu.physical_cores} cores, ${i.cpu.logical_cores} threads)` : ''}`],
        ['Graphics', i.gpus.map((g) => g.model + (g.vram_total ? ` (${bytes(g.vram_total, 0)})` : '')).join(', ') || 'Not detected'],
        ['Motherboard', [i.board_vendor, i.board_name].filter(Boolean).join(' ') || '—'],
        ['Memory', `${bytes(i.memory_total)} installed`],
        ['Storage', (L?.disks || []).filter((d) => !d.removable).slice(0, 2).map((d) => `${bytes(d.total, 0)} ${d.kind}`).join(' + ') || '—'],
        ['Device', [i.product_vendor, i.product_name].filter(Boolean).join(' ') || i.model || '—'],
      ], 'tight')}</div>`, { cls: 'hw', action: btn('Hardware', 'data-nav="hardware"', 'sm') })}
      ${card('System Status', `
        <div class="status-head ${sec ? (healthy ? 'good' : 'warn') : ''}">
          <span class="big-check">${icon(sec ? (healthy ? 'check' : 'alert') : 'refresh')}</span>
          <div><b>${!sec ? 'Checking…' : healthy ? 'System healthy' : `${iss.length} item${iss.length > 1 ? 's' : ''} need attention`}</b><span>${!sec ? 'Reading protection status' : healthy ? 'Everything looks fine!' : esc(iss[0].text)}</span></div>
        </div>
        <ul class="checks">${(sec || []).slice(0, 4).map((c) => `<li><i class="dot ${stateTone(c.state)}"></i><span>${esc(c.label)}</span><em class="${stateTone(c.state)}">${esc(c.state === 'on' ? 'Active' : c.state === 'off' ? 'Off' : c.state === 'partial' ? 'Attention' : 'Unknown')}</em></li>`).join('')}</ul>
        <div class="card-foot">${btn('Security settings', 'data-nav="security"', 'sm')}</div>`, { cls: 'status' })}
      <section class="card specs">
        <header class="card-h"><div><h2>System Specifications</h2></div></header>
        <div class="specs-body">
          ${kv([
            ['Device ID', (i.product_name || i.hostname)],
            ['Edition', i.edition || i.os_name],
            ['Processor speed', ghz(i.cpu.frequency_mhz)],
            ['Total memory', bytes(i.memory_total)],
            ['System type', bits(i.arch).replace(' operating system', '')],
            ['Kernel', i.kernel],
          ], 'tight')}
          <div class="specs-art">${emblem(i.platform)}</div>
        </div>
        <div class="license">
          <div><h3>Installation</h3><p>${icon('check', 'sm ok')}<b>${esc(OS_LABEL[i.platform] || i.platform)}</b> · ${i.install_date ? `installed ${date(i.install_date)}` : `booted ${date(i.boot_time)}`}</p></div>
          ${btn('Details', 'data-nav="software"', 'sm')}
        </div>
      </section>
    </div>
    <div class="ov-row r3">
      ${card('Network & Connections', `<div class="net-sum">
        <div class="globe-wrap">${globe()}</div>
        <div class="net-info">
          <h3>Connection status</h3>
          <p class="conn ${S.online === false ? 'bad' : S.online ? 'good' : ''}">${icon(S.online === false ? 'alert' : 'check', 'sm')}${S.online === false ? 'No internet access' : S.online ? 'Internet access' : S.settings.online ? 'Checking…' : 'Check disabled'}</p>
          ${kv([['Adapter', ni?.name || '—'], ['IP address', ipv4(ni)], ['Link speed', ni?.link_mbps ? `${ni.link_mbps >= 1000 ? (ni.link_mbps / 1000).toFixed(1) + ' Gbps' : ni.link_mbps + ' Mbps'}` : '—']], 'tight')}
        </div>
        <div class="net-chart">${spark(S.hist.rx, COLORS.rx, { w: 150, h: 70, minSpan: 50000 })}</div>
        <div class="net-rates"><h3>Current traffic</h3>
          <p class="up">${icon('up', 'sm')}${mbps(L?.net_tx_bps)}</p>
          <p class="down">${icon('down', 'sm')}${mbps(L?.net_rx_bps)}</p>
        </div>
      </div><div class="card-foot">${btn('Network settings', 'data-nav="remote"', 'sm')}</div>`, { cls: 'net' })}
      ${card('Disk Usage', `<ul class="vols">${(L?.disks || []).slice(0, 3).map((d, k) => {
        const p = pct(d.total - d.available, d.total);
        const c = [COLORS.cpu, COLORS.mem, COLORS.disk][k % 3];
        return `<li>${icon('drive')}<div class="vol-main"><div class="vol-top"><span>${esc(volLabel(d))}${d.name && d.name !== volLabel(d) ? ` <em>(${esc(d.name)})</em>` : ''}</span><span>${bytes(d.total - d.available)} / ${bytes(d.total)}</span></div>${bar(p, c)}</div><b>${p}%</b></li>`;
      }).join('') || '<li class="muted">No volumes</li>'}</ul>
      <div class="card-foot">${btn('Disk management', 'data-nav="disks"', 'sm')}</div>`, { cls: 'disk' })}
      ${card('Quick Access', `<div class="quick">${tools.map((t) => `<button data-tool="${t.id}">${icon(t.icon)}<span>${esc(t.label)}</span></button>`).join('') || '<p class="muted">No native tools found</p>'}</div>`, { cls: 'qa' })}
    </div>
  </div>`;
}

// ---------------------------------------------------------------------------
// Hardware
// ---------------------------------------------------------------------------

function hardware(S) {
  const i = S.info, L = S.live;
  if (!i) return loading();
  const cores = L?.cpu_cores || [];
  return `<div class="grid g2">
    ${card(`${icon('cpu')} Processor`, `<div class="split">${ring(L?.cpu_usage ?? null, COLORS.cpu, { size: 110 })}${kv([
      ['Model', i.cpu.brand], ['Vendor', i.cpu.vendor], ['Physical cores', i.cpu.physical_cores ?? '—'], ['Logical processors', i.cpu.logical_cores],
      ['Current speed', ghz(L?.cpu_mhz)], ['Architecture', archLabel(i.arch)], ...(L?.load_avg ? [['Load average', L.load_avg.map((x) => x.toFixed(2)).join(' · ')]] : []),
    ])}</div>
    <h3 class="sub">Per-core usage</h3>
    <div class="cores">${cores.map((c, k) => `<div class="core" title="Core ${k}: ${Math.round(c)}%"><i style="height:${clamp(c)}%"></i><span>${k}</span></div>`).join('')}</div>`, { cls: 'span2' })}
    ${card(`${icon('memory')} Memory`, `<div class="split">${ring(L ? pct(L.mem_used, L.mem_total) : null, COLORS.mem, { size: 110 })}${kv([
      ['Installed', bytes(i.memory_total)], ['In use', bytes(L?.mem_used)], ['Available', bytes(L?.mem_available)],
      ['Swap / page file', L?.swap_total ? `${bytes(L.swap_used)} of ${bytes(L.swap_total)}` : 'None'],
    ])}</div>`)}
    ${card(`${icon('gpu')} Graphics`, (L?.gpus?.length ? L.gpus : i.gpus.map((g) => ({ model: g.model, mem_total: g.vram_total }))).map((g) => `<div class="split">${ring(g.usage ?? null, COLORS.gpu, { size: 110 })}${kv([
      ['Model', g.model], ['Vendor', i.gpus.find((x) => x.model === g.model)?.vendor || '—'],
      ['Dedicated memory', g.mem_total ? bytes(g.mem_total) : 'Shared with system'], ['Memory in use', g.mem_used != null && g.mem_total ? bytes(g.mem_used) : '—'],
      ['Usage', g.usage != null ? `${Math.round(g.usage)}%` : 'Not reported by driver'],
    ])}</div>`).join('') || empty('No GPU detected'))}
    ${card(`${icon('board')} System board`, kv([
      ['Manufacturer', i.product_vendor || i.board_vendor], ['Product', i.product_name || i.model], ['Motherboard', [i.board_vendor, i.board_name].filter(Boolean).join(' ')],
      ['Host name', i.hostname], ['Boot time', new Date(i.boot_time * 1000).toLocaleString()],
    ]))}
    ${card(`${icon('thermo')} Sensors`, L?.temps?.length ? `<ul class="temps">${L.temps.map((t) => `<li><span>${esc(t.label)}</span>${bar(clamp((t.temp / (t.critical || 100)) * 100), t.temp > 80 ? '#ff5d6c' : t.temp > 65 ? COLORS.gpu : COLORS.disk)}<b>${S.settings.unit === 'f' ? `${Math.round(t.temp * 1.8 + 32)} °F` : `${Math.round(t.temp)} °C`}</b></li>`).join('')}</ul>` : empty(S.info.platform === 'windows' ? 'Windows only exposes temperature sensors to administrators or vendor drivers.' : 'No temperature sensors reported.'))}
    ${card(`${icon('wifi')} Network adapters`, `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Adapter</th><th>MAC</th><th>IP addresses</th><th>Status</th></tr></thead><tbody>${(L?.interfaces || []).map((n) => `<tr><td>${esc(n.name)}</td><td class="mono">${esc(n.mac)}</td><td>${esc(n.ips.join(', ') || '—')}</td><td>${pill(n.up ? 'Up' : 'Down')}</td></tr>`).join('')}</tbody></table></div>`, { cls: 'span2' })}
  </div>`;
}

// ---------------------------------------------------------------------------
// Software
// ---------------------------------------------------------------------------

function software(S) {
  const i = S.info;
  if (!i) return loading();
  const sw = S.software;
  const t = sw && { columns: ['Name', 'Version', 'Publisher', 'Source'], rows: sw.apps.map((a) => [a.name, a.version, a.publisher, a.source]), note: null };
  return `<div class="grid g2">
    ${card(`${icon('windowsys')} Operating system`, `<div class="split">${emblem(i.platform)}${kv([
      ['Name', i.os_name], ['Version', osVersion(i)], ['Edition', i.edition], ['Kernel', i.kernel], ['Architecture', `${archLabel(i.arch)} · ${bits(i.arch)}`],
      ...(i.desktop ? [['Desktop', i.desktop]] : []), ['Installed', i.install_date ? date(i.install_date) : '—'], ['Last boot', new Date(i.boot_time * 1000).toLocaleString()],
    ])}</div>`)}
    ${card(`${icon('package')} Inventory`, sw ? `<div class="stats">
      <div><b>${sw.apps.length}</b><span>Applications</span></div>
      ${sw.packages.map(([m, n]) => `<div><b>${n}</b><span>${esc(m)} packages</span></div>`).join('')}
      <div><b>${new Set(sw.apps.map((a) => a.publisher).filter(Boolean)).size}</b><span>Publishers</span></div>
    </div>` : loading('Scanning installed software…'))}
    ${card('Installed applications', table(t, S.tv.software, { id: 'software' }), { cls: 'span2' })}
  </div>`;
}

// ---------------------------------------------------------------------------
// System Settings (app preferences + system configuration)
// ---------------------------------------------------------------------------

function settings(S) {
  const i = S.info, st = S.settings;
  if (!i) return loading();
  const opt = (key, value, label) => `<button class="seg ${st[key] === value ? 'on' : ''}" data-set="${key}" data-val="${value}">${label}</button>`;
  const tz = Intl.DateTimeFormat().resolvedOptions();
  return `<div class="grid g2">
    ${card(`${icon('settings')} App preferences`, `
      <div class="pref"><div><b>Theme</b><span>Glass dark, glass light or follow the system</span></div><div class="segs">${opt('theme', 'dark', 'Dark')}${opt('theme', 'light', 'Light')}${opt('theme', 'system', 'System')}</div></div>
      <div class="pref"><div><b>Refresh interval</b><span>How often live values update</span></div><div class="segs">${opt('interval', 1000, '1 s')}${opt('interval', 2000, '2 s')}${opt('interval', 5000, '5 s')}</div></div>
      <div class="pref"><div><b>Internet check</b><span>One TCP handshake to 1.1.1.1 every 30 s</span></div><div class="segs">${opt('online', true, 'On')}${opt('online', false, 'Off')}</div></div>
      <div class="pref"><div><b>Temperature unit</b><span>Used on the Hardware page</span></div><div class="segs">${opt('unit', 'c', '°C')}${opt('unit', 'f', '°F')}</div></div>
      <div class="pref"><div><b>Start page</b><span>Page shown when the app opens</span></div><div class="segs">${opt('start', 'overview', 'Overview')}${opt('start', 'performance', 'Performance')}</div></div>`)}
    ${card(`${icon('monitor')} System configuration`, kv([
      ['Computer name', i.hostname], ['Signed-in user', i.username], ['Time zone', tz.timeZone], ['Locale', tz.locale],
      ['Display', `${screen.width} × ${screen.height} @ ${devicePixelRatio * 100}% scale`], ['Color depth', `${screen.colorDepth}-bit`],
      ['Languages', (navigator.languages || []).slice(0, 4).join(', ')], ['Platform', `${OS_LABEL[i.platform]} · ${archLabel(i.arch)}`],
    ]) + `<div class="card-foot">${(S.tools || []).some((t) => t.id === 'settings' && t.available) ? ghost('Open system settings', 'external', 'data-tool="settings"') : ''}</div>`)}
    ${card(`${icon('info')} About this data`, `<p class="prose">NAVARCH reads everything locally and read-only: <b>sysinfo</b> for CPU, memory, GPU, disks, network and sensors, and the operating system's own sources for the rest (the registry and Windows Security Center on Windows, built-in tools such as <code>fdesetup</code> and <code>launchctl</code> on macOS, <code>/sys</code>, <code>/proc</code> and <code>systemd</code> on Linux). Nothing is sent anywhere. The only network access is the optional internet check above.</p>`, { cls: 'span2' })}
  </div>`;
}

// ---------------------------------------------------------------------------
// Status check pages (Security, Remote, Protection)
// ---------------------------------------------------------------------------

function checkList(items, kind) {
  if (!items) return loading('Checking…');
  if (!items.length) return empty('Nothing to report on this platform.');
  // For remote services "off" is the safe default, so it is shown neutral, not red.
  const neutralOff = kind === 'remote';
  return `<ul class="biglist">${items.map((c) => {
    const off = c.state === 'off' && neutralOff;
    const t = off ? 'mute' : stateTone(c.state);
    return `<li class="${t}">
    <span class="bl-ic">${icon(c.state === 'on' ? 'check' : c.state === 'off' && !off ? 'alert' : off ? 'power' : 'info')}</span>
    <div><b>${esc(c.label)}</b><span>${esc(c.detail)}</span></div>${off ? pill('Off', 'mute') : statePill(c.state)}</li>`;
  }).join('')}</ul>
    <div class="card-foot">${ghost('Check again', 'refresh', `data-recheck="${kind}"`)}</div>`;
}

function score(items) {
  if (!items?.length) return null;
  const rated = items.filter((c) => c.state !== 'info' && c.state !== 'unknown');
  if (!rated.length) return null;
  return Math.round((rated.reduce((s, c) => s + (c.state === 'on' ? 1 : c.state === 'partial' ? 0.5 : 0), 0) / rated.length) * 100);
}

function security(S) {
  const items = checks(S, 'security');
  const sc = score(items);
  return `<div class="grid g3">
    ${card('Protection score', `<div class="center-col">${ring(sc, sc == null ? '#8899bb' : sc >= 80 ? COLORS.disk : sc >= 50 ? COLORS.gpu : '#ff5d6c', { size: 150, stroke: 12 })}<p class="muted">${sc == null ? 'Checking…' : sc >= 80 ? 'Well protected' : sc >= 50 ? 'Some protections are off' : 'Several protections are off'}</p></div>`)}
    ${card('Security checks', checkList(items, 'security'), { cls: 'span2' })}
  </div>`;
}

function remote(S) {
  const L = S.live;
  const ifs = (L?.interfaces || []).filter((n) => n.ips.length || n.up);
  return `<div class="grid g2">
    ${card(`${icon('remote')} Remote services`, checkList(checks(S, 'remote'), 'remote'), { action: (S.tools || []).some((t) => t.id === 'remote') ? ghost('Remote Desktop client', 'external', 'data-tool="remote"') : '' })}
    ${card(`${icon('globe')} Connectivity`, `<div class="split">${globe()}${kv([
      ['Internet', S.online == null ? (S.settings.online ? 'Checking…' : 'Check disabled') : S.online ? 'Reachable' : 'Not reachable'],
      ['Primary adapter', primaryIface(S)?.name], ['IPv4 address', ipv4(primaryIface(S))], ['Download', mbps(L?.net_rx_bps)], ['Upload', mbps(L?.net_tx_bps)],
    ])}</div>${spark(S.hist.rx, COLORS.rx, { w: 400, h: 70 })}`)}
    ${card(`${icon('wifi')} Network interfaces`, `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Interface</th><th>Addresses</th><th>MAC</th><th>Link</th><th>Received</th><th>Sent</th><th>Status</th></tr></thead><tbody>
      ${ifs.map((n) => `<tr><td>${esc(n.name)}</td><td>${esc(n.ips.join(', ') || '—')}</td><td class="mono">${esc(n.mac)}</td><td>${n.link_mbps ? n.link_mbps + ' Mbps' : '—'}</td><td>${bytes(n.total_rx)}</td><td>${bytes(n.total_tx)}</td><td>${pill(n.up ? 'Up' : 'Down')}</td></tr>`).join('')}
    </tbody></table></div>`, { cls: 'span2' })}
  </div>`;
}

function protection(S) {
  return `<div class="grid g3">
    ${card('Restore & backup', checkList(checks(S, 'protection'), 'protection'), { cls: 'span2' })}
    ${card('Tips', `<ul class="tips">
      <li>${icon('lifebuoy', 'sm')}Keep at least one restore point or snapshot before large updates.</li>
      <li>${icon('drive', 'sm')}Back up to a separate disk or cloud. A restore point lives on the same disk.</li>
      <li>${icon('lock', 'sm')}Encrypt backups that contain personal data.</li>
    </ul>${(S.tools || []).some((t) => t.id === 'protection') ? `<div class="card-foot">${ghost('Open protection settings', 'external', 'data-tool="protection"')}</div>` : ''}`)}
  </div>`;
}

// ---------------------------------------------------------------------------
// Performance
// ---------------------------------------------------------------------------

function performance(S) {
  const L = S.live, H = S.hist;
  const big = (title, color, value, sub, hist, max, extra = '') => card(title, `<div class="perf-top"><b style="color:${color}">${value}</b><span>${sub}</span></div>${spark(hist, color, { w: 600, h: 120, max })}${extra}`, { cls: 'perf' });
  const procs = S.procs && { columns: ['Process', 'PID', 'CPU %', 'Memory', 'Disk', 'User'], rows: S.procs.map((p) => [p.name, String(p.pid), p.cpu.toFixed(1), bytes(p.memory), rate(p.read_bps + p.write_bps), p.user]), note: null };
  const gpu = L?.gpus?.[0];
  return `<div class="grid g2">
    ${big('CPU', COLORS.cpu, L ? `${Math.round(L.cpu_usage)}%` : '—', `${ghz(L?.cpu_mhz)} · ${L?.process_count ?? '—'} processes`, H.cpu, 100)}
    ${big('Memory', COLORS.mem, L ? `${pct(L.mem_used, L.mem_total)}%` : '—', L ? `${bytes(L.mem_used)} of ${bytes(L.mem_total)}` : '', H.mem, 100)}
    ${big('Disk activity', COLORS.disk, rate((L?.disk_read_bps || 0) + (L?.disk_write_bps || 0)), `Read ${rate(L?.disk_read_bps)} · Write ${rate(L?.disk_write_bps)}`, H.dio)}
    ${big('Network', COLORS.rx, mbps((L?.net_rx_bps || 0) + (L?.net_tx_bps || 0)), `${icon('down', 'sm')} ${mbps(L?.net_rx_bps)} · ${icon('up', 'sm')} ${mbps(L?.net_tx_bps)}`, H.rx)}
    ${gpu ? big('GPU', COLORS.gpu, gpu.usage != null ? `${Math.round(gpu.usage)}%` : 'n/a', esc(gpu.model), H.gpu, 100) : ''}
    ${card('Top processes', table(procs, S.tv.procs, { id: 'procs', max: 60 }), { cls: gpu ? '' : 'span2' })}
  </div>`;
}

// ---------------------------------------------------------------------------
// Table pages
// ---------------------------------------------------------------------------

function summary(t, col, labels) {
  if (!t) return '';
  const i = t.columns.findIndex((c) => c === col);
  if (i < 0) return '';
  const counts = {};
  t.rows.forEach((r) => { const k = labels(r[i]); counts[k] = (counts[k] || 0) + 1; });
  return `<div class="stats inline">${Object.entries(counts).map(([k, n]) => `<div><b>${n}</b><span>${esc(k)}</span></div>`).join('')}</div>`;
}

const tablePage = (kind, title, ic, stat) => (S) => {
  const t = S.tables[kind];
  return card(`${icon(ic)} ${title}`, (stat ? stat(t) : '') + table(t, S.tv[kind], { id: kind }), { cls: 'full' });
};

const devices = tablePage('devices', 'Devices', 'devices', (t) => summary(t, 'Status', (s) => (/^ok/i.test(s) ? 'Working' : /no driver/i.test(s) ? 'No driver' : 'Problem')));
const services = tablePage('services', 'Services', 'layers', (t) => summary(t, 'Status', (s) => (/running|active/i.test(s) ? 'Running' : /stop|inactive|dead|exited/i.test(s) ? 'Stopped' : s || 'Other')));
const events = tablePage('events', 'Recent events', 'log', (t) => summary(t, 'Level', (s) => s));
const tasks = tablePage('tasks', 'Scheduled tasks', 'clock', (t) => (t ? `<div class="stats inline"><div><b>${t.rows.length}</b><span>Tasks</span></div></div>` : ''));

function disks(S) {
  const L = S.live;
  return `<div class="grid g3">
    ${(L?.disks || []).map((d, k) => {
      const used = d.total - d.available, p = pct(used, d.total);
      const c = [COLORS.cpu, COLORS.mem, COLORS.disk, COLORS.gpu][k % 4];
      return card(`${icon('drive')} ${esc(volLabel(d))}`, `<div class="split">${ring(p, c, { size: 104, stroke: 9 })}${kv([
        ['Label', d.name || '—'], ['File system', d.fs], ['Type', `${d.kind}${d.removable ? ' · removable' : ''}`], ['Used', bytes(used)], ['Free', bytes(d.available)], ['Capacity', bytes(d.total)],
      ], 'tight')}</div>`);
    }).join('') || loading()}
    ${card(`${icon('database')} Physical disks`, table(S.tables.disks, S.tv.disks, { id: 'disks' }), { cls: 'span3' })}
  </div>`;
}

function users(S) {
  const u = S.users;
  return `<div class="grid g2">
    ${card(`${icon('user')} User accounts`, u ? `<ul class="people">${u.map((x) => `<li class="${x.current ? 'me' : ''}"><span class="avatar">${esc(x.name.slice(0, 1).toUpperCase())}</span><div><b>${esc(x.name)}${x.current ? ' <em>(you)</em>' : ''}</b><span>${esc(x.groups.slice(0, 4).join(', ') || 'No groups')}</span><small class="mono">${esc(x.id)}</small></div></li>`).join('')}</ul>` : loading())}
    ${card(`${icon('users')} Groups`, table(S.tables.groups, S.tv.groups, { id: 'groups' }))}
  </div>`;
}

// ---------------------------------------------------------------------------
// Registry / Preferences / Kernel parameters
// ---------------------------------------------------------------------------

function registry(S) {
  const tr = S.tree;
  const segs = tr.path ? tr.path.split('/') : [];
  const crumbs = [`<button data-tree="">${icon('database', 'sm')}Root</button>`, ...segs.map((s, k) => `<button data-tree="${esc(segs.slice(0, k + 1).join('/'))}">${esc(s)}</button>`)].join(icon('chevron', 'sm'));
  const d = tr.data;
  const q = (S.tv.tree.filter || '').toLowerCase();
  const keys = d ? d.keys.filter((k) => k.toLowerCase().includes(q)) : [];
  const vals = d ? d.values.filter((v) => v.join(' ').toLowerCase().includes(q)) : [];
  return card(`${icon('database')} ${TREE_TITLE[S.info?.platform] || 'Settings store'}`, `
    <nav class="crumbs">${crumbs}</nav>
    <div class="tbl-tools"><label class="filter">${icon('search', 'sm')}<input data-filter="tree" value="${esc(S.tv.tree.filter || '')}" placeholder="Filter keys and values…" spellcheck="false"></label>
    ${segs.length ? `<button class="icon-btn" data-tree="${esc(segs.slice(0, -1).join('/'))}" title="Up">${icon('back', 'sm')}</button>` : ''}</div>
    ${tr.error ? `<p class="note bad">${icon('alert', 'sm')}${esc(tr.error)}</p>` : ''}
    ${d?.note ? `<p class="note">${icon('info', 'sm')}${esc(d.note)}</p>` : ''}
    ${!d ? loading() : `<div class="tree">
      <ul class="keys">${keys.map((k) => `<li><button data-tree="${esc([...segs, k].join('/'))}">${icon('folder', 'sm')}<span>${esc(k)}</span></button></li>`).join('') || '<li class="muted small">No sub-keys</li>'}</ul>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Name</th><th>Type</th><th>Data</th></tr></thead><tbody>
        ${vals.map(([n, t, v]) => `<tr><td>${esc(n)}</td><td class="mono small">${esc(t)}</td><td class="mono small wrap">${esc(v)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted center">No values at this level</td></tr>'}
      </tbody></table></div>
    </div>`}`, { cls: 'full' });
}

// ---------------------------------------------------------------------------
// Advanced Tools
// ---------------------------------------------------------------------------

function tools(S) {
  const tab = S.toolTab;
  const tabs = [['tools', 'Native tools', 'tools'], ['procs', 'Processes', 'list'], ['env', 'Environment', 'terminal'], ['report', 'Report', 'download']];
  let body = '';
  if (tab === 'tools') {
    body = `<div class="tool-grid">${(S.tools || []).map((t) => `<button data-tool="${t.id}" ${t.available ? '' : 'disabled title="Not installed"'}>${icon(t.icon)}<b>${esc(t.label)}</b><span>${t.available ? 'Open' : 'Not installed'}</span></button>`).join('')}</div>`;
  } else if (tab === 'procs') {
    const t = S.procs && { columns: ['Process', 'PID', 'CPU %', 'Memory', 'Disk read', 'Disk write', 'User', 'Status', 'Path'], rows: S.procs.map((p) => [p.name, String(p.pid), p.cpu.toFixed(1), bytes(p.memory), rate(p.read_bps), rate(p.write_bps), p.user, p.status, p.exe]), note: null };
    body = table(t, S.tv.allprocs, { id: 'allprocs', max: 400 });
  } else if (tab === 'env') {
    body = table(S.tables.environment, S.tv.environment, { id: 'environment' });
  } else {
    body = `<div class="report">
      <p class="prose">Export everything this app shows into one JSON file: system, live values, security, remote access, protection, software, users and the top processes. Useful for support requests or keeping a record of a machine.</p>
      <div class="row">${ghost('Export JSON report', 'download', 'data-act="export"')}${S.lastReport ? ghost('Show in folder', 'folder', 'data-act="reveal"') : ''}</div>
      ${S.lastReport ? `<p class="note good">${icon('check', 'sm')}Saved to ${esc(S.lastReport)}</p>` : ''}
      <h3 class="sub">Command line</h3>
      <pre class="code">navarch-system-properties --report report.json\nnavarch-system-properties --dump services</pre>
    </div>`;
  }
  return card(`${icon('tools')} Advanced Tools`, `<div class="tabs">${tabs.map(([id, l, ic]) => `<button class="${tab === id ? 'on' : ''}" data-tab="${id}">${icon(ic, 'sm')}${l}</button>`).join('')}</div>${body}`, { cls: 'full' });
}

// ---------------------------------------------------------------------------

export const VIEWS = {
  overview: { title: 'System Properties', sub: 'System info & settings', icon: 'overview', live: true, render: overview },
  hardware: { title: 'Hardware', sub: 'Processor, memory, graphics', icon: 'monitor', live: true, render: hardware },
  software: { title: 'Software', sub: 'OS and installed apps', icon: 'package', needs: ['software'], render: software },
  settings: { title: 'System Settings', sub: 'Preferences & configuration', icon: 'settings', render: settings },
  security: { title: 'Security Center', sub: 'Protection status', icon: 'shield', needs: ['security'], render: security },
  performance: { title: 'Performance', sub: 'Live resource monitor', icon: 'activity', live: true, needs: ['procs'], render: performance },
  devices: { title: 'Device Manager', sub: 'Devices and drivers', icon: 'devices', needs: ['t:devices'], render: devices },
  disks: { title: 'Disk Management', sub: 'Volumes and drives', icon: 'drive', live: true, needs: ['t:disks'], render: disks },
  services: { title: 'Services', sub: 'Background services', icon: 'layers', needs: ['t:services'], render: services },
  users: { title: 'Users & Groups', sub: 'Accounts and groups', icon: 'users', needs: ['users', 't:groups'], render: users },
  events: { title: 'Event Viewer', sub: 'Errors and warnings', icon: 'log', needs: ['t:events'], render: events },
  tasks: { title: 'Task Scheduler', sub: 'Scheduled jobs', icon: 'clock', needs: ['t:tasks'], render: tasks },
  registry: { title: 'Registry', sub: 'Settings store (read-only)', icon: 'database', needs: ['tree'], render: registry },
  remote: { title: 'Remote Access', sub: 'Network & remote services', icon: 'remote', live: true, needs: ['remote'], render: remote },
  protection: { title: 'System Protection', sub: 'Restore & backup', icon: 'lifebuoy', needs: ['protection'], render: protection },
  tools: { title: 'Advanced Tools', sub: 'Processes, environment, tools', icon: 'tools', needs: ['procs', 't:environment'], render: tools },
};

export function viewTitle(id, S) {
  if (id === 'registry') return TREE_TITLE[S.info?.platform] || 'Registry';
  return VIEWS[id]?.title || id;
}
