// SPINNAKER theme studio, GlassAI backend (replaces the Tauri/Win32 side).
//
// "Apply to system" now means GlassAI: the wallpaper SPINNAKER renders is
// saved under <userData>/spinnaker/ and handed to the desktop layer through
// settings.wallpaper; the theme's light/dark mode and accent colour go to
// settings.dark_theme / settings.accent, and GTK apps follow via gsettings.
// Windows-only parts (taskbar, DWM window styles, Start menu, lock screen)
// are not offered by the frontend under GlassAI.
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { execFile, spawn } = require("child_process");

const electron = () => require("electron");
const UI_ENTRY = path.join(__dirname, "..", "..", "ui", "tools", "spinnaker", "index.html");
const PRELOAD = path.join(__dirname, "..", "preload-tool.js");

// ---------------------------------------------------------------------------
// helpers (pure ones are exported for tests)
// ---------------------------------------------------------------------------
function run(cmd, args, timeout = 4000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, encoding: "utf8" }, (err, stdout, stderr) => {
      resolve({ ok: !err, code: err ? err.code : 0, stdout: stdout || "", stderr: stderr || "" });
    });
  });
}

const dataDir = (ctx) => {
  const dir = path.join(ctx.userData, "spinnaker");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
}

/** data:image/png;base64,… → { ext, buffer } */
function decodeDataUrl(url) {
  const m = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(url || ""));
  if (!m) throw new Error("Geçersiz resim verisi");
  return { ext: m[1] === "jpeg" ? "jpg" : m[1], buffer: Buffer.from(m[2], "base64") };
}

/** `wpctl get-volume @DEFAULT_AUDIO_SINK@` → { level, muted } */
function parseWpctl(text) {
  const m = /Volume:\s*([\d.]+)(.*)/.exec(String(text || ""));
  if (!m) return null;
  return { level: Math.min(1, Number(m[1])), muted: /MUTED/.test(m[2]) };
}

/** `pactl get-sink-volume` + `pactl get-sink-mute` output → { level, muted } */
function parsePactl(volume, mute) {
  const m = /(\d+)%/.exec(String(volume || ""));
  if (!m) return null;
  return { level: Math.min(1, Number(m[1]) / 100), muted: /:\s*(yes|evet|ja)/i.test(String(mute || "")) };
}

/** playerctl metadata (tab separated, see MEDIA_FORMAT) → media_state */
const MEDIA_FORMAT = "{{title}}\t{{artist}}\t{{status}}\t{{position}}\t{{mpris:length}}\t{{mpris:artUrl}}";
function parsePlayerctl(text) {
  const line = String(text || "").split("\n")[0];
  const [title, artist, status, position, length, art] = line.split("\t");
  if (!title) return null;
  return {
    title,
    artist: artist || "",
    playing: status === "Playing",
    position: Math.round(Number(position || 0) / 1e6),
    duration: Math.round(Number(length || 0) / 1e6),
    art: art || "",
  };
}

const PHOTO_HOSTS = ["https://raw.githubusercontent.com/smyrna-pergamum/", "https://images.unsplash.com/", "https://images.pexels.com/", "https://cdn.pixabay.com/", "https://pixabay.com/"];

/** Full download URL for a theme photo (same rules as the Windows app). */
function photoUrl(url, width) {
  if (!PHOTO_HOSTS.some((h) => String(url).startsWith(h))) throw new Error("Desteklenmeyen resim sunucusu");
  const w = Math.min(7680, Math.max(640, Number(width) || 3840));
  if (/unsplash\.com|pexels\.com/.test(url)) return `${url}${url.includes("?") ? "&" : "?"}w=${w}&q=85&fm=jpg&auto=compress`;
  return url;
}

async function download(url, file, maxBytes) {
  if (fs.existsSync(file)) return file;
  const res = await fetch(url, { headers: { "User-Agent": "SPINNAKER-GlassAI" }, signal: AbortSignal.timeout(90000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) throw new Error("Dosya çok büyük");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.part`, buf);
  fs.renameSync(`${file}.part`, file);
  return file;
}

// ---------------------------------------------------------------------------
// GlassAI theme (wallpaper, dark mode, accent, GTK)
// ---------------------------------------------------------------------------
async function setGtkDark(dark) {
  await run("gsettings", ["set", "org.gnome.desktop.interface", "color-scheme", dark ? "prefer-dark" : "default"]);
  const theme = dark ? "Adwaita-dark" : "Adwaita";
  const dirs = ["/usr/share/themes", path.join(os.homedir(), ".themes"), path.join(os.homedir(), ".local/share/themes")];
  // Adwaita is built into GTK, so it may have no folder; Adwaita-dark usually does.
  if (!dark || dirs.some((d) => fs.existsSync(path.join(d, theme)))) {
    await run("gsettings", ["set", "org.gnome.desktop.interface", "gtk-theme", theme]);
  }
}

/** Removes older SPINNAKER wallpapers, keeping `keep`. */
function pruneWallpapers(dir, keep) {
  for (const f of fs.readdirSync(dir)) {
    if (/^wallpaper-\d+\.(png|jpg|webp)$/.test(f) && path.join(dir, f) !== keep) {
      try {
        fs.unlinkSync(path.join(dir, f));
      } catch {
        /* in use */
      }
    }
  }
}

async function applySystem(req, ctx) {
  req = req || {};
  const report = {};
  const next = { ...ctx.settings() };
  let changed = false;
  const style = ["fill", "fit", "stretch", "center"].includes(req.wallpaperStyle) ? req.wallpaperStyle : "fill";
  if (req.wallpaper) {
    const { ext, buffer } = decodeDataUrl(req.wallpaper);
    const dir = dataDir(ctx);
    const file = path.join(dir, `wallpaper-${Date.now()}.${ext}`);
    fs.writeFileSync(file, buffer);
    pruneWallpapers(dir, file);
    next.wallpaper = { kind: "image", path: file, style, source: "spinnaker" };
    report.wallpaper = "ok";
    changed = true;
  } else if (req.wallpaperPath) {
    if (!fs.existsSync(req.wallpaperPath)) report.wallpaper = "Dosya bulunamadı";
    else {
      next.wallpaper = { kind: "image", path: req.wallpaperPath, style, source: "spinnaker" };
      report.wallpaper = "ok";
      changed = true;
    }
  }
  if (req.lockscreen || req.lockscreenPath) report.lockscreen = "GlassAI'da yok";
  if (typeof req.dark === "boolean") {
    next.dark_theme = req.dark;
    setGtkDark(req.dark).catch(() => {});
    report.mode = "ok";
    changed = true;
  }
  if (req.accent && /^#[0-9a-f]{6}$/i.test(req.accent)) {
    next.accent = req.accent;
    report.accent = "ok";
    changed = true;
  }
  if (changed) ctx.saveSettings(next);
  return report;
}

// ---------------------------------------------------------------------------
// windows: the studio plus the desktop module windows it asks for
// ---------------------------------------------------------------------------
let studio = null; // ctx of the studio window
const overlays = new Map(); // label -> BrowserWindow

/** Contexts of every SPINNAKER page: the studio view and the module windows. */
function spinnakerContexts() {
  const list = [...overlays.values()].filter((w) => !w.isDestroyed()).map((w) => w.toolCtx);
  if (studio && studio.win && !studio.win.isDestroyed()) list.push(studio);
  return list;
}

/** Event to every SPINNAKER page except the sender's (ctx). */
function sendAll(event, payload, except) {
  for (const c of spinnakerContexts()) if (c !== except) c.emit(event, payload);
}

// Module windows are not tool views (main.js resolves tool:invoke per view),
// so they reach the backend through their own preload and IPC channel.
let ipcReady = false;
function registerOverlayIpc() {
  if (ipcReady) return;
  ipcReady = true;
  const { ipcMain, BrowserWindow } = electron();
  ipcMain.handle("spinnaker:overlay-invoke", async (event, cmd, args) => {
    try {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win || !win.spinnakerOverlay) throw new Error("SPINNAKER modül penceresi değil");
      const fn = Object.prototype.hasOwnProperty.call(commands, cmd) ? commands[cmd] : null;
      if (!fn) throw new Error(`SPINNAKER: desteklenmeyen komut "${cmd}"`);
      return { ok: true, value: await fn(args || {}, win.toolCtx) };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  });
}

function xid(win) {
  try {
    const h = win.getNativeWindowHandle();
    return "0x" + (h.length >= 8 ? h.readBigUInt64LE(0) : BigInt(h.readUInt32LE(0))).toString(16);
  } catch {
    return null;
  }
}

function makeWindow(label, query, opts, baseCtx) {
  const { BrowserWindow } = electron();
  registerOverlayIpc();
  const win = new BrowserWindow({
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: false,
    resizable: false,
    skipTaskbar: true,
    show: false,
    title: `SPINNAKER ${label}`,
    ...opts,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  win.on("page-title-updated", (e) => e.preventDefault());
  win.spinnakerOverlay = true;
  win.toolCtx = {
    ...baseCtx,
    win,
    emit: (event, payload) => {
      if (!win.isDestroyed()) win.webContents.send(`tool:event:${event}`, payload);
    },
  };
  win.loadFile(UI_ENTRY, { query });
  return win;
}

function overlaySync(wants, ctx) {
  const base = studio || ctx;
  const keep = new Set();
  for (const want of Array.isArray(wants) ? wants : []) {
    const label = String(want.label || "");
    if (!/^(clock|widgets|weather|dw-[\w-]+)$/.test(label)) continue;
    keep.add(label);
    const g = { x: Math.round(want.x), y: Math.round(want.y), width: Math.round(want.w), height: Math.round(want.h) };
    let win = overlays.get(label);
    if (win && !win.isDestroyed()) {
      if (want.keep) continue;
      if (want.resize) win.setBounds(g);
      else win.setPosition(g.x, g.y);
      continue;
    }
    win = makeWindow(label, want.query || { w: label }, { ...g, focusable: !!want.click }, base);
    overlays.set(label, win);
    win.once("ready-to-show", () => {
      win.showInactive();
      const id = xid(win);
      // Keep the modules on the desktop, under normal windows.
      if (id) run("wmctrl", ["-i", "-r", id, "-b", "add,below,sticky,skip_pager"]);
    });
    let timer = null;
    win.on("moved", () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (win.isDestroyed()) return;
        const [x, y] = win.getPosition();
        win.webContents.send("tool:event:moved", { x, y });
      }, 300);
    });
    win.on("closed", () => {
      if (overlays.get(label) === win) overlays.delete(label);
    });
  }
  for (const [label, win] of overlays) {
    if (label === "standby" || keep.has(label)) continue;
    if (!win.isDestroyed()) win.destroy();
    overlays.delete(label);
  }
  return [...keep];
}

function openStandby(ctx) {
  const old = overlays.get("standby");
  if (old && !old.isDestroyed()) {
    old.focus();
    return;
  }
  const { screen } = electron();
  const b = screen.getPrimaryDisplay().bounds;
  const win = makeWindow("standby", { w: "standby" }, { ...b, transparent: false, backgroundColor: "#000000", fullscreen: true, alwaysOnTop: true }, studio || ctx);
  overlays.set("standby", win);
  win.once("ready-to-show", () => {
    win.show();
    win.focus();
  });
  win.on("closed", () => overlays.delete("standby"));
}

async function overlayWin(args, ctx) {
  const win = ctx.win;
  const op = args.op;
  if (op === "standby") return openStandby(ctx);
  if (!win || win.isDestroyed()) return null;
  switch (op) {
    case "focus":
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
      break;
    case "size":
      if (args.w > 0 && args.h > 0) win.setSize(Math.round(args.w), Math.round(args.h));
      break;
    case "move":
      win.setPosition(Math.round(args.x), Math.round(args.y));
      break;
    case "hide":
      win.hide();
      break;
    case "show":
      win.showInactive();
      break;
    case "close":
      win.destroy();
      break;
    case "ignore":
      win.setIgnoreMouseEvents(!!args.on, { forward: true });
      break;
    default:
      throw new Error(`Bilinmeyen işlem: ${op}`);
  }
  return null;
}

// ---------------------------------------------------------------------------
// system bits
// ---------------------------------------------------------------------------
let lastCpu = null;
function cpuPercent() {
  const t = os.cpus().reduce(
    (a, c) => {
      const total = Object.values(c.times).reduce((x, y) => x + y, 0);
      return { idle: a.idle + c.times.idle, total: a.total + total };
    },
    { idle: 0, total: 0 }
  );
  const prev = lastCpu;
  lastCpu = t;
  if (!prev || t.total === prev.total) return 0;
  return Math.max(0, Math.min(100, 100 * (1 - (t.idle - prev.idle) / (t.total - prev.total))));
}

async function volumeGet() {
  const wp = await run("wpctl", ["get-volume", "@DEFAULT_AUDIO_SINK@"]);
  if (wp.ok) {
    const v = parseWpctl(wp.stdout);
    if (v) return v;
  }
  const [vol, mute] = await Promise.all([run("pactl", ["get-sink-volume", "@DEFAULT_SINK@"]), run("pactl", ["get-sink-mute", "@DEFAULT_SINK@"])]);
  return vol.ok ? parsePactl(vol.stdout, mute.stdout) : null;
}

async function volumeSet(level, muted) {
  const hasWp = (await run("wpctl", ["status"], 2000)).ok;
  if (typeof level === "number") {
    const l = Math.max(0, Math.min(1, level));
    if (hasWp) await run("wpctl", ["set-volume", "@DEFAULT_AUDIO_SINK@", l.toFixed(2)]);
    else await run("pactl", ["set-sink-volume", "@DEFAULT_SINK@", `${Math.round(l * 100)}%`]);
  }
  if (typeof muted === "boolean") {
    if (hasWp) await run("wpctl", ["set-mute", "@DEFAULT_AUDIO_SINK@", muted ? "1" : "0"]);
    else await run("pactl", ["set-sink-mute", "@DEFAULT_SINK@", muted ? "1" : "0"]);
  }
  return volumeGet();
}

async function mediaState(withThumb) {
  const r = await run("playerctl", ["metadata", "--format", MEDIA_FORMAT], 2000);
  const m = r.ok ? parsePlayerctl(r.stdout) : null;
  if (!m) return null;
  let thumb = null;
  if (withThumb && m.art) {
    if (/^https?:\/\//.test(m.art)) thumb = m.art;
    else if (m.art.startsWith("file://")) {
      try {
        const file = decodeURIComponent(m.art.slice(7));
        const ext = path.extname(file).slice(1).toLowerCase() || "jpeg";
        thumb = `data:image/${ext === "jpg" ? "jpeg" : ext};base64,${fs.readFileSync(file).toString("base64")}`;
      } catch {
        /* no art */
      }
    }
  }
  const { art, ...rest } = m;
  void art;
  return { ...rest, thumb };
}

// ---------------------------------------------------------------------------
// commands
// ---------------------------------------------------------------------------
const commands = {
  config_get: async (_a, ctx) => readJson(path.join(dataDir(ctx), "config.json"), null),
  config_set: async ({ value }, ctx) => {
    if (!value || typeof value !== "object") throw new Error("Geçersiz ayar");
    writeJson(path.join(dataDir(ctx), "config.json"), value);
    sendAll("config-changed", value, ctx);
    return null;
  },
  emit: async ({ name, payload }, ctx) => {
    if (!/^[\w-]+$/.test(String(name))) throw new Error("Geçersiz olay");
    sendAll(name, payload, ctx);
    return null;
  },
  apply_system: async ({ req }, ctx) => applySystem(req, ctx),
  set_wallpaper_file: async ({ path: p, style }, ctx) => applySystem({ wallpaperPath: p, wallpaperStyle: style }, ctx),
  work_area: async () => {
    const d = electron().screen.getPrimaryDisplay();
    return { x: d.workArea.x, y: d.workArea.y, w: d.workArea.width, h: d.workArea.height, screenW: d.bounds.width, screenH: d.bounds.height };
  },
  sys_stats: async (_a, ctx) => ({
    cpu: cpuPercent(),
    memUsed: os.totalmem() - os.freemem(),
    memTotal: os.totalmem(),
    uptime: os.uptime(),
    dark: ctx.settings().dark_theme !== false,
  }),
  media_state: async ({ withThumb }) => mediaState(!!withThumb),
  media_control: async ({ action }) => {
    const map = { prev: "previous", next: "next", toggle: "play-pause" };
    if (!map[action]) throw new Error("Bilinmeyen işlem");
    const r = await run("playerctl", [map[action]]);
    if (!r.ok) throw new Error("playerctl yok ya da çalan bir şey yok");
    return null;
  },
  volume_get: async () => volumeGet(),
  volume_set: async ({ level, muted }) => volumeSet(level, muted),
  fullscreen_active: async () => false,
  backup_info: async (_a, ctx) => {
    const b = readJson(path.join(dataDir(ctx), "backup.json"), null);
    return b ? { exists: true, created: b.created } : { exists: false };
  },
  backup_create: async (_a, ctx) => {
    const s = ctx.settings();
    writeJson(path.join(dataDir(ctx), "backup.json"), {
      created: Math.floor(Date.now() / 1000),
      wallpaper: s.wallpaper || null,
      dark_theme: s.dark_theme !== false,
      accent: s.accent || "",
    });
    return null;
  },
  backup_restore: async (_a, ctx) => {
    const b = readJson(path.join(dataDir(ctx), "backup.json"), null);
    if (!b) throw new Error("Yedek yok");
    ctx.saveSettings({ ...ctx.settings(), wallpaper: b.wallpaper || { kind: "default", path: "", style: "fill" }, dark_theme: b.dark_theme, accent: b.accent || "" });
    setGtkDark(b.dark_theme).catch(() => {});
    return null;
  },
  download_photo: async ({ url, width }, ctx) => {
    const full = photoUrl(url, width);
    const hash = crypto.createHash("sha1").update(full).digest("hex").slice(0, 16);
    return download(full, path.join(dataDir(ctx), "photos", `${hash}.jpg`), 40e6);
  },
  download_video: async ({ url, id }, ctx) => {
    if (!String(url).startsWith("https://videos.pexels.com/video-files/") || String(url).includes("..")) throw new Error("Desteklenmeyen video sunucusu");
    return download(url, path.join(dataDir(ctx), "videos", `${String(id).replace(/\W/g, "")}.mp4`), 300e6);
  },
  http_get: async ({ url }) => {
    if (!/^https:\/\//.test(String(url))) throw new Error("Yalnızca https");
    const res = await fetch(url, { headers: { "User-Agent": "SPINNAKER-GlassAI" }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.text()).slice(0, 4e6);
  },
  launch: async ({ path: p }) => {
    const target = String(p || "");
    if (/^https?:\/\//.test(target)) return electron().shell.openExternal(target);
    if (!fs.existsSync(target)) throw new Error("GlassAI'da yok");
    spawn("xdg-open", [target], { detached: true, stdio: "ignore" }).unref();
    return null;
  },
  pick_file: async ({ filters }, ctx) => {
    const r = await electron().dialog.showOpenDialog(ctx.win, {
      properties: ["openFile"],
      filters: Array.isArray(filters) ? filters : [],
    });
    return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
  },
  // Start page / theme to apply, for snapshot checks (GLASSAI_SPINNAKER_PAGE, GLASSAI_SPINNAKER_APPLY).
  startup: async () => ({ page: process.env.GLASSAI_SPINNAKER_PAGE || null, apply: process.env.GLASSAI_SPINNAKER_APPLY || null }),
  overlay_sync: async ({ wants }, ctx) => overlaySync(wants, ctx),
  overlay_win: async (args, ctx) => overlayWin(args, ctx),
};

module.exports = {
  commands,
  start(ctx) {
    studio = ctx;
  },
  stop(ctx) {
    if (studio && studio.win === ctx.win) studio = null;
    // The standby screen belongs to the studio session; desktop modules stay.
    const sb = overlays.get("standby");
    if (sb && !sb.isDestroyed()) sb.destroy();
  },
  // No window overrides: the studio opens in GlassAI's glass tool frame (title from electron/tools/index.js).
  // for tests
  _test: { decodeDataUrl, parseWpctl, parsePactl, parsePlayerctl, photoUrl, applySystem, MEDIA_FORMAT },
};
