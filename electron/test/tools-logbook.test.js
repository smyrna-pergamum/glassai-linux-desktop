// Logbook backend: GVariant text handling, dconf keyfiles, path rules and the GlassAI hive
// (write → backup → reset → restore → audit). Runs on any OS; dconf itself is not needed.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { _test: T } = require("../tools/logbook");

test("parseInput validates and formats each GVariant type", () => {
  assert.equal(T.parseInput("string", "it's"), "'it\\'s'");
  assert.equal(T.parseInput("string", "a\\b"), "'a\\\\b'");
  assert.equal(T.parseInput("boolean", "Yes"), "true");
  assert.equal(T.parseInput("boolean", "0"), "false");
  assert.throws(() => T.parseInput("boolean", "maybe"));
  assert.equal(T.parseInput("int32", "42"), "42");
  assert.equal(T.parseInput("int32", "-5"), " -5"); // leading space: never read as a CLI option
  assert.throws(() => T.parseInput("int32", "2147483648"));
  assert.equal(T.parseInput("uint32", "4294967295"), "uint32 4294967295");
  assert.throws(() => T.parseInput("uint32", "-1"));
  assert.equal(T.parseInput("int64", "-9223372036854775808"), "int64 -9223372036854775808");
  assert.throws(() => T.parseInput("int64", "9223372036854775808"));
  assert.equal(T.parseInput("double", "1"), "1.0");
  assert.equal(T.parseInput("double", "2.5"), "2.5");
  assert.throws(() => T.parseInput("double", "inf"));
  assert.equal(T.parseInput("gvariant", " ['a', 'b'] "), "['a', 'b']");
  assert.throws(() => T.parseInput("gvariant", "['a'"), /Unbalanced/);
  assert.throws(() => T.parseInput("gvariant", "'open"), /Unterminated/);
  assert.throws(() => T.parseInput("gvariant", ""));
});

test("inferKind, quote/unquote and valueJson", () => {
  assert.equal(T.inferKind("true"), "boolean");
  assert.equal(T.inferKind("'x'"), "string");
  assert.equal(T.inferKind("uint32 7"), "uint32");
  assert.equal(T.inferKind("int64 7"), "int64");
  assert.equal(T.inferKind("12"), "int32");
  assert.equal(T.inferKind("1.5"), "double");
  assert.equal(T.inferKind("['a']"), "string[]");
  assert.equal(T.inferKind("@as []"), "string[]");
  assert.equal(T.inferKind("[1, 2]"), "array");
  assert.equal(T.inferKind("(1, 'a')"), "tuple");
  assert.equal(T.inferKind("{'a': <1>}"), "dict");
  for (const s of ["", "plain", "it's", "back\\slash", "\"dq\"", "ünïcödé"]) assert.equal(T.unquote(T.quote(s)), s);
  assert.equal(T.unquote("'a'b'"), null);
  const v = T.valueJson("name", "'Adwaita'");
  assert.deepEqual([v.kind, v.data, v.display], ["string", "Adwaita", "'Adwaita'"]);
  assert.equal(T.valueJson("n", "uint32 5").data, "uint32 5");
});

test("GVariant text ↔ JSON round trip", () => {
  const samples = [true, false, 0, -7, 2147483647, 3.25, "text with 'quote'", [], ["a", "b"], [1, 2, 3], { a: 1, b: "x", c: [true] }, {}, { nested: { deep: ["z"] } }];
  for (const v of samples) assert.deepEqual(T.parseGVariant(T.formatGVariant(v)), v, JSON.stringify(v));
  assert.equal(T.parseGVariant("uint32 5"), 5);
  assert.deepEqual(T.parseGVariant("@as []"), []);
  assert.deepEqual(T.parseGVariant("[('xkb', 'us'), ('xkb', 'tr')]"), [["xkb", "us"], ["xkb", "tr"]]);
  assert.deepEqual(T.parseGVariant("{'k': <'v'>}"), { k: "v" });
  assert.throws(() => T.parseGVariant("[1, 2"));
  assert.throws(() => T.parseGVariant("1 2"));
  assert.equal(T.inputToJson("uint32", "9"), 9);
  assert.equal(T.inputToJson("double", "0.5"), 0.5);
  assert.deepEqual(T.inputToJson("gvariant", "['x', 'y']"), ["x", "y"]);
  assert.equal(T.inputToJson("string", "  keep spaces "), "  keep spaces ");
});

const DUMP = `# logbook-dir=/org/gnome/desktop/interface/
# logbook-absent=new-key
[/]
color-scheme='prefer-dark'
font-name='Inter 11'
text-scaling-factor=1.0

[sub]
enabled=true
broken line
`;

test("dconf keyfile parse / format / import", () => {
  const { sections, errors } = T.parseKeyfile(DUMP);
  assert.equal(sections.length, 2);
  assert.deepEqual(sections[0][1][0], ["color-scheme", "'prefer-dark'"]);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].line, 10);
  const again = T.parseKeyfile(T.formatKeyfile(sections));
  assert.deepEqual(again.sections, sections);
  assert.deepEqual(again.errors, []);
  const h = T.backupHeader(DUMP);
  assert.equal(h.dir, "/org/gnome/desktop/interface/");
  assert.deepEqual(h.absent, ["new-key"]);
  const imp = T.importKeyfile("[/]\nx=1\ny=['a'\n");
  assert.equal(imp.keys[0].values.length, 2);
  assert.equal(imp.errors.length, 1);
  assert.throws(() => T.importKeyfile("# only a comment"));
});

test("paths and protection rules", () => {
  assert.equal(T.canonical("org/gnome/desktop"), "/org/gnome/desktop/");
  assert.equal(T.canonical("//org//gnome/"), "/org/gnome/");
  assert.equal(T.canonical("glassai:ai/providers"), "glassai:/ai/providers/");
  assert.equal(T.canonical("GlassAI"), "glassai:/");
  assert.throws(() => T.canonical("/org/bad name/"));
  assert.throws(() => T.canonical("glassai:/../x"));
  assert.throws(() => T.checkSegment("a/b"));
  assert.equal(T.isCritical("/org/gnome/desktop/lockdown/"), true);
  assert.equal(T.isCritical("/org/gnome/desktop/interface/"), false);
  assert.equal(T.isCritical("glassai:/agent/"), true);
  assert.equal(T.isCritical("glassai:/ui/"), false);
  assert.equal(T.sanitize("../a b:c", 20), "a_b_c");
});

function fakeCtx() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "logbook-test-"));
  let settings = { ui: { theme: "dark", scale: 1 }, ai: { providers: { openai: { api_key: "sk-secret" } } }, agent: { allowShell: false } };
  return {
    dir,
    ctx: { id: "logbook", userData: dir, settings: () => settings, saveSettings: (n) => { settings = n; return n; }, emit() {}, broadcast() {}, openApp() {} },
    get: () => settings,
  };
}

test("GlassAI hive: write, guard, reset, restore, audit", async () => {
  const f = fakeCtx();
  try {
    const r = await T.read(f.ctx, "glassai:/");
    assert.deepEqual(r.subkeys.sort(), ["agent", "ai", "ui"]);
    const ui = await T.read(f.ctx, "glassai:/ui/");
    assert.equal(ui.values.find((v) => v.name === "theme").data, "dark");

    const w = await T.write(f.ctx, { path: "glassai:/ui/", name: "theme", kind: "string", data: "light" });
    assert.equal(w.ok, true);
    assert.equal(f.get().ui.theme, "light");
    assert.ok(fs.existsSync(path.join(f.dir, "logbook", "backups", w.backup)));

    await assert.rejects(T.write(f.ctx, { path: "glassai:/agent/", name: "allowShell", kind: "boolean", data: "true" }), /CONFIRM_CRITICAL/);
    assert.equal(f.get().agent.allowShell, false);
    await T.write(f.ctx, { path: "glassai:/agent/", name: "allowShell", kind: "boolean", data: "true", confirmCritical: true });
    assert.equal(f.get().agent.allowShell, true);

    await assert.rejects(T.write(f.ctx, { path: "glassai:/ui/", name: "scale", kind: "int32", data: "x" }));
    assert.equal(f.get().ui.scale, 1);

    const d = await T.del(f.ctx, { path: "glassai:/ui/", name: "scale" });
    assert.equal("scale" in f.get().ui, false);
    await T.restore(f.ctx, { file: d.backup });
    assert.equal(f.get().ui.scale, 1);
    await T.restore(f.ctx, { file: w.backup });
    assert.equal(f.get().ui.theme, "dark");
    await assert.rejects(T.restore(f.ctx, { file: "../etc/passwd" }), /Invalid backup/);

    const log = T.readAudit(f.ctx, 100);
    assert.equal(log.filter((e) => e.ok).length, 5); // refused writes never reach the backup/write stage
    assert.ok(log.some((e) => e.action === "glassai.reset"));
    assert.ok(log.some((e) => e.action === "glassai.restore"));
  } finally {
    fs.rmSync(f.dir, { recursive: true, force: true });
  }
});
