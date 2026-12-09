// Unit tests for the pure helpers of the Electron main process.  node --test electron/test/
const test = require("node:test");
const assert = require("node:assert/strict");

const models = require("../lib/models");
const settings = require("../lib/settings");
const system = require("../lib/system");
const ai = require("../lib/ai");
const mcp = require("../lib/mcp");

test("quantOf reads the quantisation from GGUF file names", () => {
  assert.equal(models.quantOf("Qwen3.5-4B-Q4_K_M.gguf"), "Q4_K_M");
  assert.equal(models.quantOf("model-UD-Q4_K_XL.gguf"), "UD-Q4_K_XL");
  assert.equal(models.quantOf("gemma-4-E2B-it-IQ2_XXS.gguf"), "IQ2_XXS");
  assert.equal(models.quantOf("phi.F16.gguf"), "F16");
  assert.equal(models.quantOf("readme.gguf"), "");
});

test("pickQuantFile prefers Q4_K_M and skips projectors and split files", () => {
  const files = [
    { path: "a-Q2_K.gguf", quant: "Q2_K", size: 1 },
    { path: "mmproj-F16.gguf", quant: "F16", projector: true, size: 2 },
    { path: "a-Q4_K_M-00001-of-00002.gguf", quant: "Q4_K_M", split: true, size: 3 },
    { path: "a-Q4_K_M.gguf", quant: "Q4_K_M", size: 4 },
    { path: "a-Q8_0.gguf", quant: "Q8_0", size: 5 },
  ];
  assert.equal(models.pickQuantFile(files).path, "a-Q4_K_M.gguf");
  assert.equal(models.pickQuantFile([files[0], files[4]]).path, "a-Q2_K.gguf");
  assert.equal(models.pickQuantFile([{ path: "x-Q4_0.gguf", quant: "Q4_0" }, files[4]]).path, "x-Q4_0.gguf");
  assert.equal(models.pickQuantFile([files[1]]), null);
});

test("ollamaName builds hf.co references", () => {
  assert.equal(models.ollamaName("unsloth/Qwen3.5-4B-GGUF"), "hf.co/unsloth/Qwen3.5-4B-GGUF:Q4_K_M");
  assert.equal(models.ollamaName("a/b", ""), "hf.co/a/b");
});

test("recommended models are complete", () => {
  assert.ok(models.RECOMMENDED.length >= 6);
  for (const m of models.RECOMMENDED) {
    assert.match(m.repo, /^[\w.-]+\/[\w.-]+-GGUF$/i);
    assert.ok(m.size_gb > 0 && m.ram_gb > m.size_gb);
    assert.ok(m.desc && m.tags.length);
  }
});

test("splitArgs honours quotes", () => {
  assert.deepEqual(settings.splitArgs('-p --output-format json'), ["-p", "--output-format", "json"]);
  assert.deepEqual(settings.splitArgs(`exec "two words" 'x y'`), ["exec", "two words", "x y"]);
  assert.deepEqual(settings.splitArgs('a ""'), ["a", ""]);
  assert.deepEqual(settings.splitArgs(""), []);
});

test("deepMerge keeps defaults and replaces arrays", () => {
  const merged = settings.deepMerge({ a: { b: 1, c: 2 }, l: [1, 2] }, { a: { c: 3 }, l: [9] });
  assert.deepEqual(merged, { a: { b: 1, c: 3 }, l: [9] });
});

test("default settings have no auto mode badge and a robot avatar", () => {
  assert.equal(settings.DEFAULT_SETTINGS.assistant.avatar, "robot");
  assert.equal(settings.DEFAULT_SETTINGS.ai.engine, "local");
});

test("parseDesktopFile reads only the main section", () => {
  const entry = system.parseDesktopFile(
    "[Desktop Entry]\nName=Firefox\nName[tr]=Firefox TR\nExec=firefox %u\n# comment\n[Desktop Action new]\nName=New window\n"
  );
  assert.equal(entry.Name, "Firefox");
  assert.equal(entry["Name[tr]"], "Firefox TR");
  assert.equal(entry.Exec, "firefox %u");
});

test("execArgv strips field codes and keeps quoted arguments", () => {
  assert.deepEqual(system.execArgv("firefox %u"), ["firefox"]);
  assert.deepEqual(system.execArgv('"/opt/My App/app" --flag %F'), ["/opt/My App/app", "--flag"]);
  assert.deepEqual(system.execArgv("env A=1 foo %%"), ["env", "A=1", "foo", "%"]);
});

test("execArgv keeps single-quoted arguments whole (Mint installer)", () => {
  const exec = "sudo --preserve-env=DBUS_SESSION_BUS_ADDRESS,GTK_THEME sh -c 'WEBKIT_DISABLE_COMPOSITING_MODE=1 ubiquity gtk_ui'";
  assert.deepEqual(system.execArgv(exec), ["sudo", "--preserve-env=DBUS_SESSION_BUS_ADDRESS,GTK_THEME", "sh", "-c", "WEBKIT_DISABLE_COMPOSITING_MODE=1 ubiquity gtk_ui"]);
  assert.deepEqual(system.execArgv(`sh -c 'echo "hi"' x`), ["sh", "-c", 'echo "hi"', "x"]);
});

test("splitThinking separates <think> blocks", () => {
  assert.deepEqual(ai.splitThinking("<think>plan</think>Cevap"), { thinking: "plan", answer: "Cevap" });
  assert.deepEqual(ai.splitThinking("Sadece cevap"), { thinking: "", answer: "Sadece cevap" });
});

test("parseCliOutput handles Claude JSON and plain text", () => {
  assert.equal(ai.parseCliOutput(JSON.stringify({ type: "result", result: "Merhaba" }), "claude"), "Merhaba");
  assert.equal(ai.parseCliOutput("düz metin", "other"), "düz metin");
  assert.throws(() => ai.parseCliOutput("", "claude"));
});

test("buildCliPrompt includes system prompt and history", () => {
  const p = ai.buildCliPrompt("Sistem", [{ role: "user", content: "Selam" }]);
  assert.match(p, /^Sistem/);
  assert.match(p, /Kullanıcı: Selam/);
  assert.match(p, /Asistan:$/);
});

test("MCP tool names are safe and bounded", () => {
  assert.match(mcp.safeName("glassai governance/x"), /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(mcp.flattenToolResult({ content: [{ type: "text", text: "a" }, { type: "text", text: "b" }] }).includes("a"), true);
});
