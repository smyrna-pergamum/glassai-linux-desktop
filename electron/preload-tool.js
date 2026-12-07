// Preload for the bundled system tools (ui/tools/<id>/index.html).
// Replaces the Tauri bridge: window.glassTool.invoke(cmd, args) / .on(event, cb).
"use strict";

const { contextBridge, ipcRenderer } = require("electron");

const toolId = (process.argv.find((a) => a.startsWith("--glassai-tool=")) || "").split("=")[1] || "";
const dark = !process.argv.includes("--glassai-light");

async function invoke(cmd, args) {
  const result = await ipcRenderer.invoke("tool:invoke", cmd, args || {});
  if (!result || !result.ok) throw new Error((result && result.error) || "Bilinmeyen hata");
  return result.value;
}

function on(event, callback) {
  const listener = (_e, payload) => callback(payload);
  ipcRenderer.on(`tool:event:${event}`, listener);
  return () => ipcRenderer.removeListener(`tool:event:${event}`, listener);
}

contextBridge.exposeInMainWorld("glassTool", {
  id: toolId,
  dark,
  invoke,
  on,
  // GlassAI's theme follows the shell's light/dark setting
  onTheme: (cb) => on("__theme", cb),
  openExternal: (url) => ipcRenderer.invoke("tool:open-external", String(url)),
});

// Apply the shell theme before the tool's own script runs.
ipcRenderer.on("tool:event:__theme", (_e, theme) => {
  document.documentElement.dataset.theme = theme;
});
window.addEventListener("DOMContentLoaded", () => {
  const root = document.documentElement;
  root.dataset.glassai = "1";
  if (!root.dataset.theme) root.dataset.theme = dark ? "dark" : "light";
  // The tool is drawn over GlassAI's glass frame: the page itself must stay
  // transparent so the frame's tint and picom's blur show through.  Each tool's
  // glassai.css makes its panels translucent on top of this.
  const style = document.createElement("style");
  style.textContent = "html[data-glassai],html[data-glassai] body{background:transparent!important}";
  document.head.appendChild(style);
});
