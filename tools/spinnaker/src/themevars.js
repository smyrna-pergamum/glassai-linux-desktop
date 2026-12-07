// Turns a theme into CSS custom properties on an element. Every themed
// surface (dock, island, clock, widgets, previews) reads only these.
import { FONTS } from './themes.js';

export function hexToRgb(hex) {
  const h = (hex || '#000').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h.slice(0, 6), 16) || 0;
  return [n >> 16 & 255, n >> 8 & 255, n & 255];
}

export function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/** Text color that reads on the given background. */
export const onColor = (bg) => (luminance(bg) > 0.4 ? '#111111' : '#ffffff');

export function themeVars(t) {
  const [sr, sg, sb] = hexToRgb(t.c.surface);
  const [ar, ag, ab] = hexToRgb(t.c.accent);
  return {
    '--bg': t.c.bg,
    '--surface': t.c.surface,
    '--surface-rgb': `${sr},${sg},${sb}`,
    '--surface-a': `rgba(${sr},${sg},${sb},${t.alpha})`,
    '--text': t.c.text,
    '--muted': t.c.muted,
    '--accent': t.c.accent,
    '--accent-rgb': `${ar},${ag},${ab}`,
    '--accent2': t.c.accent2,
    '--on-accent': onColor(t.c.accent),
    '--border': t.c.border,
    '--radius': `${t.radius}px`,
    '--blur': `${t.blur}px`,
    '--bw': `${t.bw}px`,
    '--font-display': FONTS[t.font.display] || FONTS.inter,
    '--font-body': FONTS[t.font.body] || FONTS.inter,
  };
}

export function applyTheme(el, t) {
  const v = themeVars(t);
  for (const k in v) el.style.setProperty(k, v[k]);
  el.dataset.fx = t.fx;
  el.dataset.dark = t.dark ? '1' : '0';
  el.dataset.theme = t.id;
}
