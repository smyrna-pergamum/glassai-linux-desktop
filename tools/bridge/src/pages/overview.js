import { api, isTauri } from '../api.js';
import { esc, bytes, pct, date, duration, panel, kv, tag, gauge, area, donut, bars, bar, spark, skeleton, icon, table, rate, bits, menu, dialog, toast, stat } from '../ui.js';
import { live, go } from '../main.js';

export async function render(root) {
  root.innerHTML = `
    <div class="hero" id="ovHero">${skeleton(2)}</div>
    <div class="grid g4" id="ovGauges"></div>
    <div class="grid g-2-1">
      <div id="ovCpu"></div>
      <div id="ovMem"></div>
    </div>
    <div class="grid g-2-1">
      <div id="ovProcs"></div>
      <div id="ovHealth">${panel('System health', skeleton(7))}</div>
    </div>
    <div class="grid g3" id="ovHw"></div>
    <div id="ovTools"></div>`;

  // ── Live section ─────────────────────────────
  const gaugesEl = root.querySelector('#ovGauges');
  const cpuEl = root.querySelector('#ovCpu');
  const memEl = root.querySelector('#ovMem');
  const procHost = document.createElement('div');
  root.querySelector('#ovProcs').innerHTML = panel('Processes', '<div id="procTbl"></div>', { sub: 'Live · sorted by CPU · right-click for actions', tools: `<button class="btn ghost sm" data-tool="taskmgr">${icon('external')} ${isTauri ? 'Muster' : 'Task Manager'}</button><button class="btn ghost sm" data-tool="resmon">${icon('external')} ${isTauri ? 'Binnacle' : 'Resource Monitor'}</button>` });
  const procTbl = table(root.querySelector('#procTbl'), {
    dense: true, pageSize: 14, exportName: 'processes', sort: 2, dir: -1,
    columns: [
      { key: 'name', label: 'Process', render: (p) => `<span class="pname"><i class="pico">${esc((p.name || '?')[0].toUpperCase())}</i><b>${esc(p.name)}</b></span>` },
      { key: 'pid', label: 'PID', align: 'r', mono: true },
      { key: 'cpu', label: 'CPU', align: 'r', render: (p) => `<span class="cell-bar"><i style="width:${Math.min(100, p.cpu * 4)}%"></i>${pct(p.cpu, 1)}</span>` },
      { key: 'memory', label: 'Memory', align: 'r', render: (p) => bytes(p.memory) },
      { key: 'read', label: 'Disk read', align: 'r', render: (p) => rate(p.read) },
      { key: 'write', label: 'Disk write', align: 'r', render: (p) => rate(p.write) },
    ],
    rowActions: (p) => [
      { label: 'Copy executable path', icon: 'copy', run: () => { navigator.clipboard?.writeText(p.exe || ''); toast('Path copied'); } },
      { label: 'Show services hosted by this PID', icon: 'services', run: () => go('services', { pid: p.pid }) },
      { label: 'Show network connections', icon: 'network', run: () => go('network', { pid: p.pid }) },
    ],
  });

  let volumes = [];
  api.volumes().then((v) => (volumes = v || []));

  const paint = (s) => {
    if (!s) return;
    const memP = (s.memUsed / s.memTotal) * 100;
    const sys = volumes.find((v) => /^C:/i.test(v.mount) || v.mount === '/') || volumes[0];
    const diskP = sys ? ((sys.total - sys.free) / sys.total) * 100 : 0;
    const h = live.history;
    gaugesEl.innerHTML = [
      card('Processor', gauge(s.cpu, { tone: 'blue' }), `${pct(s.cpu, 1)}`, `${s.cores.length} logical · ${(s.frequency / 1000).toFixed(2)} GHz`, spark(h.cpu, { cls: 'blue' })),
      card('Memory', gauge(memP, { tone: 'violet' }), `${bytes(s.memUsed)}`, `of ${bytes(s.memTotal)} · ${bytes(s.memAvailable)} available`, spark(h.mem, { cls: 'violet' })),
      card(isTauri ? 'Root file system' : 'System volume', gauge(diskP, { tone: diskP > 90 ? 'red' : 'teal' }), sys ? bytes(sys.total - sys.free) : '—', sys ? `${esc(sys.mount)} · ${bytes(sys.free)} free of ${bytes(sys.total)}` : 'Loading…', `<div class="vol-mini">${volumes.map((v) => `<span title="${esc(v.mount)}"><b>${esc(isTauri ? (v.mount === '/' ? '/' : v.mount.split('/').pop()) : v.mount.replace('\\', ''))}</b>${bar(((v.total - v.free) / v.total) * 100, ((v.total - v.free) / v.total) > 0.9 ? 'red' : 'teal')}</span>`).join('')}</div>`),
      card('Network', `<div class="net-big"><span>↓ <b>${bits(s.rx)}</b></span><span>↑ <b>${bits(s.tx)}</b></span></div>`, bits(s.rx + s.tx), `${s.processCount} processes · up ${duration(s.uptime)}`, spark(h.rx, { max: 0, cls: 'amber' })),
    ].join('');
    cpuEl.innerHTML = panel('CPU utilization', `
      <div class="legend"><span><i class="lg blue"></i>Total</span><span><i class="lg violet"></i>Memory</span><span class="faint">last ${h.cpu.length * 2}s · 2 s interval</span></div>
      ${area([{ values: h.cpu }, { values: h.mem }], { labels: ['-2 min', '-90 s', '-60 s', '-30 s', 'now'] })}
      <div class="cores-head"><b>Logical processors</b><small>${s.cores.length} threads</small></div>
      <div class="cores">${s.cores.map((c, i) => `<div class="core" title="CPU ${i}: ${c.toFixed(0)}%" style="--v:${Math.min(100, c)}"><i></i><span>${i}</span></div>`).join('')}</div>`,
      { sub: `Now ${pct(s.cpu, 1)} · peak ${pct(Math.max(...h.cpu), 0)} · avg ${pct(h.cpu.reduce((a, b) => a + b, 0) / h.cpu.length, 0)}` });
    memEl.innerHTML = panel('Memory composition', `
      <div class="mem-wrap">${donut([{ value: s.memUsed, tone: 'violet' }, { value: s.memAvailable, tone: 'pale' }], { center: pct(memP, 1), sub: 'IN USE' })}
      <div class="mem-legend">
        <div><i class="lg violet"></i><span>In use</span><b>${bytes(s.memUsed)}</b></div>
        <div><i class="lg pale"></i><span>Available</span><b>${bytes(s.memAvailable)}</b></div>
        <div><i class="lg gray"></i><span>Installed</span><b>${bytes(s.memTotal)}</b></div>
        <div><i class="lg amber"></i><span>${isTauri ? 'Swap in use' : 'Page file in use'}</span><b>${bytes(s.swapUsed)} / ${bytes(s.swapTotal)}</b></div>
      </div></div>
      <div class="mem-note">Memory pressure is ${memP > 90 ? '<b class="bad-t">high</b>' : memP > 75 ? '<b class="warn-t">elevated</b>' : '<b class="good-t">normal</b>'}</div>`);
    procTbl.set(s.processes);
  };
  paint(live.last);
  const off = live.on(paint);

  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tool]'); if (t) api.launch(t.dataset.tool).catch((x) => toast(String(x), 'bad'));
    const g = e.target.closest('[data-go]'); if (g) go(g.dataset.go);
  });

  // ── Static inventory ─────────────────────────
  api.query('overview').then((o) => {
    const elevated = o.elevated;
    root.querySelector('#ovHero').innerHTML = `
      <div class="hero-id">
        <div class="hero-pc">${icon('pc')}</div>
        <div><small>${esc(o.manufacturer)} ${esc(o.model)}</small><h2>${esc(o.hostname)}</h2>
          <div class="hero-tags">${isTauri ? `${tag(o.osCaption, 'info')}${tag(`Kernel ${o.kernel}`, 'muted')}${tag(o.arch, 'muted')}${o.virtualization ? tag(`Virtual · ${o.virtualization}`, 'muted') : ''}${tag(elevated ? 'root' : 'Standard user · pkexec for changes', elevated ? 'warn' : 'good')}` : `${tag(`${o.osCaption?.replace('Microsoft ', '')} ${o.displayVersion || ''}`, 'info')}${tag(`Build ${o.build}`, 'muted')}${tag(o.arch, 'muted')}${tag(o.partOfDomain ? `Domain · ${o.domain}` : `Workgroup · ${o.workgroup}`, 'muted')}${tag(elevated ? 'Administrator' : 'Standard user', elevated ? 'good' : 'warn')}`}</div></div>
      </div>
      <div class="hero-stats">
        ${stat('Signed in', esc(o.user))}${stat('Last boot', date(o.lastBoot))}${stat('Installed', date(o.installDate, false))}${stat('Firmware', `${esc(o.firmware)} · ${o.secureBoot === null ? 'Secure Boot unknown' : o.secureBoot ? 'Secure Boot on' : 'Secure Boot off'}`)}${stat('Time zone', esc((o.timezone || '').replace(/\(UTC([^)]*)\).*/, 'UTC$1')))}
      </div>`;
    const cpu = o.cpus?.[0] || {};
    const totalRam = (o.memory || []).reduce((a, m) => a + (m.capacity || 0), 0) || o.totalMemory;
    root.querySelector('#ovHw').innerHTML = [
      panel('Processor & board', kv([
        ['CPU', esc(cpu.name)], ['Cores / threads', `${cpu.cores} / ${cpu.threads}`], [isTauri ? 'Max clock' : 'Base clock', `${(cpu.maxClock / 1000).toFixed(2)} GHz`], ['Cache', `L2 ${bytes(cpu.l2 * 1024)} · L3 ${bytes(cpu.l3 * 1024)}`],
        ['Virtualization', cpu.virtualization ? tag('Enabled', 'good') : tag('Disabled', 'muted')], ['Hypervisor', o.hypervisor ? `Present${o.virtualization ? ` (${esc(o.virtualization)})` : ''}` : 'None'], ['Mainboard', esc(o.board)],
        ['BIOS', o.biosVendor || o.biosVersion ? `${esc(o.biosVendor)} ${esc(o.biosVersion)} · ${date(o.biosDate, false)}` : '—'], ['Serial', `<span class="mono">${esc(o.serial)}</span>`],
      ]), { sub: esc(o.systemType) }),
      panel('Memory modules', isTauri && !(o.memory || []).length ? `<div class="mod-list"><div class="mod"><b>${bytes(o.totalMemory, 1)} usable</b><span>From /proc/meminfo</span><small>Per-module details (slots, speed, part numbers) need root: <code>sudo dmidecode -t memory</code></small></div></div>` : `<div class="mod-list">${(o.memory || []).map((m) => `<div class="mod"><b>${esc(m.slot)}</b><span>${bytes(m.capacity, 0)} · ${m.speed} MT/s</span><small>${esc(m.manufacturer)} ${esc(m.part)}</small></div>`).join('')}${Array.from({ length: Math.max(0, (o.slotsTotal || 0) - (o.memory || []).length) }, () => '<div class="mod empty-slot"><b>Empty slot</b></div>').join('')}</div>`, { sub: isTauri && !(o.memory || []).length ? `${bytes(totalRam, 0)} total` : `${bytes(totalRam, 0)} installed · ${o.memory?.length || 0}/${o.slotsTotal || '?'} slots` }),
      panel('Graphics & displays', `${(o.gpus || []).map((g) => `<div class="mod"><b>${esc(g.name)}</b><span>${g.vram ? `${bytes(g.vram, 0)} · ` : ''}driver ${esc(g.driverVersion)}</span><small>${g.resolution ? `${esc(g.resolution)} @ ${g.refresh} Hz · ` : ''}${date(g.driverDate, false)}</small></div>`).join('')}
        <div class="mon-list">${(o.monitors || []).map((m) => `<span>${icon('monitor')} ${esc(m.name || m.manufacturer || 'Display')}${m.year ? ` · ${m.year}` : ''}</span>`).join('')}</div>`, { sub: `${o.gpus?.length || 0} adapter(s) · ${o.monitors?.length || 0} display(s)` }),
    ].join('');
  }).catch((e) => (root.querySelector('#ovHero').innerHTML = `<div class="err">${icon('alert')} ${esc(e)}</div>`));

  api.query('health').then((checks) => {
    const ok = checks.filter((c) => c.state === 'ok').length;
    const score = Math.round((checks.reduce((a, c) => a + (c.state === 'ok' ? 1 : c.state === 'warn' ? 0.5 : 0), 0) / checks.length) * 100);
    const goto = { defender: 'security', firewall: 'network', reboot: 'config', devices: 'devices', services: 'services', disks: 'disks', space: 'storage', events: 'events', updates: 'software' };
    root.querySelector('#ovHealth').innerHTML = panel('System health', `<div class="health">${checks.map((c) => `<button class="hrow" data-go="${goto[c.id] || 'overview'}"><span class="hico ${c.state}">${c.state === 'ok' ? '✓' : c.state === 'warn' ? '!' : '✕'}</span><span><b>${esc(c.name)}</b><small>${esc(c.detail)}</small></span><span class="hstate ${c.state}">${c.state === 'ok' ? 'Healthy' : c.state === 'warn' ? 'Review' : 'Action'}</span></button>`).join('')}</div>`,
      { sub: `${ok} of ${checks.length} checks passed`, tools: `<span class="score ${score > 85 ? 'good' : score > 65 ? 'warn' : 'bad'}">${score}<small>/100</small></span>` });
    window.dispatchEvent(new CustomEvent('pb:health', { detail: { score, checks } }));
  }).catch((e) => (root.querySelector('#ovHealth').innerHTML = panel('System health', `<div class="err">${esc(e)}</div>`)));

  const tools = isTauri ? [
    ['muster', 'Muster · Task Manager'], ['binnacle', 'Binnacle · Resources'], ['navarch', 'NAVARCH · System'], ['bosun', 'Bosun · Devices'], ['logbook', 'Logbook · dconf'], ['settings', 'GlassAI Settings'],
  ] : [
    ['compmgmt', 'Computer Management'], ['devmgmt', 'Device Manager'], ['diskmgmt', 'Disk Management'], ['services', 'Services'], ['eventvwr', 'Event Viewer'], ['taskschd', 'Task Scheduler'],
    ['lusrmgr', 'Local Users & Groups'], ['wf', 'Firewall (advanced)'], ['gpedit', 'Group Policy'], ['regedit', 'Registry Editor'], ['perfmon', 'Performance Monitor'], ['msinfo32', 'System Information'],
  ];
  root.querySelector('#ovTools').innerHTML = isTauri
    ? panel('GlassAI system tools', `<div class="tool-grid">${tools.map(([id, l]) => `<button class="tool" data-tool="${id}">${icon('external')}<span>${l}</span><small>${id}</small></button>`).join('')}</div>`, { sub: 'The other GlassAI tools; partitioning and formatting are intentionally not done here' })
    : panel('Classic Windows consoles', `<div class="tool-grid">${tools.map(([id, l]) => `<button class="tool" data-tool="${id}">${icon('external')}<span>${l}</span><small>${id}${id.match(/regedit|perfmon|msinfo32/) ? '.exe' : '.msc'}</small></button>`).join('')}</div>`, { sub: 'Open the native snap-in for anything Bridge Computer Management intentionally does not change (e.g. partitioning, formatting)' });

  return off;
}

const card = (title, viz, value, sub, foot) => `<article class="mcard"><header><span>${title}</span></header><div class="mc-body">${viz}<div><b class="mc-val">${value}</b><small>${sub}</small></div></div><footer>${foot}</footer></article>`;
