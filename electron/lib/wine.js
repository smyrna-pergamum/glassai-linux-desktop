// Windows programs through Wine: status, running .exe/.msi files, the
// programs Wine installed, and Wine's own tools (winecfg, uninstaller…).
//
// Wine itself comes from the distribution (deb Recommends: wine); when it is
// missing, `install()` opens a terminal with `sudo apt install wine`.
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile, spawn } = require("child_process");
const { which } = require("./paths");

const HOME = os.homedir();
const RUNNABLE = /\.(exe|msi|bat|cmd|com|lnk)$/i;
const TOOLS = {
  winecfg: ["winecfg"],
  uninstaller: ["uninstaller"],
  explorer: ["explorer"],
  notepad: ["notepad"],
  regedit: ["regedit"],
  taskmgr: ["taskmgr"],
  control: ["control"],
  cmd: ["wineconsole", "cmd"],
};

function prefixOf(settings) {
  const p = settings && settings.wine && settings.wine.prefix;
  return p ? p.replace(/^~(?=\/|$)/, HOME) : path.join(HOME, ".wine");
}

function env(settings) {
  return { ...process.env, WINEPREFIX: prefixOf(settings), WINEDEBUG: process.env.WINEDEBUG || "-all" };
}

function binary() {
  return which("wine") || which("wine64") || null;
}

function version() {
  const bin = binary();
  if (!bin) return Promise.resolve("");
  return new Promise((resolve) =>
    execFile(bin, ["--version"], { timeout: 8000 }, (err, out) => resolve(err ? "" : String(out).trim()))
  );
}

async function status(settings) {
  const prefix = prefixOf(settings);
  const bin = binary();
  return {
    installed: !!bin,
    version: bin ? await version() : "",
    prefix,
    ready: fs.existsSync(path.join(prefix, "system.reg")),
    drive_c: path.join(prefix, "drive_c"),
    winetricks: !!which("winetricks"),
    // 32-bit programs need the i386 part of Wine (wine32 on Debian/Ubuntu)
    wine32: fs.existsSync("/usr/lib/i386-linux-gnu/wine") || fs.existsSync("/usr/lib/wine/i386-windows") || !!which("wine32"),
  };
}

function detach(cmd, args, settings, cwd) {
  const child = spawn(cmd, args, { detached: true, stdio: "ignore", env: env(settings), cwd: cwd || HOME });
  child.on("error", () => {});
  child.unref();
  return child.pid;
}

/** argv for running a Windows file under Wine. */
function runArgs(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".msi") return ["msiexec", "/i", file];
  if (ext === ".bat" || ext === ".cmd") return ["wineconsole", "cmd", "/c", file];
  return ["start", "/unix", file];
}

function isRunnable(file) {
  return RUNNABLE.test(String(file || ""));
}

function run(file, settings) {
  const bin = binary();
  if (!bin) throw new Error("Wine kurulu değil");
  if (!isRunnable(file) || !fs.existsSync(file)) throw new Error("Çalıştırılabilir Windows dosyası değil");
  return { pid: detach(bin, runArgs(file), settings, path.dirname(file)) };
}

function tool(name, settings) {
  if (name === "stop") {
    const ws = which("wineserver");
    if (!ws) throw new Error("wineserver yok");
    return { pid: detach(ws, ["-k"], settings) };
  }
  if (name === "winetricks") {
    if (!which("winetricks")) throw new Error("winetricks kurulu değil: sudo apt install winetricks");
    return { pid: detach("winetricks", ["--gui"], settings) };
  }
  const args = TOOLS[name];
  if (!args) throw new Error(`Bilinmeyen araç: ${name}`);
  const bin = binary();
  if (!bin) throw new Error("Wine kurulu değil");
  return { pid: detach(bin, args, settings) };
}

/** Create the Wine prefix (first start takes a minute or two). */
function prepare(settings) {
  const bin = which("wineboot") || binary();
  if (!bin) return Promise.reject(new Error("Wine kurulu değil"));
  const args = bin.endsWith("wineboot") ? ["-i"] : ["wineboot", "-i"];
  return new Promise((resolve, reject) =>
    execFile(bin, args, { env: env(settings), timeout: 10 * 60 * 1000 }, (err, _o, stderr) =>
      err && !fs.existsSync(path.join(prefixOf(settings), "system.reg"))
        ? reject(new Error(String(stderr || err.message).trim().split("\n").pop() || "wineboot başarısız"))
        : resolve(true)
    )
  );
}

function parseDesktop(text) {
  const out = {};
  let main = false;
  for (const raw of String(text).split("\n")) {
    const line = raw.trim();
    if (line.startsWith("[")) {
      main = line === "[Desktop Entry]";
      continue;
    }
    const eq = line.indexOf("=");
    if (main && eq > 0) out[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
  return out;
}

function findIcon(name) {
  if (!name) return "";
  if (name.startsWith("/")) return fs.existsSync(name) ? name : "";
  for (const size of ["256x256", "128x128", "64x64", "48x48", "32x32", "16x16"]) {
    const p = path.join(HOME, ".local", "share", "icons", "hicolor", size, "apps", `${name}.png`);
    if (fs.existsSync(p)) return p;
  }
  return "";
}

/** Start-menu entries Wine created under ~/.local/share/applications/wine. */
function programs() {
  const root = path.join(HOME, ".local", "share", "applications", "wine");
  const out = [];
  const walk = (dir, depth) => {
    let items = [];
    try {
      items = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const it of items) {
      const p = path.join(dir, it.name);
      if (it.isDirectory() && depth < 6) walk(p, depth + 1);
      else if (it.name.endsWith(".desktop")) {
        try {
          const e = parseDesktop(fs.readFileSync(p, "utf8"));
          if (e.Type !== "Application" || !e.Exec || e.NoDisplay === "true") continue;
          out.push({ id: path.relative(root, p), name: e.Name || it.name, comment: e.Comment || "", exec: e.Exec, icon: e.Icon || "", iconPath: findIcon(e.Icon), terminal: false, file: p });
        } catch {
          /* skip */
        }
      }
    }
  };
  walk(root, 0);
  return out.sort((a, b) => a.name.localeCompare(b.name, "tr"));
}

/**
 * Exec line of a Wine menu entry → argv.  Wine writes paths like
 * `C:\\\\windows\\\\…` unquoted: one level is the desktop-file string escape,
 * the other the shell-style escape that GLib applies.
 */
function execArgv(exec) {
  const s = String(exec || "").replace(/\\(.)/g, (_m, c) => ({ s: " ", n: "\n", t: "\t", r: "\r" }[c] || c));
  const args = [];
  let cur = "";
  let has = false;
  let quote = null;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "\\" && i + 1 < s.length && quote !== "'") cur += s[++i];
    else if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      has = true;
    } else if (/\s/.test(ch)) {
      if (cur || has) args.push(cur);
      cur = "";
      has = false;
    } else cur += ch;
  }
  if (cur || has) args.push(cur);
  return args.filter((a) => !/^%[fFuUdDnNickvm]$/.test(a));
}

function launch(entry, settings) {
  let argv = execArgv(entry && entry.exec);
  const e = {};
  if (argv[0] === "env") {
    argv = argv.slice(1);
    while (argv.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[0])) {
      const a = argv.shift();
      e[a.slice(0, a.indexOf("="))] = a.slice(a.indexOf("=") + 1);
    }
  }
  if (!argv.length) throw new Error("Boş Exec satırı");
  const child = spawn(argv[0], argv.slice(1), { detached: true, stdio: "ignore", env: { ...env(settings), ...e }, cwd: HOME });
  child.on("error", () => {});
  child.unref();
  return { pid: child.pid };
}

module.exports = { status, run, tool, prepare, programs, launch, isRunnable, prefixOf, _test: { runArgs, parseDesktop, execArgv } };
