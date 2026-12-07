// More desktop widgets: weather, location, markets, translation, news,
// AI news, space, sky and time. All sources are free and need no key.
import { esc, wxIcon } from './components.js';
import { icon } from './icons.js';
import { t, lang } from './i18n.js';
import { codeKind } from './weather.js';
import { locale, pad, num, getJSON, getRSS, head, empty, ago, gnews } from './dw-util.js';

const STOCKS = {
  'BIST 100': 'XU100.IS', 'S&P 500': '^GSPC', Nasdaq: '^IXIC', 'Dow Jones': '^DJI', DAX: '^GDAXI', 'FTSE 100': '^FTSE',
  'Euro Stoxx 50': '^STOXX50E', 'Nikkei 225': '^N225', Gold: 'GC=F', Brent: 'BZ=F', 'USD/TRY': 'USDTRY=X', 'EUR/USD': 'EURUSD=X',
};
const LANGS = ['auto', 'en', 'tr', 'de', 'fr', 'es', 'it', 'pt', 'nl', 'ru', 'ar', 'zh', 'ja'];
const TOPICS = ['top', 'world', 'nation', 'business', 'technology', 'science', 'sports', 'health', 'entertainment'];
const ZONES = {
  Istanbul: 'Europe/Istanbul', Berlin: 'Europe/Berlin', London: 'Europe/London', 'New York': 'America/New_York',
  'Los Angeles': 'America/Los_Angeles', Tokyo: 'Asia/Tokyo', Beijing: 'Asia/Shanghai', Dubai: 'Asia/Dubai', Moscow: 'Europe/Moscow', Sydney: 'Australia/Sydney',
};
const AI_QUERY = { tr: 'yapay zeka', de: 'künstliche Intelligenz' };

const here = (cfg) => (cfg?.weather?.lat != null ? cfg.weather : null);
const meteo = (w, q) => `https://api.open-meteo.com/v1/forecast?latitude=${w.lat}&longitude=${w.lon}&${q}&timezone=auto`;
const flag = (cc) => (cc || '').toUpperCase().replace(/./g, (c) => String.fromCodePoint(127397 + c.charCodeAt(0)));
const hm = (iso) => (iso ? iso.slice(11, 16) : '–');
const newsList = (d) => `<ul class="dw-list">${d.map((n) => `<li><span>${esc(n.title)}<small class="sp-muted"> · ${esc(n.source)}${n.date ? ' · ' + esc(ago(n.date)) : ''}</small></span></li>`).join('') || `<li>${esc(t('dw.nothing'))}</li>`}</ul>`;
const bars = (vals, max) => `<div class="dw-bars">${vals.map((v) => `<i style="height:${Math.max(6, (v / max) * 100)}%" title="${esc(v)}"></i>`).join('')}</div>`;

function moon(date = new Date()) {
  const syn = 29.530588853;
  const days = (date.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 864e5;
  const p = (((days % syn) + syn) % syn) / syn;
  const i = Math.round(p * 8) % 8;
  return { i, glyph: ['🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌗', '🌘'][i], lit: Math.round((1 - Math.cos(2 * Math.PI * p)) * 50) };
}

export const MORE = {
  weather: {
    ic: 'cloud-sun', size: [320, 250], every: 20, needsCity: true,
    load: async (_o, cfg) => {
      const w = here(cfg);
      if (!w) return null;
      const j = await getJSON(meteo(w, 'current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m&daily=weather_code,temperature_2m_max,temperature_2m_min&forecast_days=5'));
      return { city: w.city, cur: j.current, daily: j.daily };
    },
    render: (d) => {
      if (!d) return `${head('cloud-sun', t('dw.weather'))}${empty(t('island.noWeather'))}`;
      const k = codeKind(d.cur.weather_code);
      return `${head('map-pin', d.city || t('dw.weather'))}
        <div class="dw-big">${icon(wxIcon(k), 44)}<span class="sp-display">${Math.round(d.cur.temperature_2m)}°</span>
          <small class="sp-muted">${esc(t('dw.k.' + k))}<br>${esc(t('dw.feels'))} ${Math.round(d.cur.apparent_temperature)}° · ${Math.round(d.cur.relative_humidity_2m)}%</small></div>
        <div class="dw-days">${d.daily.time.slice(1, 5).map((day, i) => `<div><small class="sp-muted">${new Date(day + 'T12:00').toLocaleDateString(locale(), { weekday: 'short' })}</small>${icon(wxIcon(codeKind(d.daily.weather_code[i + 1])), 18)}<b>${Math.round(d.daily.temperature_2m_max[i + 1])}°</b><small class="sp-muted">${Math.round(d.daily.temperature_2m_min[i + 1])}°</small></div>`).join('')}</div>`;
    },
  },
  location: {
    ic: 'map-pin', size: [300, 220], every: 60,
    defaults: () => ({ ip: 'hide' }),
    options: { ip: ['hide', 'show'] },
    load: async () => getJSON('https://ipwho.is/'),
    render: (d, o) => {
      if (!d?.success) return `${head('map-pin', t('dw.location'))}${empty(t('dw.offline'))}`;
      const time = d.timezone?.id ? new Date().toLocaleTimeString(locale(), { timeZone: d.timezone.id, hour: '2-digit', minute: '2-digit' }) : '';
      return `${head('map-pin', t('dw.location'))}
        <div class="dw-loc"><span class="dw-flag">${flag(d.country_code)}</span><div><b class="sp-display">${esc(d.city)}</b><small class="sp-muted">${esc(d.region)}, ${esc(d.country)}</small></div></div>
        <ul class="dw-rows compact">
          <li><small class="sp-muted">${esc(t('dw.timezone'))}</small><span>${esc(d.timezone?.id || '')} · ${esc(time)}</span></li>
          <li><small class="sp-muted">${esc(t('dw.provider'))}</small><span class="dw-ell" style="text-align:right">${esc(d.connection?.isp || '')}</span></li>
          ${o.ip === 'show' ? `<li><small class="sp-muted">IP</small><span class="dw-ell" style="text-align:right">${esc(d.ip)}</span></li>` : ''}
        </ul><small class="dw-foot sp-muted">${esc(t('dw.locationNote'))}</small>`;
    },
  },
  stocks: {
    ic: 'trending-up', size: [320, 260], every: 15,
    defaults: () => ({ symbols: { tr: ['BIST 100', 'S&P 500', 'Gold', 'USD/TRY'], de: ['DAX', 'S&P 500', 'Nasdaq', 'Gold'] }[lang()] || ['FTSE 100', 'S&P 500', 'Nasdaq', 'Gold'] }),
    options: { symbols: Object.keys(STOCKS) },
    load: async (o) => {
      const res = await Promise.allSettled(o.symbols.map(async (name) => {
        const j = await getJSON(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(STOCKS[name])}?range=1d&interval=1d`);
        const m = j.chart.result[0].meta;
        return { name, price: m.regularMarketPrice, prev: m.chartPreviousClose ?? m.previousClose, cur: m.currency };
      }));
      const rows = res.filter((r) => r.status === 'fulfilled').map((r) => r.value);
      if (!rows.length) throw new Error('offline');
      return rows;
    },
    render: (d) => `${head('trending-up', t('dw.stocks'))}
      <ul class="dw-rows">${d.map((s) => {
        const ch = s.prev ? ((s.price - s.prev) / s.prev) * 100 : 0;
        return `<li><b class="dw-ell">${esc(s.name)}</b><span class="sp-display">${num(s.price, s.price < 100 ? 3 : 0)}</span><em class="${ch >= 0 ? 'up' : 'down'}">${ch >= 0 ? '+' : ''}${num(ch, 2)}%</em></li>`;
      }).join('')}</ul><small class="dw-foot sp-muted">Yahoo Finance · ${esc(t('dw.delayed'))}</small>`,
  },
  translate: {
    ic: 'languages', size: [340, 260], every: 0, interactive: true,
    defaults: () => ({ src: 'auto', dst: lang() === 'tr' ? 'en' : 'tr' }),
    options: { src: LANGS, dst: LANGS.slice(1) },
    load: async () => ({}),
    render: (_d, o) => `${head('languages', t('dw.translate'), `<small class="sp-muted">${esc(o.src === 'auto' ? t('dwv.auto') : o.src.toUpperCase())} → ${esc(o.dst.toUpperCase())}</small>`)}
      <textarea class="dw-tr-in" maxlength="500" placeholder="${esc(t('dw.typeHere'))}" spellcheck="false"></textarea>
      <div class="dw-tr-out sp-muted">${esc(t('dw.translateHint2'))}</div>
      <small class="dw-foot sp-muted">MyMemory · Ctrl+Enter</small>`,
    mount: (el, o) => {
      const inp = el.querySelector('.dw-tr-in');
      const out = el.querySelector('.dw-tr-out');
      if (!inp) return;
      const go = async () => {
        const q = inp.value.trim();
        if (!q) return;
        out.textContent = '…';
        try {
          const j = await getJSON(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=${o.src === 'auto' ? 'autodetect' : o.src}|${o.dst}`);
          out.textContent = j.responseData?.translatedText || t('dw.nothing');
          out.classList.remove('sp-muted');
        } catch { out.textContent = t('dw.offline'); }
      };
      let tm;
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || !e.shiftKey)) { e.preventDefault(); go(); } });
      inp.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(go, 1200); });
      out.addEventListener('click', () => navigator.clipboard?.writeText(out.textContent).catch(() => {}));
    },
  },
  headlines: {
    ic: 'newspaper', size: [380, 310], every: 30,
    defaults: () => ({ topic: 'top' }),
    options: { topic: TOPICS },
    load: async (o) => getRSS(o.topic === 'top'
      ? `https://news.google.com/rss?${gnews()}`
      : `https://news.google.com/rss/headlines/section/topic/${o.topic.toUpperCase()}?${gnews()}`, 5),
    render: (d, o) => `${head('newspaper', t('dw.headlines'), `<small class="sp-muted">${esc(t('dwv.' + o.topic))}</small>`)}${newsList(d)}<small class="dw-foot sp-muted">Google News</small>`,
  },
  ainews: {
    ic: 'bot', size: [380, 310], every: 30,
    defaults: () => ({ source: 'news' }),
    options: { source: ['news', 'hackernews'] },
    load: async (o) => {
      if (o.source === 'hackernews') {
        const since = Math.floor(Date.now() / 1000) - 3 * 86400;
        const j = await getJSON(`https://hn.algolia.com/api/v1/search?query=AI%20LLM&tags=story&numericFilters=created_at_i%3E${since}`);
        return j.hits.slice(0, 5).map((h) => ({ title: h.title, source: `${h.points} ▲`, date: h.created_at }));
      }
      return getRSS(`https://news.google.com/rss/search?q=${encodeURIComponent(AI_QUERY[lang()] || 'artificial intelligence')}&${gnews()}`, 5);
    },
    render: (d, o) => `${head('bot', t('dw.ainews'))}${newsList(d)}<small class="dw-foot sp-muted">${o.source === 'hackernews' ? 'Hacker News' : 'Google News'}</small>`,
  },
  spacenews: {
    ic: 'rocket', size: [380, 300], every: 60,
    load: async () => (await getJSON('https://api.spaceflightnewsapi.net/v4/articles/?limit=5')).results.map((a) => ({ title: a.title, source: a.news_site, date: a.published_at })),
    render: (d) => `${head('rocket', t('dw.spacenews'))}${newsList(d)}<small class="dw-foot sp-muted">Spaceflight News API</small>`,
  },
  launches: {
    ic: 'rocket', size: [340, 270], every: 60,
    load: async () => {
      const j = await getJSON('https://ll.thespacedevs.com/2.2.0/launch/upcoming/?limit=8&mode=list');
      return j.results.filter((r) => new Date(r.net) > Date.now() - 3600e3).slice(0, 4).map((r) => ({ name: r.name, net: r.net, by: r.lsp_name || '', where: r.location || '' }));
    },
    render: (d) => {
      const first = d[0];
      if (!first) return `${head('rocket', t('dw.launches'))}${empty(t('dw.nothing'))}`;
      const h = Math.max(0, (new Date(first.net) - Date.now()) / 3600e3);
      const left = h >= 48 ? `${Math.round(h / 24)} ${t('dw.days')}` : `${Math.floor(h)} h ${pad(Math.round((h % 1) * 60))} m`;
      return `${head('rocket', t('dw.launches'))}
        <div class="dw-next"><small class="sp-muted">${esc(t('dw.nextLaunch'))} · ${esc(left)}</small><b class="sp-display dw-ell">${esc(first.name)}</b><small class="sp-muted dw-ell">${esc(first.by)} · ${esc(first.where)}</small></div>
        <ul class="dw-rows compact">${d.slice(1).map((l) => `<li><span class="dw-ell">${esc(l.name)}</span><small class="sp-muted">${new Date(l.net).toLocaleDateString(locale(), { day: 'numeric', month: 'short' })}</small></li>`).join('')}</ul>
        <small class="dw-foot sp-muted">The Space Devs</small>`;
    },
  },
  wikipic: {
    ic: 'image', size: [360, 300], every: 360,
    load: async () => {
      const n = new Date();
      const l = ['de', 'tr'].includes(lang()) ? lang() : 'en';
      const j = await getJSON(`https://api.wikimedia.org/feed/v1/wikipedia/${l}/featured/${n.getFullYear()}/${pad(n.getMonth() + 1)}/${pad(n.getDate())}`);
      const i = j.image;
      if (!i?.thumbnail?.source) return null;
      return { img: i.thumbnail.source, title: i.description?.text || i.title || '', by: (i.artist?.text || 'Wikimedia Commons').slice(0, 60) };
    },
    render: (d) => (d ? `<div class="dw-slides one"><div class="dw-slide"><div class="dw-photo" style="background-image:url('${esc(d.img)}')"></div>
      <div class="dw-caption">${icon('image', 14)}<span class="dw-ell">${esc(d.title)}</span><small class="dw-ell" style="max-width:35%">${esc(d.by)}</small></div></div></div>`
      : `${head('image', t('dw.wikipic'))}${empty(t('dw.nothing'))}`),
  },
  joke: {
    ic: 'laugh', size: [320, 210], every: 120,
    load: async () => getJSON(`https://v2.jokeapi.dev/joke/Programming,Misc,Pun?safe-mode&lang=${lang() === 'de' ? 'de' : 'en'}`),
    render: (d) => `${head('laugh', t('dw.joke'))}<p class="dw-quote">${esc(d.type === 'twopart' ? d.setup : d.joke)}</p>${d.type === 'twopart' ? `<p class="dw-punch sp-accent">${esc(d.delivery)}</p>` : ''}<small class="dw-foot sp-muted">JokeAPI</small>`,
  },
  feargreed: {
    ic: 'gauge', size: [300, 220], every: 120,
    load: async () => (await getJSON('https://api.alternative.me/fng/?limit=7')).data,
    render: (d) => {
      const v = +d[0].value;
      return `${head('gauge', t('dw.feargreed'))}
        <div class="dw-big"><span class="sp-display">${v}</span><b class="aq aq${v < 25 ? 5 : v < 45 ? 4 : v < 55 ? 3 : v < 75 ? 2 : 1}">${esc(d[0].value_classification)}</b></div>
        <div class="dw-meter"><i style="left:${v}%"></i></div>
        ${bars([...d].reverse().map((x) => +x.value), 100)}<small class="dw-foot sp-muted">alternative.me · 7 ${esc(t('dw.days'))}</small>`;
    },
  },
  aurora: {
    ic: 'sparkles', size: [300, 230], every: 30,
    load: async () => (await getJSON('https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json')).slice(-8).map((r) => (Array.isArray(r) ? +r[1] : +r.Kp)),
    render: (d) => {
      const kp = d[d.length - 1];
      const level = kp >= 7 ? 5 : kp >= 5 ? 4 : kp >= 4 ? 3 : kp >= 3 ? 2 : 1;
      return `${head('sparkles', t('dw.aurora'), '<small class="sp-muted">Kp</small>')}
        <div class="dw-big"><span class="sp-display">${num(kp, 1)}</span><b class="aq aq${level}">${esc(t('dw.kp' + level))}</b></div>
        ${bars(d, 9)}<small class="dw-foot sp-muted">NOAA SWPC · 24h</small>`;
    },
  },
  sun: {
    ic: 'sunrise', size: [300, 220], every: 180, needsCity: true,
    load: async (_o, cfg) => {
      const w = here(cfg);
      if (!w) return { moon: moon() };
      const j = await getJSON(meteo(w, 'daily=sunrise,sunset,daylight_duration&forecast_days=1'));
      return { city: w.city, rise: j.daily.sunrise[0], set: j.daily.sunset[0], len: j.daily.daylight_duration[0], moon: moon() };
    },
    render: (d) => {
      const m = d.moon || moon();
      return `${head('sunrise', t('dw.sun'), `<small class="sp-muted">${esc(d.city || '')}</small>`)}
        ${d.rise ? `<div class="dw-sun"><div>${icon('sunrise', 22)}<b class="sp-display">${hm(d.rise)}</b></div><div>${icon('sunset', 22)}<b class="sp-display">${hm(d.set)}</b></div></div>
        <small class="sp-muted">${esc(t('dw.daylight'))} ${Math.floor(d.len / 3600)} h ${pad(Math.round((d.len % 3600) / 60))} m</small>` : empty(t('island.noWeather'))}
        <div class="dw-moon"><span>${m.glyph}</span><b>${esc(t('dw.moon' + m.i))}</b><small class="sp-muted">${m.lit}%</small></div>`;
    },
  },
  worldclock: {
    ic: 'globe', size: [300, 240], every: 1,
    defaults: () => ({ cities: ['New York', 'London', 'Istanbul', 'Tokyo'] }),
    options: { cities: Object.keys(ZONES) },
    load: async () => ({ now: Date.now() }),
    render: (_d, o) => {
      const now = new Date();
      const today = now.toLocaleDateString('en-CA');
      return `${head('globe', t('dw.worldclock'))}<ul class="dw-rows">${o.cities.filter((c) => ZONES[c]).map((c) => {
        const tz = ZONES[c];
        const day = now.toLocaleDateString('en-CA', { timeZone: tz });
        const off = day > today ? ' +1' : day < today ? ' −1' : '';
        const hour = +now.toLocaleString('en-GB', { timeZone: tz, hour: '2-digit', hour12: false });
        return `<li><b class="dw-ico">${icon(hour >= 7 && hour < 19 ? 'sun' : 'moon', 14)}${esc(c)}</b><span class="sp-display">${now.toLocaleTimeString(locale(), { timeZone: tz, hour: '2-digit', minute: '2-digit' })}</span><small class="sp-muted" style="min-width:22px">${off}</small></li>`;
      }).join('')}</ul>`;
    },
  },
};
