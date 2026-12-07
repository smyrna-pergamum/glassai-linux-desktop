// The seven Heliograph themes (port of src/theme.rs). Colours were
// 0xRRGGBBAA u32 in Rust and stay so here; css() turns them into rgba().

const base = (name) => ({
  name, bg: 0, blur: false, border: 0, borderW: 1, key: 0, mod: 0, hover: 0, active: 0, activeText: 0,
  keyBorder: 0, radius: 6, glow: null, drop: null, text: 0, sub: 0, accent: 0, brackets: false,
});

export const THEMES = [
  { ...base('Aurora'), bg: 0xF3F3F3D9, blur: true, border: 0x0000001A, key: 0xFFFFFFC0, mod: 0xFFFFFF66,
    hover: 0xFFFFFFF0, active: 0x0067C040, keyBorder: 0x00000012, radius: 6, text: 0x1B1B1BFF, sub: 0x5C5C5CFF, accent: 0x0067C0FF },
  { ...base('Luna'), bg: 0xAEC0DAFF, border: 0x003C74FF, key: 0xFFFFFFFF, mod: 0xD8E0EEFF, hover: 0xE8EEF8FF,
    active: 0x9FB8DCFF, keyBorder: 0x7A96C2FF, radius: 4, text: 0x101828FF, sub: 0x003C74FF, accent: 0x2F6FB8FF },
  { ...base('Abyssal Glass'), bg: 0x0B192CAD, blur: true, border: 0x64D2FF38, key: 0xFFFFFF14, mod: 0x0F26428C,
    hover: 0x64D2FF38, active: 0x38BDF873, keyBorder: 0xFFFFFF1F, radius: 8, text: 0xF0F9FFFF, sub: 0x7DD3FCFF, accent: 0x38BDF8FF },
  { ...base('Daylight Chart'), bg: 0xE2E8F0FF, border: 0xCBD5E1FF, key: 0xFFFFFFFF, mod: 0xF1F5F9FF, hover: 0xF8FAFCFF,
    active: 0xCBD5E1FF, keyBorder: 0xCBD5E1FF, radius: 4, text: 0x0F172AFF, sub: 0x64748BFF, accent: 0x0284C7FF },
  { ...base('Sonar HUD'), bg: 0x040F16F0, blur: true, border: 0x00FFC373, key: 0x00FFC308, mod: 0x00FFC314,
    hover: 0x00FFC329, active: 0x00FFC352, keyBorder: 0x00FFC38C, radius: 5, glow: 0x00FFC32E, text: 0x5EEAD4FF,
    sub: 0x14B8A6FF, accent: 0x00FFC3FF, brackets: true },
  { ...base('Night Watch'), bg: 0x120406F2, blur: true, border: 0xEF444459, key: 0x7F1D1D2E, mod: 0x450A0A73,
    hover: 0xEF444440, active: 0xEF444480, keyBorder: 0xF8717140, radius: 6, text: 0xFCA5A5FF, sub: 0xEF4444FF, accent: 0xF87171FF },
  { ...base('Brass & Teak'), bg: 0x261A12FF, border: 0xB48A3EFF, borderW: 2, key: 0x36251AFF, mod: 0x1E140EFF,
    hover: 0x4A3324FF, active: 0xB48A3EFF, activeText: 0x1E140EFF, keyBorder: 0xD4AF3773, radius: 7,
    drop: 0x140D09FF, text: 0xF5DEB3FF, sub: 0xD4AF37FF, accent: 0xEAB308FF },
];

export const theme = (i) => THEMES[((i % THEMES.length) + THEMES.length) % THEMES.length];

export function indexOf(name) {
  const wanted = String(name || '').trim().toLowerCase();
  const i = THEMES.findIndex((t) => t.name.toLowerCase() === wanted);
  return i < 0 ? null : i;
}

/** 0xRRGGBBAA → [r, g, b, a] with a in 0..1 */
export function rgba(c) {
  c >>>= 0;
  return [(c >>> 24) & 255, (c >>> 16) & 255, (c >>> 8) & 255, (c & 255) / 255];
}

/** 0xRRGGBBAA → CSS rgba() */
export function css(c) {
  const [r, g, b, a] = rgba(c);
  return `rgba(${r}, ${g}, ${b}, ${Number(a.toFixed(3))})`;
}

export const onActive = (t) => (t.activeText ? t.activeText : t.text);

/** WCAG relative luminance of an opaque colour. */
export function luminance(c) {
  const [r, g, b] = rgba(c).map((v) => v / 255);
  const ch = (s) => (s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4);
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}

export const isDark = (t) => luminance(t.text) > luminance(t.bg);

/** CSS custom properties for a theme. */
export function vars(t) {
  return {
    '--hg-bg': css(t.bg),
    '--hg-border': css(t.border),
    '--hg-border-w': `${t.borderW}px`,
    '--hg-key': css(t.key),
    '--hg-mod': css(t.mod),
    '--hg-hover': css(t.hover),
    '--hg-active': css(t.active),
    '--hg-active-text': css(onActive(t)),
    '--hg-key-border': css(t.keyBorder),
    '--hg-radius': `${t.radius}px`,
    '--hg-glow': t.glow ? `0 0 6px ${css(t.glow)}, 0 0 1px ${css(t.glow)}` : 'none',
    '--hg-drop': t.drop ? `0 3px 0 ${css(t.drop)}` : 'none',
    '--hg-text': css(t.text),
    '--hg-sub': css(t.sub),
    '--hg-accent': css(t.accent),
    '--hg-blur': t.blur ? '18px' : '0px',
  };
}
