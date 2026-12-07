import { api, isTauri, runAction } from '../api.js';
import { esc, toast, dialog, drawer, kv, stat, panel, table, bytes, rate, pct, num, duration, date, tag, skeleton } from '../ui.js';
import { live, appInfo } from '../main.js';

export function endTask(p, tree) {
  return (async () => {
    const ok = await dialog({
      title: `End ${tree ? 'process tree' : 'process'}?`,
      danger: true,
      confirm: tree ? 'End process tree' : 'End task',
      impact: `<p>${esc(`${p.name} (PID ${p.pid})`)} will be terminated.${tree ? ' All of its child processes are ended first.' : ''} Unsaved data in that program is lost.</p>`,
      body: `<p class="muted">${esc(p.cmd || p.exe || '')}</p>`,
    });
    if (!ok) return;
    await runAction(() => api.endProcess(p.pid, p.startTime || 0, tree, false), 'Process ended');
  })();
}

export function setPriority(p) {
  return (async () => {
    const ok = await dialog({
      title: `Set priority — ${p.name}`,
      form: true,
      confirm: 'Set priority',
      impact: `<p>The CPU scheduling priority of this process will be changed. ${isTauri && appInfo()?.platform !== 'windows' ? 'Raising priority above normal needs root.' : 'Raising priority or changing another user’s process needs administrator rights.'}</p>`,
      body: `<label class="field">Priority level
        <select name="level">
          <option value="idle">Idle</option>
          <option value="below_normal">Below normal</option>
          <option value="normal" selected>Normal</option>
          <option value="above_normal">Above normal</option>
          <option value="high">High</option>
        </select>
      </label>`,
    });
    if (!ok) return;
    await runAction(() => api.setPriority(p.pid, ok.level || 'normal'), 'Priority set');
  })();
}

async function openLocation(p) {
  if (!p.exe) { toast('The executable path of this process is not readable (protected or another user’s process).', 'warn', 6000); return; }
  await runAction(() => api.openLocation(p.exe));
}

async function showDetail(p) {
  const d = await api.processDetail(p.pid).catch(() => ({}));
  const children = (live.last?.procs || []).filter((c) => c.ppid === p.pid);
  const parent = (live.last?.procs || []).find((c) => c.pid === p.ppid);
  drawer(p.name, `
    ${kv([
      ['PID', esc(p.pid)],
      ['Parent', parent ? `${esc(parent.name)} (${esc(parent.pid)})` : esc(p.ppid ?? '—')],
      ['User', esc(p.user || '')],
      ['Status', esc(p.status || '')],
      ['Priority', esc(d?.priority || '—')],
      ['CPU', pct(p.cpu, 1)],
      ['Memory', bytes(p.mem)],
      ['Virtual memory', bytes(p.virt)],
      ['Threads', esc(p.threads ?? '—')],
      ['Disk read / write', `${rate(p.readBps)} / ${rate(p.writeBps)}`],
      ['Disk read / written (total)', `${bytes(p.readTotal)} / ${bytes(p.writeTotal)}`],
      ['Started', date(p.startTime)],
      ['Running for', duration(p.runTime)],
      ['Executable', `<span class="mono">${esc(p.exe || '')}</span>`],
      ['Command line', `<span class="mono">${esc(p.cmd || '')}</span>`],
      ['Working directory', `<span class="mono">${esc(d?.cwd || '')}</span>`],
      d?.protected ? ['Protected', esc(d.protected)] : null,
    ])}
    <h4>Child processes (${children.length})</h4>
    ${children.length ? kv(children.map((c) => [c.name, `PID ${esc(c.pid)} · ${pct(c.cpu, 1)} · ${bytes(c.mem)}`])) : '<p class="faint">None</p>'}`,
  { sub: `PID ${p.pid}` });
}

const byCpu = (s) => (s?.procs || []).slice().sort((a, b) => (b.cpu || 0) - (a.cpu || 0));

export async function processes(root) {
  root.innerHTML = `
    <div class="hero" id="prHero">${skeleton(2)}</div>
    <div class="grid g4" id="prStats"></div>
    <div id="prProcs"></div>`;

  const hero = root.querySelector('#prHero');
  const stats = root.querySelector('#prStats');
  const host = root.querySelector('#prProcs');
  host.innerHTML = panel('Processes', '<div id="procTbl"></div>', { sub: 'Sorted by CPU — click a row for details, right-click for actions' });
  const procTbl = table(host.querySelector('#procTbl'), {
    dense: true, pageSize: 50, exportName: 'processes', placeholder: 'Filter by name, PID or user…',
    searchKeys: ['name', 'pid', 'user', 'exe'],
    columns: [
      { key: 'name', label: 'Process', render: (p) => `<span class="pname"><i class="pico">${esc((p.name || '?')[0].toUpperCase())}</i><b>${esc(p.name)}</b></span>` },
      { key: 'pid', label: 'PID', align: 'r', mono: true },
      { key: 'ppid', label: 'Parent', align: 'r', mono: true, render: (p) => esc(p.ppid ?? '—') },
      { key: 'cpu', label: 'CPU', align: 'r', render: (p) => `<span class="cell-bar"><i style="width:${Math.min(100, (p.cpu || 0) * 4)}%"></i>${pct(p.cpu, 1)}</span>` },
      { key: 'mem', label: 'Memory', align: 'r', render: (p) => bytes(p.mem) },
      { key: 'threads', label: 'Threads', align: 'r', render: (p) => esc(p.threads ?? '—') },
      { key: 'readBps', label: 'Disk read', align: 'r', render: (p) => rate(p.readBps) },
      { key: 'writeBps', label: 'Disk write', align: 'r', render: (p) => rate(p.writeBps) },
      { key: 'user', label: 'User' },
      { key: 'status', label: 'Status' },
    ],
    onRow: (p) => showDetail(p),
    rowActions: (p) => [
      { label: 'Details', icon: 'info', run: () => showDetail(p) },
      { label: 'End task', icon: 'stop', danger: true, run: () => endTask(p, false) },
      { label: 'End process tree', icon: 'trash', danger: true, run: () => endTask(p, true) },
      { label: 'Set priority…', icon: 'edit', run: () => setPriority(p) },
      { label: 'Open file location', icon: 'folder', disabled: !p.exe, run: () => openLocation(p) },
    ],
  });

  const card = (p) => `
    <article class="mcard"><header><span>${esc(p.name)}</span></header><div class="mc-body">
      <div><b class="mc-val">${pct(p.cpu, 1)}</b><small>CPU — of machine</small></div>
      <div><b class="mc-val">${bytes(p.mem)}</b><small>memory</small></div>
    </div><footer><span class="tag info">${esc(p.user || 'SYSTEM')}</span></footer></article>`;

  const paint = (s) => {
    if (!s) return;
    const list = byCpu(s);
    const info = appInfo() || {};
    hero.innerHTML = `
      <div class="hero-id">
        <div class="hero-pc"><svg class="ico"><use href="#i-pc"/></svg></div>
        <div><small>Task Manager</small><h2>${esc(info.hostname || 'This computer')}</h2>
          <div class="hero-tags">${info.os ? tag(info.os, 'info') : ''}${info.kernel ? tag(`Kernel ${info.kernel}`, 'muted') : ''}${info.arch ? tag(info.arch, 'muted') : ''}</div></div>
      </div>
      <div class="hero-stats">
        ${stat('Processes', num(list.length), s.threadTotal ? `${num(s.threadTotal)} threads` : 'running')}
        ${stat('Processor', pct(s.cpu?.total, 1), `${s.cpu?.logical || 0} logical processors`)}
        ${stat('Memory', bytes(s.mem?.used), `of ${bytes(s.mem?.total)}`)}
        ${stat('Uptime', duration(s.uptime), 'since boot')}
      </div>`;
    stats.innerHTML = list.slice(0, 4).map(card).join('') || '<div class="empty"><div class="empty-ico">?</div><b>No processes</b><small>Sampling…</small></div>';
    procTbl.set(list);
  };
  if (live.last) paint(live.last);
  return live.on(paint);
}
