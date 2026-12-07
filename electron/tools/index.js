// System tools bundled with GlassAI (ports of the smyrna-pergamum Tauri apps).
//
// Each tool is:
//   tools/<id>/                 the tool's web frontend (vendored, Vite)  →  built to ui/tools/<id>/
//   electron/tools/<id>.js      its Linux backend: module.exports = {
//                                 commands: { name: async (args, ctx) => value, … },
//                                 start?(ctx), stop?(ctx),       // optional, per open window
//                                 window?: { …BrowserWindow options },
//                               }
// The frontend calls window.glassTool.invoke(cmd, args) and window.glassTool.on(event, cb);
// the backend pushes events with ctx.emit(event, payload).
"use strict";

const fs = require("fs");
const path = require("path");

const TOOLS = {
  muster: { title: "Muster", subtitle: "Görev Yöneticisi", icon: "activity", color: "text-emerald-400", w: 1180, h: 760 },
  binnacle: { title: "Binnacle", subtitle: "Kaynak Yöneticisi", icon: "gauge", color: "text-cyan-300", w: 1280, h: 800 },
  navarch: { title: "NAVARCH", subtitle: "Sistem Özellikleri", icon: "monitor-cog", color: "text-sky-400", w: 1240, h: 800 },
  bosun: { title: "Bosun", subtitle: "Aygıt Yöneticisi", icon: "cpu", color: "text-teal-300", w: 1180, h: 760 },
  bridge: { title: "Bridge", subtitle: "Bilgisayar Yönetimi", icon: "server-cog", color: "text-blue-300", w: 1280, h: 800 },
  logbook: { title: "Logbook", subtitle: "Ayar Defteri (dconf)", icon: "book-key", color: "text-amber-300", w: 1180, h: 760 },
  spinnaker: { title: "SPINNAKER", subtitle: "Tema Stüdyosu", icon: "palette", color: "text-pink-300", w: 1280, h: 820 },
  heliograph: { title: "Heliograph", subtitle: "Ekran Klavyesi", icon: "keyboard", color: "text-yellow-300", w: 1000, h: 330 },
};

const UI_TOOLS = path.join(__dirname, "..", "..", "ui", "tools");

const cache = new Map();
function backend(id) {
  if (!TOOLS[id]) throw new Error(`Bilinmeyen araç: ${id}`);
  if (!cache.has(id)) cache.set(id, require(`./${id}`));
  return cache.get(id);
}

function entry(id) {
  return path.join(UI_TOOLS, id, "index.html");
}

function isBuilt(id) {
  return fs.existsSync(entry(id));
}

async function invoke(id, cmd, args, ctx) {
  const mod = backend(id);
  const fn = mod.commands && Object.prototype.hasOwnProperty.call(mod.commands, cmd) ? mod.commands[cmd] : null;
  if (!fn) throw new Error(`${TOOLS[id].title}: desteklenmeyen komut "${cmd}"`);
  return fn(args || {}, ctx);
}

module.exports = { TOOLS, backend, entry, isBuilt, invoke };
