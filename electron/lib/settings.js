// Settings shared with the Python agent (glassai/config.py reads the same file).
// ~/.config/glassai-desktop/settings.json, mode 0600 because it can hold API keys.
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");

const CONFIG_DIR =
  process.env.GLASSAI_CONFIG_DIR || path.join(os.homedir(), ".config", "glassai-desktop");
const SETTINGS_FILE = path.join(CONFIG_DIR, "settings.json");
const NOTES_FILE = path.join(CONFIG_DIR, "notes.txt");
const DATA_DIR =
  process.env.GLASSAI_DATA_DIR || path.join(os.homedir(), ".local", "share", "glassai");

const ENGINE_CHOICES = [
  ["local", "Yerel model (Ollama / llama.cpp / LM Studio)"],
  ["magnitude", "Magnitude (yerel motor)"],
  ["api", "Uzak API (OpenAI uyumlu)"],
  ["claude", "Claude Code (CLI)"],
  ["codex", "OpenAI Codex (CLI)"],
];

const DEFAULT_SETTINGS = {
  dark_theme: true,
  // Desktop wallpaper: kind "default" (glass orbs + waves) or "image" (a file,
  // e.g. the PNG SPINNAKER renders under <userData>/spinnaker/).
  wallpaper: { kind: "default", path: "", style: "fill", source: "" },
  // Optional accent colour (#rrggbb) applied to the shell; "" keeps the default blue.
  accent: "",
  display_name: "",
  lang: "TR",
  // Keyboard layouts (XKB): empty = keep what the system set up.
  keyboard: { layouts: [], toggle: "grp:alt_shift_toggle" },
  // Windows programs through Wine
  wine: { prefix: "" }, // empty = ~/.wine
  pinned: { files: true, browser: true, notes: false, settings: false, agent: true },
  window_geometry: {},
  assistant: {
    avatar: "robot", // "robot" | "hud"
  },
  tasks: [],
  models: {
    backend: "ollama", // "ollama" | "gguf"
    ollama_url: "http://127.0.0.1:11434",
    dir: path.join(DATA_DIR, "models"),
    hf_token: "",
    llama_server: "llama-server",
    llama_port: 8080,
  },
  ai: {
    engine: "local",
    temperature: 0.7,
    thinking: false,
    request_timeout: 180,
    system_prompt:
      "Sen GlassAI masaüstü ortamının asistanısın. Kısa, net ve Türkçe yanıt ver. " +
      "Gerektiğinde sana verilen araçları kullan ve sonucu özetle. " +
      "Emin olmadığın bilgileri uydurma.",
    providers: {
      magnitude: { base_url: "http://127.0.0.1:10100/inference/v1", model: "", api_key: "" },
      // GlassAI's own llama-server with the bundled Qwen3 (Ollama: :11434/v1)
      local: { base_url: "http://127.0.0.1:8080/v1", model: "qwen3-1.7b", api_key: "" },
      api: { base_url: "https://api.openai.com/v1", model: "gpt-4o-mini", api_key: "" },
      claude: { command: "claude", args: "-p --output-format json", model: "" },
      codex: { command: "codex", args: "exec --skip-git-repo-check", model: "" },
    },
    mcp: {
      // Small local models get slow and confused with dozens of tool schemas,
      // so tools are opt-in from the assistant's "Entegrasyonlar" page.
      enabled: false,
      servers: [
        { name: "glassai-governance", command: "glassai-agent", args: "mcp", enabled: true },
        { name: "claude-code", command: "claude", args: "mcp serve", enabled: false },
        { name: "codex", command: "codex", args: "mcp-server", enabled: false },
      ],
    },
  },
  agent: {
    enabled: true,
    mode: "ask",
    max_steps: 12,
    command_timeout: 120,
    allowed_roots: ["~", "/tmp", "/var/tmp"],
    allow_network: true,
    dry_run: false,
    audit: true,
    runtime: { command: "opencode", args: "run", enabled: false },
    model: "", // System Agent model, "provider/id"; empty = built-in Qwen3
    confirm_risks: ["write", "execute", "system", "destructive"],
  },
};

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const clone = (v) => JSON.parse(JSON.stringify(v));

function deepMerge(base, override) {
  const result = clone(base);
  for (const [key, value] of Object.entries(override || {})) {
    if (isObject(value) && isObject(result[key])) result[key] = deepMerge(result[key], value);
    else result[key] = clone(value);
  }
  return result;
}

function readJson(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    return isObject(data) ? data : {};
  } catch {
    return {};
  }
}

function load(file = SETTINGS_FILE) {
  const settings = deepMerge(DEFAULT_SETTINGS, readJson(file));
  const ids = ENGINE_CHOICES.map(([id]) => id);
  if (!ids.includes(settings.ai.engine)) settings.ai.engine = "local";
  if (!["robot", "hud"].includes(settings.assistant.avatar)) settings.assistant.avatar = "robot";
  return settings;
}

function save(settings, file = SETTINGS_FILE) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(settings, null, 2) + "\n", { mode: 0o600 });
  try {
    fs.chmodSync(tmp, 0o600);
  } catch {
    /* non-POSIX filesystems */
  }
  fs.renameSync(tmp, file);
}

function splitArgs(text) {
  if (!text) return [];
  if (Array.isArray(text)) return text.map(String);
  const out = [];
  let cur = "";
  let quote = null;
  let has = false;
  for (const ch of String(text)) {
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      has = true;
    } else if (/\s/.test(ch)) {
      if (cur || has) out.push(cur);
      cur = "";
      has = false;
    } else {
      cur += ch;
    }
  }
  if (cur || has) out.push(cur);
  return out;
}

function enabledMcpServers(settings) {
  const mcp = (settings.ai || {}).mcp || {};
  if (!mcp.enabled) return [];
  return (mcp.servers || [])
    .filter((s) => s.enabled !== false && (s.command || "").trim())
    .map((s) => ({
      name: (s.name || s.command).trim() || s.command,
      command: s.command.trim(),
      args: splitArgs(s.args),
    }));
}

function engineLabel(settings) {
  const engine = settings.ai.engine;
  const found = ENGINE_CHOICES.find(([id]) => id === engine);
  return found ? found[1] : engine;
}

module.exports = {
  CONFIG_DIR,
  SETTINGS_FILE,
  NOTES_FILE,
  DATA_DIR,
  ENGINE_CHOICES,
  DEFAULT_SETTINGS,
  deepMerge,
  load,
  save,
  splitArgs,
  enabledMcpServers,
  engineLabel,
};
