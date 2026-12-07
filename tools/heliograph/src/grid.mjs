// Physical key grid (port of Heliograph src/grid.rs). Every character key is
// a hardware scan code, so the same grid serves every xkb layout: the X
// keycode is scan + 8. Two forms: ANSI (one key next to Enter on the top
// row) and ISO (an extra key next to the left Shift, the second one next to
// Enter). Geometry is in CSS pixels.

export const UNIT = 50;
export const GAP = 6;
export const KEY_H = 48;
export const PAD = 14;
export const TOOLBAR_H = 42;
export const UNITS = 15;
export const ROWS = 5;

/** Key kinds. Character keys are { kind: 'char', scan }. */
export const SPECIAL = ['esc', 'backspace', 'tab', 'delete', 'caps', 'enter', 'shift', 'ctrl', 'win', 'alt', 'altgr', 'space', 'left', 'right', 'up', 'down', 'language'];

/** Scan code a key sends (null for keys the keyboard handles itself). */
export function scanOf(key) {
  const k = typeof key === 'string' ? { kind: key } : key;
  switch (k.kind) {
    case 'char': return { code: k.scan, extended: false };
    case 'esc': return { code: 0x01, extended: false };
    case 'backspace': return { code: 0x0e, extended: false };
    case 'tab': return { code: 0x0f, extended: false };
    case 'enter': return { code: 0x1c, extended: false };
    case 'caps': return { code: 0x3a, extended: false };
    case 'space': return { code: 0x39, extended: false };
    case 'delete': return { code: 0x53, extended: true };
    case 'left': return { code: 0x4b, extended: true };
    case 'right': return { code: 0x4d, extended: true };
    case 'up': return { code: 0x48, extended: true };
    case 'down': return { code: 0x50, extended: true };
    case 'shift': return { code: 0x2a, extended: false };
    case 'ctrl': return { code: 0x1d, extended: false };
    case 'alt': return { code: 0x38, extended: false };
    case 'altgr': return { code: 0x38, extended: true };
    case 'win': return { code: 0x5b, extended: true };
    default: return null;
  }
}

/** Window size for the key area (CSS px). */
export function size() {
  const w = 2 * PAD + UNITS * UNIT + (UNITS - 1) * GAP;
  const h = TOOLBAR_H + ROWS * KEY_H + (ROWS - 1) * GAP + PAD;
  return [w, h];
}

const chars = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => [{ kind: 'char', scan: from + i }, 1]);
const k = (kind, units) => [{ kind }, units];

/** Rows of [key, units] for 'ansi' or 'iso'. */
export function rows(form) {
  const iso = form === 'iso';
  const top = [k('esc', 1), [{ kind: 'char', scan: 0x29 }, 1], ...chars(0x02, 0x0d), k('backspace', 1)];
  const upperEnd = iso ? [k('delete', 1.5)] : [[{ kind: 'char', scan: 0x2b }, 1.5]];
  const homeEnd = iso ? [[{ kind: 'char', scan: 0x2b }, 1], k('enter', 1.25)] : [k('enter', 2.25)];
  const lowerStart = iso ? [k('shift', 1.25), [{ kind: 'char', scan: 0x56 }, 1]] : [k('shift', 2.25)];
  const upper = [k('tab', 1.5), ...chars(0x10, 0x1b), ...upperEnd];
  const home = [k('caps', 1.75), ...chars(0x1e, 0x28), ...homeEnd];
  const lower = [...lowerStart, ...chars(0x2c, 0x35), k('up', 1), k('shift', 1.75)];
  const bottom = [k('ctrl', 1.25), k('win', 1), k('alt', 1.25), k('space', 5.75), k('altgr', 1.25), k('left', 1), k('down', 1), k('right', 1), k('language', 1.5)];
  return [top, upper, home, lower, bottom];
}

export const keyWidth = (units) => units * UNIT + (units - 1) * GAP;

/** All keys of a form with their rectangles { x, y, w, h, kind, scan?, units, row }. */
export function keys(form) {
  const out = [];
  rows(form).forEach((row, i) => {
    const y = TOOLBAR_H + i * (KEY_H + GAP);
    let x = PAD;
    for (const [key, units] of row) {
      const w = keyWidth(units);
      out.push({ ...key, x, y, w, h: KEY_H, units, row: i });
      x += w + GAP;
    }
  });
  return out;
}

export function keyAt(list, px, py) {
  return list.findIndex((r) => px >= r.x && py >= r.y && px < r.x + r.w && py < r.y + r.h);
}
