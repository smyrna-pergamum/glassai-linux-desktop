// Latched modifiers and what a key press sends (port of src/keyboard.rs).
// Pure logic: press() returns the next state and the strokes to send.

export const NO_MODS = Object.freeze({ shift: false, ctrl: false, alt: false, altgr: false, win: false });
const LATCH = { shift: 'shift', ctrl: 'ctrl', alt: 'alt', altgr: 'altgr', win: 'win' };

export const isLatch = (kind) => kind in LATCH;

export class Keyboard {
  constructor(mods = NO_MODS) {
    this.mods = Object.freeze({ ...NO_MODS, ...mods });
  }

  isLatched(kind) {
    return isLatch(kind) && this.mods[kind];
  }

  /** Which level the character keys show. */
  showState(caps) {
    return { shift: this.mods.shift, caps: !!caps, altgr: this.mods.altgr };
  }

  /**
   * @param key { kind, scan? }
   * @returns [Keyboard, strokes] where a stroke is
   *   { type: 'tap', key, mods } or { type: 'next-language' }
   */
  press(key) {
    const kind = key.kind;
    const m = this.mods;
    if (isLatch(kind)) return [new Keyboard({ ...m, [kind]: !m[kind] }), []];
    if (kind === 'language') return [this, [{ type: 'next-language' }]];
    // Caps Lock toggles the real system state; latches stay.
    if (kind === 'caps') return [this, [{ type: 'tap', key: { kind }, mods: { ...NO_MODS } }]];
    return [new Keyboard(), [{ type: 'tap', key: { ...key }, mods: { ...m } }]];
  }
}
