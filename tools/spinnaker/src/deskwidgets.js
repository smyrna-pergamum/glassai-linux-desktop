// Desktop widgets: small themed cards fed by free public APIs that need no
// key (picked from the public-apis catalogue at free-apis.github.io).
// Each type knows its size, how often to refresh, how to load its data and
// how to draw it. Data comes through the backend's allow-listed http_get.
import { esc } from './components.js';
import { icon } from './icons.js';
import { t, lang } from './i18n.js';
import { locale, pad, num, getJSON, head, empty } from './dw-util.js';
import { MORE } from './deskwidgets-more.js';

const CURRENCIES = ['EUR', 'USD', 'TRY', 'GBP', 'CHF', 'JPY', 'CNY', 'SEK', 'NOK', 'PLN', 'CAD', 'AUD'];
const COUNTRIES = ['TR', 'DE', 'AT', 'CH', 'GB', 'US', 'FR', 'NL', 'IT', 'ES'];
const COINS = { bitcoin: 'BTC', ethereum: 'ETH', solana: 'SOL', ripple: 'XRP', cardano: 'ADA', dogecoin: 'DOGE' };
const NASA_TOPICS = ['nebula', 'galaxy', 'earth from space', 'mars', 'saturn', 'apollo', 'hubble', 'aurora from space'];

/** Widget types. size is in logical pixels; every is the refresh interval in minutes. */
export const WIDGETS = {
  calendar: {
    ic: 'calendar-days', size: [300, 280], every: 30,
    load: async () => ({ now: new Date() }),
    render: (d) => {
      const now = d.now;
      const y = now.getFullYear(), m = now.getMonth();
      const first = (new Date(y, m, 1).getDay() + 6) % 7;
      const days = new Date(y, m + 1, 0).getDate();
      const names = [...Array(7)].map((_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(locale(), { weekday: 'narrow' }));
      const cells = [...Array(first).fill(''), ...Array.from({ length: days }, (_, i) => i + 1)];
      return `${head('calendar-days', now.toLocaleDateString(locale(), { month: 'long', year: 'numeric' }))}
        <div class="dw-cal">${names.map((n) => `<i class="sp-muted">${n}</i>`).join('')}
        ${cells.map((c) => `<span class="${c === now.getDate() ? 'today' : ''}">${c}</span>`).join('')}</div>`;
    },
  },
  currency: {
    ic: 'banknote', size: [300, 230], every: 60,
    defaults: () => ({ base: lang() === 'tr' ? 'USD' : 'EUR', to: lang() === 'tr' ? ['TRY', 'EUR', 'GBP'] : ['USD', 'TRY', 'GBP'] }),
    options: { base: CURRENCIES, to: CURRENCIES },
    load: async (o) => getJSON(`https://api.frankfurter.dev/v1/latest?base=${o.base}&symbols=${o.to.filter((c) => c !== o.base).join(',')}`),
    render: (d, o) => `${head('banknote', t('dw.currency'), `<small class="sp-muted">1 ${esc(o.base)}</small>`)}
      <ul class="dw-rows">${Object.entries(d.rates || {}).map(([k, v]) => `<li><b>${esc(k)}</b><span class="sp-display">${num(v, v < 10 ? 4 : 2)}</span></li>`).join('')}</ul>
      <small class="dw-foot sp-muted">ECB · ${esc(d.date || '')}</small>`,
  },
  crypto: {
    ic: 'bitcoin', size: [300, 240], every: 10,
    defaults: () => ({ coins: ['bitcoin', 'ethereum', 'solana'], vs: 'usd' }),
    options: { coins: Object.keys(COINS) },
    load: async (o) => getJSON(`https://api.coingecko.com/api/v3/simple/price?ids=${o.coins.join(',')}&vs_currencies=${o.vs}&include_24hr_change=true`),
    render: (d, o) => `${head('bitcoin', t('dw.crypto'), `<small class="sp-muted">${esc(o.vs.toUpperCase())}</small>`)}
      <ul class="dw-rows">${o.coins.filter((c) => d[c]).map((c) => {
        const ch = d[c][`${o.vs}_24h_change`] || 0;
        return `<li><b>${COINS[c] || esc(c)}</b><span class="sp-display">${num(d[c][o.vs], d[c][o.vs] < 10 ? 4 : 0)}</span><em class="${ch >= 0 ? 'up' : 'down'}">${ch >= 0 ? '+' : ''}${num(ch, 1)}%</em></li>`;
      }).join('')}</ul><small class="dw-foot sp-muted">CoinGecko · 24h</small>`,
  },
  quote: {
    ic: 'quote', size: [340, 210], every: 360,
    load: async () => (await getJSON('https://zenquotes.io/api/today'))[0],
    render: (d) => `${head('quote', t('dw.quote'))}<blockquote class="dw-quote">“${esc(d.q)}”</blockquote><small class="dw-foot sp-muted">— ${esc(d.a)}</small>`,
  },
  onthisday: {
    ic: 'history', size: [360, 300], every: 360,
    load: async () => {
      const n = new Date();
      const l = ['de', 'tr'].includes(lang()) ? lang() : 'en';
      const j = await getJSON(`https://api.wikimedia.org/feed/v1/wikipedia/${l}/onthisday/selected/${pad(n.getMonth() + 1)}/${pad(n.getDate())}`);
      return (j.selected || []).slice(0, 4).map((e) => ({ year: e.year, text: e.text }));
    },
    render: (d) => `${head('history', t('dw.onthisday'))}<ul class="dw-list">${d.map((e) => `<li><b class="sp-accent">${esc(e.year)}</b><span>${esc(e.text)}</span></li>`).join('') || `<li>${esc(t('dw.nothing'))}</li>`}</ul><small class="dw-foot sp-muted">Wikipedia</small>`,
  },
  holidays: {
    ic: 'party-popper', size: [300, 250], every: 720,
    defaults: () => ({ country: { tr: 'TR', de: 'DE' }[lang()] || 'GB' }),
    options: { country: COUNTRIES },
    load: async (o) => (await getJSON(`https://date.nager.at/api/v3/NextPublicHolidays/${o.country}`)).slice(0, 4),
    render: (d, o) => `${head('party-popper', t('dw.holidays'), `<small class="sp-muted">${esc(o.country)}</small>`)}
      <ul class="dw-rows">${d.map((h) => {
        const date = new Date(h.date + 'T12:00');
        const days = Math.ceil((date - new Date()) / 864e5);
        return `<li><span class="dw-ell">${esc(h.localName)}</span><small class="sp-muted">${date.toLocaleDateString(locale(), { day: 'numeric', month: 'short' })} · ${days}${esc(t('dw.daysShort'))}</small></li>`;
      }).join('')}</ul>`,
  },
  quakes: {
    ic: 'activity', size: [340, 270], every: 15,
    load: async () => {
      const j = await getJSON('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson');
      return j.features.slice(0, 5).map((f) => ({ mag: f.properties.mag, place: f.properties.place, time: f.properties.time }));
    },
    render: (d) => `${head('activity', t('dw.quakes'), '<small class="sp-muted">M4.5+ · 24h</small>')}
      <ul class="dw-rows">${d.map((q) => `<li><b class="dw-mag ${q.mag >= 6 ? 'hi' : ''}">${num(q.mag, 1)}</b><span class="dw-ell">${esc(q.place || '')}</span><small class="sp-muted">${new Date(q.time).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}</small></li>`).join('') || `<li>${esc(t('dw.nothing'))}</li>`}</ul>
      <small class="dw-foot sp-muted">USGS</small>`,
  },
  air: {
    ic: 'wind', size: [280, 200], every: 30, needsCity: true,
    load: async (_o, cfg) => {
      const w = cfg.weather;
      if (w?.lat == null) return null;
      const j = await getJSON(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${w.lat}&longitude=${w.lon}&current=european_aqi,pm2_5,pm10`);
      return { ...j.current, city: w.city };
    },
    render: (d) => {
      if (!d) return `${head('wind', t('dw.air'))}${empty(t('island.noWeather'))}`;
      const a = d.european_aqi ?? 0;
      const level = a <= 20 ? 1 : a <= 40 ? 2 : a <= 60 ? 3 : a <= 80 ? 4 : 5;
      return `${head('wind', t('dw.air'), `<small class="sp-muted">${esc(d.city || '')}</small>`)}
        <div class="dw-big"><span class="sp-display">${Math.round(a)}</span><b class="aq aq${level}">${esc(t('dw.aq' + level))}</b></div>
        <small class="dw-foot sp-muted">PM2.5 ${num(d.pm2_5, 1)} · PM10 ${num(d.pm10, 1)} µg/m³</small>`;
    },
  },
  news: {
    ic: 'newspaper', size: [360, 290], every: 30,
    load: async () => {
      const ids = (await getJSON('https://hacker-news.firebaseio.com/v0/topstories.json')).slice(0, 5);
      return Promise.all(ids.map((id) => getJSON(`https://hacker-news.firebaseio.com/v0/item/${id}.json`)));
    },
    render: (d) => `${head('newspaper', t('dw.news'))}<ul class="dw-list">${d.map((s) => `<li><b class="sp-accent">${esc(s.score)}</b><span>${esc(s.title)}</span></li>`).join('')}</ul><small class="dw-foot sp-muted">Hacker News</small>`,
  },
  fact: {
    ic: 'lightbulb', size: [320, 200], every: 360,
    load: async () => getJSON(`https://uselessfacts.jsph.pl/api/v2/facts/today?language=${lang() === 'de' ? 'de' : 'en'}`),
    render: (d) => `${head('lightbulb', t('dw.fact'))}<p class="dw-quote">${esc(d.text)}</p>`,
  },
  nasa: {
    // A slow slideshow: six pictures fade into each other while each one
    // drifts and zooms a little. A new set is picked on every refresh.
    ic: 'telescope', size: [360, 300], every: 240,
    defaults: () => ({ topic: 'nebula' }),
    options: { topic: NASA_TOPICS },
    load: async (o) => {
      const j = await getJSON(`https://images-api.nasa.gov/search?q=${encodeURIComponent(o.topic)}&media_type=image&page_size=80`);
      const items = (j.collection?.items || []).filter((i) => i.links?.[0]?.href);
      if (!items.length) return null;
      const pick = [...items].sort(() => Math.random() - 0.5).slice(0, 6);
      while (pick.length < 6) pick.push(pick[pick.length % items.length] || items[0]);
      return pick.map((it) => ({ img: it.links[0].href.replace(/^http:/, 'https:'), title: it.data?.[0]?.title || '', center: it.data?.[0]?.center || 'NASA' }));
    },
    render: (d) => {
      const list = Array.isArray(d) ? d : d ? [d] : [];
      if (!list.length) return `${head('telescope', t('dw.nasa'))}${empty(t('dw.nothing'))}`;
      return `<div class="dw-slides">${list.map((s, i) => `<div class="dw-slide ${i % 2 ? 'alt' : ''}" style="animation-delay:${i * 8 - 1}s">
        <div class="dw-photo" style="background-image:url('${esc(s.img)}')"></div>
        <div class="dw-caption">${icon('telescope', 14)}<span class="dw-ell">${esc(s.title)}</span><small>${esc(s.center)}</small></div></div>`).join('')}</div>`;
    },
  },
  iss: {
    ic: 'satellite', size: [300, 220], every: 1,
    load: async () => getJSON('https://api.wheretheiss.at/v1/satellites/25544'),
    render: (d) => {
      const lat = `${Math.abs(d.latitude).toFixed(1)}° ${d.latitude >= 0 ? 'N' : 'S'}`;
      const lon = `${Math.abs(d.longitude).toFixed(1)}° ${d.longitude >= 0 ? 'E' : 'W'}`;
      const x = ((d.longitude + 180) / 360) * 100, y = ((90 - d.latitude) / 180) * 100;
      return `${head('satellite', t('dw.iss'), `<small class="sp-muted">${esc(t(d.visibility === 'daylight' ? 'dw.day' : 'dw.night'))}</small>`)}
        <div class="dw-map"><i style="left:${x}%;top:${y}%"></i></div>
        <ul class="dw-rows compact"><li><span>${lat} · ${lon}</span></li><li><small class="sp-muted">${num(d.altitude, 0)} km · ${num(d.velocity, 0)} km/h</small></li></ul>`;
    },
  },
  ...MORE,
};

export const WIDGET_IDS = Object.keys(WIDGETS);

/** Options for a new widget of this type. */
export const defaultOpts = (type) => WIDGETS[type]?.defaults?.() || {};

/** Loads a widget's data; returns {data} or {error}. */
export async function loadWidget(type, opts, cfg) {
  const w = WIDGETS[type];
  if (!w) return { error: 'unknown widget' };
  try { return { data: await w.load({ ...defaultOpts(type), ...opts }, cfg) }; } catch (e) { return { error: String(e?.message || e) }; }
}

/** The widget card. */
export function widgetHTML(type, res, opts = {}) {
  const w = WIDGETS[type];
  if (!w) return '';
  const o = { ...defaultOpts(type), ...opts };
  let body;
  if (!res) body = `${head(w.ic, t('dw.' + type))}<div class="dw-empty"><span class="spin"></span></div>`;
  else if (res.error) body = `${head(w.ic, t('dw.' + type))}${empty(t('dw.offline'))}`;
  else body = w.render(res.data, o);
  return `<div class="dw dw-${type} sp-panel">${body}</div>`;
}
