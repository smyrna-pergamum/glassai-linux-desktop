// The System Agent's engine: OpenCode (https://opencode.ai), embedded.
//
// GlassAI starts `opencode serve` on 127.0.0.1 with a generated config and
// drives it over its HTTP API: sessions, prompts, permission replies, and the
// /event server-sent-event stream that the agent window renders.
//
// The only choice left to the user is the model.  Providers:
//   glassai  the bundled llama-server (Qwen3 1.7B ships with GlassAI, plus
//            every GGUF the user downloads in "Modeller")
//   ollama   models the user pulled into Ollama, when it is running
//   api      the OpenAI-compatible API from Settings, when it has a key
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");
const { which, bundled } = require("./paths");
const models = require("./models");

const BUILTIN_FILE = "Qwen3-1.7B-Q4_K_M.gguf";
const CONTEXT = models.LLAMA_CONTEXT;

const AGENT_PROMPT = `You are the System Agent of GlassAI, a Linux desktop. You do tasks on the user's computer with your tools: bash, read, write, edit, list, webfetch.
- Reply only in the user's language (usually Turkish); never switch to Chinese or English. Be short.
- Use a tool whenever the answer depends on the computer; never guess file names, sizes or system state.
- For files outside the working folder use absolute paths (the home folder is ${os.homedir()}). Shell commands are run by CALLING the bash tool, never by writing them in your reply: to count the files in a folder call bash with command "ls -1 <folder> | wc -l", to see a folder call bash with "ls -la <folder>", to search text call bash with "grep -rn <text> <folder>".
- Prefer one clear command over many. Do not run destructive commands (rm -rf, mkfs, dd) unless the user asked for exactly that.
- The user approves every change; if a step is rejected, stop and say what you would have done.
- When done, give the result in one or two sentences.`;

class OpenCodeError extends Error {}

function modelId(file) {
  return path
    .basename(file, ".gguf")
    .toLowerCase()
    .replace(/[^a-z0-9.-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function builtinModel() {
  const file = bundled("models", BUILTIN_FILE);
  return fs.existsSync(file) ? file : null;
}

// Every model the agent can use, grouped by provider.
async function catalog(settings) {
  const list = [];
  const builtin = builtinModel();
  if (builtin) list.push({ provider: "glassai", id: "qwen3-1.7b", label: "Qwen3 1.7B (yerleşik)", file: builtin, builtin: true });
  for (const m of models.localGguf(settings.models.dir)) {
    list.push({ provider: "glassai", id: modelId(m.name), label: m.name.replace(/\.gguf$/i, ""), file: m.path });
  }
  const ollama = (settings.models.ollama_url || "http://127.0.0.1:11434").replace(/\/+$/, "");
  try {
    for (const t of await models.ollamaTags(ollama)) list.push({ provider: "ollama", id: t.name, label: `${t.name} (Ollama)` });
  } catch {
    /* Ollama not running */
  }
  const api = settings.ai.providers.api || {};
  if (api.api_key && api.model) list.push({ provider: "api", id: api.model, label: `${api.model} (API)` });
  // ids must be unique per provider
  const seen = new Set();
  return list.filter((m) => {
    const key = `${m.provider}/${m.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function buildConfig(list, settings, llamaPort) {
  const entry = (m) => [m.id, { name: m.label, tool_call: true, limit: { context: CONTEXT, output: 2048 } }];
  const provider = {};
  const group = (name) => list.filter((m) => m.provider === name);
  if (group("glassai").length) {
    provider.glassai = {
      npm: "@ai-sdk/openai-compatible",
      name: "GlassAI",
      options: { baseURL: `http://127.0.0.1:${llamaPort}/v1`, apiKey: "glassai" },
      models: Object.fromEntries(group("glassai").map(entry)),
    };
  }
  if (group("ollama").length) {
    const base = (settings.models.ollama_url || "http://127.0.0.1:11434").replace(/\/+$/, "");
    provider.ollama = {
      npm: "@ai-sdk/openai-compatible",
      name: "Ollama",
      options: { baseURL: `${base}/v1`, apiKey: "ollama" },
      models: Object.fromEntries(group("ollama").map(entry)),
    };
  }
  if (group("api").length) {
    const api = settings.ai.providers.api;
    provider.api = {
      npm: "@ai-sdk/openai-compatible",
      name: "API",
      options: { baseURL: api.base_url, apiKey: api.api_key },
      models: Object.fromEntries(group("api").map((m) => [m.id, { name: m.label, tool_call: true }])),
    };
  }
  const first = list[0];
  return {
    $schema: "https://opencode.ai/config.json",
    autoupdate: false,
    share: "disabled",
    snapshot: false,
    enabled_providers: Object.keys(provider),
    provider,
    ...(first ? { model: `${first.provider}/${first.id}`, small_model: `${first.provider}/${first.id}` } : {}),
    // A CPU reads ~100 prompt tokens/s: OpenCode's own prompt and tool list
    // (~7.6k tokens) took minutes.  A short prompt, fewer tools and no
    // separate title request keep the first answer within a minute or two.
    agent: { build: { prompt: AGENT_PROMPT }, title: { disable: true } },
    tools: { glob: false, grep: false, task: false, todowrite: false, todoread: false, skill: false, lsp: false, codesearch: false, websearch: false },
    // Every change to the computer waits for the user's answer in the agent window.
    permission: { edit: "ask", bash: "ask", webfetch: "ask", external_directory: "ask" },
  };
}

class OpenCodeServer {
  constructor({ dataDir, onEvent }) {
    this.dataDir = path.join(dataDir, "opencode");
    this.onEvent = onEvent;
    this.proc = null;
    this.port = 0;
    this.password = crypto.randomBytes(18).toString("hex");
    this.configText = "";
    this.log = "";
    this.starting = null;
    this.sse = null;
  }

  binary() {
    return which(bundled("bin", "opencode")) || which("opencode");
  }

  available() {
    return Boolean(this.binary());
  }

  running() {
    return Boolean(this.proc && this.proc.exitCode === null);
  }

  // (Re)start the server when it is down or the model list changed.
  async ensure(config) {
    const text = JSON.stringify(config, null, 2);
    if (this.running() && text === this.configText) return;
    if (this.starting) await this.starting.catch(() => {});
    if (this.running() && text === this.configText) return;
    this.starting = this.start(text);
    try {
      await this.starting;
    } finally {
      this.starting = null;
    }
  }

  async start(text) {
    const bin = this.binary();
    if (!bin) throw new OpenCodeError("OpenCode bulunamadı (GlassAI paketiyle gelmeliydi).");
    this.stop();
    fs.mkdirSync(this.dataDir, { recursive: true });
    const configFile = path.join(this.dataDir, "opencode.json");
    fs.writeFileSync(configFile, text, { mode: 0o600 });
    this.configText = text;
    this.port = await freePort();
    this.log = "";
    const proc = spawn(bin, ["serve", "--hostname", "127.0.0.1", "--port", String(this.port)], {
      cwd: os.homedir(),
      env: {
        ...process.env,
        OPENCODE_CONFIG: configFile,
        OPENCODE_SERVER_PASSWORD: this.password,
        OPENCODE_DISABLE_AUTOUPDATE: "1",
        OPENCODE_DISABLE_MODELS_FETCH: "1",
        OPENCODE_DISABLE_LSP_DOWNLOAD: "1",
        OPENCODE_DISABLE_DEFAULT_PLUGINS: "1",
        OPENCODE_DISABLE_CLAUDE_CODE: "1",
        OPENCODE_DISABLE_PROJECT_CONFIG: "1",
        OPENCODE_DISABLE_EMBEDDED_WEB_UI: "1",
        NO_COLOR: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    this.proc = proc;
    const append = (d) => (this.log = (this.log + d).slice(-6000));
    proc.stdout.on("data", append);
    proc.stderr.on("data", append);
    proc.on("exit", (code) => {
      if (this.proc !== proc) return;
      this.proc = null;
      this.configText = "";
      this.onEvent({ type: "glassai.server", properties: { running: false, code, log: this.log.slice(-400) } });
    });
    const until = Date.now() + 60000;
    while (Date.now() < until) {
      if (this.proc !== proc) throw new OpenCodeError(`OpenCode başlatılamadı: ${this.log.slice(-300)}`);
      try {
        await this.request("GET", "/global/health", undefined, 2000);
        this.listen(proc);
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 400));
      }
    }
    throw new OpenCodeError("OpenCode yanıt vermedi.");
  }

  headers() {
    const auth = Buffer.from(`opencode:${this.password}`).toString("base64");
    return { Authorization: `Basic ${auth}`, "Content-Type": "application/json" };
  }

  async request(method, route, body, timeoutMs = 30000) {
    const res = await fetch(`http://127.0.0.1:${this.port}${route}`, {
      method,
      headers: this.headers(),
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    if (!res.ok) throw new OpenCodeError(`OpenCode ${route}: HTTP ${res.status} ${text.slice(0, 200)}`);
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  // Server-sent events from /event, forwarded as parsed objects.
  async listen(proc) {
    const controller = new AbortController();
    if (this.sse) this.sse.abort();
    this.sse = controller;
    while (this.proc === proc && !controller.signal.aborted) {
      try {
        const res = await fetch(`http://127.0.0.1:${this.port}/event`, { headers: this.headers(), signal: controller.signal });
        let buffer = "";
        const decoder = new TextDecoder();
        for await (const chunk of res.body) {
          buffer += decoder.decode(chunk, { stream: true });
          let i;
          while ((i = buffer.indexOf("\n\n")) >= 0) {
            const block = buffer.slice(0, i);
            buffer = buffer.slice(i + 2);
            const data = block
              .split("\n")
              .filter((l) => l.startsWith("data:"))
              .map((l) => l.slice(5).trimStart())
              .join("\n");
            if (!data) continue;
            try {
              this.onEvent(JSON.parse(data));
            } catch {
              /* ignore malformed event */
            }
          }
        }
      } catch {
        /* reconnect below */
      }
      if (this.proc === proc && !controller.signal.aborted) await new Promise((r) => setTimeout(r, 1000));
    }
  }

  createSession(title) {
    return this.request("POST", "/session", { title: title || "Sistem Ajanı" });
  }

  prompt(sessionID, text, model) {
    return this.request("POST", `/session/${sessionID}/prompt_async`, {
      model: { providerID: model.provider, modelID: model.id },
      parts: [{ type: "text", text }],
    });
  }

  abort(sessionID) {
    return this.request("POST", `/session/${sessionID}/abort`, {});
  }

  replyPermission(id, reply) {
    return this.request("POST", `/permission/${id}/reply`, { reply });
  }

  replyQuestion(id, answers) {
    return this.request("POST", `/question/${id}/reply`, { answers });
  }

  rejectQuestion(id) {
    return this.request("POST", `/question/${id}/reject`, {});
  }

  stop() {
    if (this.sse) this.sse.abort();
    this.sse = null;
    if (this.proc) {
      try {
        this.proc.kill();
      } catch {
        /* ignore */
      }
    }
    this.proc = null;
    this.configText = "";
  }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = require("net").createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

module.exports = { OpenCodeServer, OpenCodeError, catalog, buildConfig, builtinModel, modelId, BUILTIN_FILE };
