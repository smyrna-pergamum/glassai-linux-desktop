// SPINNAKER (theme studio) backend: parsers and "apply to GlassAI".
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const sp = require("../tools/spinnaker");
const T = sp._test;

test("volume parsers (wpctl, pactl)", () => {
  assert.deepEqual(T.parseWpctl("Volume: 0.42\n"), { level: 0.42, muted: false });
  assert.deepEqual(T.parseWpctl("Volume: 1.20 [MUTED]\n"), { level: 1, muted: true });
  assert.equal(T.parseWpctl("nothing"), null);
  const vol = "Volume: front-left: 27525 /  42% / -22.61 dB,   front-right: 27525 /  42% / -22.61 dB\n        balance 0.00\n";
  assert.deepEqual(T.parsePactl(vol, "Mute: no\n"), { level: 0.42, muted: false });
  assert.deepEqual(T.parsePactl(vol, "Mute: yes\n"), { level: 0.42, muted: true });
});

test("playerctl metadata parser", () => {
  const m = T.parsePlayerctl("Northern Lights\tOpen Sea Ensemble\tPlaying\t74000000\t212000000\tfile:///tmp/a.jpg\n");
  assert.deepEqual(m, { title: "Northern Lights", artist: "Open Sea Ensemble", playing: true, position: 74, duration: 212, art: "file:///tmp/a.jpg" });
  assert.equal(T.parsePlayerctl(""), null);
  assert.ok(T.MEDIA_FORMAT.includes("{{title}}"));
});

test("photo URLs: allowed hosts only, width clamped", () => {
  assert.equal(T.photoUrl("https://images.unsplash.com/photo-1", 99999), "https://images.unsplash.com/photo-1?w=7680&q=85&fm=jpg&auto=compress");
  assert.equal(T.photoUrl("https://cdn.pixabay.com/x.jpg", 100), "https://cdn.pixabay.com/x.jpg");
  assert.throws(() => T.photoUrl("https://evil.example/x.jpg"));
});

test("data URLs decode to an image buffer", () => {
  const png = "data:image/png;base64," + Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString("base64");
  const d = T.decodeDataUrl(png);
  assert.equal(d.ext, "png");
  assert.equal(d.buffer[1], 0x50);
  assert.equal(T.decodeDataUrl("data:image/jpeg;base64,AAAA").ext, "jpg");
  assert.throws(() => T.decodeDataUrl("data:text/html;base64,AAAA"));
});

test("apply_system saves the wallpaper under userData/spinnaker and updates GlassAI settings", async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), "sp-test-"));
  let settings = { dark_theme: true, wallpaper: { kind: "default", path: "" }, accent: "", lang: "TR" };
  const saved = [];
  const ctx = { userData, settings: () => settings, saveSettings: (n) => saved.push((settings = n)) };
  const png = "data:image/png;base64," + Buffer.from("fake-png").toString("base64");
  const report = await T.applySystem({ wallpaper: png, wallpaperStyle: "fit", dark: false, accent: "#ff8800", lockscreen: png }, ctx);
  assert.equal(report.wallpaper, "ok");
  assert.equal(report.mode, "ok");
  assert.equal(report.accent, "ok");
  assert.equal(report.lockscreen, "GlassAI'da yok");
  assert.equal(saved.length, 1);
  assert.equal(settings.dark_theme, false);
  assert.equal(settings.accent, "#ff8800");
  assert.equal(settings.lang, "TR");
  assert.equal(settings.wallpaper.kind, "image");
  assert.equal(settings.wallpaper.style, "fit");
  assert.ok(settings.wallpaper.path.startsWith(path.join(userData, "spinnaker")));
  assert.equal(fs.readFileSync(settings.wallpaper.path, "utf8"), "fake-png");
  // a second apply replaces the file (old wallpapers are pruned)
  await new Promise((r) => setTimeout(r, 5));
  await T.applySystem({ wallpaper: png }, ctx);
  const files = fs.readdirSync(path.join(userData, "spinnaker")).filter((f) => f.startsWith("wallpaper-"));
  assert.equal(files.length, 1);
  assert.equal(settings.accent, "#ff8800");
  // bad accent is ignored
  const r2 = await T.applySystem({ accent: "red" }, ctx);
  assert.deepEqual(r2, {});
  fs.rmSync(userData, { recursive: true, force: true });
});

test("config and backup commands round-trip", async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), "sp-test-"));
  let settings = { dark_theme: true, wallpaper: { kind: "image", path: "/x.png", style: "fill" }, accent: "#112233" };
  const ctx = { userData, win: null, settings: () => settings, saveSettings: (n) => (settings = n) };
  assert.equal(await sp.commands.config_get({}, ctx), null);
  await sp.commands.config_set({ value: { themeId: "glass", version: 2 } }, ctx);
  assert.deepEqual(await sp.commands.config_get({}, ctx), { themeId: "glass", version: 2 });
  assert.deepEqual(await sp.commands.backup_info({}, ctx), { exists: false });
  await sp.commands.backup_create({}, ctx);
  assert.equal((await sp.commands.backup_info({}, ctx)).exists, true);
  settings = { ...settings, dark_theme: false, accent: "", wallpaper: { kind: "default", path: "" } };
  await sp.commands.backup_restore({}, ctx);
  assert.equal(settings.dark_theme, true);
  assert.equal(settings.accent, "#112233");
  assert.equal(settings.wallpaper.path, "/x.png");
  fs.rmSync(userData, { recursive: true, force: true });
});

test("settings defaults carry the wallpaper and accent keys", () => {
  const s = require("../lib/settings");
  assert.deepEqual(s.DEFAULT_SETTINGS.wallpaper, { kind: "default", path: "", style: "fill", source: "" });
  assert.equal(s.DEFAULT_SETTINGS.accent, "");
  const merged = s.deepMerge(s.DEFAULT_SETTINGS, { wallpaper: { kind: "image", path: "/a.png" } });
  assert.equal(merged.wallpaper.style, "fill");
});
