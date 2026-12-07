// Themed desktop pieces, rendered as HTML strings. The same code draws the
// real overlays and the studio's live preview.
import { icon } from './icons.js';
import { t, lang } from './i18n.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export { esc };

const pad = (n) => String(n).padStart(2, '0');

function greeting(d) {
  const h = d.getHours();
  return t(h < 5 ? 'greet.night' : h < 12 ? 'greet.morning' : h < 18 ? 'greet.afternoon' : h < 22 ? 'greet.evening' : 'greet.night');
}

function parts(d, h24 = true) {
  const loc = { en: 'en-GB', de: 'de-DE', tr: 'tr-TR' }[lang()] || 'en-GB';
  let hh = d.getHours();
  if (!h24) hh = hh % 12 || 12;
  return {
    hh: pad(hh), mm: pad(d.getMinutes()), ss: pad(d.getSeconds()),
    day: d.toLocaleDateString(loc, { weekday: 'short' }).replace('.', ''),
    dayLong: d.toLocaleDateString(loc, { weekday: 'long' }),
    date: d.getDate(),
    mon: d.toLocaleDateString(loc, { month: 'short' }).replace('.', ''),
    monLong: d.toLocaleDateString(loc, { month: 'long' }),
    year: d.getFullYear(),
  };
}

export function clockHTML(theme, d = new Date(), opts = {}) {
  const p = parts(d, opts.h24 !== false);
  const g = greeting(d);
  switch (theme.clock) {
    case 'stack':
      return `<div class="clk clk-stack">
        <div class="sp-panel a"><div class="row"><b class="sp-display">${p.hh}</b><span class="mm">${p.mm}</span></div><small>${esc(g)}</small></div>
        <div class="sp-panel b"><span class="day sp-display">${esc(p.day)}</span><div class="row"><b class="sp-display">${p.date}</b><em class="sp-fill">${esc(p.mon)}.</em></div></div>
      </div>`;
    case 'serif':
      return `<div class="clk clk-serif">
        <div class="time sp-display">${p.hh}<span class="sp-accent">:</span>${p.mm}</div>
        <div class="rule"><span></span><b>${esc(p.dayLong)}</b><span></span></div>
        <div class="date">${p.date} ${esc(p.monLong)} ${p.year}</div>
      </div>`;
    case 'mono':
      return `<div class="clk clk-mono sp-panel">
        <div class="top"><span class="sp-accent">●</span> SYS.TIME <span class="sp-muted">// ${esc(p.day.toUpperCase())} ${p.date} ${esc(p.mon.toUpperCase())}</span></div>
        <div class="time sp-display">${p.hh}:${p.mm}<span class="ss">:${p.ss}</span></div>
        <div class="bar"><i style="width:${(d.getSeconds() / 59) * 100}%"></i></div>
        <div class="sp-muted foot">&gt; ${esc(g.toLowerCase())}_</div>
      </div>`;
    case 'pixel':
      return `<div class="clk clk-pixel sp-panel">
        <div class="time sp-display">${p.hh}:${p.mm}</div>
        <div class="date">${esc(p.day.toUpperCase())} ${p.date} ${esc(p.mon.toUpperCase())}</div>
        <div class="hp"><span>HP</span><i style="width:${100 - (d.getHours() / 24) * 100}%"></i></div>
      </div>`;
    case 'card':
      return `<div class="clk clk-card">
        <div class="sp-panel c1"><small class="sp-muted">${esc(g)}</small><div class="time sp-display">${p.hh}:${p.mm}</div></div>
        <div class="sp-panel c2"><small class="sp-accent">${esc(p.day.toUpperCase())}</small><b class="sp-display">${p.date}</b><small class="sp-muted">${esc(p.monLong)}</small></div>
      </div>`;
    case 'ring': {
      const s = d.getSeconds() + d.getMilliseconds() / 1000;
      const C = 2 * Math.PI * 92;
      return `<div class="clk clk-ring">
        <svg viewBox="0 0 200 200"><circle cx="100" cy="100" r="92" class="track"/><circle cx="100" cy="100" r="92" class="prog" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - s / 60)}"/>
        ${Array.from({ length: 60 }, (_, i) => `<line x1="100" y1="2" x2="100" y2="${i % 5 ? 6 : 12}" transform="rotate(${i * 6} 100 100)" class="tick"/>`).join('')}</svg>
        <div class="in"><div class="time sp-display">${p.hh}:${p.mm}</div><div class="date sp-muted">${esc(p.day.toUpperCase())} · ${p.date} ${esc(p.mon.toUpperCase())}</div></div>
      </div>`;
    }
    case 'paper':
      return `<div class="clk clk-paper sp-panel"><i class="tape"></i>
        <div class="time sp-display">${p.hh}:${p.mm}</div>
        <div class="date">${esc(p.dayLong)}, ${p.date} ${esc(p.monLong)}</div></div>`;
    case 'cat':
      // The clock sits in a cat's head: two ears, a round face, whiskers.
      return `<div class="clk clk-cat">
        <svg class="cat-head" viewBox="0 0 320 270" aria-hidden="true">
          <path class="face" d="M46 132 L58 18 Q60 10 68 14 L134 64 Q160 58 186 64 L252 14 Q260 10 262 18 L274 132 Q286 252 160 258 Q34 252 46 132 Z"/>
          <path class="ear" d="M70 36 L118 70 Q90 78 74 98 Z M250 36 L202 70 Q230 78 246 98 Z"/>
          <path class="whisk" d="M10 168 L86 178 M14 196 L86 192 M310 168 L234 178 M306 196 L234 192"/>
        </svg>
        <div class="in"><div class="time sp-display">${p.hh}:${p.mm}</div>
        <div class="date">${esc(p.day)} ${p.date} ${esc(p.mon)}</div>
        <i class="nose"></i></div>
      </div>`;
    default: // big
      return `<div class="clk clk-big">
        <div class="time sp-display">${p.hh}<span class="sp-accent">:</span>${p.mm}</div>
        <div class="date"><b>${esc(p.dayLong)}</b> · ${p.date} ${esc(p.monLong)}</div>
        <div class="greet sp-muted">${esc(g)}</div>
      </div>`;
  }
}

/** items: [{name, path, icon?, lucide?}] */
export function dockHTML(theme, items, opts = {}) {
  const pos = opts.position || 'right';
  const cells = items.map((it, i) => {
    if (it.sep) return '<div class="dk-sep"></div>';
    const img = it.icon ? `<img src="${esc(it.icon)}" alt="" draggable="false">` : `<span class="lu">${icon(it.lucide || 'app-window', 22)}</span>`;
    return `<button class="dk-item" data-i="${i}" title="${esc(it.name)}">${img}<span class="dk-tip sp-panel">${esc(it.name)}</span></button>`;
  }).join('');
  return `<div class="dock dock-${pos} sp-panel">${cells}</div>`;
}

const fmtLeft = (s) => `${Math.floor(s / 60)}:${pad(Math.floor(s % 60))}`;

export function islandHTML(theme, st = {}, expanded = false) {
  const m = st.media;
  const d = st.now || new Date();
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const art = m?.thumb ? `<img src="${esc(m.thumb)}" alt="">` : `<span class="noart">${icon('music-2', 14)}</span>`;
  if (!expanded) {
    const left = m ? `<span class="art">${art}</span><span class="title">${esc(m.title)}</span>` : `<span class="clock sp-display">${time}</span>`;
    const tm = st.timerLeft != null ? `<span class="tmr sp-accent">${icon('timer', 13)}${fmtLeft(st.timerLeft)}</span>` : '';
    const right = tm || (m ? `<span class="eq ${m.playing ? 'on' : ''}"><i></i><i></i><i></i><i></i></span>` : `<span class="dot"></span>`);
    return `<div class="island sp-panel"><div class="pill">${left}${right}</div></div>`;
  }
  const pct = m?.duration ? Math.min(100, (m.position / m.duration) * 100) : 0;
  const w = st.weather;
  const stats = st.stats;
  return `<div class="island open sp-panel">
    <div class="isl-top"><span class="sp-display">${time}</span><span class="sp-muted">${esc(new Date().toLocaleDateString())}</span><button class="sp-btn ib" data-act="studio" title="${esc(t('island.openStudio'))}">${icon('settings-2', 16)}</button></div>
    <div class="isl-grid">
      <div class="isl-media sp-panel">
        ${m ? `<div class="mrow"><span class="art big">${art}</span><div class="meta"><b>${esc(m.title)}</b><span class="sp-muted">${esc(m.artist)}</span></div></div>
        <div class="prog"><i style="width:${pct}%"></i></div>
        <div class="ctrls"><button class="sp-btn" data-act="prev">${icon('skip-back', 18)}</button><button class="sp-btn sp-fill play" data-act="toggle">${icon(m.playing ? 'pause' : 'play', 18)}</button><button class="sp-btn" data-act="next">${icon('skip-forward', 18)}</button></div>`
        : `<div class="empty sp-muted">${icon('music-2', 22)}<span>${esc(t('island.nothing'))}</span></div>`}
        ${st.volume ? `<div class="isl-vol"><button class="sp-btn ib" data-act="mute" title="${esc(t('island.mute'))}">${icon(st.volume.muted || st.volume.level < 0.01 ? 'volume-x' : st.volume.level < 0.5 ? 'volume-1' : 'volume-2', 16)}</button><input type="range" min="0" max="100" value="${Math.round(st.volume.level * 100)}" data-vol aria-label="${esc(t('island.volume'))}"><span class="sp-muted">${Math.round(st.volume.level * 100)}</span></div>` : ''}
      </div>
      <div class="isl-side">
        <div class="isl-weather sp-panel">${w ? `<b class="sp-display">${Math.round(w.temp)}°</b><span class="sp-muted">${esc(w.city || '')}</span><span>${esc(t('wx.' + w.kind))}</span>` : `<button class="sp-btn isl-city" data-act="city">${icon('map-pin', 16)} ${esc(t('island.noWeather'))}</button>`}</div>
        <div class="isl-quick">
          <button class="sp-btn sp-panel q" data-act="dark" title="${esc(t('island.dark'))}">${icon('moon', 18)}</button>
          <button class="sp-btn sp-panel q" data-act="icons" title="${esc(t('island.icons'))}">${icon('layout-grid', 18)}</button>
          <button class="sp-btn sp-panel q" data-act="standby" title="${esc(t('island.standby'))}">${icon('alarm-clock', 18)}</button>
          <button class="sp-btn sp-panel q" data-act="shuffle" title="${esc(t('island.shuffle'))}">${icon('shuffle', 18)}</button>
        </div>
        <button class="sp-btn sp-panel isl-timer ${st.timerLeft != null ? 'on' : ''}" data-act="timer">${icon('timer', 16)}<span>${st.timerLeft != null ? `${esc(t('island.timerStop'))} · ${fmtLeft(st.timerLeft)}` : esc(t('island.timer'))}</span></button>
        ${stats ? `<div class="isl-stats"><span>CPU ${Math.round(stats.cpu)}%</span><span>RAM ${Math.round((stats.memUsed / stats.memTotal) * 100)}%</span></div>` : ''}
      </div>
    </div>
  </div>`;
}

export function widgetsHTML(theme, st = {}) {
  const w = st.weather;
  const s = st.stats;
  const d = new Date();
  const first = new Date(d.getFullYear(), d.getMonth(), 1);
  const days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const offset = (first.getDay() + 6) % 7;
  const loc = { en: 'en-GB', de: 'de-DE', tr: 'tr-TR' }[lang()] || 'en-GB';
  const heads = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(loc, { weekday: 'narrow' }));
  const cells = [...heads.map((h) => `<b>${esc(h)}</b>`), ...Array(offset).fill('<span></span>'), ...Array.from({ length: days }, (_, i) => `<span class="${i + 1 === d.getDate() ? 'today sp-fill' : ''}">${i + 1}</span>`)].join('');
  const mem = s ? (s.memUsed / s.memTotal) * 100 : 0;
  return `<div class="wgs">
    <div class="wg sp-panel wx">${w ? `<div class="r"><b class="sp-display">${Math.round(w.temp)}°</b>${icon(wxIcon(w.kind), 34)}</div><div>${esc(t('wx.' + w.kind))}</div><div class="sp-muted">${esc(w.city || '')} · ${Math.round(w.min)}° / ${Math.round(w.max)}°</div>` : `<div class="sp-muted">${icon('cloud-sun', 26)}<br>${esc(t('island.noWeather'))}</div>`}</div>
    <div class="wg sp-panel sys">
      <div class="lbl"><span>CPU</span><b>${s ? Math.round(s.cpu) : 0}%</b></div><div class="meter"><i style="width:${s ? s.cpu : 0}%"></i></div>
      <div class="lbl"><span>RAM</span><b>${Math.round(mem)}%</b></div><div class="meter"><i style="width:${mem}%"></i></div>
      <div class="sp-muted up">${icon('timer', 13)} ${s ? fmtUp(s.uptime) : '–'}</div>
    </div>
    <div class="wg sp-panel cal"><div class="sp-display mon">${esc(d.toLocaleDateString(loc, { month: 'long', year: 'numeric' }))}</div><div class="grid">${cells}</div></div>
  </div>`;
}

function fmtUp(sec) {
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  return `${d ? d + 'd ' : ''}${h}h ${m}m`;
}

export function wxIcon(kind) {
  return { clear: 'sun', cloudy: 'cloud', fog: 'cloud-fog', rain: 'cloud-rain', snow: 'cloud-snow', storm: 'cloud-lightning', drizzle: 'cloud-drizzle' }[kind] || 'cloud-sun';
}

/** A small mock app window in the theme's window style (for previews). */
export function windowMockHTML(theme) {
  const tb = theme.win.titlebar === 'accent' ? 'var(--accent)' : 'var(--surface)';
  return `<div class="wmock sp-panel" style="--tb:${tb}">
    <div class="wm-bar"><span class="sp-display">${esc(theme.name)}</span><span class="wm-dots"><i></i><i></i><i></i></span></div>
    <div class="wm-body">
      <div class="wm-side">${['folder', 'image', 'music', 'film'].map((n, i) => `<span class="${i === 0 ? 'on' : ''}">${icon(n, 14)}</span>`).join('')}</div>
      <div class="wm-main"><b class="sp-display">Aa</b><p class="sp-muted">The quick brown fox · Größe · Çağrı</p><div class="wm-btns"><span class="sp-fill">OK</span><span class="ghost">${esc(t('common.cancel'))}</span></div></div>
    </div></div>`;
}

/** Weather widget: now, feels like, humidity, wind and the next hours. */
export function weatherHTML(theme, wx) {
  if (!wx) {
    return `<div class="wxw sp-panel empty">${icon('cloud-sun', 34)}<b class="sp-display">${esc(t('wxw.title'))}</b><span class="sp-muted">${esc(t('island.noWeather'))}</span></div>`;
  }
  const ic = (k, day) => icon(k === 'clear' && day === false ? 'moon' : k === 'cloudy' && day === false ? 'cloud-moon' : wxIcon(k), 22);
  return `<div class="wxw sp-panel">
    <div class="wx-top"><div><span class="city">${icon('map-pin', 13)} ${esc(wx.city || '')}</span><b class="sp-display temp">${Math.round(wx.temp)}°</b></div>
      <div class="wx-now sp-accent">${icon(wx.kind === 'clear' && !wx.isDay ? 'moon' : wxIcon(wx.kind), 56)}<span>${esc(t('wx.' + wx.kind))}</span></div></div>
    <div class="wx-facts sp-muted"><span>${icon('thermometer', 13)} ${esc(t('wxw.feels'))} ${Math.round(wx.feels ?? wx.temp)}°</span><span>${icon('droplets', 13)} ${Math.round(wx.humidity ?? 0)}%</span><span>${icon('wind', 13)} ${Math.round(wx.wind ?? 0)} km/h</span><span>${icon('arrow-up-down', 13)} ${Math.round(wx.min)}° / ${Math.round(wx.max)}°</span></div>
    <div class="wx-hours">${(wx.hourly || []).map((hh) => `<div><small class="sp-muted">${esc(hh.hour)}</small><span class="sp-accent">${ic(hh.kind, hh.isDay)}</span><b>${Math.round(hh.temp)}°</b></div>`).join('')}</div>
  </div>`;
}
