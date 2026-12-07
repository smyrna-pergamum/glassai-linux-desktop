// Heliograph (on-screen keyboard): xkb parsers, labels, typing, grid data.
// Fixtures are trimmed real outputs from Xwayland (Ubuntu 24.04), so the
// tests run anywhere, also on Windows.   node --test electron/test/
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { pathToFileURL } = require("url");

const hg = require("../tools/heliograph")._test;
const front = (name) => import(pathToFileURL(path.join(__dirname, "..", "..", "tools", "heliograph", "src", name)).href);

const QUERY_TR_US = `rules:      evdev
model:      pc105
layout:     tr,us
variant:    ,
options:    grp:alt_shift_toggle
`;

const XMODMAP_TR = `keycode   9 = Escape NoSymbol Escape
keycode  11 = 2 apostrophe 2 at sterling twosuperior
keycode  24 = q Q q Q at Greek_OMEGA
keycode  31 = idotless I i I icircumflex Icircumflex
keycode  34 = gbreve Gbreve bracketleft braceleft dead_diaeresis dead_abovering
keycode  48 = i Iabovedot apostrophe quotedbl apostrophe dead_caron
keycode  51 = comma semicolon backslash bar grave dead_breve
keycode  94 = less greater less greater bar brokenbar bar brokenbar
keycode  50 = Shift_L NoSymbol Shift_L
keycode 255 =
`;

const XKB_DE = `xkb_keymap {
xkb_keycodes "evdev+aliases(qwertz)" {
    minimum = 8;
    maximum = 255;
    <ESC> = 9;
    <AE02> = 11;
    <AE11> = 20;
    <AE12> = 21;
    <AD01> = 24;
    <AD06> = 29;
    <AB01> = 52;
    <BKSL> = 51;
    <LSGT> = 94;
    alias <AC12> = <BKSL>;
    alias <LatZ> = <AD06>;
};

xkb_types "complete" {
    virtual_modifiers NumLock,Alt,LevelThree;
};

xkb_symbols "pc+de+inet(evdev)" {
    name[Group1]="German";

    key  <ESC> {         [          Escape ] };
    key <AE02> {
        type= "FOUR_LEVEL",
        symbols[Group1]= [               2,        quotedbl,     twosuperior,       oneeighth ]
    };
    key <AE11> {
        type= "FOUR_LEVEL_PLUS_LOCK",
        symbols[Group1]= [          ssharp,        question,       backslash,    questiondown,           U1E9E ]
    };
    key <AE12> {
        type= "FOUR_LEVEL",
        symbols[Group1]= [      dead_acute,      dead_grave,    dead_cedilla,     dead_ogonek ]
    };
    key <AD01> {
        type= "FOUR_LEVEL_SEMIALPHABETIC",
        symbols[Group1]= [               q,               Q,              at,     Greek_OMEGA ]
    };
    key <AD06> {
        type= "FOUR_LEVEL_SEMIALPHABETIC",
        symbols[Group1]= [               z,               Z,       leftarrow,             yen ]
    };
    key <BKSL> {
        type= "FOUR_LEVEL",
        symbols[Group1]= [      numbersign,      apostrophe,    rightsinglequotemark,      dead_breve ]
    };
    key <LSGT> {
        type= "FOUR_LEVEL",
        symbols[Group1]= [            less,         greater,             bar, dead_belowmacron ]
    };
    key <AB01> {         [               y,               Y ] };
};

xkb_geometry "pc(pc105)" {
    row { keys { { <AE02>, "NORM",   1 }, { <AE12>, "NORM",   1 } }; };
};
};
`;

const XKB_US_TR_GROUPS = `xkb_keycodes "evdev" {
    <AD08> = 31;
};
xkb_symbols "pc+tr+us:2" {
    key <AD08> {
        type[group1]= "FOUR_LEVEL_ALPHABETIC",
        type[group2]= "ALPHABETIC",
        symbols[Group1]= [        idotless,               I,     icircumflex,     Icircumflex ],
        symbols[Group2]= [               i,               I ]
    };
};
`;

test("keysym names become characters (Latin-1, Turkish, Unicode, dead keys)", () => {
  assert.deepEqual(hg.keysymToGlyph("q"), { text: "q", dead: false });
  assert.deepEqual(hg.keysymToGlyph("idotless"), { text: "ı", dead: false });
  assert.deepEqual(hg.keysymToGlyph("Iabovedot"), { text: "İ", dead: false });
  assert.deepEqual(hg.keysymToGlyph("gbreve"), { text: "ğ", dead: false });
  assert.deepEqual(hg.keysymToGlyph("ssharp"), { text: "ß", dead: false });
  assert.deepEqual(hg.keysymToGlyph("U1E9E"), { text: "ẞ", dead: false });
  assert.deepEqual(hg.keysymToGlyph("dead_acute"), { text: "´", dead: true });
  assert.deepEqual(hg.keysymToGlyph("0x10020ac"), { text: "€", dead: false });
  assert.equal(hg.keysymToGlyph("NoSymbol"), null);
  assert.equal(hg.keysymToGlyph("Shift_L"), null);
  assert.equal(hg.keysymToGlyph("BackSpace"), null);
});

test("setxkbmap -query lists layouts and variants", () => {
  const q = hg.parseQuery(QUERY_TR_US);
  assert.deepEqual(q.layouts, ["tr", "us"]);
  assert.deepEqual(q.variants, ["", ""]);
  assert.equal(q.model, "pc105");
  assert.equal(q.options, "grp:alt_shift_toggle");
  assert.deepEqual(hg.parseQuery("rules: evdev\nlayout: de\n").variants, []);
});

test("xmodmap -pke gives group 1 levels 1-4 per keycode", () => {
  const t = hg.parseXmodmap(XMODMAP_TR);
  assert.deepEqual(t[24], ["q", "Q", "at", "Greek_OMEGA"]);
  assert.deepEqual(t[31], ["idotless", "I", "icircumflex", "Icircumflex"]);
  assert.deepEqual(t[9], ["Escape", "NoSymbol", "NoSymbol", "NoSymbol"]);
  assert.equal(t[255], undefined);
});

test("xkbcomp -xkb gives group 1 levels through keycode names and aliases", () => {
  const t = hg.parseXkbcomp(XKB_DE);
  assert.deepEqual(t[24], ["q", "Q", "at", "Greek_OMEGA"]);
  assert.deepEqual(t[20], ["ssharp", "question", "backslash", "questiondown"]);
  assert.deepEqual(t[21], ["dead_acute", "dead_grave", "dead_cedilla", "dead_ogonek"]);
  assert.deepEqual(t[52], ["y", "Y", "NoSymbol", "NoSymbol"]);
  assert.deepEqual(t[9], ["Escape", "NoSymbol", "NoSymbol", "NoSymbol"]);
  // only group 1 of a multi-group key
  assert.deepEqual(hg.parseXkbcomp(XKB_US_TR_GROUPS)[31], ["idotless", "I", "icircumflex", "Icircumflex"]);
});

test("Turkish labels: ı/I and i/İ need no shift hint, AltGr hints show", async () => {
  const { face, formOf, hasAltGr } = await front("labels.mjs");
  const tr = hg.buildLayout("tr", hg.parseXmodmap(XMODMAP_TR));
  assert.equal(tr.short, "TUR");
  const none = { shift: false, caps: false, altgr: false };
  const q = face(tr, 0x10, none);
  assert.equal(q.main.text, "q");
  assert.equal(q.shiftHint, null);
  assert.equal(q.altgrHint, "@");
  assert.equal(face(tr, 0x17, none).shiftHint, null); // ı → I
  assert.equal(face(tr, 0x28, none).shiftHint, null); // i → İ
  assert.equal(face(tr, 0x28, { ...none, caps: true }).main.text, "İ");
  assert.equal(face(tr, 0x28, { ...none, shift: true, caps: true }).main.text, "i");
  assert.equal(face(tr, 0x03, none).shiftHint, "'");
  assert.equal(face(tr, 0x10, { ...none, altgr: true }).main.text, "@");
  assert.equal(formOf(tr), "iso");
  assert.ok(hasAltGr(tr));
});

test("German labels: dead keys, ß, ISO form", async () => {
  const { face, formOf } = await front("labels.mjs");
  const de = hg.buildLayout("de", hg.parseXkbcomp(XKB_DE));
  const acute = face(de, 0x0d, { shift: false, caps: false, altgr: false }).main;
  assert.deepEqual(acute, { text: "´", dead: true });
  assert.equal(face(de, 0x0c, { shift: false, caps: false, altgr: false }).main.text, "ß");
  assert.equal(face(de, 0x0c, { shift: false, caps: false, altgr: false }).altgrHint, "\\");
  assert.equal(formOf(de), "iso");
  // US keeps the ANSI grid even though xkb puts <> on the ISO key
  assert.equal(formOf({ name: "us", keys: de.keys }), "ansi");
});

test("typing: xdotool arguments for keys, latched modifiers and AltGr", () => {
  const tr = hg.buildLayout("tr", hg.parseXmodmap(XMODMAP_TR));
  const none = { shift: false, ctrl: false, alt: false, altgr: false, win: false };
  const ch = (scan, mods = {}) => hg.buildXdotool({ key: { kind: "char", scan }, mods: { ...none, ...mods } }, tr);
  assert.deepEqual(ch(0x10), ["key", "--clearmodifiers", "q"]);
  assert.deepEqual(ch(0x10, { shift: true }), ["key", "--clearmodifiers", "shift+q"]);
  assert.deepEqual(ch(0x2e, { ctrl: true }), null); // keycode 54 is not in the fixture
  assert.deepEqual(ch(0x10, { ctrl: true, alt: true }), ["key", "--clearmodifiers", "ctrl+alt+q"]);
  assert.deepEqual(ch(0x10, { altgr: true }), ["type", "--clearmodifiers", "--", "@"]);
  assert.deepEqual(ch(0x1a, { altgr: true }), ["key", "--clearmodifiers", "ISO_Level3_Shift+gbreve"]); // dead ¨
  assert.deepEqual(hg.buildXdotool({ key: { kind: "enter" }, mods: none }), ["key", "--clearmodifiers", "Return"]);
  assert.deepEqual(hg.buildXdotool({ key: { kind: "left" }, mods: { ...none, ctrl: true, shift: true } }), ["key", "--clearmodifiers", "ctrl+shift+Left"]);
  assert.equal(hg.buildXdotool({ key: { kind: "language" }, mods: none }), null);
});

test("language key keeps every layout when it rotates the group list", () => {
  assert.deepEqual(hg.rotateLayouts(["tr", "us", "de"], ["", "intl", ""], "us"), { layouts: ["us", "de", "tr"], variants: ["intl", "", ""] });
  assert.deepEqual(hg.rotateLayouts(["tr"], [], "de"), { layouts: ["de"], variants: [""] });
  return front("labels.mjs").then(({ nextLayout }) => {
    assert.equal(nextLayout(["tr", "us", "de"], "de"), "tr");
    assert.equal(nextLayout(["tr", "us"], "fr"), null);
  });
});

test("grid: every row is 15 units, ISO adds 0x56, rows end at the padding", async () => {
  const g = await front("grid.mjs");
  for (const form of ["ansi", "iso"]) {
    for (const row of g.rows(form)) {
      const units = row.reduce((a, [, u]) => a + u, 0);
      assert.ok(Math.abs(units - g.UNITS) < 1e-6, `${form}: ${units}`);
    }
    const keys = g.keys(form);
    const right = g.size()[0] - g.PAD;
    for (let r = 0; r < g.ROWS; r++) {
      const end = Math.max(...keys.filter((k) => k.row === r).map((k) => k.x + k.w));
      assert.ok(Math.abs(end - right) < 0.5, `${form} row ${r}: ${end}`);
    }
  }
  const count = (form) => g.keys(form).filter((k) => k.kind === "char").length;
  assert.equal(count("ansi"), 47);
  assert.equal(count("iso"), 48);
  assert.ok(g.keys("iso").some((k) => k.scan === 0x56));
  assert.deepEqual(g.size(), [862, 320]);
  const keys = g.keys("ansi");
  const q = keys.findIndex((k) => k.scan === 0x10);
  assert.equal(g.keyAt(keys, keys[q].x + 1, keys[q].y + 1), q);
  assert.equal(g.keyAt(keys, 1, 1), -1);
  assert.deepEqual(g.scanOf("altgr"), { code: 0x38, extended: true });
  assert.equal(g.scanOf("language"), null);
});

test("latching modifiers release after one key; caps and language keep them", async () => {
  const { Keyboard } = await front("keyboard.mjs");
  let kb = new Keyboard();
  let out;
  [kb] = kb.press({ kind: "shift" });
  assert.ok(kb.isLatched("shift"));
  [kb, out] = kb.press({ kind: "char", scan: 0x1e });
  assert.equal(out[0].mods.shift, true);
  assert.equal(kb.mods.shift, false);
  [kb] = kb.press({ kind: "ctrl" });
  [kb] = kb.press({ kind: "ctrl" });
  assert.equal(kb.mods.ctrl, false);
  [kb] = kb.press({ kind: "altgr" });
  assert.equal(kb.showState(false).altgr, true);
  [kb, out] = kb.press({ kind: "caps" });
  assert.equal(kb.mods.altgr, true);
  assert.deepEqual(out[0].mods, { shift: false, ctrl: false, alt: false, altgr: false, win: false });
  [kb, out] = kb.press({ kind: "language" });
  assert.deepEqual(out, [{ type: "next-language" }]);
  assert.equal(kb.mods.altgr, true);
});

test("themes: seven, RGBA → CSS, labels readable", async () => {
  const t = await front("themes.mjs");
  assert.equal(t.THEMES.length, 7);
  assert.equal(t.indexOf(" sonar hud "), 4);
  assert.equal(t.indexOf("nope"), null);
  assert.equal(t.theme(7).name, "Aurora");
  assert.equal(t.css(0x0b192cad), "rgba(11, 25, 44, 0.678)");
  assert.equal(t.css(0xffffffff), "rgba(255, 255, 255, 1)");
  assert.ok(t.isDark(t.THEMES[2]));
  assert.ok(!t.isDark(t.THEMES[0]));
  assert.equal(t.vars(t.THEMES[6])["--hg-active-text"], "rgba(30, 20, 14, 1)");
});
