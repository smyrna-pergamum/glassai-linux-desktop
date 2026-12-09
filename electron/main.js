// GlassAI Desktop — the desktop environment shell.
//
// Layers (each an X11 window, managed by Openbox and composited by picom):
//   desktop  _NET_WM_WINDOW_TYPE_DESKTOP  wallpaper + desktop shortcuts
//   panel    _NET_WM_WINDOW_TYPE_DOCK     bottom dock + system widget
//   topbar   _NET_WM_WINDOW_TYPE_DOCK     floating search bar
//   popup    start menu, context menus, quick settings (one reusable window)
//   apps     AI assistant, files, agent, settings, notes (frameless glass windows)
//   tools    bundled system tools (Muster, Binnacle, NAVARCH, …), see electron/tools/
// Foreign applications (Firefox, terminal, …) are listed from the X11 window
// list (wmctrl) and shown in the dock next to the GlassAI apps.
"use strict";

const { app, BrowserWindow, WebContentsView, ipcMain, screen, shell, nativeTheme, dialog } = require("electron");
const fs = require("fs");
const path = require("path");

const settingsLib = require("./lib/settings");
const ai = require("./lib/ai");
const models = require("./lib/models");
const system = require("./lib/system");
const { AgentBridge } = require("./lib/agent");
const opencode = require("./lib/opencode");
const keyboard = require("./lib/keyboard");
const wine = require("./lib/wine");
const tools = require("./tools");

const UI = path.join(__dirname, "..", "ui");
const argv = process.argv.slice(1);
const SESSION = argv.includes("--session") || process.env.GLASSAI_SESSION === "1";

const PANEL_H = 88;
const TOPBAR_W = 560;
const TOPBAR_H = 64;

const APPS = {
  ai: { title: "AI Asistan", icon: "bot", color: "text-blue-400", w: 1180, h: 740, minW: 760, minH: 520 },
  files: { title: "Dosyalar", icon: "folder", color: "text-amber-400", w: 940, h: 580, minW: 560, minH: 380 },
  agent: { title: "Sistem Ajanı", icon: "cpu", color: "text-violet-300", w: 900, h: 640, minW: 560, minH: 400 },
  settings: { title: "Ayarlar", icon: "settings", color: "text-slate-300", w: 820, h: 640, minW: 560, minH: 420 },
  windows: { title: "Windows Uygulamaları", icon: "app-window", color: "text-sky-300", w: 860, h: 600, minW: 560, minH: 420 },
  notes: { title: "Notlar", icon: "sticky-note", color: "text-orange-400", w: 620, h: 480, minW: 380, minH: 300 },
};

let settings = settingsLib.load();
const kbd = new keyboard.Keyboard({ onChange: (s) => broadcast("kbd:changed", s) });
const engine = new ai.Engine(() => settings);
const llama = new models.LlamaServer();
const layers = {};
const appWindows = new Map(); // appId -> BrowserWindow
const aiRequests = new Map();
const jobs = new Map();
let foreign = { available: false, windows: [] };
let pollTimer = null;
let lastPopup = 0;

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
function allWindows() {
  return BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed());
}

function broadcast(channel, payload) {
  for (const w of allWindows()) w.webContents.send(channel, payload);
}

function saveSettings(next) {
  settings = settingsLib.deepMerge(settingsLib.DEFAULT_SETTINGS, next);
  settingsLib.save(settings);
  nativeTheme.themeSource = settings.dark_theme ? "dark" : "light";
  broadcast("settings:changed", settings);
  for (const w of appWindows.values()) {
    if (w.toolId && !w.isDestroyed()) w.toolCtx.emit("__theme", settings.dark_theme !== false ? "dark" : "light");
  }
  return settings;
}

function bounds() {
  return screen.getPrimaryDisplay().bounds;
}

function baseWebPreferences() {
  return {
    preload: path.join(__dirname, "preload.js"),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    spellcheck: false,
  };
}

function glassWindow(options) {
  return new BrowserWindow({
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: false,
    show: false,
    webPreferences: baseWebPreferences(),
    ...options,
  });
}

// ---------------------------------------------------------------------------
// shell layers
// ---------------------------------------------------------------------------
function createLayers() {
  const b = bounds();

  layers.desktop = new BrowserWindow({
    x: b.x,
    y: b.y,
    width: b.width,
    height: b.height,
    type: SESSION ? "desktop" : undefined,
    frame: false,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    focusable: true,
    backgroundColor: "#061329",
    show: false,
    title: "GlassAI Desktop",
    webPreferences: baseWebPreferences(),
  });
  layers.desktop.loadFile(path.join(UI, "desktop.html"));
  layers.desktop.once("ready-to-show", () => {
    layers.desktop.show();
    // Openbox fits new windows inside its panel margins; restore full screen.
    for (const ms of [300, 1500]) {
      setTimeout(() => {
        if (!layers.desktop.isDestroyed()) layers.desktop.setBounds(bounds());
      }, ms);
    }
  });

  layers.panel = glassWindow({
    x: b.x,
    y: b.y + b.height - PANEL_H,
    width: b.width,
    height: PANEL_H,
    type: SESSION ? "dock" : undefined,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    alwaysOnTop: true,
    focusable: true,
    title: "GlassAI Panel",
  });
  layers.panel.loadFile(path.join(UI, "panel.html"));
  layers.panel.once("ready-to-show", () => layers.panel.showInactive());

  layers.topbar = glassWindow({
    x: Math.round(b.x + (b.width - TOPBAR_W) / 2),
    y: b.y,
    width: TOPBAR_W,
    height: TOPBAR_H,
    type: SESSION ? "dock" : undefined,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    alwaysOnTop: true,
    title: "GlassAI Search",
  });
  layers.topbar.loadFile(path.join(UI, "topbar.html"));
  layers.topbar.once("ready-to-show", () => layers.topbar.showInactive());

  layers.popup = glassWindow({
    width: 480,
    height: 560,
    skipTaskbar: true,
    resizable: false,
    alwaysOnTop: true,
    title: "GlassAI Menu",
  });
  layers.popup.loadFile(path.join(UI, "popup.html"));
  layers.popup.on("blur", () => {
    if (Date.now() - lastPopup > 250) hidePopup();
  });

  screen.on("display-metrics-changed", relayout);
  screen.on("display-added", relayout);
  screen.on("display-removed", relayout);
}

function relayout() {
  const b = bounds();
  if (layers.desktop) layers.desktop.setBounds({ x: b.x, y: b.y, width: b.width, height: b.height });
  if (layers.panel) layers.panel.setBounds({ x: b.x, y: b.y + b.height - PANEL_H, width: b.width, height: PANEL_H });
  if (layers.topbar) layers.topbar.setBounds({ x: Math.round(b.x + (b.width - TOPBAR_W) / 2), y: b.y, width: TOPBAR_W, height: TOPBAR_H });
}

// popup: { kind, anchor: {x, y, width, height} in screen coords, width, height, data }
function showPopup(spec) {
  const b = bounds();
  const width = spec.width || 480;
  const height = spec.height || 560;
  let x;
  let y;
  if (spec.position) {
    x = spec.position.x;
    y = spec.position.y;
  } else if (spec.anchor) {
    x = Math.round(spec.anchor.x + spec.anchor.width / 2 - width / 2);
    y = Math.round(spec.anchor.y - height - 10);
    if (spec.below) y = Math.round(spec.anchor.y + spec.anchor.height + 8);
  } else {
    x = Math.round(b.x + (b.width - width) / 2);
    y = Math.round(b.y + b.height - PANEL_H - height - 4);
  }
  x = Math.max(b.x + 8, Math.min(x, b.x + b.width - width - 8));
  y = Math.max(b.y + 8, Math.min(y, b.y + b.height - height - 8));
  lastPopup = Date.now();
  layers.popup.setBounds({ x, y, width, height });
  layers.popup.webContents.send("popup:show", { kind: spec.kind, data: spec.data || null });
  layers.popup.show();
  layers.popup.focus();
}

function hidePopup() {
  if (layers.popup && layers.popup.isVisible()) {
    layers.popup.hide();
    broadcast("popup:hidden", null);
  }
}

// ---------------------------------------------------------------------------
// GlassAI app windows
// ---------------------------------------------------------------------------
function geometryFor(appId) {
  const stored = (settings.window_geometry || {})[appId];
  const meta = APPS[appId] || tools.TOOLS[appId];
  const b = screen.getPrimaryDisplay().workArea;
  if (Array.isArray(stored) && stored.length === 4) {
    const [x, y, w, h] = stored.map(Number);
    if (x + 100 < b.x + b.width && y + 40 < b.y + b.height) return { x, y, width: w, height: h };
  }
  const width = Math.min(meta.w, b.width - 40);
  const height = Math.min(meta.h, b.height - PANEL_H - TOPBAR_H);
  return {
    x: Math.round(b.x + (b.width - width) / 2),
    y: Math.round(b.y + Math.max(TOPBAR_H, (b.height - PANEL_H - height) / 2 + 20)),
    width,
    height,
  };
}

function appStates() {
  const states = {};
  for (const id of [...Object.keys(APPS), ...Object.keys(tools.TOOLS)]) {
    const win = appWindows.get(id);
    states[id] = !win || win.isDestroyed() ? "closed" : win.isMinimized() || !win.isVisible() ? "minimized" : "open";
  }
  return states;
}

function pushAppStates() {
  broadcast("shell:apps", { states: appStates(), focused: focusedAppId() });
}

function focusedAppId() {
  const focused = BrowserWindow.getFocusedWindow();
  for (const [id, win] of appWindows) if (win === focused) return id;
  return null;
}

let geometryTimer = null;
function rememberGeometry(appId, win) {
  if (win.isMaximized() || win.isMinimized()) return;
  const r = win.getBounds();
  settings.window_geometry = { ...(settings.window_geometry || {}), [appId]: [r.x, r.y, r.width, r.height] };
  clearTimeout(geometryTimer);
  geometryTimer = setTimeout(() => settingsLib.save(settings), 1000);
}

function openApp(appId, args = {}) {
  if (tools.TOOLS[appId]) return openTool(appId, args);
  if (!APPS[appId]) return;
  hidePopup();
  let win = appWindows.get(appId);
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    if (Object.keys(args).length) win.webContents.send("app:args", args);
    pushAppStates();
    return;
  }
  const meta = APPS[appId];
  win = glassWindow({
    ...geometryFor(appId),
    minWidth: meta.minW,
    minHeight: meta.minH,
    resizable: true,
    title: meta.title,
  });
  win.appId = appId;
  appWindows.set(appId, win);
  const query = { app: appId };
  if (Object.keys(args).length) query.args = JSON.stringify(args);
  win.loadFile(path.join(UI, "app.html"), { query });
  win.once("ready-to-show", () => {
    win.show();
    win.focus();
    pushAppStates();
  });
  for (const event of ["minimize", "restore", "show", "hide", "focus", "blur", "maximize", "unmaximize"]) {
    win.on(event, () => {
      pushAppStates();
      if (event === "maximize" || event === "unmaximize") win.webContents.send("win:maximized", win.isMaximized());
    });
  }
  win.on("moved", () => rememberGeometry(appId, win));
  win.on("resized", () => rememberGeometry(appId, win));
  win.on("closed", () => {
    appWindows.delete(appId);
    pushAppStates();
  });
}

// ---------------------------------------------------------------------------
// bundled system tools (see electron/tools/index.js)
//
// A tool window is a GlassAI glass frame (ui/app.html?app=toolframe: rounded
// glass, title bar, resize edges) with the tool's own page in a transparent
// WebContentsView on top, so picom's blur shows through both.  A tool whose
// backend sets window.frame === false (the on-screen keyboard) gets a bare
// transparent window instead.
// ---------------------------------------------------------------------------
const TOOL_HEADER_H = 48;
const toolByContents = new Map(); // webContents.id -> BrowserWindow

function toolContext(id, win, contents) {
  return {
    id,
    win,
    emit: (event, payload) => {
      if (!contents.isDestroyed()) contents.send(`tool:event:${event}`, payload);
    },
    settings: () => settings,
    saveSettings,
    broadcast,
    openApp,
    userData: app.getPath("userData"),
  };
}

function toolWebPreferences(id) {
  const dark = settings.dark_theme !== false;
  return {
    preload: path.join(__dirname, "preload-tool.js"),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    spellcheck: false,
    additionalArguments: [`--glassai-tool=${id}`, ...(dark ? [] : ["--glassai-light"])],
  };
}

function openTool(id, args = {}) {
  hidePopup();
  let win = appWindows.get(id);
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    if (win.toolExtra && win.toolExtra.focusable === false) win.showInactive();
    else {
      win.show();
      win.focus();
    }
    if (Object.keys(args).length) win.toolCtx.emit("__args", args);
    pushAppStates();
    return;
  }
  if (!tools.isBuilt(id)) throw new Error(`${tools.TOOLS[id].title} derlenmemiş: npm run build:tools`);
  const meta = tools.TOOLS[id];
  const mod = tools.backend(id);
  const extra = mod.window || {};
  const standalone = extra.frame === false;
  const query = Object.keys(args).length ? { args: JSON.stringify(args) } : {};

  win = glassWindow({
    ...geometryFor(id),
    minWidth: 560,
    minHeight: 320,
    resizable: true,
    title: `${meta.title} — ${meta.subtitle}`,
    ...(standalone ? { ...extra, webPreferences: toolWebPreferences(id) } : {}),
  });
  win.appId = id;
  win.toolId = id;
  win.toolExtra = extra;
  let contents = win.webContents;
  if (standalone) {
    win.loadFile(tools.entry(id), { query });
  } else {
    win.loadFile(path.join(UI, "app.html"), { query: { app: "toolframe", args: JSON.stringify({ tool: id }) } });
    const view = new WebContentsView({ webPreferences: toolWebPreferences(id) });
    view.setBackgroundColor("#00000000");
    if (typeof view.setBorderRadius === "function") view.setBorderRadius(12);
    win.contentView.addChildView(view);
    win.toolView = view;
    contents = view.webContents;
    const layout = () => {
      if (win.isDestroyed()) return;
      const [w, h] = win.getContentSize();
      const m = win.isMaximized() || win.isFullScreen() ? 0 : 6;
      view.setBounds({ x: m, y: TOOL_HEADER_H, width: Math.max(0, w - 2 * m), height: Math.max(0, h - TOOL_HEADER_H - m) });
    };
    layout();
    for (const ev of ["resize", "maximize", "unmaximize", "enter-full-screen", "leave-full-screen"]) win.on(ev, layout);
    contents.loadFile(tools.entry(id), { query });
    contents.once("did-finish-load", () => {
      if (!win.isDestroyed()) win.webContents.send("tool:loaded", id);
    });
  }
  toolByContents.set(contents.id, win);
  win.toolContents = contents;
  win.toolCtx = toolContext(id, win, contents);
  appWindows.set(id, win);
  contents.on("page-title-updated", (e) => e.preventDefault && e.preventDefault());
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.once("ready-to-show", () => {
    if (extra.focusable === false) win.showInactive();
    else {
      win.show();
      win.focus();
    }
    pushAppStates();
  });
  try {
    if (mod.start) mod.start(win.toolCtx);
  } catch (err) {
    console.error(`[${id}] start:`, err);
  }
  for (const event of ["minimize", "restore", "show", "hide", "focus", "blur", "maximize", "unmaximize"]) {
    win.on(event, () => {
      pushAppStates();
      if (event === "maximize" || event === "unmaximize") win.webContents.send("win:maximized", win.isMaximized());
    });
  }
  // keyboard focus belongs to the tool page, not the frame
  // (only while the frame really has focus: on X11 webContents.focus() can
  // activate the window, which would steal focus from newly opened windows)
  win.on("focus", () => {
    setTimeout(() => {
      const view = win.toolView;
      if (win.isDestroyed() || !view || view.webContents.isDestroyed()) return;
      if (win.isFocused() && !view.webContents.isFocused()) view.webContents.focus();
    }, 0);
  });
  win.on("moved", () => rememberGeometry(id, win));
  win.on("resized", () => rememberGeometry(id, win));
  const contentsId = contents.id;
  win.on("closed", () => {
    try {
      if (mod.stop) mod.stop(win.toolCtx);
    } catch (err) {
      console.error(`[${id}] stop:`, err);
    }
    toolByContents.delete(contentsId);
    if (win.toolView && !win.toolView.webContents.isDestroyed()) win.toolView.webContents.close();
    appWindows.delete(id);
    pushAppStates();
  });
}

function toggleApp(appId) {
  const win = appWindows.get(appId);
  if (!win || win.isDestroyed()) return openApp(appId);
  if (win.isMinimized() || !win.isVisible()) return openApp(appId);
  if (win.isFocused()) win.minimize();
  else win.focus();
}

// ---------------------------------------------------------------------------
// foreign window polling (X11 session)
// ---------------------------------------------------------------------------
async function pollWindows() {
  const ownPids = [process.pid, ...allWindows().map((w) => w.webContents.getOSProcessId())];
  try {
    const list = await system.windowList(ownPids);
    const key = JSON.stringify(list.windows.map((w) => [w.id, w.title, w.hidden, w.active]));
    if (key !== foreign.key) {
      foreign = { ...list, key };
      broadcast("shell:windows", foreign);
    }
  } catch {
    /* wmctrl missing */
  }
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------
function senderWindow(event) {
  return BrowserWindow.fromWebContents(event.sender);
}

function registerIpc() {
  const handle = (channel, fn) =>
    ipcMain.handle(channel, async (event, ...args) => {
      try {
        return { ok: true, value: await fn(event, ...args) };
      } catch (err) {
        return { ok: false, error: err && err.message ? err.message : String(err) };
      }
    });

  // settings -------------------------------------------------------------
  handle("settings:get", () => settings);
  handle("settings:save", (_e, next) => saveSettings(next));
  handle("settings:engines", () => settingsLib.ENGINE_CHOICES);
  handle("app:info", () => ({
    session: SESSION,
    version: app.getVersion(),
    apps: APPS,
    tools: tools.TOOLS,
    platform: process.platform,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    settingsFile: settingsLib.SETTINGS_FILE,
  }));

  // shell ----------------------------------------------------------------
  handle("shell:open", (_e, appId, args) => openApp(appId, args || {}));
  handle("shell:tools", () =>
    Object.fromEntries(Object.entries(tools.TOOLS).map(([id, t]) => [id, { ...t, built: tools.isBuilt(id) }]))
  );

  // bundled tools --------------------------------------------------------
  handle("tool:invoke", (event, cmd, args) => {
    const win = toolByContents.get(event.sender.id);
    if (!win || win.isDestroyed()) throw new Error("Araç penceresi değil");
    return tools.invoke(win.toolId, String(cmd), args, win.toolCtx);
  });
  handle("tool:open-external", (_e, url) => {
    if (/^https?:\/\//.test(url)) return shell.openExternal(url);
    throw new Error("Yalnızca http(s) bağlantıları açılabilir");
  });
  handle("shell:toggle", (_e, appId) => toggleApp(appId));
  handle("shell:close-app", (_e, appId) => {
    const w = appWindows.get(appId);
    if (w && !w.isDestroyed()) w.close();
  });
  handle("shell:minimize-app", (_e, appId) => {
    const w = appWindows.get(appId);
    if (w && !w.isDestroyed()) w.minimize();
  });
  handle("shell:states", () => ({ states: appStates(), focused: focusedAppId() }));
  handle("shell:windows", () => foreign);
  handle("shell:window-action", (_e, id, action) => system.windowAction(id, action));
  handle("shell:popup", (_e, spec) => showPopup(spec));
  handle("shell:hide-popup", () => hidePopup());
  handle("shell:ask", (_e, text) => {
    openApp("ai", { prompt: text });
  });
  handle("shell:logout", () => app.quit());
  handle("shell:session", (_e, action) => system.sessionAction(action));

  // own window controls --------------------------------------------------
  handle("win:minimize", (e) => senderWindow(e).minimize());
  handle("win:maximize", (e) => {
    const w = senderWindow(e);
    if (w.isMaximized()) w.unmaximize();
    else w.maximize();
    return w.isMaximized();
  });
  handle("win:close", (e) => senderWindow(e).close());
  handle("win:bounds", (e) => senderWindow(e).getBounds());
  handle("win:set-bounds", (e, r) => {
    const w = senderWindow(e);
    const [minW, minH] = w.getMinimumSize();
    w.setBounds({
      x: Math.round(r.x),
      y: Math.round(r.y),
      width: Math.max(minW || 200, Math.round(r.width)),
      height: Math.max(minH || 150, Math.round(r.height)),
    });
  });

  // system ---------------------------------------------------------------
  handle("sys:user", () => {
    const info = system.userInfo();
    const custom = String(settings.display_name || "").trim();
    if (custom) {
      info.name = custom;
      info.initials = custom.split(/\s+/).slice(0, 2).map((p) => p[0].toUpperCase()).join("") || info.initials;
    }
    return info;
  });
  handle("sys:battery", () => system.battery());
  handle("sys:network", () => system.network());
  // keyboard layouts (electron/lib/keyboard.js)
  handle("kbd:state", () => kbd.state());
  handle("kbd:catalog", () => keyboard.catalog());
  handle("kbd:next", () => kbd.next());
  handle("kbd:select", (_e, i) => kbd.select(Number(i) || 0));
  handle("kbd:apply", async (_e, list, toggle) => {
    const s = await kbd.apply(list, toggle);
    saveSettings({ ...settings, keyboard: { layouts: s.layouts.map(({ layout, variant }) => ({ layout, variant })), toggle: s.toggle } });
    return s;
  });

  // Windows programs (electron/lib/wine.js)
  handle("wine:status", () => wine.status(settings));
  handle("wine:programs", () => wine.programs());
  handle("wine:run", (_e, file) => wine.run(String(file || ""), settings));
  handle("wine:tool", (_e, name) => wine.tool(String(name || ""), settings));
  handle("wine:prepare", () => wine.prepare(settings));
  handle("wine:launch", (_e, entry) => wine.launch(entry, settings));
  handle("wine:install", () =>
    system.launchApp({
      exec: `sh -c "echo 'GlassAI: Wine kuruluyor (sudo parolası istenebilir)'; sudo apt-get install -y wine winetricks; echo; echo 'Bitti. Kapatmak için Enter.'; read x"`,
      terminal: true,
    })
  );
  handle("wine:pick", async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const r = await dialog.showOpenDialog(win, {
      title: "Windows programı seç",
      properties: ["openFile"],
      filters: [{ name: "Windows programları", extensions: ["exe", "msi", "bat", "cmd", "com", "lnk", "EXE", "MSI"] }, { name: "Tümü", extensions: ["*"] }],
    });
    return r.canceled ? null : r.filePaths[0];
  });
  handle("sys:volume", (_e, percent) => (percent == null ? system.volume() : system.setVolume(percent)));
  handle("sys:user-dirs", () => system.userDirs());
  handle("sys:recent", () => system.recentFiles());
  handle("sys:list-dir", (_e, dir, hidden) => system.listDir(dir, hidden));
  handle("sys:open-path", async (_e, p) => {
    // Windows programs open in Wine; without Wine, the Windows app offers to install it
    if (wine.isRunnable(p)) {
      if ((await wine.status(settings)).installed) return wine.run(p, settings);
      return openApp("windows", { file: p });
    }
    const error = await shell.openPath(p);
    if (error) throw new Error(error);
  });
  handle("sys:trash", (_e, p) => shell.trashItem(p));
  handle("sys:mkdir", (_e, p) => fs.mkdirSync(p));
  handle("sys:apps", () => [...system.desktopApps(), ...wine.programs().map((w) => ({ ...w, id: `wine:${w.id}`, wine: true, categories: ["Wine"] }))]);
  handle("sys:launch", (_e, appEntry) => {
    hidePopup();
    return appEntry && appEntry.wine ? wine.launch(appEntry, settings) : system.launchApp(appEntry);
  });
  handle("sys:terminal", (_e, cwd) => system.openTerminal(typeof cwd === "string" ? cwd : undefined));
  handle("sys:open-url", (_e, url) => {
    if (!/^https?:\/\//.test(url)) throw new Error("Yalnızca http(s) adresleri açılır");
    return system.openUrl(url);
  });
  handle("sys:notes-read", () => {
    try {
      return fs.readFileSync(settingsLib.NOTES_FILE, "utf8");
    } catch {
      return "";
    }
  });
  handle("sys:notes-write", (_e, text) => {
    fs.mkdirSync(path.dirname(settingsLib.NOTES_FILE), { recursive: true });
    fs.writeFileSync(settingsLib.NOTES_FILE, String(text));
  });

  // AI -------------------------------------------------------------------
  // The "local" engine defaults to GlassAI's own llama-server (Qwen3 ships
  // with the system); load the chosen GGUF before the first question.
  const builtinReady = async (send) => {
    const local = settings.ai.providers.local || {};
    if (settings.ai.engine !== "local" || !String(local.base_url || "").includes(`127.0.0.1:${settings.models.llama_port}`)) return;
    const builtin = opencode.builtinModel();
    const wanted = local.model || "qwen3-1.7b";
    const file =
      models.localGguf(settings.models.dir).find((m) => opencode.modelId(m.name) === wanted)?.path ||
      (wanted === "qwen3-1.7b" || !llama.model ? builtin : llama.model);
    if (!file) return;
    if (!(llama.status().running && llama.model === file)) send({ kind: "status", text: "Yerel model yükleniyor…" });
    await llama.ensure(settings.models.llama_server, file, settings.models.llama_port);
  };
  handle("ai:ask", (event, requestId, history) => {
    const controller = new AbortController();
    aiRequests.set(requestId, controller);
    const send = (payload) => {
      if (!event.sender.isDestroyed()) event.sender.send("ai:event", { id: requestId, ...payload });
    };
    builtinReady(send)
      .then(() => engine.ask(history, send, controller.signal))
      .then((result) => send({ kind: "done", ...result }))
      .catch((err) => send({ kind: "error", text: err.message }))
      .finally(() => aiRequests.delete(requestId));
    return requestId;
  });
  handle("ai:stop", (_e, requestId) => {
    const c = aiRequests.get(requestId);
    if (c) c.abort();
  });
  handle("ai:models", (_e, snapshot) => ai.listModels(snapshot || settings));
  handle("ai:test", (_e, snapshot) => ai.testConnection(snapshot || settings));

  // models ---------------------------------------------------------------
  const token = () => settings.models.hf_token || "";
  const ollama = () => (settings.models.ollama_url || "http://127.0.0.1:11434").replace(/\/+$/, "");
  handle("models:recommended", () => models.RECOMMENDED);
  handle("models:search", (_e, q) => models.hfSearch(q, token()));
  handle("models:files", (_e, repo) => models.hfFiles(repo, token()));
  handle("models:ollama-status", () => models.ollamaStatus(ollama()));
  handle("models:ollama-tags", () => models.ollamaTags(ollama()));
  handle("models:ollama-delete", (_e, name) => models.ollamaDelete(ollama(), name));
  handle("models:ollama-serve", () => system.detach("ollama", ["serve"]));
  handle("models:local", () => models.localGguf(settings.models.dir));
  handle("models:delete-local", (_e, file) => models.deleteGguf(settings.models.dir, file));
  handle("models:llama-status", () => llama.status());
  handle("models:llama-stop", () => llama.stop());
  handle("models:llama-start", (_e, file) => llama.start(settings.models.llama_server, file, settings.models.llama_port));
  handle("models:pick", (_e, files) => models.pickQuantFile(files));
  handle("models:job", (event, job) => {
    // job: { id, kind: "ollama"|"gguf", repo, file?, quant? }
    const controller = new AbortController();
    jobs.set(job.id, controller);
    const send = (payload) => broadcast("models:progress", { id: job.id, repo: job.repo, ...payload });
    const work =
      job.kind === "ollama"
        ? models
            .ollamaPull(ollama(), job.name || models.ollamaName(job.repo, job.quant), (p) => send({ state: "running", ...p }), controller.signal)
            .then(() => ({ name: job.name || models.ollamaName(job.repo, job.quant) }))
        : models
            .downloadFile({
              repo: job.repo,
              file: job.file,
              dir: settings.models.dir,
              token: token(),
              signal: controller.signal,
              onProgress: (p) => send({ state: "running", ...p }),
            })
            .then((file) => ({ file }));
    work
      .then((result) => send({ state: "done", ...result }))
      .catch((err) => send({ state: "error", error: err.message }))
      .finally(() => jobs.delete(job.id));
    return job.id;
  });
  handle("models:cancel", (_e, id) => {
    const c = jobs.get(id);
    if (c) c.abort();
  });

  // agent ----------------------------------------------------------------
  const bridge = new AgentBridge((message) => broadcast("agent:message", message));
  handle("agent:send", (_e, message) => bridge.send(message));
  app.on("before-quit", () => bridge.stop());

  // System Agent = embedded OpenCode; the user only picks the model --------
  // Every tab of the agent window is its own OpenCode session; `tab` routes
  // status lines to the tab that asked before its session exists.
  const status = (text, tab, busy = true) => broadcast("agent:oc", { type: "glassai.status", properties: { text, busy, tab } });
  const oc = new opencode.OpenCodeServer({
    dataDir: app.getPath("userData"),
    onEvent: (ev) => broadcast("agent:oc", ev),
  });
  const ocModels = () => opencode.catalog(settings);
  const pickModel = (list) =>
    list.find((m) => `${m.provider}/${m.id}` === settings.agent.model) || list.find((m) => m.builtin) || list[0];
  handle("agent:models", async () => {
    const list = await ocModels();
    const current = pickModel(list);
    return {
      models: list.map(({ file, ...m }) => m),
      current: current ? `${current.provider}/${current.id}` : "",
      available: oc.available(),
    };
  });
  handle("agent:set-model", (_e, key) => {
    const next = JSON.parse(JSON.stringify(settings));
    next.agent.model = String(key || "");
    saveSettings(next);
  });
  handle("agent:prompt", async (_e, text, session, tab) => {
    const list = await ocModels();
    const model = pickModel(list);
    if (!model) throw new Error("Kullanılabilir model yok. Modeller uygulamasından bir model ekleyin.");
    if (model.provider === "glassai") {
      if (!(llama.status().running && llama.model === model.file)) status(`${model.label} yükleniyor…`, tab);
      await llama.ensure(settings.models.llama_server, model.file, settings.models.llama_port);
    }
    if (!oc.running()) status("OpenCode başlatılıyor…", tab);
    await oc.ensure(opencode.buildConfig(list, settings, settings.models.llama_port));
    const id = typeof session === "string" && session ? session : (await oc.createSession(String(text).slice(0, 60))).id;
    status(`${model.label} düşünüyor…`, tab);
    await oc.prompt(id, String(text), model);
    return { session: id, model: `${model.provider}/${model.id}` };
  });
  handle("agent:abort", (_e, session) => session && oc.abort(String(session)));
  handle("agent:permission", (_e, id, reply) => oc.replyPermission(id, reply));
  handle("agent:question", (_e, id, answers) => (answers ? oc.replyQuestion(id, answers) : oc.rejectQuestion(id)));
  app.on("before-quit", () => oc.stop());
}

// ---------------------------------------------------------------------------
// startup
// ---------------------------------------------------------------------------
// Keyboard: put the saved layouts in place, then follow shortcut switches.
function startKeyboard() {
  const k = settings.keyboard || {};
  const ready = k.layouts && k.layouts.length
    ? kbd.apply(k.layouts, k.toggle).catch((err) => console.error("klavye:", err.message))
    : Promise.resolve();
  ready.then(() => kbd.watch());
  app.on("before-quit", () => kbd.stop());
}

function handleArgs(args) {
  if (args.includes("--toggle-start")) {
    if (layers.popup && layers.popup.isVisible()) hidePopup();
    else showPopup({ kind: "start", width: 560, height: 700 });
  }
  const open = args.find((a) => a.startsWith("--open="));
  if (open) openApp(open.slice(7));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_event, args) => handleArgs(args));

  // Software rendering keeps backdrop-filter working in VMs without 3D.
  if (process.env.GLASSAI_SOFTWARE === "1") app.disableHardwareAcceleration();
  app.commandLine.appendSwitch("enable-transparent-visuals");
  app.commandLine.appendSwitch("lang", "tr");

  app.whenReady().then(() => {
    nativeTheme.themeSource = settings.dark_theme ? "dark" : "light";
    registerIpc();
    createLayers();
    startKeyboard();
    pollWindows();
    pollTimer = setInterval(pollWindows, 1200);
    const start = process.env.GLASSAI_START_APP;
    if (start && (APPS[start] || tools.TOOLS[start])) {
      let startArgs = {};
      try {
        startArgs = JSON.parse(process.env.GLASSAI_START_ARGS || "{}");
      } catch {
        /* ignore */
      }
      setTimeout(() => openApp(start, startArgs), 600);
    }
    handleArgs(argv);
    if (process.env.GLASSAI_SNAPSHOT) snapshotAndQuit(process.env.GLASSAI_SNAPSHOT);
  });

  // Test aid: GLASSAI_SNAPSHOT=<dir> writes a PNG of every window plus the
  // renderer console errors to <dir>, then quits.  Used for headless checks.
  const consoleLog = [];
  // Light mode (software OpenGL, picom without blur): translucent glass on top
  // of other windows is unreadable without blur, so make the shell's glass
  // nearly opaque.  Tool views sit on the frame and keep their own styles.
  const NO_BLUR_CSS = `
    .glass-dark, .glass-dock { background: linear-gradient(135deg, rgba(30,41,59,.96) 0%, rgba(15,23,42,.97) 100%) !important; }
    .glass-window { background: linear-gradient(135deg, rgba(30,41,59,.97) 0%, rgba(15,23,42,.98) 100%) !important; }
    .theme-light .glass-dark, .theme-light .glass-dock,
    .theme-light .glass-window { background: linear-gradient(135deg, rgba(255,255,255,.97) 0%, rgba(241,245,249,.96) 100%) !important; }
    * { backdrop-filter: none !important; -webkit-backdrop-filter: none !important; }
    /* every repaint is done by the CPU here: no endless animations */
    .animate-spin, .animate-pulse, .animate-ping { animation: none !important; }`;
  app.on("web-contents-created", (_e, wc) => {
    if (process.env.GLASSAI_SOFTWARE === "1") {
      wc.on("did-finish-load", () => {
        const url = wc.getURL();
        if (url.startsWith("file:") && !url.includes("/ui/tools/")) wc.insertCSS(NO_BLUR_CSS).catch(() => {});
      });
    }
    wc.on("console-message", (event) => {
      const level = event.level ?? event.params?.level;
      if (level === "error" || level === "warning" || level === 3 || level === 2) {
        consoleLog.push(`[${level}] ${wc.getURL().split("/").pop()}: ${event.message} (${event.sourceId || ""}:${event.lineNumber || ""})`);
      }
    });
    wc.on("render-process-gone", (_ev, details) => consoleLog.push(`[crash] ${details.reason}`));
  });
  function snapshotAndQuit(dir) {
    const delay = Number(process.env.GLASSAI_SNAPSHOT_DELAY || 6000);
    setTimeout(async () => {
      fs.mkdirSync(dir, { recursive: true });
      for (const w of BrowserWindow.getAllWindows()) {
        if (w.isDestroyed() || (!w.isVisible() && !process.env.GLASSAI_SNAPSHOT_ALL)) continue;
        try {
          const image = await w.webContents.capturePage();
          const name = (w.getTitle() || "window").replace(/[^\w-]+/g, "_");
          fs.writeFileSync(path.join(dir, `${name}.png`), image.toPNG());
          if (w.toolView) {
            const inner = await w.toolView.webContents.capturePage();
            fs.writeFileSync(path.join(dir, `${name}.content.png`), inner.toPNG());
          }
        } catch (err) {
          consoleLog.push(`[snapshot] ${err.message}`);
        }
      }
      fs.writeFileSync(path.join(dir, "console.txt"), consoleLog.join("\n") + "\n");
      app.exit(0);
    }, delay);
  }

  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => {
    clearInterval(pollTimer);
    engine.closeToolbox();
    llama.stop();
    for (const c of jobs.values()) c.abort();
  });
}
