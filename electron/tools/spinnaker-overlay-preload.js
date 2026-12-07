// Preload for SPINNAKER's desktop module windows (clock, widgets, weather,
// desktop widgets, standby). They are plain BrowserWindows made by
// electron/tools/spinnaker.js, not tool views, so they reach the backend on
// their own channel; the API matches window.glassTool of preload-tool.js.
"use strict";

const { contextBridge, ipcRenderer } = require("electron");

async function invoke(cmd, args) {
  const result = await ipcRenderer.invoke("spinnaker:overlay-invoke", cmd, args || {});
  if (!result || !result.ok) throw new Error((result && result.error) || "Bilinmeyen hata");
  return result.value;
}

function on(event, callback) {
  const listener = (_e, payload) => callback(payload);
  ipcRenderer.on(`tool:event:${event}`, listener);
  return () => ipcRenderer.removeListener(`tool:event:${event}`, listener);
}

contextBridge.exposeInMainWorld("glassTool", {
  id: "spinnaker",
  dark: true,
  overlay: true,
  invoke,
  on,
  onTheme: (cb) => on("__theme", cb),
  openExternal: (url) => ipcRenderer.invoke("tool:open-external", String(url)),
});
