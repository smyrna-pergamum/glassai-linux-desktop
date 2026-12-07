import { live } from '../main.js';
import { esc, kv, gauge, area, donut, bar, panel, bytes, rate, bits, pct, num, duration } from '../ui.js';

export async function performance(root) {
  root.innerHTML = `
    <div class="grid g4" id="perfGauges"></div>
    <div class="grid g-2-1">
      <div id="perfCpu"></div>
      <div id="perfMem"></div>
    </div>
    <div class="grid g-2-1">
      <div id="perfNet"></div>
      <div id="perfSys"></div>
    </div>`;

  const gauges = root.querySelector('#perfGauges');
  const cpuEl = root.querySelector('#perfCpu');
  const memEl = root.querySelector('#perfMem');
  const netEl = root.querySelector('#perfNet');
  const sysEl = root.querySelector('#perfSys');

  const memP = (s) => (s?.mem?.total ? (s.mem.used / s.mem.total) * 100 : 0);
  const paint = (s) => {
    if (!s) return;
    const memPct = memP(s);
    gauges.innerHTML = [
      `<article class="mcard"><header><span>Processor</span></header><div class="mc-body">${gauge(s.cpu?.total || 0, { tone: 'blue' })}<div><b class="mc-val">${pct(s.cpu?.total, 1)}</b><small>of ${num(s.cpu?.logical || 0)} logical processors</small></div></div></article>`,
      `<article class="mcard"><header><span>Memory</span></header><div class="mc-body">${gauge(memPct, { tone: 'violet' })}<div><b class="mc-val">${bytes(s.mem?.used)}</b><small>of ${bytes(s.mem?.total)} used</small></div></div></article>`,
      `<article class="mcard"><header><span>Disks</span></header><div class="mc-body"><div><b class="mc-val">${rate(s.diskRead)}</b><small>read / ${rate(s.diskWrite)} write</small></div><div class="vol-mini">${(s.disks || []).map((d) => `<span><b>${esc(d.mount?.replace(/\\/g, ''))}</b>${bar(((d.total - (d.available || 0)) / (d.total || 1)) * 100, ((d.total - (d.available || 0)) / (d.total || 1)) > 0.9 ? 'red' : 'teal')}</span>`).join('')}</div></div></article>`,
      `<article class="mcard"><header><span>Network</span></header><div class="mc-body"><div class="net-big">${bits(s.netRx)} <span>↓</span> ${bits(s.netTx)} <span>↑</span></div><div><b class="mc-val">${bits(s.netRx + s.netTx)}</b><small>total throughput</small></div></div></article>`,
    ].join('');
    cpuEl.innerHTML = panel('CPU utilization', `
      <div class="legend"><span><i class="lg blue"></i>Total</span><span><i class="lg violet"></i>Memory</span><span class="faint">last ${Math.min(60, (live.history?.cpu || []).length * 2)}s · 2 s interval</span></div>
      ${area([{ values: live.history?.cpu || [] }, { values: live.history?.mem || [] }], { labels: ['-2 min', '-90 s', '-60 s', '-30 s', 'now'] })}
      <div class="cores-head"><b>Logical processors</b><small>${s.cpu?.logical || 0} threads</small></div>
      <div class="cores">${(s.cpu?.perCore || []).map((c, i) => `<div class="core" title="CPU ${i}: ${c.toFixed(0)}%" style="--v:${Math.min(100, c)}"><i></i><span>${i}</span></div>`).join('')}</div>`,
      { sub: `Now ${pct(s.cpu?.total, 1)} · peak ${pct(Math.max(0, ...(live.history?.cpu || [0])), 0)} · avg ${pct((live.history?.cpu || []).reduce((a, b) => a + b, 0) / Math.max(1, (live.history?.cpu || []).length), 0)}` });
    memEl.innerHTML = panel('Memory composition', `
      <div class="mem-wrap">${donut([{ value: s.mem?.used || 0, tone: 'violet' }, { value: (s.mem?.total || 0) - (s.mem?.used || 0), tone: 'pale' }], { center: pct(memPct, 1), sub: 'IN USE' })}
      <div class="mem-legend">
        <div><i class="lg violet"></i><span>In use</span><b>${bytes(s.mem?.used)}</b></div>
        <div><i class="lg pale"></i><span>Available</span><b>${bytes(s.mem?.available)}</b></div>
        <div><i class="lg gray"></i><span>Installed</span><b>${bytes(s.mem?.total)}</b></div>
        <div><i class="lg amber"></i><span>Swap in use</span><b>${bytes(s.mem?.swapUsed)} / ${bytes(s.mem?.swapTotal)}</b></div>
      </div></div>
      <div class="mem-note">Memory pressure is ${memPct > 90 ? '<b class="bad-t">high</b>' : memPct > 75 ? '<b class="warn-t">elevated</b>' : '<b class="good-t">normal</b>'}</div>`);
    netEl.innerHTML = panel('Network activity', `
      <div class="net-big">${bits(s.netRx)} <span>↓</span> ${bits(s.netTx)} <span>↑</span></div>
      <div class="hbars">${[{ title: 'Receive', label: 'Inbound', value: s.netRx }, { title: 'Transmit', label: 'Outbound', value: s.netTx }].map((i) => ({ ...i, tone: 'blue' })).map((i) => `<div class="hbar"><span class="hb-label">${esc(i.label)}</span><div class="hb-track"><i class="blue" style="width:${((i.value / Math.max(1, s.netRx + s.netTx)) * 100).toFixed(1)}%"></i></div><b>${bits(i.value)}</b></div>`).join('')}</div>`);
    sysEl.innerHTML = panel('System', `
      ${kv([
        ['Uptime', duration(s.uptime)],
        ['CPU brand', esc(s.cpu?.brand || '')],
        ['Frequency', `${((s.cpu?.frequency || 0) / 1000).toFixed(2)} GHz`],
        ['Threads', num(s.threadTotal ?? (s.cpu?.logical || 0))],
        ['Disk read', rate(s.diskRead)],
        ['Disk write', rate(s.diskWrite)],
      ])}`);
  };

  if (live.last) paint(live.last);
  return live.on(paint);
}
