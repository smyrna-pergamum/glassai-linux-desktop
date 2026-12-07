// What each key shows (port of src/labels.rs). A layout comes from the
// backend (xkb): { name, short, keys: { [scan]: { normal, shift, caps,
// shiftcaps, altgr, shiftaltgr } } } where each level is { text, dead }.

function mainLevel(s) {
  if (s.altgr) return s.shift ? 'shiftaltgr' : 'altgr';
  if (s.shift) return s.caps ? 'shiftcaps' : 'shift';
  return s.caps ? 'caps' : 'normal';
}

export const glyph = (layout, scan, level) => layout?.keys?.[scan]?.[level] || null;

/** ISO keyboards have their own key at 0x56; ANSI layouts repeat 0x2B or
 *  (xkb's US layout) just put <> there, so US-style layouts count as ANSI. */
export function formOf(layout) {
  if (!layout) return 'ansi';
  if (/^us\b/.test(layout.name || '')) return 'ansi';
  const iso = glyph(layout, 0x56, 'normal')?.text;
  const other = glyph(layout, 0x2b, 'normal')?.text;
  return iso && iso !== other ? 'iso' : 'ansi';
}

export const hasAltGr = (layout) => Object.values(layout?.keys || {}).some((l) => l.altgr);

/** Labels of one character key: main character plus the small hints. */
export function face(layout, scan, s) {
  const main = glyph(layout, scan, mainLevel(s));
  const normal = glyph(layout, scan, 'normal');
  const caps = glyph(layout, scan, 'caps');
  // A letter's Shift character is just its capital: no hint (i/İ, ı/I too).
  const isCapital = (g) => {
    if (caps && normal && caps.text !== normal.text) return caps.text === g.text;
    if (normal) return normal.text.toUpperCase() === g.text;
    return false;
  };
  const sh = glyph(layout, scan, 'shift');
  const ag = glyph(layout, scan, 'altgr');
  return {
    main,
    shiftHint: sh && !s.shift && !s.altgr && !isCapital(sh) ? sh.text : null,
    altgrHint: ag && !s.altgr ? ag.text : null,
  };
}

/** Next layout in the list, wrapping around (null if current is unknown). */
export function nextLayout(list, current) {
  const i = list.indexOf(current);
  return i < 0 ? null : list[(i + 1) % list.length];
}
