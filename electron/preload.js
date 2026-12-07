// The only bridge between the UI and the system. Every call returns the
// value or throws an Error with the main-process message.
"use strict";

const { contextBridge, ipcRenderer } = require("electron");

async function call(channel, ...args) {
  const result = await ipcRenderer.invoke(channel, ...args);
  if (!result || !result.ok) throw new Error((result && result.error) || "Bilinmeyen hata");
  return result.value;
}

function on(channel, callback) {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld("glass", {
  call,
  on,
  settings: {
    get: () => call("settings:get"),
    save: (next) => call("settings:save", next),
    engines: () => call("settings:engines"),
    onChange: (cb) => on("settings:changed", cb),
  },
  info: () => call("app:info"),
});
