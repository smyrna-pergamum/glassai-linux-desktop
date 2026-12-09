// Heliograph on-screen keyboard, GlassAI backend.
//
// The Windows app sent scan codes with SendInput and read labels from the
// active HKL. On X11 the keyboard window never takes focus (focusable:false),
// keys are typed into the focused window through XTest (xdotool), and the
// labels come from the current xkb layout: `xkbcomp -xkb $DISPLAY -` (or
// `xmodmap -pke` as a fallback), keycode = scan code + 8.
"use strict";

const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");

const electron = () => require("electron");
const PANEL_H = 88; // GlassAI panel at the bottom of the screen
const WIN_W = 1000;
const WIN_H = 330;

function run(cmd, args, timeout = 4000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, encoding: "utf8", maxBuffer: 8 << 20 }, (err, stdout, stderr) => {
      resolve({ ok: !err, stdout: stdout || "", stderr: stderr || "", missing: !!(err && err.code === "ENOENT") });
    });
  });
}

// ---------------------------------------------------------------------------
// keysyms → characters
// ---------------------------------------------------------------------------
const NAMED = {
  space: " ", exclam: "!", quotedbl: '"', numbersign: "#", dollar: "$", percent: "%", ampersand: "&", apostrophe: "'",
  parenleft: "(", parenright: ")", asterisk: "*", plus: "+", comma: ",", minus: "-", period: ".", slash: "/",
  colon: ":", semicolon: ";", less: "<", equal: "=", greater: ">", question: "?", at: "@", bracketleft: "[",
  backslash: "\\", bracketright: "]", asciicircum: "^", underscore: "_", grave: "`", braceleft: "{", bar: "|",
  braceright: "}", asciitilde: "~", nobreakspace: " ", exclamdown: "¡", cent: "¢", sterling: "£", currency: "¤",
  yen: "¥", brokenbar: "¦", section: "§", diaeresis: "¨", copyright: "©", ordfeminine: "ª", guillemotleft: "«",
  guillemetleft: "«", notsign: "¬", hyphen: "­", registered: "®", macron: "¯", degree: "°", plusminus: "±",
  twosuperior: "²", threesuperior: "³", acute: "´", mu: "µ", paragraph: "¶", periodcentered: "·", cedilla: "¸",
  onesuperior: "¹", masculine: "º", ordmasculine: "º", guillemotright: "»", guillemetright: "»", onequarter: "¼",
  onehalf: "½", threequarters: "¾", questiondown: "¿", multiply: "×", division: "÷", ssharp: "ß",
  Agrave: "À", Aacute: "Á", Acircumflex: "Â", Atilde: "Ã", Adiaeresis: "Ä", Aring: "Å", AE: "Æ", Ccedilla: "Ç",
  Egrave: "È", Eacute: "É", Ecircumflex: "Ê", Ediaeresis: "Ë", Igrave: "Ì", Iacute: "Í", Icircumflex: "Î",
  Idiaeresis: "Ï", ETH: "Ð", Ntilde: "Ñ", Ograve: "Ò", Oacute: "Ó", Ocircumflex: "Ô", Otilde: "Õ", Odiaeresis: "Ö",
  Oslash: "Ø", Ooblique: "Ø", Ugrave: "Ù", Uacute: "Ú", Ucircumflex: "Û", Udiaeresis: "Ü", Yacute: "Ý", THORN: "Þ",
  agrave: "à", aacute: "á", acircumflex: "â", atilde: "ã", adiaeresis: "ä", aring: "å", ae: "æ", ccedilla: "ç",
  egrave: "è", eacute: "é", ecircumflex: "ê", ediaeresis: "ë", igrave: "ì", iacute: "í", icircumflex: "î",
  idiaeresis: "ï", eth: "ð", ntilde: "ñ", ograve: "ò", oacute: "ó", ocircumflex: "ô", otilde: "õ", odiaeresis: "ö",
  oslash: "ø", ooblique: "ø", ugrave: "ù", uacute: "ú", ucircumflex: "û", udiaeresis: "ü", yacute: "ý", thorn: "þ",
  ydiaeresis: "ÿ", gbreve: "ğ", Gbreve: "Ğ", idotless: "ı", Iabovedot: "İ", scedilla: "ş", Scedilla: "Ş",
  lstroke: "ł", Lstroke: "Ł", oe: "œ", OE: "Œ", EuroSign: "€", ellipsis: "…", emdash: "—", endash: "–",
  leftsinglequotemark: "‘", rightsinglequotemark: "’", leftdoublequotemark: "“", rightdoublequotemark: "”",
  singlelowquotemark: "‚", doublelowquotemark: "„", dagger: "†", doubledagger: "‡", trademark: "™",
  leftarrow: "←", rightarrow: "→", uparrow: "↑", downarrow: "↓", dollar_sign: "$", oneeighth: "⅛",
  threeeighths: "⅜", fiveeighths: "⅝", seveneighths: "⅞", breve: "˘", ogonek: "˛", caron: "ˇ", abovedot: "˙",
  doubleacute: "˝", dstroke: "đ", Dstroke: "Đ", zabovedot: "ż", Zabovedot: "Ż", schwa: "ə", SCHWA: "Ə",
  Greek_OMEGA: "Ω", Greek_omega: "ω", Greek_mu: "μ", Greek_pi: "π", Greek_PI: "Π",
  KP_Decimal: ".", KP_Separator: ",", KP_Add: "+", KP_Subtract: "-", KP_Multiply: "*", KP_Divide: "/",
};
const DEAD = {
  dead_grave: "`", dead_acute: "´", dead_circumflex: "^", dead_tilde: "~", dead_perispomeni: "~", dead_macron: "¯",
  dead_breve: "˘", dead_abovedot: "˙", dead_diaeresis: "¨", dead_abovering: "°", dead_doubleacute: "˝",
  dead_caron: "ˇ", dead_cedilla: "¸", dead_ogonek: "˛", dead_iota: "ͅ", dead_belowdot: ".", dead_hook: "̉",
  dead_horn: "̛", dead_stroke: "/", dead_greek: "µ", dead_currency: "¤",
};

/** Keysym name → { text, dead } or null (modifiers, function keys, NoSymbol). */
function keysymToGlyph(name) {
  if (!name || name === "NoSymbol" || name === "VoidSymbol") return null;
  if (DEAD[name]) return { text: DEAD[name], dead: true };
  if (NAMED[name]) return { text: NAMED[name], dead: false };
  if ([...name].length === 1) return { text: name, dead: false };
  let m = /^U([0-9A-Fa-f]{4,6})$/.exec(name);
  if (m) return { text: String.fromCodePoint(parseInt(m[1], 16)), dead: false };
  m = /^0x([0-9A-Fa-f]+)$/.exec(name);
  if (m) {
    const v = parseInt(m[1], 16);
    if (v >= 0x1000000) return { text: String.fromCodePoint(v - 0x1000000), dead: false };
    if ((v >= 0x20 && v <= 0x7e) || (v >= 0xa0 && v <= 0xff)) return { text: String.fromCharCode(v), dead: false };
    return null;
  }
  if (/^KP_\d$/.test(name)) return { text: name.slice(3), dead: false };
  return null;
}

// ---------------------------------------------------------------------------
// layout readers
// ---------------------------------------------------------------------------
/** `setxkbmap -query` → { rules, model, layouts[], variants[], options } */
function parseQuery(text) {
  const out = { rules: "", model: "", layouts: [], variants: [], options: "" };
  for (const line of String(text || "").split("\n")) {
    const m = /^(\w+):\s*(.*)$/.exec(line.trim());
    if (!m) continue;
    const v = m[2].trim();
    if (m[1] === "layout") out.layouts = v.split(",").map((s) => s.trim()).filter(Boolean);
    else if (m[1] === "variant") out.variants = v.split(",").map((s) => s.trim());
    else if (m[1] in out) out[m[1]] = v;
  }
  return out;
}

/** `xmodmap -pke` → { keycode: [level1, level2, level3, level4] } (group 1). */
function parseXmodmap(text) {
  const out = {};
  for (const line of String(text || "").split("\n")) {
    const m = /^\s*keycode\s+(\d+)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    const syms = m[2].trim().split(/\s+/).filter(Boolean);
    if (!syms.length) continue;
    // Core protocol order: G1L1 G1L2 G2L1 G2L2 G1L3 G1L4 …
    out[Number(m[1])] = [syms[0], syms[1], syms[4], syms[5]].map((s) => s || "NoSymbol");
  }
  return out;
}

/** `xkbcomp -xkb $DISPLAY -` → { keycode: [level1..4] } (group 1). */
function parseXkbcomp(text) {
  const src = String(text || "");
  const codes = {};
  const kcSection = /xkb_keycodes[^{]*\{([\s\S]*?)\n\s*\};/.exec(src);
  const kc = kcSection ? kcSection[1] : src;
  for (const m of kc.matchAll(/<([A-Za-z0-9+_-]+)>\s*=\s*(\d+)\s*;/g)) codes[m[1]] = Number(m[2]);
  for (const m of kc.matchAll(/alias\s+<([A-Za-z0-9+_-]+)>\s*=\s*<([A-Za-z0-9+_-]+)>\s*;/g)) {
    if (codes[m[2]] != null && codes[m[1]] == null) codes[m[1]] = codes[m[2]];
  }
  const symSection = /xkb_symbols[^{]*\{([\s\S]*)$/.exec(src);
  const sym = symSection ? symSection[1] : src;
  const out = {};
  for (const m of sym.matchAll(/key\s+<([A-Za-z0-9+_-]+)>\s*\{([\s\S]*?)\};/g)) {
    const code = codes[m[1]];
    if (code == null) continue;
    const body = m[2];
    const g1 = /symbols\[Group1\]\s*=\s*\[([^\]]*)\]/.exec(body) || /^\s*(?:[^[]*?)\[([^\]]*)\]/.exec(body);
    if (!g1) continue;
    const syms = g1[1].split(",").map((s) => s.trim()).filter(Boolean);
    if (!syms.length) continue;
    out[code] = [0, 1, 2, 3].map((i) => syms[i] || "NoSymbol");
  }
  return out;
}

const SHORT = { us: "ENG", gb: "ENG", tr: "TUR", de: "DEU", fr: "FRA", es: "ESP", it: "ITA", ru: "RUS", ua: "UKR", pl: "POL", nl: "NLD", pt: "POR", br: "BRA", se: "SWE", no: "NOR", dk: "DAN", fi: "FIN", ch: "CHE", at: "AUT", gr: "ELL", ar: "ARA", az: "AZE" };

/** Keycode table → layout for the frontend (labels.mjs) plus keysym names. */
function buildLayout(name, table) {
  const keys = {};
  const names = {};
  for (const [codeStr, syms] of Object.entries(table || {})) {
    const scan = Number(codeStr) - 8;
    if (scan < 1 || scan > 0x7f) continue;
    const [n, s, a, sa] = syms.map(keysymToGlyph);
    if (!n && !s && !a) continue;
    // A letter key: both levels are letters (q/Q, ı/I, i/İ), not ß/? or 2/".
    const letter = !!(n && s && !n.dead && !s.dead && /^\p{L}$/u.test(n.text) && /^\p{L}$/u.test(s.text) && n.text !== s.text);
    const levels = {};
    if (n) levels.normal = n;
    if (s || n) levels.shift = s || n;
    if (n) levels.caps = letter ? s : n;
    if (s || n) levels.shiftcaps = letter ? n : s || n;
    if (a && !(n && a.text === n.text && a.dead === n.dead)) levels.altgr = a;
    if (sa && !(s && sa.text === s.text && sa.dead === s.dead) && levels.altgr) levels.shiftaltgr = sa;
    keys[scan] = levels;
    names[scan] = syms;
  }
  const code = String(name || "").split(/[(:]/)[0];
  return { name: String(name || ""), short: SHORT[code] || code.toUpperCase().slice(0, 3) || "?", keys, names };
}

// ---------------------------------------------------------------------------
// typing (XTest through xdotool)
// ---------------------------------------------------------------------------
const SPECIAL_KEYSYM = {
  esc: "Escape", backspace: "BackSpace", tab: "Tab", delete: "Delete", caps: "Caps_Lock", enter: "Return",
  space: "space", left: "Left", right: "Right", up: "Up", down: "Down",
};

/** A tap stroke ({ key, mods }) → xdotool arguments, or null. */
function buildXdotool(stroke, layout) {
  const key = (stroke && stroke.key) || {};
  const mods = (stroke && stroke.mods) || {};
  const prefix = [];
  if (mods.ctrl) prefix.push("ctrl");
  if (mods.alt) prefix.push("alt");
  if (mods.win) prefix.push("super");
  if (mods.shift) prefix.push("shift");
  if (key.kind !== "char") {
    const sym = SPECIAL_KEYSYM[key.kind];
    if (!sym) return null;
    if (mods.altgr) prefix.push("ISO_Level3_Shift");
    return ["key", "--clearmodifiers", [...prefix, sym].join("+")];
  }
  const scan = Number(key.scan);
  const names = (layout && layout.names && layout.names[scan]) || [];
  const levels = (layout && layout.keys && layout.keys[scan]) || {};
  const plain = !mods.ctrl && !mods.alt && !mods.win;
  if (mods.altgr) {
    const g = mods.shift ? levels.shiftaltgr || levels.altgr : levels.altgr;
    if (plain && g && !g.dead) return ["type", "--clearmodifiers", "--", g.text];
    const base = names[0] && names[0] !== "NoSymbol" ? names[0] : null;
    if (!base) return null;
    return ["key", "--clearmodifiers", [...prefix, "ISO_Level3_Shift", base].join("+")];
  }
  const base = names[0] && names[0] !== "NoSymbol" ? names[0] : null;
  if (base) return ["key", "--clearmodifiers", [...prefix, base].join("+")];
  // No keysym known for the key (no layout read yet): type the label.
  const g = mods.shift ? levels.shift : levels.normal;
  if (plain && g && !g.dead) return ["type", "--clearmodifiers", "--", g.text];
  return null;
}

/** Order for `setxkbmap` so that `next` becomes group 1 and none is lost. */
function rotateLayouts(layouts, variants, next) {
  const i = layouts.indexOf(next);
  if (i < 0) return { layouts: [next], variants: [""] };
  const rot = (a) => [...a.slice(i), ...a.slice(0, i)];
  const v = layouts.map((_, j) => (variants && variants[j]) || "");
  return { layouts: rot(layouts), variants: rot(v) };
}

// ---------------------------------------------------------------------------
// settings (<userData>/heliograph.json)
// ---------------------------------------------------------------------------
const DEFAULTS = { theme: "Abyssal Glass", grid: "auto", layouts: [] };
const settingsFile = (ctx) => path.join(ctx.userData, "heliograph.json");

function loadSettings(ctx) {
  try {
    return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(settingsFile(ctx), "utf8")) };
  } catch {
    return { ...DEFAULTS };
  }
}

function saveSettings(ctx, s) {
  fs.mkdirSync(path.dirname(settingsFile(ctx)), { recursive: true });
  fs.writeFileSync(settingsFile(ctx), JSON.stringify(s, null, 2) + "\n");
}

// ---------------------------------------------------------------------------
// state
// ---------------------------------------------------------------------------
let current = null; // last layout read
let missing = {};

async function readLayout() {
  const q = await run("setxkbmap", ["-query"]);
  const query = parseQuery(q.stdout);
  let table = {};
  const display = process.env.DISPLAY || ":0";
  const xkb = await run("xkbcomp", ["-xkb", display, "-"], 6000);
  if (xkb.ok && xkb.stdout) table = parseXkbcomp(xkb.stdout);
  if (!Object.keys(table).length) {
    const xm = await run("xmodmap", ["-pke"]);
    if (xm.ok) table = parseXmodmap(xm.stdout);
    missing.xmodmap = xm.missing;
  }
  missing.setxkbmap = q.missing;
  missing.xkbcomp = xkb.missing;
  const name = query.layouts[0] ? query.layouts[0] + (query.variants[0] ? `(${query.variants[0]})` : "") : "us";
  current = { query, layout: buildLayout(name, table) };
  return current;
}

async function caps() {
  const r = await run("xset", ["q"], 2000);
  const m = /Caps Lock:\s*(on|off)/.exec(r.stdout);
  return !!(m && m[1] === "on");
}

async function state(ctx) {
  const { query, layout } = await readLayout();
  const s = loadSettings(ctx);
  // The language key cycles over the layouts the session has, plus tr/us/de.
  // With several session layouts (Settings → Klavye) only those are cycled.
  const list = query.layouts.length > 1 ? query.layouts : [...new Set([...(s.layouts.length ? s.layouts : []), ...query.layouts, "tr", "us", "de"])];
  if (query.layouts.length < 2 && (!s.layouts.length || list.length !== s.layouts.length)) {
    s.layouts = list;
    saveSettings(ctx, s);
  }
  if (missing.xdotool == null) missing.xdotool = (await run("xdotool", ["version"], 2000)).missing;
  return {
    settings: s,
    layout: { name: layout.name, short: layout.short, keys: layout.keys },
    layouts: list,
    current: query.layouts[0] || "us",
    caps: await caps(),
    missing: Object.keys(missing).filter((k) => missing[k]),
  };
}

function bottomCentre() {
  try {
    const { screen } = electron();
    const b = screen.getPrimaryDisplay().bounds;
    const width = Math.min(WIN_W, b.width - 20);
    return { x: Math.round(b.x + (b.width - width) / 2), y: Math.round(b.y + b.height - PANEL_H - WIN_H - 8), width, height: WIN_H };
  } catch {
    return { width: WIN_W, height: WIN_H };
  }
}

const commands = {
  state: async (_a, ctx) => state(ctx),
  press: async ({ stroke }) => {
    if (!current) await readLayout();
    const args = buildXdotool(stroke, current.layout);
    if (!args) return { sent: false };
    const r = await run("xdotool", args);
    if (r.missing) throw new Error("xdotool yok: sudo apt install xdotool");
    if (!r.ok) throw new Error(r.stderr.trim() || "xdotool hatası");
    return { sent: true, caps: stroke.key && stroke.key.kind === "caps" ? await caps() : undefined };
  },
  next_layout: async (_a, ctx) => {
    const s = loadSettings(ctx);
    const q = parseQuery((await run("setxkbmap", ["-query"])).stdout);
    const list = q.layouts.length > 1 ? q.layouts : s.layouts.length ? s.layouts : [...new Set([...q.layouts, "tr", "us", "de"])];
    const cur = q.layouts[0] || "us";
    const next = list[(list.indexOf(cur) + 1) % list.length] || list[0];
    let args;
    if (q.layouts.length > 1 && q.layouts.includes(next)) {
      const r = rotateLayouts(q.layouts, q.variants, next);
      args = ["-layout", r.layouts.join(","), "-variant", r.variants.join(",")];
    } else args = ["-layout", next];
    const r = await run("setxkbmap", args);
    if (r.missing) throw new Error("setxkbmap yok");
    if (!r.ok) throw new Error(r.stderr.trim() || "setxkbmap hatası");
    return state(ctx);
  },
  set_settings: async ({ theme, grid }, ctx) => {
    const s = loadSettings(ctx);
    if (typeof theme === "string") s.theme = theme;
    if (["auto", "ansi", "iso"].includes(grid)) s.grid = grid;
    saveSettings(ctx, s);
    return s;
  },
  minimize: async (_a, ctx) => ctx.win.minimize(),
  close: async (_a, ctx) => ctx.win.close(),
};

module.exports = {
  commands,
  // Never steals focus; no " · GlassAI" in the title, so Openbox draws no frame.
  get window() {
    return {
      frame: false,
      transparent: true,
      backgroundColor: "#00000000",
      focusable: false,
      alwaysOnTop: true,
      type: "toolbar",
      skipTaskbar: false,
      resizable: true,
      minWidth: 520,
      minHeight: 200,
      title: "Heliograph — Ekran Klavyesi",
      ...bottomCentre(),
    };
  },
  _test: { keysymToGlyph, parseQuery, parseXmodmap, parseXkbcomp, buildLayout, buildXdotool, rotateLayouts },
};
