// Render data/icons/glassai.svg to the PNG sizes electron-builder and the
// session chooser need.  Run with:  npx electron scripts/render-icons.js
const { app, BrowserWindow } = require("electron");
const fs = require("fs");
const path = require("path");

const SIZES = [16, 32, 48, 64, 128, 256, 512];
const dir = path.join(__dirname, "..", "data", "icons");
const svg = fs.readFileSync(path.join(dir, "glassai.svg"), "utf8");

app.disableHardwareAcceleration();
app.on("window-all-closed", () => {}); // keep running between sizes
app.whenReady().then(async () => {
  for (const size of SIZES) {
    const win = new BrowserWindow({ width: size, height: size, show: false, transparent: true, frame: false, useContentSize: true, webPreferences: { offscreen: true } });
    const html = `<html><body style="margin:0;background:transparent;overflow:hidden">${svg.replace("<svg ", `<svg width="${size}" height="${size}" `)}</body></html>`;
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    await new Promise((r) => setTimeout(r, 150));
    const image = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
    fs.writeFileSync(path.join(dir, `${size}x${size}.png`), image.resize({ width: size, height: size }).toPNG());
    win.destroy();
  }
  console.log("icons:", SIZES.join(", "));
  app.quit();
});
