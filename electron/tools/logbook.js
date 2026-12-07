// Logbook — dconf / GSettings editor (Linux backend of the Logbook Registry Editor port).
//
// Hives: the top-level dconf directories (`dconf list /` → /org/, /com/, /ca/ …) plus one
// "GlassAI" hive that edits GlassAI's own settings.json through ctx.settings()/saveSettings.
// Paths: dconf directories are `/a/b/` (leading + trailing slash); GlassAI paths are
// `glassai:/ai/providers/`.  Values are GVariant text, exactly what `dconf read` prints.
//
// Every change runs the original app's safety chain:
//   validate → protection rules → backup (dconf dump → file) → write (dconf write/reset) → JSONL audit
// Backups are restored with `dconf load`.  Nothing here needs root.
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");

// ───────────────────────────── GVariant text (port of src-tauri/src/gvariant.rs) ─────────────────────────────

/** Kinds the editor offers for new values. */
const KINDS = ["string", "boolean", "int32", "uint32", "int64", "double", "gvariant"];

const INT_RE = /^[+-]?\d+$/;
const FLOAT_RE = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
const isFloatText = (t) => FLOAT_RE.test(t) || /^[+-]?(inf|infinity|nan)$/i.test(t);
const I64_MIN = -(2n ** 63n);
const I64_MAX = 2n ** 63n - 1n;

/** Best-effort type name for GVariant text, for display only. */
function inferKind(v) {
  const t = String(v).trim();
  if (t === "true" || t === "false") return "boolean";
  if (t.length >= 2 && ((t[0] === "'" && t.endsWith("'")) || (t[0] === '"' && t.endsWith('"')))) return "string";
  for (const [p, k] of [["uint32 ", "uint32"], ["int64 ", "int64"], ["uint64 ", "uint64"], ["int16 ", "int16"], ["uint16 ", "uint16"], ["byte ", "byte"], ["objectpath ", "objectpath"]]) {
    if (t.startsWith(p)) return k;
  }
  if (INT_RE.test(t)) {
    const n = BigInt(t);
    if (n >= I64_MIN && n <= I64_MAX) return "int32";
  }
  if (isFloatText(t)) return "double";
  if (t.startsWith("@as") || t.startsWith("['") || t.startsWith('["')) return "string[]";
  if (t.startsWith("[") || t.startsWith("@a")) return "array";
  if (t.startsWith("(")) return "tuple";
  if (t.startsWith("{")) return "dict";
  if (t.startsWith("<")) return "variant";
  return "gvariant";
}

/** Quote text as a GVariant string literal. */
function quote(s) {
  return `'${String(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}

/** Reverse of quote() for display and editing; null if `v` is not one simple string literal. */
function unquote(v) {
  const t = String(v).trim();
  const q = t[0];
  if ((q !== "'" && q !== '"') || t.length < 2 || !t.endsWith(q)) return null;
  const inner = t.slice(1, -1);
  let out = "";
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (c === "\\") {
      i++;
      if (i >= inner.length) return null;
      const e = inner[i];
      out += e === "n" ? "\n" : e === "t" ? "\t" : e;
    } else if (c === q) {
      return null; // an unescaped quote means this is not a single literal
    } else out += c;
  }
  return out;
}

/** Value JSON for the UI. Strings are edited without quotes; everything else as GVariant text. */
function valueJson(name, gv) {
  const kind = inferKind(gv);
  const u = kind === "string" ? unquote(gv) : null;
  return { name, kind, data: u === null ? gv : u, display: gv, size: Buffer.byteLength(gv), binary: false };
}

function parseIntIn(t, min, max, msg) {
  if (!INT_RE.test(t)) throw new Error(msg);
  const n = BigInt(t);
  if (n < min || n > max) throw new Error(msg);
  return n.toString();
}

/**
 * Turn editor text into GVariant text for `kind`, validating simple types.
 * A leading space is added to values that start with `-`, so the CLI never reads them as options.
 */
function parseInput(kind, text) {
  text = String(text ?? "");
  const t = text.trim();
  let gv;
  switch (kind) {
    case "string":
      if (text.includes("\0")) throw new Error("Strings cannot contain NUL");
      gv = quote(text);
      break;
    case "boolean": {
      const l = t.toLowerCase();
      if (["true", "1", "yes", "on"].includes(l)) gv = "true";
      else if (["false", "0", "no", "off"].includes(l)) gv = "false";
      else throw new Error("A boolean must be true or false");
      break;
    }
    case "int32":
      gv = parseIntIn(t, -(2n ** 31n), 2n ** 31n - 1n, `“${t}” is not a 32-bit integer`);
      break;
    case "uint32":
      gv = `uint32 ${parseIntIn(t.replace(/^\+/, ""), 0n, 2n ** 32n - 1n, `“${t}” is not an unsigned 32-bit integer`)}`;
      break;
    case "int64":
      gv = `int64 ${parseIntIn(t, I64_MIN, I64_MAX, `“${t}” is not a 64-bit integer`)}`;
      break;
    case "uint64":
      gv = `uint64 ${parseIntIn(t.replace(/^\+/, ""), 0n, 2n ** 64n - 1n, `“${t}” is not an unsigned 64-bit integer`)}`;
      break;
    case "double": {
      if (!isFloatText(t)) throw new Error(`“${t}” is not a number`);
      const f = Number(t.replace(/^\+/, ""));
      if (!Number.isFinite(f)) throw new Error("The number must be finite");
      const s = String(f);
      gv = s.includes(".") || s.includes("e") ? s : `${s}.0`;
      break;
    }
    default:
      if (!t) throw new Error("Enter a GVariant value, e.g. 'text', 42, true or ['a', 'b']");
      if (t.includes("\0") || t.includes("\n")) throw new Error("GVariant text must be a single line");
      checkBalanced(t);
      gv = t;
  }
  return gv.startsWith("-") ? ` ${gv}` : gv;
}

/** Cheap structural check so obviously broken text is caught before dconf sees it. */
function checkBalanced(t) {
  const stack = [];
  let q = null;
  let esc = false;
  const pairs = { "]": "[", ")": "(", "}": "{", ">": "<" };
  for (const c of t) {
    if (q) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === q) q = null;
      continue;
    }
    if (c === "'" || c === '"') q = c;
    else if ("[({<".includes(c)) stack.push(c);
    else if (pairs[c]) {
      if (stack.pop() !== pairs[c]) throw new Error("Unbalanced brackets");
    }
  }
  if (q) throw new Error("Unterminated string");
  if (stack.length) throw new Error("Unbalanced brackets");
}

/**
 * Parse `dconf dump` output: `[section]` headers (relative paths, `/` = the dumped dir) and
 * `key=value` lines.  Returns { sections: [[section, [[key, value], …]], …], errors: [{line, message}] }.
 */
function parseKeyfile(text) {
  const sections = [];
  const errors = [];
  String(text ?? "")
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .forEach((line, i) => {
      const l = line.replace(/\s+$/, "");
      if (!l.trim() || l.startsWith("#") || l.startsWith(";")) return;
      if (l.startsWith("[") && l.endsWith("]")) {
        sections.push([l.slice(1, -1), []]);
        return;
      }
      const eq = l.indexOf("=");
      if (eq <= 0) {
        errors.push({ line: i + 1, message: `Not a key=value line: ${l.slice(0, 80)}` });
        return;
      }
      if (!sections.length) {
        errors.push({ line: i + 1, message: "Value before the first [section]" });
        return;
      }
      sections[sections.length - 1][1].push([l.slice(0, eq), l.slice(eq + 1)]);
    });
  return { sections, errors };
}

/** Serialise sections back to dconf keyfile text (inverse of parseKeyfile). */
function formatKeyfile(sections) {
  return sections.map(([sec, kv]) => `[${sec}]\n${kv.map(([k, v]) => `${k}=${v}`).join("\n")}\n`).join("\n");
}

/** One dconf path segment or key name. */
function checkSegment(s) {
  if (!s || s.length > 255 || !/^[A-Za-z0-9._-]+$/.test(s) || /^\.+$/.test(s)) throw new Error(`“${s}” is not a valid dconf name (letters, digits, - _ . only)`);
}

/** dconf directory path: `/a/b/` (leading and trailing slash, safe segments). */
function checkDir(p) {
  if (!p.startsWith("/") || !p.endsWith("/") || p.includes("//")) throw new Error(`Invalid dconf directory “${p}”`);
  p.split("/").filter(Boolean).forEach(checkSegment);
}

/**
 * Small GVariant text → JS value parser (strings, numbers, booleans, arrays, tuples, dicts,
 * variants, `nothing`, type annotations such as `uint32 5` or `@as []`).  Used to write the
 * GlassAI hive (settings.json) and in the round-trip tests.  Throws on anything else.
 */
function parseGVariant(text) {
  const s = String(text);
  let i = 0;
  const ws = () => {
    while (i < s.length && /\s/.test(s[i])) i++;
  };
  const fail = (m) => {
    throw new Error(`GVariant: ${m} at ${i}`);
  };
  const value = () => {
    ws();
    if (s[i] === "@") {
      // type annotation: @as, @a{sv}, @ms … — skip the type string
      i++;
      let depth = 0;
      while (i < s.length && (depth > 0 || !/\s/.test(s[i]))) {
        if ("({".includes(s[i])) depth++;
        if (")}".includes(s[i])) depth--;
        i++;
      }
      return value();
    }
    const word = /^(uint32|int32|int64|uint64|int16|uint16|byte|double|objectpath|signature|string|boolean)\s+/.exec(s.slice(i));
    if (word) {
      i += word[0].length;
      return value();
    }
    const c = s[i];
    if (c === "'" || c === '"') {
      let out = "";
      i++;
      while (i < s.length && s[i] !== c) {
        if (s[i] === "\\") {
          i++;
          const e = s[i];
          out += e === "n" ? "\n" : e === "t" ? "\t" : e;
        } else out += s[i];
        i++;
      }
      if (s[i] !== c) fail("unterminated string");
      i++;
      return out;
    }
    if (c === "[" || c === "(") {
      const close = c === "[" ? "]" : ")";
      i++;
      const arr = [];
      ws();
      if (s[i] === close) {
        i++;
        return arr;
      }
      for (;;) {
        arr.push(value());
        ws();
        if (s[i] === ",") {
          i++;
          ws();
          if (s[i] === close) {
            i++;
            return arr;
          }
          continue;
        }
        if (s[i] === close) {
          i++;
          return arr;
        }
        fail(`expected , or ${close}`);
      }
    }
    if (c === "{") {
      i++;
      const obj = {};
      ws();
      if (s[i] === "}") {
        i++;
        return obj;
      }
      for (;;) {
        const k = value();
        ws();
        if (s[i] !== ":") fail("expected :");
        i++;
        obj[String(k)] = value();
        ws();
        if (s[i] === ",") {
          i++;
          continue;
        }
        if (s[i] === "}") {
          i++;
          return obj;
        }
        fail("expected , or }");
      }
    }
    if (c === "<") {
      i++;
      const v = value();
      ws();
      if (s[i] !== ">") fail("expected >");
      i++;
      return v;
    }
    const m = /^(true|false|nothing|just\s+|[+-]?(?:0x[0-9a-fA-F]+|\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?|inf|nan))/.exec(s.slice(i));
    if (!m) fail("unexpected token");
    i += m[0].length;
    if (m[0] === "true") return true;
    if (m[0] === "false") return false;
    if (m[0] === "nothing") return null;
    if (m[0].startsWith("just")) return value();
    return Number(m[0]);
  };
  const v = value();
  ws();
  if (i !== s.length) fail("trailing text");
  return v;
}

/** JS (JSON) value → GVariant text, the inverse of parseGVariant for JSON-shaped data. */
function formatGVariant(v) {
  if (v === null || v === undefined) return "@ms nothing";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "string") return quote(v);
  if (typeof v === "number") {
    if (Number.isInteger(v)) return v >= -(2 ** 31) && v < 2 ** 31 ? String(v) : `int64 ${v}`;
    const s = String(v);
    return s.includes(".") || s.includes("e") ? s : `${s}.0`;
  }
  if (Array.isArray(v)) {
    if (!v.length) return "@as []";
    return `[${v.map(formatGVariant).join(", ")}]`;
  }
  if (typeof v === "object") {
    const e = Object.entries(v);
    if (!e.length) return "@a{sv} {}";
    return `{${e.map(([k, x]) => `${quote(k)}: <${formatGVariant(x)}>`).join(", ")}}`;
  }
  return quote(String(v));
}

/** Editor text of `kind` → JSON value for the GlassAI hive. */
function inputToJson(kind, text) {
  const gv = parseInput(kind, text).trim();
  switch (kind) {
    case "string":
      return String(text);
    case "boolean":
      return gv === "true";
    case "int32":
    case "double":
      return Number(gv);
    case "uint32":
    case "int64":
    case "uint64": {
      const n = Number(gv.split(/\s+/).pop());
      if (!Number.isSafeInteger(n)) throw new Error("Number is too large for settings.json");
      return n;
    }
    default:
      return parseGVariant(gv);
  }
}

// ───────────────────────────── Protection rules ─────────────────────────────

/** dconf areas where a wrong value can lock the user out of the session or the screen. */
const CRITICAL_DCONF = [
  "/org/gnome/desktop/lockdown/",
  "/org/gnome/desktop/screensaver/",
  "/org/gnome/desktop/session/",
  "/org/gnome/login-screen/",
  "/org/gnome/desktop/a11y/",
  "/org/gnome/settings-daemon/plugins/power/",
  "/org/gnome/settings-daemon/plugins/media-keys/",
  "/org/gnome/mutter/",
  "/org/gnome/shell/",
  "/org/gnome/system/",
  "/system/",
];
/** GlassAI settings that start programs or decide what the system agent may do. */
const CRITICAL_GLASSAI = ["/agent/", "/ai/mcp/", "/ai/providers/", "/models/"];
const SECRET_RE = /(api_key|apikey|token|secret|password|passwd)/i;

const GLASSAI = "glassai:";
const isGlass = (p) => String(p).startsWith(GLASSAI);

/** Normalise a user-typed path. dconf: `/a/b/`; GlassAI: `glassai:/a/b/`. */
function canonical(p) {
  let s = String(p ?? "").trim();
  if (!s) throw new Error("Empty path");
  if (/^glassai(:|$)/i.test(s)) {
    let rest = s.replace(/^glassai:?/i, "").replace(/\/+/g, "/");
    if (!rest.startsWith("/")) rest = `/${rest}`;
    if (!rest.endsWith("/")) rest += "/";
    rest.split("/").filter(Boolean).forEach((seg) => {
      if (!/^[A-Za-z0-9._-]{1,128}$/.test(seg) || /^\.+$/.test(seg)) throw new Error(`“${seg}” is not a valid settings name`);
    });
    return GLASSAI + rest;
  }
  s = s.replace(/\/+/g, "/");
  if (!s.startsWith("/")) s = `/${s}`;
  if (!s.endsWith("/")) s += "/";
  checkDir(s);
  return s;
}

function isCritical(canon) {
  if (isGlass(canon)) {
    const rest = canon.slice(GLASSAI.length);
    return CRITICAL_GLASSAI.some((c) => rest.startsWith(c));
  }
  return CRITICAL_DCONF.some((c) => canon.startsWith(c));
}

function checkGuard(canon, confirmCritical) {
  if (canon === "/") throw new Error("Values cannot be written to the dconf root");
  if (isCritical(canon) && !confirmCritical) {
    throw new Error(
      isGlass(canon)
        ? `CONFIRM_CRITICAL: ${canon} controls which programs GlassAI starts or what its system agent may do.`
        : `CONFIRM_CRITICAL: ${canon} is a session-critical area. A wrong value here can lock the screen, break sign-in or the desktop shell.`,
    );
  }
}

// ───────────────────────────── Process helpers ─────────────────────────────

function run(cmd, args, { input, timeout = 15000 } = {}) {
  return new Promise((resolve) => {
    const child = execFile(cmd, args, { timeout, maxBuffer: 64 * 1024 * 1024, encoding: "utf8" }, (err, stdout, stderr) => {
      resolve({
        code: err ? (typeof err.code === "number" ? err.code : -1) : 0,
        missing: !!err && err.code === "ENOENT",
        stdout: stdout || "",
        stderr: (stderr || (err && err.code !== undefined && typeof err.code !== "number" ? err.message : "")).trim(),
      });
    });
    if (input !== undefined && child.stdin) child.stdin.end(input);
  });
}

let dconfState = null; // { ok, message }
async function dconfAvailable(force = false) {
  if (dconfState && !force) return dconfState;
  const r = await run("dconf", ["list", "/"], { timeout: 8000 });
  dconfState = r.missing
    ? { ok: false, message: "dconf yok — the dconf command was not found. Install it with: sudo apt install dconf-cli" }
    : r.code !== 0
      ? { ok: false, message: `dconf yok — dconf failed: ${r.stderr || `exit ${r.code}`}` }
      : { ok: true, message: "" };
  return dconfState;
}
async function needDconf() {
  const s = await dconfAvailable();
  if (!s.ok) throw new Error(`DCONF_MISSING: ${s.message}`);
}
async function dconf(args, opts) {
  const r = await run("dconf", args, opts);
  if (r.missing) {
    dconfState = null;
    throw new Error("DCONF_MISSING: dconf yok — install dconf-cli");
  }
  if (r.code !== 0) throw new Error(`dconf ${args[0]} failed: ${r.stderr || `exit ${r.code}`}`);
  return r.stdout;
}

// ───────────────────────────── Data folder, backups, audit (port of safety.rs) ─────────────────────────────

const dataDir = (ctx) => path.join(ctx.userData || path.join(os.homedir(), ".config", "glassai-desktop"), "logbook");
const backupsDir = (ctx) => path.join(dataDir(ctx), "backups");
const now = () => Math.floor(Date.now() / 1000);

/** UTC YYYYMMDD-HHMMSS */
function stamp(secs) {
  return new Date(secs * 1000).toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
}

/** Keep a file name portable: letters, digits, . - _ ; everything else becomes _. */
function sanitize(name, max) {
  let s = String(name).replace(/[^A-Za-z0-9._-]/g, "_").replace(/^[._]+|[._]+$/g, "");
  s = s.slice(0, max);
  return s || "unnamed";
}

function backupPath(ctx, what, ext) {
  const dir = backupsDir(ctx);
  fs.mkdirSync(dir, { recursive: true });
  const base = `${stamp(now())}-${sanitize(what, 90)}`;
  let p = path.join(dir, `${base}.${ext}`);
  for (let n = 2; fs.existsSync(p); n++) p = path.join(dir, `${base}-${n}.${ext}`);
  return p;
}

/** Only a bare file name inside the backup folder is accepted. */
function resolveBackup(ctx, file) {
  file = String(file ?? "");
  if (!file || /[/\\:]/.test(file) || file.includes("..")) throw new Error("Invalid backup file name");
  const p = path.join(backupsDir(ctx), file);
  if (!fs.existsSync(p) || !fs.statSync(p).isFile()) throw new Error(`Backup ${file} not found`);
  return p;
}

function listBackups(ctx) {
  let names = [];
  try {
    names = fs.readdirSync(backupsDir(ctx));
  } catch {
    return [];
  }
  return names
    .map((file) => {
      try {
        const st = fs.statSync(path.join(backupsDir(ctx), file));
        return st.isFile() ? { file, size: st.size, ts: Math.floor(st.mtimeMs / 1000) } : null;
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => (a.file < b.file ? 1 : -1));
}

const userName = () => {
  try {
    return os.userInfo().username;
  } catch {
    return process.env.USER || "";
  }
};
const elevated = () => typeof process.getuid === "function" && process.getuid() === 0;

/** Append one JSONL line. Data values are truncated so the log never holds large secrets. */
function audit(ctx, action, args, ok, message) {
  try {
    fs.mkdirSync(dataDir(ctx), { recursive: true });
    const safe = { ...args };
    for (const k of ["data", "text"]) if (typeof safe[k] === "string" && [...safe[k]].length > 120) safe[k] = `${[...safe[k]].slice(0, 120).join("")}…`;
    const line = JSON.stringify({ ts: now(), action, args: safe, ok, message, elevated: elevated(), user: userName() });
    fs.appendFileSync(path.join(dataDir(ctx), "audit.log"), `${line}\n`);
  } catch {
    /* the audit log must never break the change itself */
  }
}

function readAudit(ctx, limit) {
  let text = "";
  try {
    text = fs.readFileSync(path.join(dataDir(ctx), "audit.log"), "utf8");
  } catch {
    return [];
  }
  const rows = [];
  for (const l of text.split("\n")) {
    try {
      if (l.trim()) rows.push(JSON.parse(l));
    } catch {
      /* skip */
    }
  }
  return rows.reverse().slice(0, limit);
}

// ───────────────────────────── dconf hive ─────────────────────────────

async function dconfHives() {
  const s = await dconfAvailable();
  if (!s.ok) return [];
  const out = await dconf(["list", "/"]).catch(() => "");
  const dirs = out.split("\n").filter((l) => l.endsWith("/")).map((l) => `/${l}`);
  return dirs.length ? dirs : ["/org/"];
}

async function dconfReadDir(canon) {
  await needDconf();
  const listing = await dconf(["list", canon]);
  const names = listing.split("\n").filter(Boolean);
  const subkeys = names.filter((n) => n.endsWith("/")).map((n) => n.slice(0, -1));
  const keys = names.filter((n) => !n.endsWith("/"));
  // one `dconf dump` gives every value of this directory (section [/]) in a single process
  const values = new Map();
  const errors = [];
  if (keys.length) {
    const { sections } = parseKeyfile(await dconf(["dump", canon]));
    for (const [sec, kv] of sections) if (sec === "/") for (const [k, v] of kv) values.set(k, v);
    for (const k of keys) {
      if (values.has(k)) continue;
      // set in a system database only: dump does not show it, read does
      const v = (await dconf(["read", canon + k]).catch((e) => (errors.push(`${k}: ${e.message}`), ""))).trim();
      if (v) values.set(k, v);
    }
  }
  return { subkeys, values: [...values].map(([k, v]) => valueJson(k, v)), errors };
}

async function dconfGet(canon, name) {
  const v = (await dconf(["read", canon + name])).trim();
  return v || null;
}

/** dconf dump of `canon` with a Logbook header, so restore can also undo keys that were new. */
async function dconfBackup(ctx, canon, name, prior, what) {
  const dump = await dconf(["dump", canon]);
  const head = [`# Logbook dconf backup — restore with: dconf load ${canon} < this-file`, `# logbook-dir=${canon}`];
  if (name !== undefined) head.push(`# logbook-key=${name}`);
  if (name !== undefined && prior === null) head.push(`# logbook-absent=${name}`);
  const p = backupPath(ctx, what || canon, "dconf");
  try {
    fs.writeFileSync(p, `${head.join("\n")}\n${dump}`);
  } catch (e) {
    throw new Error(`Backup could not be written, nothing was changed: ${e.message}`);
  }
  return path.basename(p);
}

// ───────────────────────────── GlassAI hive (settings.json) ─────────────────────────────

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isDirValue = (v) => isPlainObject(v) || (Array.isArray(v) && v.length > 0 && v.every(isPlainObject));

function glassSegs(canon) {
  return canon.slice(GLASSAI.length).split("/").filter(Boolean);
}

function glassNode(root, segs) {
  let node = root;
  for (const s of segs) {
    if (node === null || typeof node !== "object" || !(s in node)) throw new Error(`${GLASSAI}/${segs.join("/")}/ does not exist`);
    node = node[s];
  }
  if (!isDirValue(node)) throw new Error(`${GLASSAI}/${segs.join("/")}/ is a value, not a directory`);
  return node;
}

function glassValueJson(name, v) {
  const gv = formatGVariant(v);
  const j = valueJson(name, gv);
  if (SECRET_RE.test(name) && typeof v === "string" && v) {
    return { ...j, data: "", display: "•••••••• (hidden)", secret: true };
  }
  return j;
}

function glassRead(ctx, canon) {
  const node = glassNode(ctx.settings(), glassSegs(canon));
  const subkeys = [];
  const values = [];
  for (const [k, v] of Object.entries(node)) {
    if (isDirValue(v)) subkeys.push(k);
    else values.push(glassValueJson(k, v));
  }
  return { subkeys, values, errors: [] };
}

function glassSet(ctx, canon, name, value /* undefined = reset to default */) {
  const next = structuredClone(ctx.settings());
  const node = glassNode(next, glassSegs(canon));
  if (value === undefined) {
    if (Array.isArray(node)) throw new Error("Entries of a list cannot be reset one by one");
    delete node[name];
  } else node[name] = value;
  return ctx.saveSettings(next);
}

function glassGet(ctx, canon, name) {
  const node = glassNode(ctx.settings(), glassSegs(canon));
  return Object.prototype.hasOwnProperty.call(node, name) ? node[name] : undefined;
}

function glassBackup(ctx, canon, name, prior, what) {
  const p = backupPath(ctx, what || `glassai-${glassSegs(canon).join("-")}-${name}`, "json");
  const doc = { logbook: "glassai-backup", path: canon, values: [{ name, absent: prior === undefined, value: prior === undefined ? null : prior }] };
  try {
    fs.writeFileSync(p, JSON.stringify(doc, null, 2));
  } catch (e) {
    throw new Error(`Backup could not be written, nothing was changed: ${e.message}`);
  }
  return path.basename(p);
}

// ───────────────────────────── Commands ─────────────────────────────

function sortValues(values) {
  return values.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}

async function read(ctx, p) {
  const canon = canonical(p);
  const r = isGlass(canon) ? glassRead(ctx, canon) : await dconfReadDir(canon);
  r.subkeys.sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase(), undefined, { numeric: true }));
  return {
    path: canon,
    hive: isGlass(canon) ? "glassai" : "dconf",
    values: sortValues(r.values),
    subkeys: r.subkeys,
    errors: r.errors,
    blocked: false,
    critical: isCritical(canon),
    needsAdmin: false,
  };
}

async function write(ctx, { path: p, name, kind, data, confirmCritical }) {
  const canon = canonical(p);
  name = String(name ?? "");
  const action = isGlass(canon) ? "glassai.write" : "dconf.write";
  const args = { path: canon, name, kind, data: String(data ?? "") };
  // validate
  if (isGlass(canon)) {
    if (!/^[A-Za-z0-9._-]{1,128}$/.test(name)) throw new Error(`“${name}” is not a valid settings name`);
  } else checkSegment(name);
  if (!KINDS.includes(kind) && kind !== "uint64") throw new Error(`Unsupported value type: ${kind}`);
  const gv = parseInput(kind, data ?? "");
  const json = isGlass(canon) ? inputToJson(kind, data ?? "") : undefined;
  // protection rules
  checkGuard(canon, !!confirmCritical);
  // backup
  let backup;
  try {
    if (isGlass(canon)) {
      const prior = glassGet(ctx, canon, name);
      if (prior !== undefined && isDirValue(prior)) throw new Error(`${name} is a directory`);
      backup = glassBackup(ctx, canon, name, prior);
    } else {
      await needDconf();
      backup = await dconfBackup(ctx, canon, name, await dconfGet(canon, name));
    }
  } catch (e) {
    audit(ctx, action, args, false, e.message);
    throw e;
  }
  // write
  try {
    if (isGlass(canon)) glassSet(ctx, canon, name, json);
    else await dconf(["write", canon + name, gv]);
  } catch (e) {
    audit(ctx, action, { ...args, backup }, false, e.message);
    throw e;
  }
  const message = `${name} saved under ${canon}`;
  audit(ctx, action, { ...args, backup }, true, message);
  return { ok: true, message, backup };
}

async function del(ctx, { path: p, name, confirmCritical }) {
  const canon = canonical(p);
  name = String(name ?? "");
  const action = isGlass(canon) ? "glassai.reset" : "dconf.reset";
  const args = { path: canon, name };
  checkGuard(canon, !!confirmCritical);
  let backup;
  try {
    if (isGlass(canon)) {
      const prior = glassGet(ctx, canon, name);
      if (prior === undefined) throw new Error(`Value ${name} does not exist under ${canon}`);
      backup = glassBackup(ctx, canon, name, prior);
    } else {
      checkSegment(name);
      await needDconf();
      const prior = await dconfGet(canon, name);
      if (prior === null) throw new Error(`Value ${name} does not exist under ${canon}`);
      backup = await dconfBackup(ctx, canon, name, prior);
    }
  } catch (e) {
    audit(ctx, action, args, false, e.message);
    throw e;
  }
  try {
    if (isGlass(canon)) glassSet(ctx, canon, name, undefined);
    else await dconf(["reset", canon + name]);
  } catch (e) {
    audit(ctx, action, { ...args, backup }, false, e.message);
    throw e;
  }
  const message = isGlass(canon) ? `${name} reset to its default under ${canon}` : `${name} reset under ${canon}`;
  audit(ctx, action, { ...args, backup }, true, message);
  return { ok: true, message, backup };
}

/** Header fields of a Logbook dconf backup. */
function backupHeader(text) {
  const h = { dir: null, absent: [] };
  for (const l of String(text).split("\n")) {
    if (!l.startsWith("#")) continue;
    const m = /^#\s*logbook-(dir|absent)=(.+)$/.exec(l.trim());
    if (m && m[1] === "dir") h.dir = m[2].trim();
    if (m && m[1] === "absent") h.absent.push(m[2].trim());
  }
  return h;
}

async function restore(ctx, { file, confirmCritical }) {
  const p = resolveBackup(ctx, file);
  const text = fs.readFileSync(p, "utf8");
  if (file.endsWith(".json")) {
    let doc;
    try {
      doc = JSON.parse(text);
    } catch {
      throw new Error(`${file} is not a valid GlassAI backup`);
    }
    if (doc.logbook !== "glassai-backup" || !Array.isArray(doc.values)) throw new Error(`${file} is not a GlassAI backup`);
    const canon = canonical(doc.path);
    checkGuard(canon, !!confirmCritical);
    const first = doc.values[0];
    const pre = glassBackup(ctx, canon, first.name, glassGet(ctx, canon, first.name), `pre-restore-${file}`);
    for (const v of doc.values) glassSet(ctx, canon, v.name, v.absent ? undefined : v.value);
    const message = `Restored ${doc.values.length} value(s) from ${file}`;
    audit(ctx, "glassai.restore", { file, preRestore: pre }, true, message);
    return { ok: true, message, backup: pre };
  }
  const head = backupHeader(text);
  if (!head.dir) throw new Error(`${file} has no “# logbook-dir=” header; only Logbook backups are restored here`);
  const canon = canonical(head.dir);
  if (isGlass(canon)) throw new Error("Invalid backup directory");
  const { sections, errors } = parseKeyfile(text);
  if (errors.length) throw new Error(`${file} has ${errors.length} invalid line(s); nothing was restored`);
  for (const [, kv] of sections) for (const [, v] of kv) checkBalanced(v.trim());
  for (const [sec] of sections) checkGuard(sec === "/" ? canon : canonical(canon + sec), !!confirmCritical);
  checkGuard(canon, !!confirmCritical);
  await needDconf();
  const pre = await dconfBackup(ctx, canon, undefined, undefined, `pre-restore-${file}`);
  try {
    if (sections.length) await dconf(["load", canon], { input: text });
    for (const k of head.absent) {
      checkSegment(k);
      await dconf(["reset", canon + k]);
    }
  } catch (e) {
    const message = `Restore failed: ${e.message}. Undo backup: ${pre}`;
    audit(ctx, "dconf.restore", { file, preRestore: pre }, false, message);
    throw new Error(message);
  }
  const n = sections.reduce((a, [, kv]) => a + kv.length, 0);
  const message = `Restored ${n} value(s) under ${canon} from ${file}`;
  audit(ctx, "dconf.restore", { file, preRestore: pre }, true, message);
  return { ok: true, message, backup: pre };
}

/** Export a directory (recursive) as dconf keyfile text. */
async function exportDir(ctx, p) {
  const canon = canonical(p);
  if (!isGlass(canon)) {
    await needDconf();
    return `# dconf dump ${canon} — load with: dconf load ${canon} < file\n${await dconf(["dump", canon])}`;
  }
  const root = glassNode(ctx.settings(), glassSegs(canon));
  const sections = [];
  const walk = (node, rel) => {
    const kv = [];
    for (const [k, v] of Object.entries(node)) {
      if (isDirValue(v)) continue;
      kv.push([k, SECRET_RE.test(k) && typeof v === "string" && v ? "''" : formatGVariant(v)]);
    }
    if (kv.length) sections.push([rel || "/", kv]);
    for (const [k, v] of Object.entries(node)) if (isDirValue(v)) walk(v, `${rel}${rel ? "/" : ""}${k}`);
  };
  walk(root, "");
  return `# GlassAI settings ${canon} (dconf keyfile format, secrets omitted)\n${formatKeyfile(sections)}`;
}

/** Offline viewer for `dconf dump` keyfiles. Nothing is written. */
function importKeyfile(text) {
  const { sections, errors } = parseKeyfile(text);
  if (!sections.length && !errors.length) throw new Error("Not a dconf dump: no [section] found");
  const keys = sections.map(([sec, kv]) => ({
    path: sec,
    deleted: false,
    values: kv.map(([k, v]) => {
      try {
        checkBalanced(v.trim());
      } catch (e) {
        errors.push({ line: 0, message: `[${sec}] ${k}: ${e.message}` });
      }
      return valueJson(k, v.trim());
    }),
  }));
  return { ok: true, legacy: false, ops: keys.length, keys, errors };
}

function reportDir() {
  const d = path.join(os.homedir(), "Downloads");
  return fs.existsSync(d) ? d : os.homedir();
}

const commands = {
  async app_info(_a, ctx) {
    const s = await dconfAvailable(true);
    const hives = [...(await dconfHives()), `${GLASSAI}/`];
    return {
      name: "Logbook",
      version: "glassai",
      platform: "linux",
      registry: true,
      dconf: s.ok,
      dconfMessage: s.message,
      hives,
      elevated: elevated(),
      hostname: os.hostname(),
      os: `linux ${os.arch()} · ${os.release()}`,
      user: userName(),
      dataDir: dataDir(ctx),
    };
  },
  registry_read: (a, ctx) => read(ctx, a.path),
  registry_write: (a, ctx) => write(ctx, a),
  registry_delete: (a, ctx) => del(ctx, a),
  registry_export: (a, ctx) => exportDir(ctx, a.path),
  registry_backups: (_a, ctx) => listBackups(ctx),
  registry_restore: (a, ctx) => restore(ctx, a),
  backup_text: (a, ctx) => fs.readFileSync(resolveBackup(ctx, a.file), "utf8"),
  audit_log: (_a, ctx) => readAudit(ctx, 200),
  reg_import: (a) => importKeyfile(a.text),
  save_report(a) {
    const name = sanitize(a.name, 120);
    const p = path.join(reportDir(), name);
    fs.writeFileSync(p, String(a.content ?? ""));
    return p;
  },
  relaunch_elevated() {
    throw new Error("UNSUPPORTED: dconf is per-user; Logbook never needs root.");
  },
};

module.exports = {
  commands,
  // pure helpers, exported for electron/test/tools-logbook.test.js
  _test: { KINDS, inferKind, quote, unquote, valueJson, parseInput, checkBalanced, parseKeyfile, formatKeyfile, checkDir, checkSegment, canonical, isCritical, parseGVariant, formatGVariant, inputToJson, backupHeader, sanitize, stamp, importKeyfile, glassRead, glassSet, read, write, del, restore, exportDir, listBackups, readAudit },
};
