// AI engines for the assistant.
//
//   local / magnitude / api   OpenAI-compatible HTTP (/models, /chat/completions),
//                             streamed, with an MCP function-calling loop
//   claude                    Claude Code CLI  (claude -p --output-format json)
//   codex                     OpenAI Codex CLI (codex exec)
"use strict";

const { spawn } = require("child_process");
const path = require("path");
const { enabledMcpServers, splitArgs } = require("./settings");
const { MCPToolbox } = require("./mcp");
const { which } = require("./paths");

const MAX_TOOL_ROUNDS = 8;

class AIError extends Error {}

const short = (text, limit = 400) => {
  const t = String(text || "").trim().replace(/\s+/g, " ");
  return t.length > limit ? t.slice(0, limit) + "…" : t;
};

function provider(settings) {
  const engine = settings.ai.engine;
  return { engine, ...(settings.ai.providers[engine] || {}) };
}

function joinUrl(base, suffix) {
  if (!base) throw new AIError("Sunucu adresi (base URL) boş.");
  return base.replace(/\/+$/, "") + "/" + suffix.replace(/^\/+/, "");
}

async function httpJson(method, url, body, apiKey, { timeoutMs = 30000, signal } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("timeout")), timeoutMs);
  if (signal) signal.addEventListener("abort", () => controller.abort(signal.reason), { once: true });
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  let response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    if (signal && signal.aborted) throw new AIError("İstek durduruldu.");
    if (controller.signal.aborted) throw new AIError(`İstek zaman aşımına uğradı (${url}).`);
    throw new AIError(`Sunucuya ulaşılamadı (${url}). Motor çalışıyor mu ve adres doğru mu?`);
  } finally {
    clearTimeout(timer);
  }
  const text = await response.text();
  if (!response.ok) throw new AIError(`HTTP ${response.status}: ${short(text)}`);
  try {
    return JSON.parse(text);
  } catch {
    throw new AIError(`Sunucu JSON döndürmedi: ${short(text)}`);
  }
}

async function listModels(settings) {
  const p = provider(settings);
  if (p.engine === "claude" || p.engine === "codex") return [];
  const data = await httpJson("GET", joinUrl(p.base_url, "models"), undefined, p.api_key);
  const items = data.data || data.models || [];
  const ids = items
    .map((item) => (typeof item === "string" ? item : item.id || item.name))
    .filter(Boolean)
    .map(String);
  return [...new Set(ids)].sort();
}

async function resolveModel(settings) {
  const p = provider(settings);
  if (p.model) return p.model;
  const models = await listModels(settings);
  if (!models.length) {
    throw new AIError("Sunucuda model yok. AI Asistan → Modeller sayfasından bir model indirin veya seçin.");
  }
  return models[0];
}

async function testConnection(settings) {
  const p = provider(settings);
  if (p.engine === "claude" || p.engine === "codex") {
    const label = p.engine === "claude" ? "Claude Code" : "OpenAI Codex";
    const found = which(p.command);
    if (!found) throw new AIError(`'${p.command}' PATH içinde bulunamadı (${label}).`);
    const version = await runProcess(found, ["--version"], 20000).catch(() => ({ stdout: "" }));
    const first = (version.stdout || "").trim().split("\n")[0];
    return `${label} bulundu: ${found}${first ? " — " + first : ""}`;
  }
  const models = await listModels(settings);
  if (!models.length) throw new AIError("Sunucu yanıt verdi ama model listesi boş.");
  const preview = models.slice(0, 4).join(", ") + (models.length > 4 ? "…" : "");
  return `Bağlantı tamam — ${models.length} model: ${preview}`;
}

// ---------------------------------------------------------------------------
// streaming chat with tool calls
// ---------------------------------------------------------------------------
async function streamChat({ url, apiKey, payload, signal, onToken, onReasoning, timeoutMs }) {
  const controller = new AbortController();
  let timer = setTimeout(() => controller.abort(new Error("timeout")), timeoutMs);
  const bump = () => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(new Error("timeout")), timeoutMs);
  };
  if (signal) signal.addEventListener("abort", () => controller.abort(signal.reason), { once: true });
  const headers = { "Content-Type": "application/json", Accept: "text/event-stream" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({ ...payload, stream: true }),
      signal: controller.signal,
    });
  } catch {
    clearTimeout(timer);
    if (signal && signal.aborted) throw new AIError("Yanıt durduruldu.");
    if (controller.signal.aborted) throw new AIError("İstek zaman aşımına uğradı.");
    throw new AIError(`Sunucuya ulaşılamadı (${url}). Motor çalışıyor mu?`);
  }
  if (!response.ok) {
    clearTimeout(timer);
    throw new AIError(`HTTP ${response.status}: ${short(await response.text())}`);
  }

  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("event-stream")) {
    // server ignored stream:true
    clearTimeout(timer);
    const data = await response.json();
    const message = ((data.choices || [])[0] || {}).message || {};
    const content = normalizeContent(message.content);
    if (content) onToken(content);
    const reasoning = normalizeContent(message.reasoning_content || message.reasoning);
    return { content, reasoning, tool_calls: message.tool_calls || [], usage: data.usage };
  }

  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  let reasoning = "";
  let usage = null;
  const calls = [];
  try {
    for await (const chunk of response.body) {
      bump();
      buffer += decoder.decode(chunk, { stream: true });
      let idx;
      while ((idx = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") continue;
        let event;
        try {
          event = JSON.parse(data);
        } catch {
          continue;
        }
        if (event.usage) usage = event.usage;
        const delta = ((event.choices || [])[0] || {}).delta || {};
        const piece = normalizeContent(delta.content);
        if (piece) {
          content += piece;
          onToken(piece);
        }
        // reasoning models: Ollama sends delta.reasoning, vLLM/llama.cpp delta.reasoning_content
        const thought = normalizeContent(delta.reasoning_content ?? delta.reasoning);
        if (thought) {
          reasoning += thought;
          if (onReasoning) onReasoning(thought);
        }
        for (const tc of delta.tool_calls || []) {
          const i = tc.index ?? calls.length;
          calls[i] = calls[i] || { id: "", type: "function", function: { name: "", arguments: "" } };
          if (tc.id) calls[i].id = tc.id;
          if (tc.function && tc.function.name) calls[i].function.name += tc.function.name;
          if (tc.function && tc.function.arguments) calls[i].function.arguments += tc.function.arguments;
        }
      }
    }
  } catch (err) {
    if (signal && signal.aborted) throw new AIError("Yanıt durduruldu.");
    throw new AIError(`Akış kesildi: ${err.message}`);
  } finally {
    clearTimeout(timer);
  }
  return { content, reasoning, tool_calls: calls.filter(Boolean), usage };
}

function normalizeContent(content) {
  if (content == null) return "";
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((p) => (typeof p === "string" ? p : p.text || p.content || "")).join("");
  return String(content);
}

// Thinking models (Qwen 3.x etc.) may emit <think>…</think>; keep it apart.
function splitThinking(text) {
  const match = /<think>([\s\S]*?)(<\/think>|$)/.exec(text);
  if (!match) return { thinking: "", answer: text.trim() };
  return { thinking: match[1].trim(), answer: text.replace(match[0], "").trim() };
}

class Engine {
  constructor(getSettings) {
    this.getSettings = getSettings;
    this.toolbox = null;
    this.toolboxKey = null;
  }

  async prepareToolbox(settings, onEvent) {
    const servers = enabledMcpServers(settings);
    const key = JSON.stringify(servers);
    if (key === this.toolboxKey) return this.toolbox;
    this.closeToolbox();
    this.toolboxKey = key;
    if (!servers.length) return null;
    onEvent({ kind: "status", text: "MCP araçları başlatılıyor…" });
    const toolbox = new MCPToolbox(servers);
    await toolbox.open();
    for (const error of toolbox.errors) onEvent({ kind: "tool", text: `MCP: ${error}` });
    this.toolbox = toolbox;
    return toolbox;
  }

  closeToolbox() {
    if (this.toolbox) this.toolbox.close();
    this.toolbox = null;
    this.toolboxKey = null;
  }

  async ask(history, onEvent, signal) {
    const settings = this.getSettings();
    const ai = settings.ai;
    const p = provider(settings);
    const systemPrompt = (ai.system_prompt || "").trim();
    const started = Date.now();

    if (p.engine === "claude" || p.engine === "codex") {
      const label = p.engine === "claude" ? "Claude Code" : "OpenAI Codex";
      onEvent({ kind: "status", text: `${label} yanıtlıyor…` });
      const answer = await askCli(p, label, buildCliPrompt(systemPrompt, history), ai.request_timeout, signal);
      return { text: answer, model: p.model || label, ms: Date.now() - started };
    }

    const toolbox = await this.prepareToolbox(settings, onEvent);
    const tools = toolbox ? toolbox.definitions() : [];
    const model = await resolveModel(settings);
    onEvent({ kind: "status", text: tools.length ? `${tools.length} araç hazır · ${model}` : `${model} düşünüyor…` });

    const messages = [];
    if (systemPrompt) messages.push({ role: "system", content: systemPrompt });
    messages.push(...history);
    const url = joinUrl(p.base_url, "chat/completions");
    let usage = null;

    // Local reasoning models (Qwen 3.5, Gemma 4…) think for a long time before
    // answering; on CPUs that feels frozen.  Thinking is off unless enabled.
    let noThinking = p.engine === "local" && !ai.thinking;
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const payload = { model, messages, temperature: Number(ai.temperature ?? 0.7) };
      if (noThinking) payload.reasoning_effort = "none";
      if (tools.length) {
        payload.tools = tools;
        payload.tool_choice = "auto";
      }
      const request = {
        url,
        apiKey: p.api_key,
        payload,
        signal,
        timeoutMs: (Number(ai.request_timeout) || 180) * 1000,
        onToken: (piece) => onEvent({ kind: "token", text: piece }),
        onReasoning: (piece) => onEvent({ kind: "thinking", text: piece }),
      };
      let message;
      try {
        message = await streamChat(request);
      } catch (err) {
        // an older server may reject reasoning_effort: retry once without it
        if (!noThinking || !/HTTP 4\d\d/.test(err.message)) throw err;
        noThinking = false;
        delete payload.reasoning_effort;
        message = await streamChat(request);
      }
      usage = message.usage || usage;
      if (!message.tool_calls.length) {
        const split = splitThinking(message.content);
        const answer = split.answer;
        const thinking = [message.reasoning, split.thinking].filter(Boolean).join("\n").trim();
        if (!answer && !thinking) throw new AIError("Model boş yanıt döndürdü.");
        return { text: answer || thinking, thinking, model, usage, ms: Date.now() - started };
      }
      messages.push({ role: "assistant", content: message.content || "", tool_calls: message.tool_calls });
      onEvent({ kind: "reset" });
      for (const call of message.tool_calls) {
        const name = call.function.name || "tool";
        onEvent({ kind: "tool", text: `${name} çalıştırılıyor` });
        let args = {};
        try {
          args = JSON.parse(call.function.arguments || "{}");
        } catch {
          args = {};
        }
        const result = await toolbox.call(name, args);
        messages.push({ role: "tool", tool_call_id: call.id || name, content: result || "(boş sonuç)" });
      }
    }
    throw new AIError("Araç çağrısı sınırına ulaşıldı; MCP araçlarını kapatmayı deneyin.");
  }
}

// ---------------------------------------------------------------------------
// CLI engines
// ---------------------------------------------------------------------------
function runProcess(command, args, timeoutMs, signal) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new AIError(`${path.basename(command)} ${Math.round(timeoutMs / 1000)} saniyede yanıt vermedi.`));
    }, timeoutMs);
    if (signal) signal.addEventListener("abort", () => child.kill(), { once: true });
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(new AIError(`${command} çalıştırılamadı: ${err.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (signal && signal.aborted) return reject(new AIError("Yanıt durduruldu."));
      resolve({ code, stdout, stderr });
    });
  });
}

async function askCli(p, label, prompt, timeoutSec, signal) {
  const found = which(p.command);
  if (!found) throw new AIError(`'${p.command}' bulunamadı. ${label} kurulu ve oturum açmış olmalı.`);
  const args = [...splitArgs(p.args)];
  if (p.model) args.push("--model", p.model);
  args.push(prompt);
  const { code, stdout, stderr } = await runProcess(found, args, (Number(timeoutSec) || 300) * 1000, signal);
  if (code !== 0) throw new AIError(`${label} hata verdi (kod ${code}): ${short(stderr || stdout)}`);
  return parseCliOutput(stdout, p.command);
}

function parseCliOutput(stdout, command = "") {
  const text = String(stdout || "").trim();
  if (!text) throw new AIError("Komut boş yanıt döndürdü.");
  const base = path.basename(command);
  const tryJson = (t) => {
    try {
      return JSON.parse(t);
    } catch {
      return undefined;
    }
  };
  if (base.includes("codex")) {
    const chunks = [];
    for (const line of text.split("\n")) {
      const event = tryJson(line.trim());
      if (!event || typeof event !== "object") continue;
      const item = event.item || event.msg || event;
      if (["agent_message", "message", "assistant", "output_text"].includes(item.type)) {
        const value = normalizeContent(item.text || item.message || item.content);
        if (value.trim()) chunks.push(value.trim());
      }
    }
    if (chunks.length) return [...new Set(chunks)].join("\n\n");
  }
  const parsed = tryJson(text);
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    for (const key of ["result", "text", "message", "content", "response"]) {
      if (typeof parsed[key] === "string" && parsed[key].trim()) return parsed[key].trim();
    }
  }
  return text;
}

function buildCliPrompt(systemPrompt, history, limit = 12) {
  const lines = [systemPrompt.trim(), "", "Sohbet:"];
  for (const m of history.slice(-limit)) {
    lines.push(`${m.role === "user" ? "Kullanıcı" : "Asistan"}: ${m.content}`);
  }
  lines.push("Asistan:");
  return lines.join("\n");
}

module.exports = {
  AIError,
  Engine,
  listModels,
  testConnection,
  parseCliOutput,
  buildCliPrompt,
  splitThinking,
  httpJson,
};
