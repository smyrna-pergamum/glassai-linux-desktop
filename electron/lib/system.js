// Linux integration for the desktop environment: hardware status, XDG data,
// installed applications, the X11 window list and session actions.
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile, spawn } = require("child_process");
const { which } = require("./paths");

const HOME = os.homedir();

function run(command, args, timeoutMs = 4000) {
  return new Promise((resolve) => {
    if (!which(command)) return resolve({ ok: false, stdout: "", stderr: "not found" });
    execFile(command, args, { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ ok: !err, stdout: String(stdout || ""), stderr: String(stderr || "") });
    });
  });
}

function detach(command, args = [], options = {}) {
  const child = spawn(command, args, { detached: true, stdio: "ignore", ...options });
  child.on("error", () => {});
  child.unref();
  return child.pid;
}

// ---------------------------------------------------------------------------
// status widget
// ---------------------------------------------------------------------------
function battery() {
  const base = "/sys/class/power_supply";
  try {
    for (const name of fs.readdirSync(base)) {
      const dir = path.join(base, name);
      let type = "";
      try {
        type = fs.readFileSync(path.join(dir, "type"), "utf8").trim();
      } catch {
        continue;
      }
      if (type !== "Battery") continue;
      const capacity = Number(fs.readFileSync(path.join(dir, "capacity"), "utf8").trim());
      let status = "";
      try {
        status = fs.readFileSync(path.join(dir, "status"), "utf8").trim();
      } catch {
        /* ignore */
      }
      return { present: true, percent: capacity, charging: status === "Charging" || status === "Full" };
    }
  } catch {
    /* no sysfs (not Linux) */
  }
  return { present: false, percent: null, charging: false };
}

async function network() {
  const res = await run("nmcli", ["-t", "-f", "ACTIVE,SSID,SIGNAL,TYPE", "device", "wifi"], 3000);
  if (res.ok) {
    for (const line of res.stdout.split("\n")) {
      const [active, ssid, signal] = line.split(":");
      if (active === "yes") return { kind: "wifi", name: ssid || "Wi-Fi", signal: Number(signal) || 0, online: true };
    }
  }
  const dev = await run("nmcli", ["-t", "-f", "TYPE,STATE,CONNECTION", "device"], 3000);
  if (dev.ok) {
    for (const line of dev.stdout.split("\n")) {
      const [type, state, conn] = line.split(":");
      if (state === "connected" && type !== "loopback") return { kind: type, name: conn || type, signal: 100, online: true };
    }
    return { kind: "none", name: "Bağlantı yok", signal: 0, online: false };
  }
  // no NetworkManager: any non-loopback interface with an address
  const ifaces = os.networkInterfaces();
  const up = Object.entries(ifaces).find(([name, addrs]) => name !== "lo" && (addrs || []).some((a) => !a.internal));
  return up ? { kind: "ethernet", name: up[0], signal: 100, online: true } : { kind: "none", name: "Bağlantı yok", signal: 0, online: false };
}

async function setKeyboard(lang) {
  const layout = lang === "EN" ? "us" : "tr";
  const res = await run("setxkbmap", [layout]);
  return res.ok;
}

async function getKeyboard() {
  const res = await run("setxkbmap", ["-query"]);
  const m = /layout:\s+(\S+)/.exec(res.stdout);
  return m ? (m[1].startsWith("tr") ? "TR" : "EN") : null;
}

async function volume() {
  const res = await run("pactl", ["get-sink-volume", "@DEFAULT_SINK@"]);
  const m = /(\d+)%/.exec(res.stdout);
  const mute = await run("pactl", ["get-sink-mute", "@DEFAULT_SINK@"]);
  return { available: res.ok, percent: m ? Number(m[1]) : null, muted: /yes/.test(mute.stdout) };
}

async function setVolume(percent) {
  await run("pactl", ["set-sink-volume", "@DEFAULT_SINK@", `${Math.max(0, Math.min(150, percent))}%`]);
}

function userInfo() {
  const info = os.userInfo();
  let full = "";
  try {
    const line = fs.readFileSync("/etc/passwd", "utf8").split("\n").find((l) => l.startsWith(info.username + ":"));
    if (line) full = (line.split(":")[4] || "").split(",")[0];
  } catch {
    /* ignore */
  }
  const name = full || info.username;
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join("");
  return { username: info.username, name, initials: initials || "?", host: os.hostname(), home: HOME };
}

// ---------------------------------------------------------------------------
// XDG folders, recent files, directory listing
// ---------------------------------------------------------------------------
function userDirs() {
  const defaults = {
    DESKTOP: "Desktop",
    DOCUMENTS: "Documents",
    DOWNLOAD: "Downloads",
    MUSIC: "Music",
    PICTURES: "Pictures",
    VIDEOS: "Videos",
  };
  const dirs = {};
  for (const [key, fallback] of Object.entries(defaults)) dirs[key] = path.join(HOME, fallback);
  try {
    const text = fs.readFileSync(path.join(HOME, ".config", "user-dirs.dirs"), "utf8");
    for (const line of text.split("\n")) {
      const m = /^XDG_(\w+)_DIR="(.*)"$/.exec(line.trim());
      if (m && m[1] in dirs) dirs[m[1]] = m[2].replace("$HOME", HOME);
    }
  } catch {
    /* defaults */
  }
  const result = {};
  for (const [key, dir] of Object.entries(dirs)) {
    let count = null;
    try {
      count = fs.readdirSync(dir).filter((n) => !n.startsWith(".")).length;
    } catch {
      /* missing */
    }
    result[key] = { path: dir, exists: count !== null, count: count || 0 };
  }
  return result;
}

function recentFiles(limit = 8) {
  const file = path.join(HOME, ".local", "share", "recently-used.xbel");
  let xml = "";
  try {
    xml = fs.readFileSync(file, "utf8");
  } catch {
    return [];
  }
  const items = [];
  const re = /<bookmark[^>]*href="([^"]+)"[^>]*modified="([^"]+)"/g;
  let m;
  while ((m = re.exec(xml))) {
    if (!m[1].startsWith("file://")) continue;
    let p;
    try {
      p = decodeURIComponent(m[1].slice(7));
    } catch {
      continue;
    }
    if (!fs.existsSync(p)) continue;
    items.push({ path: p, name: path.basename(p), folder: path.basename(path.dirname(p)), modified: m[2] });
  }
  items.sort((a, b) => (a.modified < b.modified ? 1 : -1));
  return items.slice(0, limit);
}

function listDir(dir, showHidden = false) {
  const target = path.resolve(dir.replace(/^~(?=$|\/)/, HOME));
  const entries = fs.readdirSync(target, { withFileTypes: true });
  const rows = [];
  for (const e of entries) {
    if (!showHidden && e.name.startsWith(".")) continue;
    const p = path.join(target, e.name);
    let stat = null;
    try {
      stat = fs.statSync(p);
    } catch {
      /* broken link */
    }
    rows.push({
      name: e.name,
      path: p,
      dir: stat ? stat.isDirectory() : false,
      size: stat ? stat.size : 0,
      mtime: stat ? stat.mtimeMs : 0,
      ext: path.extname(e.name).slice(1).toLowerCase(),
    });
  }
  rows.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name, "tr") : a.dir ? -1 : 1));
  return { path: target, parent: path.dirname(target) !== target ? path.dirname(target) : null, rows };
}

// ---------------------------------------------------------------------------
// installed applications (.desktop files)
// ---------------------------------------------------------------------------
const APP_DIRS = [
  path.join(HOME, ".local", "share", "applications"),
  "/usr/local/share/applications",
  "/usr/share/applications",
  "/var/lib/flatpak/exports/share/applications",
  path.join(HOME, ".local", "share", "flatpak", "exports", "share", "applications"),
  "/var/lib/snapd/desktop/applications",
];

function parseDesktopFile(text) {
  const out = {};
  let inMain = false;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("[")) {
      inMain = line === "[Desktop Entry]";
      continue;
    }
    if (!inMain || !line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    out[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
  return out;
}

function localized(entry, key, lang = "tr") {
  return entry[`${key}[${lang}]`] || entry[key] || "";
}

function desktopApps() {
  const seen = new Map();
  const desktop = (process.env.XDG_CURRENT_DESKTOP || "GlassAI").split(":");
  for (const dir of APP_DIRS) {
    let files = [];
    try {
      files = fs.readdirSync(dir).filter((f) => f.endsWith(".desktop"));
    } catch {
      continue;
    }
    for (const file of files) {
      if (seen.has(file)) continue; // earlier dirs win (user overrides)
      let entry;
      try {
        entry = parseDesktopFile(fs.readFileSync(path.join(dir, file), "utf8"));
      } catch {
        continue;
      }
      seen.set(file, null);
      if (entry.Type !== "Application" || entry.NoDisplay === "true" || entry.Hidden === "true" || !entry.Exec) continue;
      if (entry.OnlyShowIn && !entry.OnlyShowIn.split(";").some((d) => desktop.includes(d))) continue;
      if (entry.NotShowIn && entry.NotShowIn.split(";").some((d) => desktop.includes(d))) continue;
      if (file.startsWith("glassai")) continue;
      seen.set(file, {
        id: file,
        name: localized(entry, "Name"),
        comment: localized(entry, "Comment") || localized(entry, "GenericName"),
        exec: entry.Exec,
        icon: entry.Icon || "",
        iconPath: resolveIcon(entry.Icon || ""),
        terminal: entry.Terminal === "true",
        categories: (entry.Categories || "").split(";").filter(Boolean),
        wmclass: (entry.StartupWMClass || "").toLowerCase(),
        keywords: localized(entry, "Keywords"),
      });
    }
  }
  return [...seen.values()].filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, "tr"));
}

const ICON_CACHE = new Map();
function resolveIcon(name) {
  if (!name) return "";
  if (ICON_CACHE.has(name)) return ICON_CACHE.get(name);
  let found = "";
  if (name.startsWith("/")) found = fs.existsSync(name) ? name : "";
  else {
    const themes = ["hicolor", "Adwaita", "Yaru", "Papirus", "breeze"];
    const sizes = ["scalable", "256x256", "128x128", "96x96", "64x64", "48x48", "512x512", "32x32"];
    const bases = [path.join(HOME, ".local", "share", "icons"), "/usr/share/icons", "/var/lib/flatpak/exports/share/icons"];
    outer: for (const base of bases) {
      for (const theme of themes) {
        for (const size of sizes) {
          for (const cat of ["apps", "places", "devices", "categories", "mimetypes"]) {
            for (const ext of [".svg", ".png"]) {
              const p = path.join(base, theme, size, cat, name + ext);
              if (fs.existsSync(p)) {
                found = p;
                break outer;
              }
            }
          }
        }
      }
    }
    if (!found) {
      for (const ext of [".svg", ".png", ".xpm"]) {
        const p = path.join("/usr/share/pixmaps", name + ext);
        if (fs.existsSync(p)) {
          found = p;
          break;
        }
      }
    }
  }
  ICON_CACHE.set(name, found);
  return found;
}

// Exec field codes (%f %u %F %U %i %c %k ...) are dropped; quoting follows the spec.
function execArgv(exec) {
  const args = [];
  let cur = "";
  let quoted = false;
  let has = false;
  for (let i = 0; i < exec.length; i++) {
    const ch = exec[i];
    if (quoted) {
      if (ch === "\\" && i + 1 < exec.length) cur += exec[++i];
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') {
      quoted = true;
      has = true;
    } else if (/\s/.test(ch)) {
      if (cur || has) args.push(cur);
      cur = "";
      has = false;
    } else cur += ch;
  }
  if (cur || has) args.push(cur);
  return args
    .filter((a) => !/^%[fFuUdDnNickvm]$/.test(a))
    .map((a) => a.replace(/%%/g, "%"));
}

function launchApp(app) {
  const argv = execArgv(app.exec);
  if (!argv.length) throw new Error("Boş Exec satırı");
  if (app.terminal) {
    const term = ["x-terminal-emulator", "gnome-terminal", "xfce4-terminal", "konsole", "xterm"].find((t) => which(t));
    if (!term) throw new Error("Terminal bulunamadı");
    return detach(term, ["-e", ...argv]);
  }
  return detach(argv[0], argv.slice(1), { cwd: HOME });
}

function openTerminal(cwd) {
  const term = ["x-terminal-emulator", "gnome-terminal", "xfce4-terminal", "konsole", "xterm"].find((t) => which(t));
  if (!term) throw new Error("Terminal bulunamadı (xterm kurun)");
  let dir = HOME;
  try {
    if (cwd && fs.statSync(cwd).isDirectory()) dir = cwd;
  } catch {
    /* fall back to home */
  }
  return detach(term, [], { cwd: dir });
}

function openUrl(url) {
  return detach(which("xdg-open") ? "xdg-open" : "sensible-browser", [url]);
}

// ---------------------------------------------------------------------------
// X11 window list (wmctrl / xprop / xdotool)
// ---------------------------------------------------------------------------
async function windowList(ownPids = []) {
  const res = await run("wmctrl", ["-lpx"], 2000);
  if (!res.ok) return { available: false, windows: [] };
  const active = await run("xprop", ["-root", "_NET_ACTIVE_WINDOW"], 1500);
  const activeMatch = /window id # (0x[0-9a-f]+)/i.exec(active.stdout);
  const activeId = activeMatch ? parseInt(activeMatch[1], 16) : 0;
  const windows = [];
  for (const line of res.stdout.split("\n")) {
    // 0x03a00003  0 1234   firefox.Firefox   host Title text
    const m = /^(0x[0-9a-f]+)\s+(-?\d+)\s+(\d+)\s+(\S+)\s+\S+\s?(.*)$/i.exec(line);
    if (!m) continue;
    const [, hex, desk, pid, wmclass, title] = m;
    if (desk === "-1") continue; // sticky: panels/desktop
    if (ownPids.includes(Number(pid))) continue;
    windows.push({ id: hex, numericId: parseInt(hex, 16), pid: Number(pid), wmclass: wmclass.toLowerCase(), title });
  }
  await Promise.all(
    windows.map(async (w) => {
      const st = await run("xprop", ["-id", w.id, "_NET_WM_STATE", "_NET_WM_WINDOW_TYPE"], 1500);
      w.hidden = /_NET_WM_STATE_HIDDEN/.test(st.stdout);
      w.skip = /SKIP_TASKBAR/.test(st.stdout) || /_NET_WM_WINDOW_TYPE_(DOCK|DESKTOP|MENU|TOOLTIP|NOTIFICATION|SPLASH)/.test(st.stdout);
      w.active = w.numericId === activeId;
    })
  );
  return { available: true, windows: windows.filter((w) => !w.skip), activeId };
}

async function windowAction(id, action) {
  switch (action) {
    case "activate":
      return run("wmctrl", ["-ia", id]);
    case "minimize":
      return run("xdotool", ["windowminimize", String(parseInt(id, 16))]);
    case "close":
      return run("wmctrl", ["-ic", id]);
    case "maximize":
      return run("wmctrl", ["-ir", id, "-b", "toggle,maximized_vert,maximized_horz"]);
    default:
      return { ok: false };
  }
}

async function sessionAction(action) {
  switch (action) {
    case "lock":
      for (const cmd of [["loginctl", ["lock-session"]], ["dm-tool", ["lock"]], ["xdg-screensaver", ["lock"]]]) {
        if ((await run(cmd[0], cmd[1])).ok) return true;
      }
      return false;
    case "suspend":
      return (await run("systemctl", ["suspend"])).ok;
    case "reboot":
      return (await run("systemctl", ["reboot"])).ok;
    case "poweroff":
      return (await run("systemctl", ["poweroff"])).ok;
    default:
      return false;
  }
}

module.exports = {
  run,
  detach,
  battery,
  network,
  setKeyboard,
  getKeyboard,
  volume,
  setVolume,
  userInfo,
  userDirs,
  recentFiles,
  listDir,
  desktopApps,
  parseDesktopFile,
  execArgv,
  resolveIcon,
  launchApp,
  openTerminal,
  openUrl,
  windowList,
  windowAction,
  sessionAction,
};
