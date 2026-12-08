// Local model management: Hugging Face search/download, Ollama, llama.cpp.
//
// Two ways to run a downloaded model:
//   * Ollama   — `POST /api/pull {"model": "hf.co/<repo>:<quant>"}` pulls a GGUF
//                straight from Hugging Face; the assistant then talks to Ollama's
//                OpenAI-compatible API on :11434/v1.
//   * GGUF     — the .gguf file is downloaded into ~/.local/share/glassai/models
//                and served by llama.cpp's `llama-server` (OpenAI-compatible).
"use strict";

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { which, bundled } = require("./paths");

const HF = "https://huggingface.co";

// Verified on Hugging Face (public, Q4_K_M present). Sizes are the Q4_K_M file.
const RECOMMENDED = [
  { repo: "unsloth/Qwen3.5-0.8B-GGUF", name: "Qwen3.5 0.8B", size_gb: 0.53, ram_gb: 2,
    tags: ["Çok hafif", "Sanal makine"], desc: "En küçük seçenek. Zayıf donanımda ve VirtualBox'ta hızlı yanıt verir." },
  { repo: "unsloth/Qwen3.5-2B-GGUF", name: "Qwen3.5 2B", size_gb: 1.28, ram_gb: 4,
    tags: ["Hafif", "Türkçe"], desc: "Günlük sohbet ve kısa görevler için iyi denge." },
  { repo: "unsloth/Llama-3.2-3B-Instruct-GGUF", name: "Llama 3.2 3B Instruct", size_gb: 2.02, ram_gb: 5,
    tags: ["Hafif", "Genel"], desc: "Meta'nın küçük talimat modeli; özetleme ve yazım için." },
  { repo: "unsloth/Phi-4-mini-instruct-GGUF", name: "Phi-4 mini", size_gb: 2.49, ram_gb: 5,
    tags: ["Mantık", "Kod"], desc: "Microsoft'un küçük modeli; mantık ve kod sorularında güçlü." },
  { repo: "unsloth/Qwen3.5-4B-GGUF", name: "Qwen3.5 4B", size_gb: 2.74, ram_gb: 6,
    tags: ["Önerilen", "Türkçe", "Araç kullanımı"], desc: "Masaüstü asistanı için en dengeli seçim; MCP araçlarını iyi kullanır." },
  { repo: "unsloth/gemma-4-E2B-it-GGUF", name: "Gemma 4 E2B", size_gb: 3.11, ram_gb: 6,
    tags: ["Çok dilli"], desc: "Google'ın verimli küçük modeli; çok dilli metinlerde başarılı." },
  { repo: "ytu-ce-cosmos/Turkish-Llama-8b-Instruct-v0.1-GGUF", name: "Turkish Llama 8B", size_gb: 4.92, ram_gb: 9,
    tags: ["Türkçe"], desc: "YTÜ COSMOS'un Türkçe için eğitilmiş modeli." },
  { repo: "unsloth/gemma-4-E4B-it-GGUF", name: "Gemma 4 E4B", size_gb: 4.98, ram_gb: 9,
    tags: ["Çok dilli", "Kalite"], desc: "E2B'nin daha güçlü kardeşi." },
  { repo: "unsloth/Qwen3.5-9B-GGUF", name: "Qwen3.5 9B", size_gb: 5.68, ram_gb: 10,
    tags: ["Kalite", "Araç kullanımı"], desc: "16 GB RAM'li makinelerde en iyi yerel kalite." },
  { repo: "ytu-ce-cosmos/Turkish-Gemma-9b-T1-GGUF", name: "Turkish Gemma 9B", size_gb: 5.76, ram_gb: 10,
    tags: ["Türkçe", "Kalite"], desc: "Türkçe akıl yürütme için ince ayarlanmış Gemma." },
];

class ModelError extends Error {}

function hfHeaders(token) {
  const headers = { "User-Agent": "glassai-desktop" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function getJson(url, { token, timeoutMs = 20000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: hfHeaders(token), signal: controller.signal });
    if (res.status === 401 || res.status === 403) {
      throw new ModelError("Bu model erişim onayı istiyor (gated). Hugging Face token girin ve modelin sayfasında erişim isteyin.");
    }
    if (!res.ok) throw new ModelError(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return await res.json();
  } catch (err) {
    if (err instanceof ModelError) throw err;
    throw new ModelError(`Hugging Face'e ulaşılamadı: ${err.message}`);
  } finally {
    clearTimeout(timer);
  }
}

async function hfSearch(query, token) {
  const params = new URLSearchParams({
    search: query,
    filter: "gguf",
    sort: "downloads",
    direction: "-1",
    limit: "24",
  });
  const data = await getJson(`${HF}/api/models?${params}`, { token });
  return data.map((m) => ({
    repo: m.id,
    downloads: m.downloads || 0,
    likes: m.likes || 0,
    updated: m.lastModified || m.createdAt || "",
    pipeline: m.pipeline_tag || "",
  }));
}

async function hfFiles(repo, token) {
  const data = await getJson(`${HF}/api/models/${repo}/tree/main?recursive=true`, { token });
  return data
    .filter((f) => f.type === "file" && f.path.toLowerCase().endsWith(".gguf"))
    .map((f) => ({
      path: f.path,
      size: (f.lfs && f.lfs.size) || f.size || 0,
      quant: quantOf(f.path),
      projector: /mmproj/i.test(f.path),
      split: /-\d{5}-of-\d{5}\.gguf$/i.test(f.path),
    }))
    .sort((a, b) => a.size - b.size);
}

function quantOf(file) {
  const m = /(?:^|[-_.])((?:UD-)?(?:I?Q\d(?:_[A-Z0-9]+)*|F16|BF16|F32))(?=[-_.]|\.gguf$)/i.exec(path.basename(file));
  return m ? m[1].toUpperCase() : "";
}

// Choose the file to download: Q4_K_M preferred, then other 4-bit, then smallest.
function pickQuantFile(files, preferred = "Q4_K_M") {
  const usable = files.filter((f) => !f.projector && !f.split);
  if (!usable.length) return null;
  const want = preferred.toUpperCase();
  return (
    usable.find((f) => f.quant === want) ||
    usable.find((f) => f.quant === `UD-${want}`) ||
    usable.find((f) => /Q4/.test(f.quant)) ||
    usable[0]
  );
}

function ollamaName(repo, quant = "Q4_K_M") {
  return `hf.co/${repo}${quant ? ":" + quant : ""}`;
}

// ---------------------------------------------------------------------------
// direct GGUF download (resumable)
// ---------------------------------------------------------------------------
async function downloadFile({ repo, file, dir, token, onProgress, signal }) {
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, repo.replace("/", "__"), path.basename(file));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const part = `${target}.part`;
  if (fs.existsSync(target)) return target;

  let start = fs.existsSync(part) ? fs.statSync(part).size : 0;
  const headers = hfHeaders(token);
  if (start > 0) headers.Range = `bytes=${start}-`;
  const url = `${HF}/${repo}/resolve/main/${file.split("/").map(encodeURIComponent).join("/")}?download=true`;
  let res;
  try {
    res = await fetch(url, { headers, signal, redirect: "follow" });
  } catch (err) {
    if (signal && signal.aborted) throw new ModelError("İndirme durduruldu (kaldığı yerden devam edebilir).");
    throw new ModelError(`İndirme başlatılamadı: ${err.message}`);
  }
  if (res.status === 401 || res.status === 403) throw new ModelError("Gated model: Hugging Face token gerekiyor.");
  if (res.status === 416) {
    fs.renameSync(part, target);
    return target;
  }
  if (!res.ok) throw new ModelError(`HTTP ${res.status} (${file})`);
  if (start > 0 && res.status !== 206) start = 0; // server ignored Range
  const total = start + Number(res.headers.get("content-length") || 0);
  const out = fs.createWriteStream(part, { flags: start > 0 ? "a" : "w" });
  let done = start;
  let last = 0;
  try {
    for await (const chunk of res.body) {
      if (!out.write(chunk)) await new Promise((r) => out.once("drain", r));
      done += chunk.length;
      const now = Date.now();
      if (now - last > 250) {
        last = now;
        onProgress && onProgress({ completed: done, total, status: "İndiriliyor" });
      }
    }
  } catch (err) {
    await new Promise((r) => out.end(r));
    if (signal && signal.aborted) throw new ModelError("İndirme durduruldu (kaldığı yerden devam edebilir).");
    throw new ModelError(`İndirme kesildi: ${err.message}`);
  }
  await new Promise((r) => out.end(r));
  fs.renameSync(part, target);
  onProgress && onProgress({ completed: total, total, status: "Tamamlandı" });
  return target;
}

function localGguf(dir) {
  const out = [];
  const walk = (d) => {
    let entries = [];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.toLowerCase().endsWith(".gguf") && !/mmproj/i.test(e.name)) {
        out.push({ path: p, name: e.name, repo: path.basename(d).replace("__", "/"), size: fs.statSync(p).size });
      }
    }
  };
  walk(dir);
  return out;
}

function deleteGguf(dir, file) {
  const resolved = path.resolve(file);
  if (!resolved.startsWith(path.resolve(dir) + path.sep)) throw new ModelError("Model klasörü dışında silme reddedildi.");
  fs.rmSync(resolved, { force: true });
  try {
    fs.rmdirSync(path.dirname(resolved));
  } catch {
    /* not empty */
  }
}

// ---------------------------------------------------------------------------
// Ollama
// ---------------------------------------------------------------------------
async function ollamaStatus(base) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(`${base}/api/version`, { signal: controller.signal });
    clearTimeout(timer);
    const data = await res.json();
    return { running: true, version: data.version || "", installed: true };
  } catch {
    return { running: false, version: "", installed: Boolean(which("ollama")) };
  }
}

async function ollamaTags(base) {
  const res = await fetch(`${base}/api/tags`);
  if (!res.ok) throw new ModelError(`Ollama: HTTP ${res.status}`);
  const data = await res.json();
  return (data.models || []).map((m) => ({
    name: m.name,
    size: m.size || 0,
    family: (m.details && m.details.family) || "",
    params: (m.details && m.details.parameter_size) || "",
    quant: (m.details && m.details.quantization_level) || "",
  }));
}

async function ollamaPull(base, model, onProgress, signal) {
  let res;
  try {
    res = await fetch(`${base}/api/pull`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, stream: true }),
      signal,
    });
  } catch (err) {
    if (signal && signal.aborted) throw new ModelError("İndirme durduruldu.");
    throw new ModelError("Ollama çalışmıyor. Terminalde: ollama serve");
  }
  if (!res.ok) throw new ModelError(`Ollama: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  const decoder = new TextDecoder();
  let buffer = "";
  let lastLayer = { completed: 0, total: 0 };
  try {
    for await (const chunk of res.body) {
      buffer += decoder.decode(chunk, { stream: true });
      let idx;
      while ((idx = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line) continue;
        let event;
        try {
          event = JSON.parse(line);
        } catch {
          continue;
        }
        if (event.error) throw new ModelError(`Ollama: ${event.error}`);
        if (event.total) lastLayer = { completed: event.completed || 0, total: event.total };
        onProgress && onProgress({ status: event.status || "", ...lastLayer });
        if (event.status === "success") return true;
      }
    }
  } catch (err) {
    if (err instanceof ModelError) throw err;
    if (signal && signal.aborted) throw new ModelError("İndirme durduruldu.");
    throw new ModelError(`Ollama akışı kesildi: ${err.message}`);
  }
  return true;
}

async function ollamaDelete(base, model) {
  const res = await fetch(`${base}/api/delete`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model }),
  });
  if (!res.ok) throw new ModelError(`Ollama: HTTP ${res.status}`);
}

// ---------------------------------------------------------------------------
// llama.cpp server
// ---------------------------------------------------------------------------
// Context of the built-in server.  Its f16 KV cache costs ~115 KB per token
// for Qwen3 1.7B: 10k tokens = ~1.2 GB on top of the 1.1 GB model.
const LLAMA_CONTEXT = 10240;

class LlamaServer {
  constructor() {
    this.proc = null;
    this.model = null;
    this.log = "";
  }

  status() {
    return { running: Boolean(this.proc && this.proc.exitCode === null), model: this.model, log: this.log.slice(-600) };
  }

  start(binary, file, port) {
    // the llama-server that ships with GlassAI is the fallback
    const found = which(binary || "llama-server") || which(bundled("llama", "llama-server"));
    if (!found) throw new ModelError("llama-server bulunamadı. llama.cpp kurun veya Ollama kullanın.");
    this.stop();
    this.log = "";
    this.model = file;
    this.port = port || 8080;
    // One slot with the whole context (agents send long prompts), flash
    // attention, and short thinking: small Qwen3 models call tools reliably
    // only when they may think a little (the assistant can still turn it off
    // per request).
    const args = ["-m", file, "--host", "127.0.0.1", "--port", String(this.port), "-c", String(LLAMA_CONTEXT), "-np", "1",
      "--jinja", "-fa", "on", "-rea", "on", "--reasoning-budget", "384", "--no-webui"];
    this.proc = spawn(found, args, {
      stdio: ["ignore", "pipe", "pipe"],
    });
    const append = (d) => (this.log = (this.log + d).slice(-60000));
    this.proc.stdout.on("data", append);
    this.proc.stderr.on("data", append);
    const proc = this.proc;
    proc.on("exit", () => {
      if (this.proc === proc) this.proc = null;
    });
    return `http://127.0.0.1:${this.port}/v1`;
  }

  // Start (or switch to) `file` and wait until the model is loaded.
  async ensure(binary, file, port, timeoutMs = 180000) {
    const running = this.proc && this.proc.exitCode === null;
    if (!running || this.model !== file || this.port !== (port || 8080)) this.start(binary, file, port);
    const proc = this.proc;
    const url = `http://127.0.0.1:${this.port}/health`;
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      if (this.proc !== proc || !proc || proc.exitCode !== null) {
        throw new ModelError(`llama-server kapandı: ${this.log.slice(-300)}`);
      }
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
        if (res.ok) return `http://127.0.0.1:${this.port}/v1`;
      } catch {
        /* still loading */
      }
      await new Promise((r) => setTimeout(r, 700));
    }
    throw new ModelError("Model yüklenemedi (zaman aşımı).");
  }

  stop() {
    if (this.proc) {
      try {
        this.proc.kill();
      } catch {
        /* ignore */
      }
    }
    this.proc = null;
  }
}

module.exports = {
  RECOMMENDED,
  ModelError,
  hfSearch,
  hfFiles,
  quantOf,
  pickQuantFile,
  ollamaName,
  downloadFile,
  localGguf,
  deleteGguf,
  ollamaStatus,
  ollamaTags,
  ollamaPull,
  ollamaDelete,
  LlamaServer,
  LLAMA_CONTEXT,
};
