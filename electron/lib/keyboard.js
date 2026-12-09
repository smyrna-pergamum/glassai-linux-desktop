// Keyboard layouts: several XKB layouts at once, a switch shortcut, and the
// active layout for the panel indicator.
//
// XKB (setxkbmap, part of X.Org) does the work; GlassAI only keeps the list.
// The active layout is always kept as group 1: when the user switches with the
// shortcut, the list is rotated so the chosen layout comes first.  Heliograph
// and `setxkbmap -query` then read the active layout directly, and the cycle
// order of the shortcut stays the same.
"use strict";

const fs = require("fs");
const { execFile, spawn } = require("child_process");
const { which, python, agentEnv } = require("./paths");

// Switch shortcuts offered in Settings (XKB grp: options).
const TOGGLES = [
  ["grp:alt_shift_toggle", "Alt + Shift"],
  ["grp:ctrl_shift_toggle", "Ctrl + Shift"],
  ["grp:win_space_toggle", "Super + Boşluk"],
  ["grp:caps_toggle", "Caps Lock"],
  ["grp:shifts_toggle", "İki Shift birlikte"],
  ["", "Kısayol yok (sadece panel)"],
];

// Used when /usr/share/X11/xkb/rules/evdev.lst is missing.
const FALLBACK = [
  ["tr", "Turkish"], ["us", "English (US)"], ["gb", "English (UK)"], ["de", "German"], ["fr", "French"],
  ["es", "Spanish"], ["it", "Italian"], ["ru", "Russian"], ["ua", "Ukrainian"], ["ar", "Arabic"],
  ["gr", "Greek"], ["nl", "Dutch"], ["pl", "Polish"], ["pt", "Portuguese"], ["br", "Portuguese (Brazil)"],
  ["az", "Azerbaijani"], ["ir", "Persian"], ["jp", "Japanese"], ["kr", "Korean"], ["cn", "Chinese"],
];

function run(command, args, timeoutMs = 4000) {
  return new Promise((resolve) => {
    if (!which(command)) return resolve({ ok: false, missing: true, stdout: "", stderr: `${command} yok` });
    execFile(command, args, { timeout: timeoutMs }, (err, stdout, stderr) =>
      resolve({ ok: !err, missing: false, stdout: String(stdout || ""), stderr: String(stderr || "") })
    );
  });
}

/** `setxkbmap -query` → { layouts[], variants[], options[] } */
function parseQuery(text) {
  const get = (key) => {
    const m = new RegExp(`^${key}:\\s*(.*)$`, "m").exec(text || "");
    return m ? m[1].trim() : "";
  };
  const layouts = get("layout").split(",").map((s) => s.trim()).filter(Boolean);
  const variants = get("variant").split(",").map((s) => s.trim());
  const options = get("options").split(",").map((s) => s.trim()).filter(Boolean);
  return { layouts, variants: layouts.map((_, i) => variants[i] || ""), options };
}

/** evdev.lst → { layouts: [{id, name}], variants: { layout: [{id, name}] } } */
function parseRulesList(text) {
  const layouts = [];
  const variants = {};
  let part = "";
  for (const raw of String(text || "").split("\n")) {
    const line = raw.replace(/\s+$/, "");
    const head = /^!\s*(\w+)/.exec(line);
    if (head) {
      part = head[1];
      continue;
    }
    const m = /^\s+(\S+)\s+(.*)$/.exec(line);
    if (!m) continue;
    if (part === "layout") layouts.push({ id: m[1], name: m[2].trim() });
    else if (part === "variant") {
      const v = /^(\S+):\s*(.*)$/.exec(m[2].trim());
      if (v) (variants[v[1]] = variants[v[1]] || []).push({ id: m[1], name: v[2] });
    }
  }
  return { layouts, variants };
}

let catalogCache = null;
function catalog() {
  if (catalogCache) return catalogCache;
  for (const f of ["/usr/share/X11/xkb/rules/evdev.lst", "/usr/share/X11/xkb/rules/base.lst"]) {
    try {
      const c = parseRulesList(fs.readFileSync(f, "utf8"));
      if (c.layouts.length) return (catalogCache = c);
    } catch {
      /* next */
    }
  }
  return (catalogCache = { layouts: FALLBACK.map(([id, name]) => ({ id, name })), variants: {} });
}

function describe(layout, variant) {
  const c = catalog();
  const base = (c.layouts.find((l) => l.id === layout) || {}).name || layout;
  const v = variant ? ((c.variants[layout] || []).find((x) => x.id === variant) || {}).name || `${base} (${variant})` : base;
  return { layout, variant: variant || "", name: v, short: layout.toUpperCase().slice(0, 3) };
}

/** Put entry `i` first, keeping the cycle order. */
function rotate(list, i) {
  if (!list.length) return list;
  const k = ((i % list.length) + list.length) % list.length;
  return [...list.slice(k), ...list.slice(0, k)];
}

/** setxkbmap arguments for a list of {layout, variant} and a grp: shortcut. */
function buildArgs(list, toggle, keepOptions = []) {
  const options = keepOptions.filter((o) => !o.startsWith("grp:"));
  if (toggle && list.length > 1) options.push(toggle);
  const args = ["-layout", list.map((l) => l.layout).join(","), "-variant", list.map((l) => l.variant || "").join(","), "-option", ""];
  for (const o of options) args.push("-option", o);
  return args;
}

/** Sanitise a list coming from the renderer or settings.json. */
function cleanList(list) {
  const ok = (s) => typeof s === "string" && /^[A-Za-z0-9_-]{0,40}$/.test(s);
  const out = [];
  for (const l of Array.isArray(list) ? list : []) {
    if (!l || !ok(l.layout) || !l.layout || !ok(l.variant || "")) continue;
    if (out.some((o) => o.layout === l.layout && (o.variant || "") === (l.variant || ""))) continue;
    out.push({ layout: l.layout, variant: l.variant || "" });
  }
  return out.slice(0, 4); // XKB holds at most 4 groups
}

class Keyboard {
  constructor({ onChange } = {}) {
    this.onChange = onChange || (() => {});
    this.watcher = null;
    this.timer = null;
    this.busy = Promise.resolve();
    this.last = null;
  }

  async state() {
    const q = await run("setxkbmap", ["-query"]);
    if (q.missing) return { available: false, layouts: [], active: null, toggle: "", toggles: TOGGLES };
    const p = parseQuery(q.stdout);
    const layouts = p.layouts.map((l, i) => describe(l, p.variants[i]));
    const toggle = p.options.find((o) => o.startsWith("grp:")) || "";
    this.last = { available: true, layouts, active: layouts[0] || null, toggle, options: p.options, toggles: TOGGLES };
    return this.last;
  }

  /** Apply a full list + shortcut (Settings). */
  apply(list, toggle) {
    return this.serial(async () => {
      const clean = cleanList(list);
      if (!clean.length) throw new Error("En az bir klavye düzeni gerekli");
      if (toggle && !TOGGLES.some(([id]) => id === toggle)) toggle = "";
      const cur = this.last || (await this.state());
      const r = await run("setxkbmap", buildArgs(clean, toggle, cur.options || []));
      if (r.missing) throw new Error("setxkbmap yok (x11-xkb-utils paketini kurun)");
      if (!r.ok) throw new Error(r.stderr.trim() || "setxkbmap hatası");
      this.lock0();
      return this.changed();
    });
  }

  /** Make layout `index` (in the current list) the active one. */
  select(index) {
    return this.serial(async () => {
      const cur = await this.state();
      const n = cur.layouts.length;
      if (n < 2 || !index || index % n === 0) {
        this.lock0();
        return cur;
      }
      const list = rotate(cur.layouts, index);
      const r = await run("setxkbmap", buildArgs(list, cur.toggle, cur.options));
      if (!r.ok) throw new Error(r.stderr.trim() || "setxkbmap hatası");
      this.lock0();
      return this.changed();
    });
  }

  next() {
    return this.select(1);
  }

  serial(fn) {
    const p = this.busy.then(fn, fn);
    this.busy = p.catch(() => {});
    return p;
  }

  async changed() {
    const s = await this.state();
    this.onChange(s);
    return s;
  }

  lock0() {
    if (this.watcher && this.watcher.stdin.writable) this.watcher.stdin.write("lock 0\n");
  }

  /** Follow shortcut switches (python3 + libX11, see glassai/xkbgroup.py). */
  watch() {
    if (this.watcher || process.platform !== "linux" || !process.env.DISPLAY) return;
    const py = python();
    if (!py) return;
    const child = spawn(py, ["-m", "glassai.xkbgroup"], { env: { ...process.env, ...agentEnv() }, stdio: ["pipe", "pipe", "ignore"] });
    this.watcher = child;
    let buf = "";
    child.stdout.on("data", (d) => {
      buf += d;
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        const g = /^group (\d+)$/.exec(line);
        if (g && Number(g[1]) > 0) this.select(Number(g[1])).catch(() => {});
        else if (line === "map") {
          clearTimeout(this.timer);
          this.timer = setTimeout(() => this.changed().catch(() => {}), 150);
        }
      }
    });
    child.on("error", () => {});
    child.on("exit", () => {
      if (this.watcher === child) this.watcher = null;
    });
  }

  stop() {
    if (this.watcher) this.watcher.kill();
    this.watcher = null;
  }
}

module.exports = { Keyboard, TOGGLES, catalog, describe, _test: { parseQuery, parseRulesList, rotate, buildArgs, cleanList } };
