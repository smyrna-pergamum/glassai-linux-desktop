"use strict";
const test = require("node:test");
const assert = require("node:assert");
const opencode = require("../lib/opencode");

const settings = {
  models: { ollama_url: "http://127.0.0.1:11434" },
  ai: { providers: { api: { base_url: "https://api.example.com/v1", api_key: "k", model: "m1" } } },
};

test("modelId turns GGUF file names into provider-safe ids", () => {
  assert.strictEqual(opencode.modelId("/x/Qwen3-1.7B-Q4_K_M.gguf"), "qwen3-1.7b-q4-k-m");
  assert.strictEqual(opencode.modelId("Llama 3.2 (3B).gguf"), "llama-3.2-3b");
});

test("buildConfig: one provider per source, permissions ask, small prompt", () => {
  const list = [
    { provider: "glassai", id: "qwen3-1.7b", label: "Qwen3 1.7B (yerleşik)", builtin: true },
    { provider: "glassai", id: "phi-4", label: "phi-4" },
    { provider: "ollama", id: "llama3.2:3b", label: "llama3.2:3b (Ollama)" },
    { provider: "api", id: "m1", label: "m1 (API)" },
  ];
  const c = opencode.buildConfig(list, settings, 8080);
  assert.deepStrictEqual(c.enabled_providers, ["glassai", "ollama", "api"]);
  assert.strictEqual(c.provider.glassai.options.baseURL, "http://127.0.0.1:8080/v1");
  assert.deepStrictEqual(Object.keys(c.provider.glassai.models), ["qwen3-1.7b", "phi-4"]);
  assert.strictEqual(c.provider.ollama.options.baseURL, "http://127.0.0.1:11434/v1");
  assert.strictEqual(c.provider.api.options.apiKey, "k");
  assert.strictEqual(c.model, "glassai/qwen3-1.7b");
  for (const p of ["edit", "bash", "webfetch", "external_directory"]) assert.strictEqual(c.permission[p], "ask");
  assert.strictEqual(c.agent.title.disable, true);
  assert.ok(c.agent.build.prompt.length < 2000);
  assert.strictEqual(c.autoupdate, false);
});

test("buildConfig without models has no providers", () => {
  const c = opencode.buildConfig([], settings, 8080);
  assert.deepStrictEqual(c.enabled_providers, []);
  assert.strictEqual(c.model, undefined);
});
