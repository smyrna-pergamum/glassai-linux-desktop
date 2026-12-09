// Keyboard layouts (setxkbmap arguments, rotation) and Wine helpers.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const kb = require("../lib/keyboard");
const wine = require("../lib/wine");

const { parseQuery, parseRulesList, rotate, buildArgs, cleanList } = kb._test;

test("setxkbmap -query with several layouts", () => {
  const q = parseQuery("rules:      evdev\nmodel:      pc105\nlayout:     tr,us,de\nvariant:    f,,\noptions:    grp:alt_shift_toggle,caps:none\n");
  assert.deepEqual(q.layouts, ["tr", "us", "de"]);
  assert.deepEqual(q.variants, ["f", "", ""]);
  assert.deepEqual(q.options, ["grp:alt_shift_toggle", "caps:none"]);
  assert.deepEqual(parseQuery("layout:     us\n").variants, [""]);
});

test("evdev.lst layouts and variants", () => {
  const c = parseRulesList("! model\n  pc105  Generic 105-key PC\n\n! layout\n  us              English (US)\n  tr              Turkish\n\n! variant\n  f               tr: Turkish (F)\n  intl            us: English (US, intl., with dead keys)\n\n! option\n  grp                  Switching to another layout\n");
  assert.deepEqual(c.layouts, [{ id: "us", name: "English (US)" }, { id: "tr", name: "Turkish" }]);
  assert.deepEqual(c.variants.tr, [{ id: "f", name: "Turkish (F)" }]);
  assert.equal(c.variants.us[0].id, "intl");
});

test("rotation keeps the cycle order", () => {
  assert.deepEqual(rotate(["a", "b", "c"], 1), ["b", "c", "a"]);
  assert.deepEqual(rotate(["a", "b", "c"], 2), ["c", "a", "b"]);
  assert.deepEqual(rotate(["a", "b"], 3), ["b", "a"]);
});

test("setxkbmap arguments replace only the grp: option", () => {
  const args = buildArgs([{ layout: "tr", variant: "f" }, { layout: "us", variant: "" }], "grp:ctrl_shift_toggle", ["grp:alt_shift_toggle", "caps:none"]);
  assert.deepEqual(args, ["-layout", "tr,us", "-variant", "f,", "-option", "", "-option", "caps:none", "-option", "grp:ctrl_shift_toggle"]);
  // one layout: no switch shortcut
  assert.deepEqual(buildArgs([{ layout: "de" }], "grp:alt_shift_toggle"), ["-layout", "de", "-variant", "", "-option", ""]);
});

test("layout lists from the renderer are cleaned", () => {
  const out = cleanList([{ layout: "tr" }, { layout: "tr", variant: "" }, { layout: "us;rm -rf" }, { layout: "de", variant: "nodeadkeys" }, { layout: "fr" }, { layout: "es" }, { layout: "it" }]);
  assert.deepEqual(out, [{ layout: "tr", variant: "" }, { layout: "de", variant: "nodeadkeys" }, { layout: "fr", variant: "" }, { layout: "es", variant: "" }]);
});

test("Wine runs each Windows file type the right way", () => {
  const { runArgs } = wine._test;
  assert.deepEqual(runArgs("/h/setup.msi"), ["msiexec", "/i", "/h/setup.msi"]);
  assert.deepEqual(runArgs("/h/Setup.EXE"), ["start", "/unix", "/h/Setup.EXE"]);
  assert.deepEqual(runArgs("/h/run.bat"), ["wineconsole", "cmd", "/c", "/h/run.bat"]);
  assert.ok(wine.isRunnable("/x/App.exe") && wine.isRunnable("a.MSI") && !wine.isRunnable("a.txt"));
});

test("Wine menu entry Exec lines become argv", () => {
  const { execArgv } = wine._test;
  const exec = 'env WINEPREFIX="/home/u/.wine" wine C:\\\\\\\\ProgramData\\\\\\\\Microsoft\\\\\\\\Windows\\\\\\\\Start\\\\ Menu\\\\\\\\Programs\\\\\\\\7-Zip\\\\\\\\7-Zip\\\\ File\\\\ Manager.lnk';
  assert.deepEqual(execArgv(exec), ["env", "WINEPREFIX=/home/u/.wine", "wine", "C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\7-Zip\\7-Zip File Manager.lnk"]);
});
