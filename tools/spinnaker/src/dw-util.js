// Shared helpers for desktop widgets (deskwidgets.js, deskwidgets-more.js).
import { api } from './api.js';
import { esc } from './components.js';
import { icon } from './icons.js';
import { lang } from './i18n.js';

export const locale = () => ({ en: 'en-GB', de: 'de-DE', tr: 'tr-TR' }[lang()] || 'en-GB');
export const pad = (n) => String(n).padStart(2, '0');
export const num = (v, d = 2) => Number(v).toLocaleString(locale(), { minimumFractionDigits: d, maximumFractionDigits: d });

async function getText(url) {
  const text = await api.httpGet(url);
  if (text == null) throw new Error('offline');
  return text;
}

export const getJSON = async (url) => JSON.parse(await getText(url));

/** RSS items as {title, source, link, date}. */
export async function getRSS(url, max = 6) {
  const doc = new DOMParser().parseFromString(await getText(url), 'text/xml');
  return [...doc.querySelectorAll('item')].slice(0, max).map((it) => {
    const source = it.querySelector('source')?.textContent || '';
    let title = it.querySelector('title')?.textContent || '';
    // Google News appends " - Source" to each title.
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -source.length - 3);
    return { title, source, link: it.querySelector('link')?.textContent || '', date: it.querySelector('pubDate')?.textContent || '' };
  });
}

export const head = (ic, title, extra = '') => `<div class="dw-head">${icon(ic, 16)}<b class="sp-display">${esc(title)}</b>${extra}</div>`;
export const empty = (msg) => `<div class="dw-empty sp-muted">${esc(msg)}</div>`;

/** "5 min", "3 h", "2 d" ago, in the UI language. */
export function ago(date) {
  const s = (Date.now() - new Date(date).getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto', style: 'narrow' });
  if (!Number.isFinite(s)) return '';
  if (s < 3600) return rtf.format(-Math.max(1, Math.round(s / 60)), 'minute');
  if (s < 86400) return rtf.format(-Math.round(s / 3600), 'hour');
  return rtf.format(-Math.round(s / 86400), 'day');
}

/** Google News region parameters for the UI language. */
export const gnews = () => ({
  tr: 'hl=tr&gl=TR&ceid=TR:tr',
  de: 'hl=de&gl=DE&ceid=DE:de',
}[lang()] || 'hl=en-GB&gl=GB&ceid=GB:en');
