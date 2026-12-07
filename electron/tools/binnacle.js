// Binnacle — System & AI Resource Control Center: Linux backend for GlassAI
// (port of the Tauri/Rust app smyrna-pergamum/binnacle-resource-manager).
// Same command names, argument names and snake_case return shapes as src-tauri/src/lib.rs.
// Push events: "telemetry" (every interval), "ai-status" (every ai_poll_secs), "automation".
//
// Data: /proc, /sys (hwmon, power_supply, drm), nvidia-smi when present, powerprofilesctl,
// taskset, pkexec. Local AI runtimes are probed over loopback HTTP with short timeouts.
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { Worker } = require("worker_threads");
const L = require("./sysmon-linux");

const APP_VERSION = "0.2.0-glassai";
const HISTORY_CAP = 3600;
const PROC_HIST_CAP = 180;
const EVENT_CAP = 2000;

// ---------------------------------------------------------------- configuration

function defaultEndpoints() {
  const mk = (id, name, kind, url) => ({ id, name, kind, url, enabled: true, api_key: null, allow_remote: false });
  return [
    mk("ollama", "Ollama", "ollama", "http://127.0.0.1:11434"),
    mk("llamacpp", "llama.cpp server", "llamacpp", "http://127.0.0.1:8080"),
    mk("lmstudio", "LM Studio", "lmstudio", "http://127.0.0.1:1234"),
    mk("vllm", "vLLM", "vllm", "http://127.0.0.1:8000"),
  ];
}

const RULE_DEFAULT = { id: "", name: "New rule", enabled: false, metric: "cpu", process: "", op: "gt", threshold: 90, duration_secs: 30, action: "notify", cooldown_secs: 300, dry_run: true };
function defaultRules() {
  const r = (o) => ({ ...RULE_DEFAULT, ...o });
  return [
    r({ id: "cpu-sustained", name: "CPU above 95% for 60 s → notify", enabled: true, metric: "cpu", threshold: 95, duration_secs: 60 }),
    r({ id: "mem-ai-unload", name: "Memory above 92% for 30 s → unload Ollama models", enabled: true, metric: "memory", threshold: 92, duration_secs: 30, action: "unload_ai_models" }),
    r({ id: "runaway-process", name: "Any process above 12 GB → notify", enabled: true, metric: "process_memory_mb", threshold: 12288, duration_secs: 20 }),
    r({ id: "hot-system", name: "Temperature above 88 °C for 30 s → notify", enabled: true, metric: "temp", threshold: 88, duration_secs: 30 }),
    r({ id: "bg-hog", name: "Build tools above 60% CPU → lower priority", enabled: false, metric: "process_cpu", process: "cargo", threshold: 60, duration_secs: 15, action: "lower_priority" }),
  ];
}

const DEFAULT_PROTECTED = [
  "systemd", "init", "kthreadd", "systemd-journald", "systemd-logind", "dbus-daemon", "dbus-broker", "xorg", "xwayland",
  "gnome-shell", "kwin_wayland", "kwin_x11", "openbox", "picom", "glassai", "binnacle",
];

function defaultConfig() {
  return {
    interval_ms: 1000,
    ai_endpoints: defaultEndpoints(),
    ai_poll_secs: 5,
    automation_enabled: false,
    rules: defaultRules(),
    leak_slope_mb_min: 4,
    leak_min_r2: 0.8,
    protected: DEFAULT_PROTECTED.slice(),
  };
}

const S = {
  config: defaultConfig(),
  configPath: null,
  host: null,
  latest: null,
  history: [],
  procHist: new Map(), // `${pid}:${start}` → { pid, name, samples[{t,mem,cpu,io}], threads, gpu_mem, ai }
  diskSpace: new Map(), // mount → [[t, used]]
  events: [],
  aiCache: [],
  stress: { running: false, kind: "", started_ms: 0, duration_s: 0, last: null, stop: null },
  ruleState: new Map(),
  ctx: null,
  seq: 0,
  lastProcSample: 0,
  lastDiskSample: 0,
  gpus: [],
  gpuStatus: "GPU probe pending",
  sensors: [],
  battery: null,
  timers: { sample: null, ai: null },
  sampling: false,
};

const sampler = new L.Sampler();

function event(level, source, message) {
  if (S.events.length >= EVENT_CAP) S.events.shift();
  S.events.push({ ts: Date.now(), level, source, message: String(message) });
}

function loadConfig(ctx) {
  if (S.configPath) return;
  const dir = path.join((ctx && ctx.userData) || path.join(os.homedir(), ".config", "glassai"), "tools");
  S.configPath = path.join(dir, "binnacle.json");
  try {
    const txt = fs.readFileSync(S.configPath, "utf8");
    S.config = { ...defaultConfig(), ...JSON.parse(txt) };
  } catch (e) {
    if (e.code !== "ENOENT") event("warning", "config", `config ignored: ${e.message}`);
  }
}

function saveConfig() {
  if (!S.configPath) throw new Error("no config path");
  fs.mkdirSync(path.dirname(S.configPath), { recursive: true });
  fs.writeFileSync(S.configPath, JSON.stringify(S.config, null, 2));
}

const isProtected = (name) => S.config.protected.some((p) => p.toLowerCase() === String(name || "").toLowerCase());

// ---------------------------------------------------------------- AI process classification

function classifyProcess(name) {
  const n = String(name || "").toLowerCase();
  if (n.includes("ollama")) return "ollama";
  if (n.startsWith("llama-server") || n.startsWith("llama-cli") || n.startsWith("llama-")) return "llamacpp";
  if (n.includes("lm studio") || n.startsWith("lms") || n.includes("lmstudio") || n.includes("llmworker")) return "lmstudio";
  if (n.includes("vllm")) return "vllm";
  if (n.includes("koboldcpp") || n.includes("localai") || n.startsWith("jan") || n.includes("text-generation")) return "other";
  return null;
}

// ---------------------------------------------------------------- hardware: sensors, battery, GPU

/** hwmon directory listing → sensors. `files` maps file name → contents (testable). */
function hwmonSensors(dir, files) {
  const chip = (files.name || path.basename(dir)).trim();
  const out = [];
  for (const f of Object.keys(files)) {
    const m = /^temp(\d+)_input$/.exec(f);
    if (!m) continue;
    const n = m[1];
    const num = (k) => (files[k] != null && files[k].trim() !== "" && Number.isFinite(Number(files[k])) ? Number(files[k]) / 1000 : null);
    const label = (files[`temp${n}_label`] || "").trim();
    out.push({ label: label ? `${chip} ${label}` : `${chip} temp${n}`, temp: num(f), max: num(`temp${n}_max`), critical: num(`temp${n}_crit`) });
  }
  return out.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
}

function readSensors() {
  const out = [];
  let dirs = [];
  try {
    dirs = fs.readdirSync("/sys/class/hwmon").map((d) => path.join("/sys/class/hwmon", d));
  } catch {
    /* none */
  }
  for (const d of dirs) {
    const files = {};
    try {
      for (const f of fs.readdirSync(d)) if (f === "name" || /^temp\d+_(input|label|max|crit)$/.test(f)) files[f] = L.read(path.join(d, f)) || "";
    } catch {
      continue;
    }
    out.push(...hwmonSensors(d, files));
  }
  if (!out.length) {
    try {
      for (const z of fs.readdirSync("/sys/class/thermal").filter((x) => x.startsWith("thermal_zone"))) {
        const t = L.readNum(`/sys/class/thermal/${z}/temp`);
        if (t != null) out.push({ label: (L.read(`/sys/class/thermal/${z}/type`) || z).trim(), temp: t / 1000, max: null, critical: null });
      }
    } catch {
      /* none */
    }
  }
  return out.filter((s) => s.temp == null || (s.temp > -50 && s.temp < 200));
}

/** power_supply uevent text → BatterySnap or null. */
function parseBattery(uevent) {
  const kv = {};
  for (const line of String(uevent || "").split("\n")) {
    const i = line.indexOf("=");
    if (i > 0) kv[line.slice(0, i).replace(/^POWER_SUPPLY_/, "")] = line.slice(i + 1);
  }
  if (kv.TYPE && kv.TYPE !== "Battery") return null;
  if (kv.CAPACITY == null && kv.ENERGY_NOW == null && kv.CHARGE_NOW == null) return null;
  const n = (k) => (kv[k] != null && kv[k] !== "" ? Number(kv[k]) : null);
  const volt = n("VOLTAGE_NOW") != null ? n("VOLTAGE_NOW") / 1e6 : null;
  let powerW = n("POWER_NOW") != null ? n("POWER_NOW") / 1e6 : n("CURRENT_NOW") != null && volt ? (n("CURRENT_NOW") / 1e6) * volt : null;
  const eNow = n("ENERGY_NOW") != null ? n("ENERGY_NOW") / 1e6 : n("CHARGE_NOW") != null && volt ? (n("CHARGE_NOW") / 1e6) * volt : null;
  const eFull = n("ENERGY_FULL") != null ? n("ENERGY_FULL") / 1e6 : n("CHARGE_FULL") != null && volt ? (n("CHARGE_FULL") / 1e6) * volt : null;
  const fullDesign = n("ENERGY_FULL_DESIGN") ?? n("CHARGE_FULL_DESIGN");
  const full = n("ENERGY_FULL") ?? n("CHARGE_FULL");
  const state = String(kv.STATUS || "unknown").toLowerCase().replace(/\s+/g, "");
  const percent = n("CAPACITY") != null ? n("CAPACITY") : eNow && eFull ? (eNow / eFull) * 100 : 0;
  if (powerW != null && powerW <= 0) powerW = null;
  return {
    percent,
    state: state === "notcharging" ? "full" : state,
    power_w: powerW,
    health_pct: full && fullDesign ? Math.min(100, (full / fullDesign) * 100) : null,
    cycle_count: n("CYCLE_COUNT") > 0 ? n("CYCLE_COUNT") : null,
    time_to_empty_s: state === "discharging" && powerW && eNow ? Math.round((eNow / powerW) * 3600) : null,
    time_to_full_s: state === "charging" && powerW && eNow != null && eFull ? Math.round(((eFull - eNow) / powerW) * 3600) : null,
    vendor: kv.MANUFACTURER || null,
    model: kv.MODEL_NAME || null,
    technology: kv.TECHNOLOGY || "Unknown",
    temp_c: n("TEMP") != null ? n("TEMP") / 10 : null,
  };
}

function readBattery() {
  try {
    for (const d of fs.readdirSync("/sys/class/power_supply")) {
      const b = parseBattery(L.read(`/sys/class/power_supply/${d}/uevent`));
      if (b) return b;
    }
  } catch {
    /* none */
  }
  return null;
}

const NV_FIELDS = "index,uuid,name,utilization.gpu,utilization.memory,memory.used,memory.total,temperature.gpu,power.draw,power.limit,clocks.gr,clocks.mem,fan.speed,pstate,utilization.encoder,utilization.decoder";
/** nvidia-smi --query-gpu CSV (noheader,nounits) → GpuSnap[] keyed with uuid */
function parseNvidiaGpus(csv) {
  const num = (v) => {
    const x = Number(String(v || "").trim());
    return v == null || /N\/A|not supported|\[/i.test(v) || !Number.isFinite(x) ? null : x;
  };
  return String(csv || "")
    .split("\n")
    .map((l) => l.split(",").map((s) => s.trim()))
    .filter((f) => f.length >= 14 && f[0] !== "")
    .map((f) => ({
      index: Number(f[0]),
      uuid: f[1],
      vendor: "NVIDIA",
      name: f[2],
      util: num(f[3]),
      mem_util: num(f[4]),
      vram_used: num(f[5]) != null ? num(f[5]) * 1048576 : null,
      vram_total: num(f[6]) != null ? num(f[6]) * 1048576 : null,
      temp: num(f[7]),
      power_w: num(f[8]),
      power_limit_w: num(f[9]),
      clock_core_mhz: num(f[10]),
      clock_mem_mhz: num(f[11]),
      fan_pct: num(f[12]),
      pstate: f[13] && !/N\/A/.test(f[13]) ? f[13] : null,
      encoder: num(f[14]),
      decoder: num(f[15]),
      processes: [],
    }));
}

/** nvidia-smi --query-compute-apps=gpu_uuid,pid,used_memory CSV → [{uuid,pid,vram}] */
function parseNvidiaApps(csv) {
  return String(csv || "")
    .split("\n")
    .map((l) => l.split(",").map((s) => s.trim()))
    .filter((f) => f.length >= 3 && /^\d+$/.test(f[1]))
    .map((f) => ({ uuid: f[0], pid: Number(f[1]), vram: Number.isFinite(Number(f[2])) ? Number(f[2]) * 1048576 : null }));
}

let nvState = null; // null = unknown, false = absent, string = driver
async function nvidiaGpus() {
  if (nvState === false) return [];
  if (!L.has("nvidia-smi")) {
    nvState = false;
    return [];
  }
  const r = await L.run("nvidia-smi", [`--query-gpu=${NV_FIELDS}`, "--format=csv,noheader,nounits"], { timeout: 4000 });
  if (!r.ok) {
    S.gpuStatus = `nvidia-smi failed (${(r.stderr || "").trim().split("\n")[0] || r.code})`;
    return [];
  }
  const gpus = parseNvidiaGpus(r.stdout);
  const a = await L.run("nvidia-smi", ["--query-compute-apps=gpu_uuid,pid,used_memory", "--format=csv,noheader,nounits"], { timeout: 4000 });
  if (a.ok) for (const app of parseNvidiaApps(a.stdout)) {
    const g = gpus.find((x) => x.uuid === app.uuid);
    if (g) g.processes.push({ pid: app.pid, vram: app.vram, kind: "compute" });
  }
  if (!nvState) {
    const d = await L.run("nvidia-smi", ["--query-gpu=driver_version", "--format=csv,noheader"], { timeout: 4000 });
    nvState = d.ok ? d.stdout.trim().split("\n")[0] : "?";
  }
  return gpus.map(({ uuid, ...g }) => g);
}

function amdGpus(start) {
  const out = [];
  let cards = [];
  try {
    cards = fs.readdirSync("/sys/class/drm").filter((n) => /^card\d+$/.test(n)).sort();
  } catch {
    return out;
  }
  for (const card of cards) {
    const dev = `/sys/class/drm/${card}/device`;
    if ((L.read(`${dev}/vendor`) || "").trim() !== "0x1002") continue;
    let hw = null;
    try {
      const h = fs.readdirSync(`${dev}/hwmon`)[0];
      if (h) hw = `${dev}/hwmon/${h}`;
    } catch {
      /* none */
    }
    const t = hw ? L.readNum(`${hw}/temp1_input`) : null;
    const pw = hw ? L.readNum(`${hw}/power1_average`) ?? L.readNum(`${hw}/power1_input`) : null;
    const cap = hw ? L.readNum(`${hw}/power1_cap`) : null;
    out.push({
      index: start + out.length,
      vendor: "AMD",
      name: (L.read(`${dev}/product_name`) || "").trim() || `AMD GPU (${card})`,
      util: L.readNum(`${dev}/gpu_busy_percent`),
      mem_util: L.readNum(`${dev}/mem_busy_percent`),
      vram_used: L.readNum(`${dev}/mem_info_vram_used`),
      vram_total: L.readNum(`${dev}/mem_info_vram_total`),
      temp: t != null ? t / 1000 : null,
      power_w: pw != null ? pw / 1e6 : null,
      power_limit_w: cap != null ? cap / 1e6 : null,
      clock_core_mhz: null,
      clock_mem_mhz: null,
      fan_pct: null,
      pstate: null,
      encoder: null,
      decoder: null,
      processes: [],
    });
  }
  return out;
}

async function collectGpus() {
  const nv = await nvidiaGpus();
  const amd = amdGpus(nv.length);
  const all = [...nv, ...amd];
  if (nv.length) S.gpuStatus = `nvidia-smi online · driver ${nvState}`;
  else if (amd.length) S.gpuStatus = "AMD amdgpu sysfs";
  else if (nvState === false) S.gpuStatus = "No GPU telemetry (nvidia-smi not installed, no amdgpu device)";
  else if (!/failed/.test(S.gpuStatus)) S.gpuStatus = "No supported GPU found";
  return all;
}

// ---------------------------------------------------------------- host / snapshot

function hostInfo() {
  const h = L.host();
  return {
    platform: "linux",
    os_name: h.osName,
    os_version: h.osVersion,
    kernel: `Linux ${h.kernel}`,
    hostname: os.hostname(),
    arch: h.arch,
    cpu_brand: h.brand,
    cpu_vendor: h.vendor,
    physical_cores: h.physical,
    logical_cores: h.logical,
    total_memory: os.totalmem(),
    boot_time: h.btime,
    elevated: L.isElevated(),
    app_version: APP_VERSION,
  };
}

function memExtras(mi) {
  const g = (k) => (mi[k] != null ? mi[k] : null);
  return {
    cached: g("Cached"),
    buffers: g("Buffers"),
    dirty: g("Dirty"),
    shared: g("Shmem"),
    slab: g("Slab"),
    page_tables: g("PageTables"),
    commit_total: g("Committed_AS"),
    commit_limit: g("CommitLimit"),
    kernel_paged: null,
    kernel_nonpaged: null,
    wired: null,
    compressed: null,
    active: g("Active"),
    inactive: g("Inactive"),
    huge_pages_total: mi.HugePages_Total != null && mi.Hugepagesize != null ? mi.HugePages_Total * mi.Hugepagesize : null,
    handle_count: null,
    thread_count: null,
    pressure_level: null,
  };
}

function pressure() {
  if (!fs.existsSync("/proc/pressure/cpu")) return null;
  const c = L.parsePsi(L.read("/proc/pressure/cpu"));
  const m = L.parsePsi(L.read("/proc/pressure/memory"));
  const i = L.parsePsi(L.read("/proc/pressure/io"));
  return { cpu_some: c.some, mem_some: m.some, mem_full: m.full, io_some: i.some, io_full: i.full };
}

function quickHealth(s) {
  let score = 100;
  const mem = s.memory.total ? (s.memory.used / s.memory.total) * 100 : 0;
  score -= Math.max(0, s.cpu.total - 85) * 1.2;
  score -= Math.max(0, mem - 85) * 1.5;
  if (s.memory.swap_total > 0) score -= Math.max(0, (s.memory.swap_used / s.memory.swap_total) * 100 - 50) * 0.4;
  for (const g of s.gpus) {
    if (g.vram_used != null && g.vram_total) score -= Math.max(0, (g.vram_used / g.vram_total) * 100 - 95);
    if (g.temp != null) score -= Math.max(0, g.temp - 83) * 1.5;
  }
  for (const d of s.disks) if (d.total > 0 && d.available / d.total < 0.05 && !d.read_only) score -= 8;
  if (s.pressure) {
    score -= (s.pressure.mem_full || 0) * 2;
    score -= Math.max(0, (s.pressure.io_full || 0) - 10);
  }
  return Math.round(Math.max(0, Math.min(100, score)));
}

function buildSnapshot(raw) {
  const gpuMem = new Map();
  for (const g of S.gpus) for (const p of g.processes) if (p.vram != null) gpuMem.set(p.pid, (gpuMem.get(p.pid) || 0) + p.vram);
  const processes = raw.procs.map((p) => ({
    pid: p.pid,
    ppid: p.ppid,
    name: p.name,
    exe: p.exe,
    user: p.user,
    status: L.STATE_SHORT[p.state] || p.state,
    cpu: p.cpu,
    mem: p.mem,
    virt: p.virt,
    read_bps: p.readBps,
    write_bps: p.writeBps,
    threads: p.threads,
    start_time: p.startTime,
    run_time: p.runTime,
    gpu_mem: gpuMem.has(p.pid) ? gpuMem.get(p.pid) : null,
    ai_runtime: classifyProcess(p.name),
  }));
  S.seq += 1;
  const snap = {
    ts: raw.ts,
    seq: S.seq,
    uptime: raw.uptime,
    cpu: { total: raw.cpu.total, per_core: raw.cpu.perCore, freq_mhz: raw.cpu.freq, load_avg: raw.cpu.loadAvg },
    memory: {
      total: raw.mem.total,
      used: raw.mem.used,
      available: raw.mem.available,
      free: raw.mem.free,
      swap_total: raw.mem.swapTotal,
      swap_used: raw.mem.swapUsed,
      extras: memExtras(raw.mem.info),
    },
    pressure: pressure(),
    disks: raw.disks.map((d) => ({ name: d.name, mount: d.mount, fs: d.fs, kind: d.kind, total: d.total, available: d.available, removable: d.removable, read_only: d.readOnly, read_bps: d.readBps, write_bps: d.writeBps })),
    disk_read_bps: raw.diskRead,
    disk_write_bps: raw.diskWrite,
    networks: raw.nets.map((n) => ({ name: n.name, mac: n.mac, ips: n.ips, mtu: n.mtu, rx_bps: n.rxBps, tx_bps: n.txBps, total_rx: n.rxTotal, total_tx: n.txTotal, errors_rx: n.rxErr, errors_tx: n.txErr })),
    net_rx_bps: raw.netRx,
    net_tx_bps: raw.netTx,
    gpus: S.gpus,
    gpu_status: S.gpuStatus,
    sensors: S.sensors,
    battery: S.battery,
    processes,
    process_count: processes.length,
    thread_count: raw.threadTotal,
    health: 100,
  };
  snap.health = quickHealth(snap);
  return snap;
}

function record(snap) {
  const pct = (a, b) => (b > 0 ? (a / b) * 100 : 0);
  const g0 = snap.gpus[0];
  const temps = [...snap.sensors.map((x) => x.temp), ...snap.gpus.map((g) => g.temp)].filter((t) => Number.isFinite(t) && t > 0);
  if (S.history.length >= HISTORY_CAP) S.history.shift();
  S.history.push({
    ts: snap.ts,
    cpu: snap.cpu.total,
    mem: pct(snap.memory.used, snap.memory.total),
    swap: pct(snap.memory.swap_used, snap.memory.swap_total),
    disk_r: snap.disk_read_bps,
    disk_w: snap.disk_write_bps,
    net_rx: snap.net_rx_bps,
    net_tx: snap.net_tx_bps,
    gpu: g0 ? g0.util : null,
    vram: g0 && g0.vram_total ? (g0.vram_used / g0.vram_total) * 100 : null,
    temp: temps.length ? Math.max(...temps) : null,
  });
  const now = Date.now();
  if (now - S.lastProcSample >= 5000) {
    S.lastProcSample = now;
    const t = snap.ts / 1000;
    const alive = new Set();
    for (const p of snap.processes) {
      const key = `${p.pid}:${p.start_time}`;
      alive.add(key);
      let h = S.procHist.get(key);
      if (!h) {
        h = { pid: p.pid, name: p.name, samples: [], threads: null, gpu_mem: null, ai: p.ai_runtime };
        S.procHist.set(key, h);
      }
      if (h.samples.length >= PROC_HIST_CAP) h.samples.shift();
      h.samples.push({ t, mem: p.mem, cpu: p.cpu, io: p.read_bps + p.write_bps });
      h.threads = p.threads;
      h.gpu_mem = p.gpu_mem;
    }
    for (const k of S.procHist.keys()) if (!alive.has(k)) S.procHist.delete(k);
  }
  if (now - S.lastDiskSample >= 30000) {
    S.lastDiskSample = now;
    for (const d of snap.disks) {
      const q = S.diskSpace.get(d.mount) || [];
      if (q.length >= 240) q.shift();
      q.push([snap.ts / 1000, Math.max(0, d.total - d.available)]);
      S.diskSpace.set(d.mount, q);
    }
  }
}

async function sampleOnce() {
  if (S.sampling) return S.latest;
  S.sampling = true;
  try {
    if (S.seq % 2 === 0) S.sensors = readSensors();
    if (S.seq % 10 === 0) S.battery = readBattery();
    if (S.seq % 2 === 0 || !S.gpus.length) S.gpus = await collectGpus();
    if (!sampler.prev) {
      sampler.sample();
      await new Promise((r) => setTimeout(r, 250));
    }
    const snap = buildSnapshot(sampler.sample());
    record(snap);
    S.latest = snap;
    try {
      evaluateAutomation(snap);
    } catch (e) {
      console.error("[binnacle] automation:", e);
    }
    if (S.ctx) S.ctx.emit("telemetry", snap);
    return snap;
  } finally {
    S.sampling = false;
  }
}

async function latestOrSample() {
  if (S.latest && Date.now() - S.latest.ts < Math.max(3000, S.config.interval_ms * 3)) return S.latest;
  return sampleOnce();
}

// ---------------------------------------------------------------- analytics (port of analytics.rs)

function regression(pts) {
  const n = pts.length;
  if (n < 3) return null;
  let sx = 0;
  let sy = 0;
  for (const [x, y] of pts) {
    sx += x;
    sy += y;
  }
  const mx = sx / n;
  const my = sy / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const [x, y] of pts) {
    sxx += (x - mx) ** 2;
    sxy += (x - mx) * (y - my);
    syy += (y - my) ** 2;
  }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  return [slope, my - slope * mx, syy === 0 ? 0 : (sxy * sxy) / (sxx * syy)];
}

function leaks(procHist = S.procHist, cfg = S.config, availBytes = S.latest ? S.latest.memory.available : 0) {
  const availMb = availBytes / 1048576;
  const out = [];
  for (const h of procHist.values()) {
    if (h.samples.length < 24) continue;
    const t0 = h.samples[0].t;
    const pts = h.samples.map((s) => [(s.t - t0) / 60, s.mem / 1048576]);
    const reg = regression(pts);
    if (!reg) continue;
    const [slope, , r2] = reg;
    const first = pts[0][1];
    const lastv = pts[pts.length - 1][1];
    const growth = lastv - first;
    const deltas = [];
    for (let i = 1; i < pts.length; i++) {
      const d = pts[i][1] - pts[i - 1][1];
      if (Math.abs(d) > 0.05) deltas.push(d);
    }
    const mono = deltas.length ? (deltas.filter((d) => d > 0).length / deltas.length) * 100 : 0;
    if (slope >= cfg.leak_slope_mb_min && r2 >= cfg.leak_min_r2 && growth >= 32 && mono >= 60) {
      const eta = slope > 0 && availMb > 0 ? availMb / slope : null;
      const severity = eta != null && eta < 30 ? "critical" : slope > 50 ? "critical" : slope > 15 ? "warning" : "info";
      out.push({ pid: h.pid, name: h.name, slope_mb_min: slope, r2, growth_mb: growth, current_mb: lastv, minutes: pts[pts.length - 1][0], monotonic_pct: mono, eta_exhaust_min: eta, severity });
    }
  }
  return out.sort((a, b) => b.slope_mb_min - a.slope_mb_min);
}

function predictions() {
  const out = [];
  const recent = S.history.slice(-600).reverse();
  if (recent.length >= 120) {
    const t0 = recent[recent.length - 1].ts;
    for (const [res, label, get] of [
      ["memory", "Physical memory", (p) => p.mem],
      ["swap", "Swap / page file", (p) => p.swap],
      ["vram", "GPU memory (GPU 0)", (p) => p.vram],
    ]) {
      const pts = recent.filter((p) => get(p) != null).map((p) => [(p.ts - t0) / 60000, get(p)]);
      if (pts.length < 120) continue;
      const reg = regression(pts);
      if (!reg) continue;
      const [slope, , r2] = reg;
      const cur = pts[0][1];
      const eta = slope > 0.01 && r2 > 0.5 ? (100 - cur) / slope : null;
      out.push({
        resource: res,
        label,
        current_pct: cur,
        slope_pct_per_hour: slope * 60,
        eta_minutes: eta,
        confidence: r2,
        note: eta == null ? "Stable — no exhaustion trend detected" : eta < 60 ? `At the current trend this resource is exhausted in ~${eta.toFixed(0)} min` : `Trend reaches 100% in ~${(eta / 60).toFixed(1)} h`,
      });
    }
  }
  if (S.latest) {
    for (const d of S.latest.disks) {
      const q = S.diskSpace.get(d.mount);
      if (!q || q.length < 6 || !d.total) continue;
      const t0 = q[0][0];
      const pts = q.map(([t, used]) => [(t - t0) / 60, (used / d.total) * 100]);
      const reg = regression(pts);
      if (!reg) continue;
      const [slope, , r2] = reg;
      const cur = pts[pts.length - 1][1];
      const eta = slope > 0.001 && r2 > 0.6 ? (100 - cur) / slope : null;
      out.push({
        resource: `disk:${d.mount}`,
        label: `Volume ${d.mount}`,
        current_pct: cur,
        slope_pct_per_hour: slope * 60,
        eta_minutes: eta,
        confidence: r2,
        note: eta == null ? "No fill trend" : eta < 1440 ? `Volume fills in ~${(eta / 60).toFixed(1)} h at the current write trend` : "Slow growth — more than a day of headroom",
      });
    }
  }
  return out;
}

function dna(pid) {
  let h = null;
  for (const x of S.procHist.values()) if (x.pid === pid && (!h || x.samples.length > h.samples.length)) h = x;
  if (!h || !h.samples.length) return null;
  const n = h.samples.length;
  const cpu = h.samples.map((s) => s.cpu);
  const mem = h.samples.map((s) => s.mem / 1048576);
  const io = h.samples.reduce((a, s) => a + s.io, 0) / n;
  const avg = cpu.reduce((a, b) => a + b, 0) / n;
  const peak = Math.max(0, ...cpu);
  const sd = Math.sqrt(cpu.reduce((a, c) => a + (c - avg) ** 2, 0) / n);
  const t0 = h.samples[0].t;
  const reg = regression(h.samples.map((s, i) => [(s.t - t0) / 60, mem[i]])) || [0, 0, 0];
  const [slope, , r2] = reg;
  const memAvg = mem.reduce((a, b) => a + b, 0) / n;
  const logical = L.host().logical || 1;
  const traits = [];
  if (avg > 50) traits.push("CPU-bound");
  else if (avg > (100 / logical) * 0.85 && peak <= (100 / logical) * 1.15) traits.push("Single-thread saturated");
  if (avg > 0 && sd / Math.max(avg, 0.01) > 1.2 && peak > 10) traits.push("Bursty");
  if (avg < 0.5 && io < 4096) traits.push("Idle / background");
  if (io > 5 * 1048576) traits.push("I/O-heavy");
  if (memAvg > 2048) traits.push("Memory-heavy");
  if (slope > 1 && r2 > 0.7) traits.push("Memory-growing");
  if ((h.gpu_mem || 0) > 256 * 1048576) traits.push("GPU compute");
  if (h.ai) traits.push("AI runtime");
  if ((h.threads || 0) > 100) traits.push("Highly threaded");
  if (!traits.length) traits.push("Balanced");
  return {
    pid,
    name: h.name,
    samples: n,
    minutes: (h.samples[n - 1].t - t0) / 60,
    cpu_avg: avg,
    cpu_peak: peak,
    cpu_burstiness: avg > 0 ? sd / avg : 0,
    mem_avg_mb: memAvg,
    mem_peak_mb: Math.max(0, ...mem),
    mem_slope_mb_min: slope,
    io_avg_bps: io,
    threads: h.threads,
    gpu_mem: h.gpu_mem,
    traits,
    cpu_series: cpu,
    mem_series: mem,
  };
}

const finding = (id, severity, category, title, detail, suggestion, pid) => ({ id, severity, category, title, detail, suggestion: suggestion || null, pid: pid ?? null });
const sevRank = (s) => (s === "critical" ? 0 : s === "warning" ? 1 : 2);

function bottlenecks() {
  const out = [];
  const s = S.latest;
  if (!s) return out;
  const hist = S.history.slice(-30).reverse();
  if (!hist.length) return out;
  const cpuAvg = hist.reduce((a, p) => a + p.cpu, 0) / hist.length;
  const memNow = hist[0].mem;
  const logical = Math.max(1, s.cpu.per_core.length);
  const top = s.processes.reduce((m, p) => (!m || p.cpu > m.cpu ? p : m), null);
  if (cpuAvg > 90) {
    out.push(finding("cpu-saturated", "critical", "CPU", `CPU saturated — ${cpuAvg.toFixed(0)}% average over ${hist.length} s`, `Top consumer: ${top ? `${top.name} (PID ${top.pid}, ${top.cpu.toFixed(0)}%)` : ""}`, "Lower the priority of background work or move it to fewer cores (Resource Allocation).", top && top.pid));
  }
  if (top) {
    const oneCore = 100 / logical;
    if (logical >= 4 && s.cpu.total < 50 && top.cpu > oneCore * 0.85 && top.cpu < oneCore * 1.25) {
      const hot = Math.max(0, ...s.cpu.per_core);
      out.push(finding("single-thread", "warning", "CPU", `Single-thread bottleneck: ${top.name}`, `PID ${top.pid} uses ≈1 full core (${top.cpu.toFixed(0)}% of the machine) while overall CPU is ${s.cpu.total.toFixed(0)}%. Hottest core ${hot.toFixed(0)}%.`, "The workload cannot scale across cores; more cores will not help — higher clocks or a code change will.", top.pid));
    }
  }
  const availPct = s.memory.total ? (s.memory.available / s.memory.total) * 100 : 100;
  if (availPct < 10) {
    const topMem = s.processes.reduce((m, p) => (!m || p.mem > m.mem ? p : m), null);
    out.push(finding("mem-pressure", availPct < 5 ? "critical" : "warning", "Memory", `Memory pressure — only ${availPct.toFixed(1)}% available`, `Used ${memNow.toFixed(0)}%. Largest process: ${topMem ? `${topMem.name} (${(topMem.mem / 1073741824).toFixed(1)} GB)` : ""}`, "Unload idle AI models, close large applications or review Memory Leak Hunter results.", topMem && topMem.pid));
  }
  if (hist.length >= 20) {
    const old = hist[hist.length - 1].swap;
    const nw = hist[0].swap;
    if (nw - old > 2 && nw > 10) out.push(finding("swap-growth", "warning", "Memory", "Active swapping detected", `Swap usage rose from ${old.toFixed(1)}% to ${nw.toFixed(1)}% in the last ${hist.length} s — expect latency.`, "Free physical memory; swapping AI models to disk degrades token throughput dramatically."));
  }
  if (s.pressure) {
    if ((s.pressure.io_full || 0) > 10) out.push(finding("io-stall", "warning", "Storage", `I/O stalls — ${s.pressure.io_full.toFixed(1)}% of time all tasks waited on I/O`, "Linux PSI io 'full' avg10.", "Check the top I/O processes in Storage & I/O."));
    if ((s.pressure.cpu_some || 0) > 40) out.push(finding("cpu-runqueue", "warning", "CPU", `CPU run-queue contention (${s.pressure.cpu_some.toFixed(0)}% PSI some)`, "Tasks are waiting for a CPU."));
  }
  const ioTotal = s.disk_read_bps + s.disk_write_bps;
  if (ioTotal > 200 * 1048576) {
    const tio = s.processes.reduce((m, p) => (!m || p.read_bps + p.write_bps > m.read_bps + m.write_bps ? p : m), null);
    out.push(finding("io-heavy", "info", "Storage", `Heavy disk activity — ${(ioTotal / 1048576).toFixed(0)} MB/s`, tio ? `Top I/O: ${tio.name} (${((tio.read_bps + tio.write_bps) / 1048576).toFixed(0)} MB/s)` : "", null, tio && tio.pid));
  }
  for (const d of s.disks) {
    if (d.total > 0 && !d.read_only && d.available / d.total < 0.08) out.push(finding(`disk-full-${d.mount}`, "warning", "Storage", `Volume ${d.mount} almost full`, `${(d.available / 1e9).toFixed(1)} GB free of ${(d.total / 1e9).toFixed(0)} GB`, "Model files (GGUF / safetensors) are large — prune unused models."));
  }
  for (const g of s.gpus) {
    if (g.vram_used != null && g.vram_total && g.vram_used / g.vram_total > 0.95) out.push(finding(`vram-${g.index}`, "warning", "GPU", `VRAM nearly full on ${g.name}`, `${(g.vram_used / 1073741824).toFixed(1)} / ${(g.vram_total / 1073741824).toFixed(1)} GB used`, "New model loads will spill layers to system RAM/CPU."));
    if (g.temp != null && g.temp >= 85) out.push(finding(`gpu-hot-${g.index}`, g.temp >= 92 ? "critical" : "warning", "Thermal", `${g.name} running hot (${g.temp.toFixed(0)} °C)`, `Power ${g.power_w != null ? g.power_w.toFixed(0) : "N/A"} W`, "Thermal throttling reduces inference throughput; check airflow or set a power limit."));
  }
  for (const sn of s.sensors) {
    if (sn.temp != null && sn.critical > 0 && sn.temp >= sn.critical - 5) out.push(finding(`sensor-${sn.label}`, "critical", "Thermal", `${sn.label} near critical temperature`, `${sn.temp.toFixed(0)} °C (critical ${sn.critical.toFixed(0)} °C)`));
  }
  for (const rt of S.aiCache.filter((r) => r.online)) {
    for (const m of rt.models.filter((x) => x.loaded && x.vram_pct != null && x.vram_pct < 99)) {
      out.push(finding(`offload-${rt.id}-${m.name}`, m.vram_pct < 50 ? "warning" : "info", "AI", `${m.name} is only ${m.vram_pct.toFixed(0)}% in VRAM`, `${rt.name} keeps ${(100 - m.vram_pct).toFixed(0)}% of the model in system RAM, so those layers run on the CPU.`, "Use a smaller quantisation, shorter context, or unload other models to fit fully in VRAM."));
    }
  }
  for (const l of leaks().slice(0, 3)) {
    out.push(finding(`leak-${l.pid}`, l.severity, "Memory", `Possible memory leak: ${l.name}`, `+${l.slope_mb_min.toFixed(1)} MB/min over ${l.minutes.toFixed(0)} min (R² ${l.r2.toFixed(2)}, ${l.monotonic_pct.toFixed(0)}% monotonic)`, "Restart the process if growth continues; report to the vendor with this evidence.", l.pid));
  }
  if (s.battery && s.battery.state === "discharging" && s.battery.percent < 15) out.push(finding("battery-low", "warning", "Power", `Battery low (${s.battery.percent.toFixed(0)}%)`, "Heavy AI inference drains the battery quickly.", "Switch to a power-saving profile or connect AC power."));
  return out.sort((a, b) => sevRank(a.severity) - sevRank(b.severity));
}

// ---------------------------------------------------------------- process control

function pkexecTarget(name) {
  for (const d of ["/usr/bin", "/bin", "/usr/sbin", "/sbin"]) if (fs.existsSync(path.join(d, name))) return path.join(d, name);
  return name;
}

async function pkexec(args) {
  if (!L.has("pkexec")) throw new Error(L.pkexecError({ missing: true }));
  const r = await L.run("pkexec", args, { timeout: 120000 });
  if (!r.ok) throw new Error(L.pkexecError(r));
}

/** Refuse kernel/init/self, kernel threads, GlassAI helpers and (for destructive actions) the protected list. */
function guard(pid, destructive) {
  pid = Number(pid);
  if (!Number.isInteger(pid) || pid <= 0) throw new Error("invalid pid");
  if (pid === 1 || pid === 2 || pid === process.pid) throw new Error("Refusing to act on a kernel/init process or on GlassAI (Binnacle runs inside it)");
  const live = L.liveProc(pid);
  if (!live) throw new Error("process not found");
  if (live.ppid === 2) throw new Error(`${live.comm} is a kernel thread and cannot be controlled from user space`);
  const cmd = (L.read(`/proc/${pid}/cmdline`) || "").replace(/\0/g, " ");
  if (live.ppid === process.pid && /--type=/.test(cmd)) throw new Error(`${live.comm} is an Electron helper of GlassAI — close its window instead`);
  const snapProc = S.latest && S.latest.processes.find((p) => p.pid === pid);
  if (snapProc && snapProc.start_time && Math.abs(snapProc.start_time - live.startTime) > 1) throw new Error(`PID ${pid} was reused by a different process — refresh and try again`);
  const name = (snapProc && snapProc.name) || live.comm;
  if (destructive && isProtected(name)) throw new Error(`${name} is on the protected list (Settings → Protected processes)`);
  return { name, live };
}

const SIG = { terminate: "SIGTERM", kill: "SIGKILL", suspend: "SIGSTOP", resume: "SIGCONT" };
function signal(pid, sig) {
  try {
    process.kill(pid, sig);
  } catch (e) {
    if (e.code === "EPERM") throw new Error("Access denied (EPERM: operation not permitted) — the process belongs to another user");
    if (e.code === "ESRCH") throw new Error("process not found");
    throw new Error(`signal failed: ${e.message}`);
  }
}

async function processAction({ pid, action, elevated }) {
  pid = Number(pid);
  if (!SIG[action]) throw new Error("unknown action");
  const { name } = guard(pid, action !== "resume");
  try {
    if (elevated) await pkexec([pkexecTarget("kill"), "-s", SIG[action].slice(3), String(pid)]);
    else signal(pid, SIG[action]);
    event("warning", "process", `${action} → ${name} (PID ${pid})`);
    return `${action} sent to ${name}`;
  } catch (e) {
    event("error", "process", `${action} ${name} (PID ${pid}) failed: ${e.message}`);
    throw e;
  }
}

async function setPriorityRaw(pid, level, elevated) {
  if (!Object.prototype.hasOwnProperty.call(L.NICE_FOR, level)) throw new Error(`unknown priority level ${level}`);
  const nice = L.NICE_FOR[level];
  if (elevated) return pkexec([pkexecTarget("renice"), "-n", String(nice), "-p", String(pid)]);
  try {
    os.setPriority(pid, nice);
  } catch (e) {
    if (e.code === "EACCES" || e.code === "EPERM" || /permission|denied/i.test(e.message)) throw new Error("setpriority: permission denied (raising priority or changing another user's process needs administrator rights)");
    throw new Error(`setpriority failed: ${e.message}`);
  }
}

function getPriority(pid) {
  try {
    const n = os.getPriority(pid);
    return `${L.levelForNice(n)} (nice ${n})`;
  } catch {
    return null;
  }
}

/** "0-3,8,10-11" → [0,1,2,3,8,10,11] */
function parseCpuList(s) {
  const out = [];
  for (const part of String(s || "").trim().split(",")) {
    if (!part) continue;
    const [a, b] = part.split("-").map(Number);
    if (!Number.isInteger(a)) continue;
    for (let i = a; i <= (Number.isInteger(b) ? b : a); i++) out.push(i);
  }
  return out;
}

function getAffinity(pid) {
  const st = L.read(`/proc/${pid}/status`);
  const m = st && /Cpus_allowed_list:\s*(\S+)/.exec(st);
  return m ? parseCpuList(m[1]) : null;
}

async function setAffinity(pid, cores) {
  if (!Array.isArray(cores) || !cores.length) throw new Error("at least one core is required");
  const n = L.host().logical;
  for (const c of cores) if (!Number.isInteger(c) || c < 0 || c >= Math.max(n, 1024)) throw new Error(`core ${c} out of range`);
  if (!L.has("taskset")) throw new Error("taskset (util-linux) is not installed");
  const r = await L.run("taskset", ["-p", "-c", cores.join(","), String(pid)], { timeout: 4000 });
  if (!r.ok) throw new Error(`sched_setaffinity: ${(r.stderr || "").trim() || `exit ${r.code}`}${/not permitted/i.test(r.stderr) ? "" : ""}`);
}

function threads(pid) {
  const dir = `/proc/${pid}/task`;
  let tids;
  try {
    tids = fs.readdirSync(dir);
  } catch (e) {
    throw new Error(`${dir}: ${e.message}`);
  }
  const out = [];
  for (const t of tids) {
    const st = L.parseStat(L.read(`${dir}/${t}/stat`));
    if (!st) continue;
    out.push({ tid: Number(t), name: st.comm, state: st.state, priority: st.nice, cpu_time_ms: ((st.utime + st.stime) * 1000) / L.CLK_TCK, last_cpu: st.processor });
  }
  return out.sort((a, b) => b.cpu_time_ms - a.cpu_time_ms);
}

function processDetail(pid) {
  const st = L.liveProc(pid);
  if (!st) throw new Error("process not found");
  const cmd = (L.read(`/proc/${pid}/cmdline`) || "").split("\0").filter(Boolean);
  let uid = null;
  try {
    uid = fs.statSync(`/proc/${pid}`).uid;
  } catch {
    /* gone */
  }
  const io = L.read(`/proc/${pid}/io`);
  const ioNum = (k) => {
    const m = io && new RegExp(`${k}:\\s*(\\d+)`).exec(io);
    return m ? Number(m[1]) : 0;
  };
  let openFiles = null;
  try {
    openFiles = fs.readdirSync(`/proc/${pid}/fd`).length;
  } catch {
    /* other user's process */
  }
  const snapProc = S.latest && S.latest.processes.find((p) => p.pid === pid);
  return {
    pid,
    name: (snapProc && snapProc.name) || st.comm,
    exe: L.readLink(`/proc/${pid}/exe`) || null,
    cmd,
    cwd: L.readLink(`/proc/${pid}/cwd`),
    user: uid != null ? L.usersByUid().get(uid) || String(uid) : null,
    ppid: st.ppid || null,
    status: L.STATE_SHORT[st.state] || st.state,
    start_time: st.startTime,
    run_time: Math.max(0, Math.floor(Date.now() / 1000) - st.startTime),
    cpu_time_ms: Math.round(((st.utime + st.stime) * 1000) / L.CLK_TCK),
    mem: st.rss * 4096,
    virt: st.vsize,
    total_read: ioNum("read_bytes"),
    total_written: ioNum("write_bytes"),
    open_files: openFiles,
    priority: getPriority(pid),
    affinity: getAffinity(pid),
    threads: st.threads,
  };
}

// ---------------------------------------------------------------- connections (/proc/net)

/** "0100007F:1F90" → "127.0.0.1:8080"; v6 likewise with [..] */
function hexAddr(s, v6) {
  const i = s.indexOf(":");
  if (i < 0) return s;
  const ip = s.slice(0, i);
  const port = parseInt(s.slice(i + 1), 16) || 0;
  if (!v6) {
    const n = parseInt(ip, 16) >>> 0;
    return `${n & 255}.${(n >>> 8) & 255}.${(n >>> 16) & 255}.${(n >>> 24) & 255}:${port}`;
  }
  const bytes = [];
  for (let w = 0; w < 4; w++) {
    const word = parseInt(ip.slice(w * 8, w * 8 + 8), 16) >>> 0;
    bytes.push(word & 255, (word >>> 8) & 255, (word >>> 16) & 255, (word >>> 24) & 255);
  }
  const groups = [];
  for (let g = 0; g < 8; g++) groups.push(((bytes[g * 2] << 8) | bytes[g * 2 + 1]).toString(16));
  // compress the longest run of zero groups
  let best = [-1, 0];
  for (let a = 0; a < 8; ) {
    if (groups[a] !== "0") {
      a++;
      continue;
    }
    let b = a;
    while (b < 8 && groups[b] === "0") b++;
    if (b - a > best[1]) best = [a, b - a];
    a = b;
  }
  let txt = groups.join(":");
  if (best[1] > 1) txt = `${groups.slice(0, best[0]).join(":")}::${groups.slice(best[0] + best[1]).join(":")}`;
  // IPv4-mapped
  const m = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(txt);
  if (m) {
    const a = parseInt(m[1], 16);
    const b = parseInt(m[2], 16);
    txt = `::ffff:${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
  }
  return `[${txt}]:${port}`;
}

const TCP_STATES = ["UNKNOWN", "ESTABLISHED", "SYN_SENT", "SYN_RECV", "FIN_WAIT1", "FIN_WAIT2", "TIME_WAIT", "CLOSE", "CLOSE_WAIT", "LAST_ACK", "LISTEN", "CLOSING"];

function parseNetTable(text, proto, v6) {
  const out = [];
  for (const line of String(text || "").split("\n").slice(1)) {
    const f = line.trim().split(/\s+/);
    if (f.length < 10) continue;
    const st = parseInt(f[3], 16) || 0;
    out.push({
      proto,
      local: hexAddr(f[1], v6),
      remote: hexAddr(f[2], v6),
      state: proto.startsWith("UDP") ? (st === 7 ? "UNCONN" : "ESTABLISHED") : TCP_STATES[st] || "UNKNOWN",
      inode: Number(f[9]) || 0,
    });
  }
  return out;
}

function connections() {
  const inodes = new Map();
  let dirs = [];
  try {
    dirs = fs.readdirSync("/proc").filter((d) => /^\d+$/.test(d));
  } catch {
    /* none */
  }
  for (const d of dirs) {
    let fds;
    try {
      fds = fs.readdirSync(`/proc/${d}/fd`);
    } catch {
      continue;
    }
    for (const fd of fds) {
      const t = L.readLink(`/proc/${d}/fd/${fd}`);
      const m = t && /^socket:\[(\d+)\]$/.exec(t);
      if (m) inodes.set(Number(m[1]), Number(d));
    }
  }
  const out = [];
  for (const [file, proto, v6] of [
    ["/proc/net/tcp", "TCP", false],
    ["/proc/net/tcp6", "TCP6", true],
    ["/proc/net/udp", "UDP", false],
    ["/proc/net/udp6", "UDP6", true],
  ]) {
    for (const c of parseNetTable(L.read(file), proto, v6)) {
      const pid = inodes.get(c.inode) ?? null;
      const p = pid != null && S.latest ? S.latest.processes.find((x) => x.pid === pid) : null;
      out.push({ proto: c.proto, local: c.local, remote: c.remote, state: c.state, pid, process: p ? p.name : null });
    }
  }
  return out;
}

// ---------------------------------------------------------------- power profiles

function parsePowerProfiles(text) {
  const plans = [];
  for (const line of String(text || "").split("\n")) {
    const t = line.trim();
    const name = t.replace(/^\*/, "").trim();
    if (name.endsWith(":")) {
      const id = name.slice(0, -1);
      if (id && !id.includes(" ")) plans.push({ id, name: id, active: t.startsWith("*") });
    }
  }
  return plans;
}

async function powerInfo() {
  if (L.has("powerprofilesctl")) {
    const r = await L.run("powerprofilesctl", ["list"], { timeout: 3000 });
    if (r.ok) return { supported: true, backend: "power-profiles-daemon", plans: parsePowerProfiles(r.stdout), note: null };
  }
  const ch = L.read("/sys/firmware/acpi/platform_profile_choices");
  const cur = L.read("/sys/firmware/acpi/platform_profile");
  if (ch && cur) {
    return { supported: false, backend: "ACPI platform_profile (read-only)", plans: ch.trim().split(/\s+/).map((p) => ({ id: p, name: p, active: p === cur.trim() })), note: "Install power-profiles-daemon to switch profiles from Binnacle." };
  }
  return { supported: false, backend: "none", plans: [], note: "No power profile backend detected (power-profiles-daemon / ACPI)." };
}

async function setPowerPlan(id) {
  const info = await powerInfo();
  if (!info.plans.some((p) => p.id === id)) throw new Error("unknown power profile");
  if (!info.supported) throw new Error("power profiles are read-only here (install power-profiles-daemon)");
  const r = await L.run("powerprofilesctl", ["set", id], { timeout: 30000 });
  if (!r.ok) throw new Error((r.stderr || `powerprofilesctl exited ${r.code}`).trim());
}

// ---------------------------------------------------------------- AI connectors (port of ai.rs)

function validateUrl(ep) {
  const u = String(ep.url || "").trim().replace(/\/+$/, "");
  const m = /^https?:\/\/(.*)$/.exec(u);
  if (!m) throw new Error("endpoint must start with http:// or https://");
  const hostPort = m[1].split("/")[0];
  const host = hostPort.startsWith("[") ? hostPort.slice(1).split("]")[0] : hostPort.split(":")[0];
  const loopback = host === "localhost" || /^127\.\d+\.\d+\.\d+$/.test(host) || host === "::1";
  if (!loopback && !ep.allow_remote) throw new Error(`'${host}' is not a loopback address — enable 'allow remote' for this endpoint first`);
  return u;
}

function shortErr(e) {
  const code = (e && e.cause && e.cause.code) || (e && e.code);
  if (code === "ECONNREFUSED") return "not running (connection refused)";
  if (e && (e.name === "TimeoutError" || e.name === "AbortError")) return "timed out";
  return (e && e.cause && e.cause.message) || (e && e.message) || String(e);
}

async function httpGet(ep, url, asText = false) {
  const headers = {};
  if (ep.api_key) headers.Authorization = `Bearer ${ep.api_key}`;
  let r;
  try {
    r = await fetch(url, { headers, signal: AbortSignal.timeout(2500) });
  } catch (e) {
    throw new Error(shortErr(e));
  }
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return asText ? r.text() : r.json();
}
const tryGet = (ep, url, asText) => httpGet(ep, url, asText).catch(() => null);

/** Minimal Prometheus text parser: sum of all samples for a metric name. */
function prom(text, name) {
  let found = false;
  let sum = 0;
  for (const line of String(text || "").split("\n")) {
    if (line.startsWith("#")) continue;
    const key = line.split(/[{ ]/)[0];
    if (key !== name) continue;
    const v = Number(line.trim().split(" ").pop());
    if (Number.isFinite(v)) {
      sum += v;
      found = true;
    }
  }
  return found ? sum : null;
}

const emptyMetrics = () => ({ requests_running: null, tokens_per_sec: null, prompt_tokens_per_sec: null, kv_cache_pct: null, tokens_generated_total: null });
const model = (o) => ({ name: "model", family: null, params: null, quant: null, size: null, loaded: false, size_vram: null, vram_pct: null, context: null, expires_at: null, ...o });

async function probeOllama(ep, base, st) {
  const tags = await httpGet(ep, `${base}/api/tags`);
  const ver = await tryGet(ep, `${base}/api/version`);
  st.version = (ver && ver.version) || null;
  const ps = await tryGet(ep, `${base}/api/ps`);
  const loaded = (ps && ps.models) || [];
  for (const m of tags.models || []) {
    const name = m.name || "unknown";
    const run = loaded.find((l) => l.name === name);
    const sizeLoaded = run ? run.size : null;
    const sizeVram = run ? run.size_vram : null;
    const d = m.details || {};
    st.models.push(model({ name, family: d.family || null, params: d.parameter_size || null, quant: d.quantization_level || null, size: sizeLoaded ?? m.size ?? null, loaded: !!run, size_vram: sizeVram ?? null, vram_pct: sizeVram != null && sizeLoaded ? (sizeVram / sizeLoaded) * 100 : null, context: (run && run.context_length) || null, expires_at: (run && run.expires_at) || null }));
  }
  st.detail = `${st.models.length} models installed · ${st.models.filter((m) => m.loaded).length} loaded`;
}

async function probeLlamaCpp(ep, base, st) {
  const health = await httpGet(ep, `${base}/health`);
  const props = (await tryGet(ep, `${base}/props`)) || {};
  const ctx = (props.default_generation_settings && props.default_generation_settings.n_ctx) || null;
  const models = (await tryGet(ep, `${base}/v1/models`)) || {};
  for (const m of models.data || []) {
    const meta = m.meta || {};
    st.models.push(model({ name: m.id || "model", size: meta.size ?? null, params: meta.n_params ? `${(meta.n_params / 1e9).toFixed(1)}B` : null, loaded: true, context: ctx || meta.n_ctx_train || null }));
  }
  st.version = props.build_info || null;
  const text = await tryGet(ep, `${base}/metrics`, true);
  if (text) {
    const kv = prom(text, "llamacpp:kv_cache_usage_ratio");
    st.metrics = { requests_running: prom(text, "llamacpp:requests_processing"), tokens_per_sec: prom(text, "llamacpp:predicted_tokens_seconds"), prompt_tokens_per_sec: prom(text, "llamacpp:prompt_tokens_seconds"), kv_cache_pct: kv != null ? kv * 100 : null, tokens_generated_total: prom(text, "llamacpp:tokens_predicted_total") };
  }
  st.detail = `status ${(health && health.status) || "ok"} · ${st.metrics.tokens_per_sec != null ? "metrics on" : "start with --metrics for throughput"}`;
}

async function probeOpenAi(ep, base, st) {
  const v = await httpGet(ep, `${base}/v1/models`);
  for (const m of v.data || []) st.models.push(model({ name: m.id || "model", context: m.max_model_len || null, loaded: true }));
  if (ep.kind === "vllm") {
    const text = await tryGet(ep, `${base}/metrics`, true);
    if (text) {
      const kv = prom(text, "vllm:gpu_cache_usage_perc") ?? prom(text, "vllm:kv_cache_usage_perc");
      st.metrics = { ...emptyMetrics(), requests_running: prom(text, "vllm:num_requests_running"), kv_cache_pct: kv != null ? kv * 100 : null, tokens_generated_total: prom(text, "vllm:generation_tokens_total") };
    }
  }
  st.detail = `OpenAI-compatible API · ${st.models.length} models served`;
}

async function probeLmStudio(ep, base, st) {
  let v;
  try {
    v = await httpGet(ep, `${base}/api/v0/models`);
  } catch {
    return probeOpenAi(ep, base, st);
  }
  for (const m of v.data || []) st.models.push(model({ name: m.id || "model", family: m.arch || null, quant: m.quantization || null, loaded: m.state === "loaded", context: m.loaded_context_length || m.max_context_length || null }));
  st.detail = `${st.models.length} models · ${st.models.filter((m) => m.loaded).length} loaded`;
}

async function probe(ep) {
  const st = { id: ep.id, name: ep.name, kind: ep.kind, url: ep.url, online: false, version: null, latency_ms: null, detail: "", models: [], metrics: emptyMetrics(), checked_at: Date.now() };
  let base;
  try {
    base = validateUrl(ep);
  } catch (e) {
    st.detail = e.message;
    return st;
  }
  const t0 = Date.now();
  try {
    if (ep.kind === "ollama") await probeOllama(ep, base, st);
    else if (ep.kind === "llamacpp") await probeLlamaCpp(ep, base, st);
    else if (ep.kind === "lmstudio") await probeLmStudio(ep, base, st);
    else await probeOpenAi(ep, base, st);
    st.online = true;
    st.latency_ms = Date.now() - t0;
  } catch (e) {
    st.detail = e.message;
    st.models = [];
  }
  return st;
}

async function refreshAi() {
  const res = await Promise.all(S.config.ai_endpoints.filter((e) => e.enabled).map(probe));
  for (const r of res) {
    const prev = S.aiCache.find((x) => x.id === r.id);
    if (prev && prev.online !== r.online) event(r.online ? "info" : "warning", "ai", `${r.name} is ${r.online ? "online" : "offline"}`);
  }
  S.aiCache = res;
  return res;
}

function discoveryCandidates() {
  return [...defaultEndpoints(), { id: "koboldcpp", name: "KoboldCpp", kind: "openai", url: "http://127.0.0.1:5001", enabled: true, api_key: null, allow_remote: false }, { id: "jan", name: "Jan", kind: "openai", url: "http://127.0.0.1:1337", enabled: true, api_key: null, allow_remote: false }];
}

async function ollamaUnload(ep, modelName) {
  if (ep.kind !== "ollama") throw new Error("model unloading is currently implemented for Ollama only");
  const base = validateUrl(ep);
  let r;
  try {
    r = await fetch(`${base}/api/generate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: modelName, keep_alive: 0 }), signal: AbortSignal.timeout(10000) });
  } catch (e) {
    throw new Error(shortErr(e));
  }
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
}

// ---------------------------------------------------------------- optimizer (port of optimizer.rs)

async function optimizerScan() {
  const out = [];
  const s = S.latest;
  if (!s) return out;
  const memPct = s.memory.total ? (s.memory.used / s.memory.total) * 100 : 0;
  for (const p of s.processes.filter((x) => x.cpu > 20 && x.pid !== process.pid && !isProtected(x.name))) {
    const d = dna(p.pid);
    if (d && d.samples >= 6 && d.cpu_avg > 20) {
      out.push({ id: `prio-${p.pid}`, title: `Lower priority of ${p.name}`, detail: `Averaged ${d.cpu_avg.toFixed(0)}% CPU over ${d.minutes.toFixed(1)} min (peak ${d.cpu_peak.toFixed(0)}%). Below-normal priority keeps it running but lets interactive work and AI inference go first.`, impact: "Smoother foreground responsiveness", risk: "low", category: "CPU", action: { type: "set_priority", pid: p.pid, start_time: p.start_time, level: "below_normal" } });
    }
  }
  for (const rt of S.aiCache.filter((r) => r.online && r.kind === "ollama")) {
    for (const m of rt.models.filter((x) => x.loaded)) {
      const gb = (m.size || 0) / 1073741824;
      const vramTight = s.gpus.some((g) => g.vram_used != null && g.vram_total && g.vram_used / g.vram_total > 0.85);
      if (memPct > 80 || vramTight || (m.vram_pct != null && m.vram_pct < 99)) {
        out.push({ id: `unload-${rt.id}-${m.name}`, title: `Unload model ${m.name}`, detail: `Resident ${gb.toFixed(1)} GB (${m.vram_pct != null ? `${m.vram_pct.toFixed(0)}% in VRAM` : "VRAM share unknown"}). Ollama reloads it automatically on the next request.${m.expires_at ? ` Scheduled expiry: ${m.expires_at}.` : ""}`, impact: `Frees ≈${gb.toFixed(1)} GB RAM/VRAM`, risk: "low", category: "AI", action: { type: "ai_unload", endpoint_id: rt.id, model: m.name } });
      }
    }
  }
  for (const l of leaks().filter((x) => x.severity !== "info").slice(0, 3)) {
    const p = s.processes.find((x) => x.pid === l.pid);
    if (!p || isProtected(p.name)) continue;
    out.push({ id: `leak-${l.pid}`, title: `Restart leaking process ${l.name}`, detail: `Grows ${l.slope_mb_min.toFixed(1)} MB/min for ${l.minutes.toFixed(0)} min (R² ${l.r2.toFixed(2)}). ${l.eta_exhaust_min != null ? `Available RAM exhausted in ~${l.eta_exhaust_min.toFixed(0)} min.` : ""}`, impact: `Reclaims ${l.current_mb.toFixed(0)} MB`, risk: "high", category: "Memory", action: { type: "terminate", pid: p.pid, start_time: p.start_time } });
  }
  const power = await powerInfo();
  if (power.supported) {
    const active = ((power.plans.find((p) => p.active) || {}).name || "").toLowerCase();
    const onBattery = !!(s.battery && s.battery.state === "discharging");
    const saver = power.plans.find((p) => /saver|low power/.test(p.name.toLowerCase()));
    const perf = power.plans.find((p) => /performance/.test(p.name.toLowerCase()));
    if (onBattery && s.battery.percent < 30) {
      if (saver && !saver.active) out.push({ id: "power-saver", title: `Switch to '${saver.name}'`, detail: `On battery below 30% with plan '${active}'.`, impact: "Longer battery life", risk: "low", category: "Power", action: { type: "set_power_plan", id: saver.id } });
    } else if (!onBattery && s.cpu.total > 60 && perf && !perf.active) {
      out.push({ id: "power-perf", title: `Switch to '${perf.name}'`, detail: `Sustained load on AC power while using '${active}'.`, impact: "Higher sustained clocks for inference/builds", risk: "low", category: "Power", action: { type: "set_power_plan", id: perf.id } });
    }
  }
  return out;
}

function verifyTarget(pid, startTime) {
  const s = S.latest;
  if (!s) throw new Error("no telemetry yet");
  const p = s.processes.find((x) => x.pid === pid);
  if (!p) throw new Error("process has exited");
  if (p.start_time !== startTime) throw new Error("PID was reused by a different process — rescan");
  if (isProtected(p.name)) throw new Error(`${p.name} is on the protected list`);
  const live = L.liveProc(pid);
  if (!live || Math.abs(live.startTime - startTime) > 1) throw new Error("PID was reused by a different process — rescan");
  return p.name;
}

async function optimizerApply(action) {
  if (!action || typeof action !== "object") throw new Error("missing action");
  let msg;
  switch (action.type) {
    case "set_priority": {
      const n = verifyTarget(Number(action.pid), Number(action.start_time));
      guard(action.pid, false);
      await setPriorityRaw(Number(action.pid), action.level, false);
      msg = `${n}: priority → ${action.level}`;
      break;
    }
    case "terminate": {
      const n = verifyTarget(Number(action.pid), Number(action.start_time));
      guard(action.pid, true);
      signal(Number(action.pid), "SIGTERM");
      msg = `${n}: terminate requested`;
      break;
    }
    case "trim_working_set":
      throw new Error("Unsupported on Linux: the kernel reclaims page cache automatically");
    case "ai_unload": {
      const ep = S.config.ai_endpoints.find((e) => e.id === action.endpoint_id);
      if (!ep) throw new Error("unknown endpoint");
      await ollamaUnload(ep, action.model);
      await refreshAi().catch(() => {});
      msg = `${action.model} unloaded`;
      break;
    }
    case "set_power_plan":
      await setPowerPlan(action.id);
      msg = `power profile → ${action.id}`;
      break;
    default:
      throw new Error(`unknown action ${action.type}`);
  }
  event("warning", "optimizer", msg);
  return msg;
}

// ---------------------------------------------------------------- automation (port of automation.rs)

function measure(rule, s) {
  const pct = (a, b) => (b > 0 && a != null ? (a / b) * 100 : null);
  const maxOf = (arr) => (arr.length ? Math.max(...arr) : null);
  switch (rule.metric) {
    case "cpu":
      return [s.cpu.total, []];
    case "memory":
      return [pct(s.memory.used, s.memory.total), []];
    case "swap":
      return [pct(s.memory.swap_used, s.memory.swap_total), []];
    case "gpu":
      return [maxOf(s.gpus.map((g) => g.util).filter((v) => v != null)), []];
    case "vram":
      return [maxOf(s.gpus.map((g) => pct(g.vram_used, g.vram_total)).filter((v) => v != null)), []];
    case "temp":
      return [maxOf([...s.sensors.map((x) => x.temp), ...s.gpus.map((g) => g.temp)].filter((v) => v != null)), []];
    case "process_cpu":
    case "process_memory_mb": {
      const pat = String(rule.process || "").toLowerCase();
      let worst = null;
      const hits = [];
      for (const p of s.processes) {
        if (pat && !p.name.toLowerCase().includes(pat)) continue;
        const v = rule.metric === "process_cpu" ? p.cpu : p.mem / 1048576;
        if (rule.op === "lt" ? v < rule.threshold : v > rule.threshold) hits.push([p.pid, p.name, p.start_time]);
        worst = worst == null ? v : rule.op === "lt" ? Math.min(worst, v) : Math.max(worst, v);
      }
      return [worst, hits];
    }
    default:
      return [null, []];
  }
}

function executeRule(rule, value, hits) {
  const base = `${rule.metric} = ${value.toFixed(1)} (threshold ${rule.op === "lt" ? "<" : ">"} ${rule.threshold})`;
  const targets = hits.filter(([pid, n]) => !isProtected(n) && pid !== process.pid && pid > 2);
  const names = targets.map(([p, n]) => `${n}(${p})`).join(", ");
  const prefix = rule.dry_run ? "DRY-RUN would " : "";
  switch (rule.action) {
    case "notify":
      return base;
    case "lower_priority":
    case "trim_memory":
    case "terminate": {
      if (!targets.length) return `${base}; no eligible (non-protected) process`;
      if (!rule.dry_run) {
        for (const [pid, , start] of targets) {
          try {
            const live = L.liveProc(pid);
            if (!live || Math.abs(live.startTime - start) > 1) throw new Error("PID reused");
            if (rule.action === "lower_priority") os.setPriority(pid, L.NICE_FOR.below_normal);
            else if (rule.action === "trim_memory") throw new Error("trim_memory is unsupported on Linux");
            else process.kill(pid, "SIGTERM");
          } catch (e) {
            event("warning", "automation", `action on ${pid} failed: ${e.message}`);
          }
        }
      }
      return `${base}; ${prefix}${rule.action.replace(/_/g, " ")} → ${names}`;
    }
    case "unload_ai_models": {
      const loaded = [];
      for (const r of S.aiCache.filter((x) => x.kind === "ollama" && x.online)) {
        const ep = S.config.ai_endpoints.find((e) => e.id === r.id);
        if (ep) for (const m of r.models.filter((x) => x.loaded)) loaded.push([ep, m.name]);
      }
      if (!loaded.length) return `${base}; no loaded Ollama model to unload`;
      if (!rule.dry_run) {
        for (const [ep, m] of loaded) {
          ollamaUnload(ep, m)
            .then(() => event("info", "automation", `unloaded ${m}`))
            .catch((e) => event("warning", "automation", `unload ${m} failed: ${e.message}`));
        }
      }
      return `${base}; ${prefix}unload ${loaded.map(([, m]) => m).join(", ")}`;
    }
    default:
      return `${base}; unknown action '${rule.action}'`;
  }
}

function evaluateAutomation(s, now = Date.now()) {
  if (!S.config.automation_enabled) return;
  for (const rule of S.config.rules.filter((r) => r.enabled)) {
    const [v, hits] = measure(rule, s);
    if (v == null) continue;
    const breach = rule.op === "lt" ? v < rule.threshold : v > rule.threshold;
    const st = S.ruleState.get(rule.id) || { since: null, fired: null };
    S.ruleState.set(rule.id, st);
    if (!breach) {
      st.since = null;
      continue;
    }
    if (st.since == null) st.since = now;
    if ((now - st.since) / 1000 < rule.duration_secs) continue;
    if (st.fired != null && (now - st.fired) / 1000 < rule.cooldown_secs) continue;
    st.fired = now;
    st.since = null;
    const msg = executeRule(rule, v, hits);
    event(rule.dry_run ? "info" : "warning", "automation", `[${rule.name}] ${msg}`);
    if (S.ctx) S.ctx.emit("automation", { rule_id: rule.id, rule: rule.name, message: msg, dry_run: !!rule.dry_run, ts: Date.now() });
  }
}

// ---------------------------------------------------------------- integrity (port of integrity.rs)

function integrityScan() {
  const out = [];
  const s = S.latest;
  if (!s) return out;
  const byPid = new Map(s.processes.map((p) => [p.pid, p]));
  const markers = [os.tmpdir().toLowerCase(), "/tmp/", "/dev/shm/", "/var/tmp/", "/downloads/"];
  for (const p of s.processes) {
    if (!p.exe) continue;
    const lexe = p.exe.toLowerCase();
    if (lexe.endsWith(" (deleted)") || (!fs.existsSync(p.exe) && !lexe.startsWith("["))) {
      out.push(finding(`deleted-${p.pid}`, "warning", "Process", `${p.name} runs from a missing executable`, `PID ${p.pid} · ${p.exe}`, "Common after updates; also a classic fileless/anti-forensics trait. Verify the parent and network activity.", p.pid));
    }
    if (markers.some((m) => m && (lexe.startsWith(m.endsWith("/") ? m : `${m}/`) || lexe.includes(m.endsWith("/") ? m : `${m}/`)))) {
      out.push(finding(`tempexec-${p.pid}`, "warning", "Process", `${p.name} executes from a temporary/download location`, `PID ${p.pid} · ${p.exe}`, "Installers do this legitimately; persistent background processes from temp paths deserve review.", p.pid));
    }
  }
  const counts = new Map();
  for (const p of s.processes) counts.set(p.name, (counts.get(p.name) || 0) + 1);
  const common = ["chrome", "msedge", "firefox", "code", "electron", "kworker", "brave", "teams", "slack", "discord", "cursor", "steamwebhelper", "glassai", "ksoftirqd", "migration", "cpuhp", "idle_inject", "irq/", "rcu"];
  for (const [name, c] of counts) {
    if (c > 60 && !common.some((x) => name.toLowerCase().includes(x))) out.push(finding(`spawn-${name}`, "warning", "Process", `${c} instances of ${name}`, "Unusually many instances of one executable.", "Could be a runaway spawner or worker pool misconfiguration."));
  }
  const aiPorts = { 11434: "Ollama", 8080: "llama.cpp", 1234: "LM Studio", 8000: "vLLM", 5001: "KoboldCpp", 1337: "Jan" };
  try {
    for (const c of connections().filter((x) => x.state === "LISTEN")) {
      const i = c.local.lastIndexOf(":");
      const port = Number(c.local.slice(i + 1));
      const host = c.local.slice(0, i);
      const wildcard = ["0.0.0.0", "*", "[::]", "::", "[::0]"].includes(host);
      if (aiPorts[port] && wildcard) {
        const owner = (c.pid != null && byPid.get(c.pid) && byPid.get(c.pid).name) || "unknown";
        out.push(finding(`ai-exposed-${port}`, "warning", "AI exposure", `${aiPorts[port]} port ${port} listens on all interfaces`, `${c.local} · owner ${owner}`, "Local model APIs have no authentication. Bind to 127.0.0.1 (e.g. OLLAMA_HOST=127.0.0.1) or front it with an authenticating proxy.", c.pid));
      }
    }
  } catch {
    out.push(finding("conn-unavailable", "info", "Coverage", "Socket table unavailable", "Listening-port checks were skipped.", "Run elevated for full socket ownership on some systems."));
  }
  if (!L.isElevated()) out.push(finding("coverage-user", "info", "Coverage", "Running without administrator rights", "Executable paths and sockets of other users' / system processes may be hidden.", "Elevate for a complete integrity sweep."));
  return out.sort((a, b) => sevRank(a.severity) - sevRank(b.severity));
}

// ---------------------------------------------------------------- stress lab (worker threads)

const CPU_WORKER = `
const { workerData, parentPort } = require('worker_threads');
const flag = new Int32Array(workerData.flag);
let x = 1.000001 + workerData.i, n = 0;
while (Date.now() < workerData.deadline && Atomics.load(flag, 0) === 0) {
  for (let k = 0; k < 200000; k++) x = Math.sqrt(x * 1.0000007) + 0.5;
  n++;
}
parentPort.postMessage({ n, x });`;

const MEM_WORKER = `
const { workerData, parentPort } = require('worker_threads');
const flag = new Int32Array(workerData.flag);
(function () {
let buf;
try { buf = new Float64Array(workerData.mb * 131072); } catch (e) { parentPort.postMessage({ failed: true }); return; }
buf.fill(1);
let bytes = 0, pass = 0, s = 0;
const t0 = Date.now();
while (Date.now() < workerData.deadline && Atomics.load(flag, 0) === 0) {
  pass++;
  for (let i = 0; i < buf.length; i++) buf[i] += pass;
  for (let i = 0; i < buf.length; i++) s += buf[i];
  bytes += buf.length * 8 * 3;
}
parentPort.postMessage({ bytes, secs: Math.max(0.001, (Date.now() - t0) / 1000), s });
})();`;

function stressStart({ kind, threads: th, seconds, mb }) {
  if (kind !== "cpu" && kind !== "memory") throw new Error("kind must be cpu or memory");
  if (S.stress.running) throw new Error("a stress test is already running");
  seconds = Math.max(5, Math.min(120, Number(seconds) || 30));
  const logical = L.host().logical;
  th = Math.max(1, Math.min(logical, Number(th) || 1));
  let size = 0;
  if (kind === "memory") {
    const avail = Math.floor((S.latest ? S.latest.memory.available : os.freemem()) / 1048576);
    const cap = Math.min(Math.floor(avail / 2), 16384);
    if (cap < 64) throw new Error("not enough available memory for a safe test");
    size = Math.max(64, Math.min(cap, Number(mb) || 1024));
  }
  const flagBuf = new SharedArrayBuffer(4);
  const t0 = Date.now();
  const deadline = t0 + seconds * 1000;
  S.stress = { running: true, kind, started_ms: t0, duration_s: seconds, last: S.stress.last, stop: () => Atomics.store(new Int32Array(flagBuf), 0, 1) };
  event("warning", "stress", `${kind} stress started: ${th} threads, ${seconds} s${size ? `, ${size} MB` : ""}`);
  const run = (code, data) =>
    new Promise((resolve) => {
      const w = new Worker(code, { eval: true, workerData: data });
      w.once("message", resolve);
      w.once("error", (e) => resolve({ error: e.message }));
      w.once("exit", () => resolve({ exited: true }));
    });
  const job =
    kind === "cpu"
      ? Promise.all([...Array(th).keys()].map((i) => run(CPU_WORKER, { i, deadline, flag: flagBuf }))).then((rs) => {
          const secs = Math.max(0.001, (Date.now() - t0) / 1000);
          return [(rs.reduce((a, r) => a + (r.n || 0), 0) * 0.2) / secs, "M ops/s"];
        })
      : run(MEM_WORKER, { mb: size, deadline, flag: flagBuf }).then((r) => (r.failed || r.error ? [0, "allocation failed"] : [r.bytes / r.secs / 1e9, `GB/s (${size} MB working set)`]));
  job.then(([score, unit]) => {
    const secs = (Date.now() - t0) / 1000;
    const pts = S.history.slice(-Math.max(1, Math.round(secs)));
    const temps = pts.map((p) => p.temp).filter((t) => t != null);
    const stopped = Atomics.load(new Int32Array(flagBuf), 0) === 1;
    const res = { kind, threads: kind === "cpu" ? th : 1, seconds: secs, score, unit, avg_cpu: pts.length ? pts.reduce((a, p) => a + p.cpu, 0) / pts.length : null, peak_temp: temps.length ? Math.max(...temps) : null, note: stopped ? "stopped by user" : "completed" };
    event("info", "stress", `${kind} stress finished: ${score.toFixed(1)} ${unit}`);
    S.stress = { running: false, kind, started_ms: t0, duration_s: seconds, last: res, stop: null };
  });
  return null;
}

// ---------------------------------------------------------------- export

function exportTelemetry(format) {
  const dir = L.downloadsDir();
  const ts = Date.now();
  let file;
  let body;
  if (format === "csv") {
    const o = (v) => (v == null ? "" : v.toFixed(2));
    body = "timestamp_ms,cpu_pct,mem_pct,swap_pct,disk_read_Bps,disk_write_Bps,net_rx_Bps,net_tx_Bps,gpu_pct,vram_pct,temp_max_c\n" + S.history.map((p) => `${p.ts},${p.cpu.toFixed(2)},${p.mem.toFixed(2)},${p.swap.toFixed(2)},${p.disk_r.toFixed(0)},${p.disk_w.toFixed(0)},${p.net_rx.toFixed(0)},${p.net_tx.toFixed(0)},${o(p.gpu)},${o(p.vram)},${o(p.temp)}`).join("\n") + "\n";
    file = path.join(dir, `binnacle-telemetry-${ts}.csv`);
  } else {
    body = JSON.stringify({ host: hostInfo(), exported_at: ts, history: S.history, events: S.events, insights: { bottlenecks: bottlenecks(), leaks: leaks(), predictions: predictions() } }, null, 2);
    file = path.join(dir, `binnacle-report-${ts}.json`);
  }
  fs.writeFileSync(file, body);
  event("info", "export", `exported ${file}`);
  return file;
}

// ---------------------------------------------------------------- command table

const cmd = (fn) => async (args, ctx) => {
  loadConfig(ctx);
  return fn(args || {}, ctx);
};

const commands = {
  get_host: cmd(() => hostInfo()),
  get_snapshot: cmd(() => latestOrSample()),
  get_history: cmd(({ seconds }) => S.history.slice(-(Number(seconds) || 300))),
  get_events: cmd(({ limit }) => S.events.slice(-(Number(limit) || 500)).reverse()),
  get_process_detail: cmd(({ pid }) => processDetail(Number(pid))),
  get_threads: cmd(({ pid }) => threads(Number(pid))),
  process_action: cmd((a) => processAction(a)),
  set_priority: cmd(async ({ pid, level, elevated }) => {
    pid = Number(pid);
    const { name } = guard(pid, false);
    await setPriorityRaw(pid, level, !!elevated);
    event("info", "allocation", `priority ${level} → ${name} (PID ${pid})`);
    return null;
  }),
  set_affinity: cmd(async ({ pid, cores }) => {
    pid = Number(pid);
    const { name } = guard(pid, false);
    await setAffinity(pid, (cores || []).map(Number));
    event("info", "allocation", `affinity [${cores.join(", ")}] → ${name} (PID ${pid})`);
    return null;
  }),
  get_connections: cmd(() => connections()),
  get_power: cmd(() => powerInfo()),
  set_power_plan: cmd(async ({ id }) => {
    await setPowerPlan(String(id));
    event("info", "power", `power profile → ${id}`);
    return null;
  }),
  relaunch_elevated: cmd(() => {
    throw new Error("On Linux Binnacle stays unprivileged and elevates single actions through polkit (pkexec).");
  }),
  ai_status: cmd(() => S.aiCache),
  ai_refresh: cmd(() => refreshAi()),
  ai_discover: cmd(() => Promise.all(discoveryCandidates().map(probe))),
  ai_save_endpoints: cmd(({ endpoints }) => {
    if (!Array.isArray(endpoints)) throw new Error("endpoints must be a list");
    const clean = endpoints.map((e) => ({ id: String(e.id || `ep-${Date.now().toString(36)}`), name: String(e.name || "Endpoint"), kind: ["ollama", "llamacpp", "lmstudio", "vllm", "openai"].includes(e.kind) ? e.kind : "openai", url: String(e.url || ""), enabled: e.enabled !== false, api_key: e.api_key || null, allow_remote: !!e.allow_remote }));
    for (const e of clean) validateUrl(e);
    S.config.ai_endpoints = clean;
    saveConfig();
    return null;
  }),
  ai_endpoints: cmd(() => S.config.ai_endpoints),
  ai_unload: cmd(async (a) => {
    const id = a.endpointId ?? a.endpoint_id;
    const ep = S.config.ai_endpoints.find((e) => e.id === id);
    if (!ep) throw new Error("unknown endpoint");
    await ollamaUnload(ep, a.model);
    event("info", "ai", `unloaded ${a.model} from ${ep.name}`);
    await refreshAi().catch(() => {});
    return null;
  }),
  get_insights: cmd(() => ({ bottlenecks: bottlenecks(), leaks: leaks(), predictions: predictions() })),
  get_dna: cmd(({ pid }) => dna(Number(pid))),
  optimizer_scan: cmd(() => optimizerScan()),
  optimizer_apply: cmd(({ action }) => optimizerApply(action)),
  automation_get: cmd(() => ({ enabled: !!S.config.automation_enabled, rules: S.config.rules })),
  automation_save: cmd(({ enabled, rules }) => {
    rules = (Array.isArray(rules) ? rules : []).map((r) => ({ ...RULE_DEFAULT, ...r, threshold: Number(r.threshold) || 0, duration_secs: Number(r.duration_secs) || 0, cooldown_secs: Number(r.cooldown_secs) || 0 }));
    if (rules.some((r) => r.enabled && !r.dry_run && r.action === "terminate" && !String(r.process || "").trim())) throw new Error("A live 'terminate' rule must target a specific process name");
    S.config.automation_enabled = !!enabled;
    S.config.rules = rules;
    event("info", "automation", `engine ${enabled ? "enabled" : "disabled"}`);
    saveConfig();
    return null;
  }),
  integrity_scan: cmd(async () => {
    await latestOrSample();
    return integrityScan();
  }),
  stress_start: cmd((a) => stressStart(a)),
  stress_stop: cmd(() => {
    if (S.stress.stop) S.stress.stop();
    return null;
  }),
  stress_status: cmd(() => ({ running: S.stress.running, kind: S.stress.kind, started_ms: S.stress.started_ms, duration_s: S.stress.duration_s, last: S.stress.last })),
  get_settings: cmd(() => ({ interval_ms: S.config.interval_ms, ai_poll_secs: S.config.ai_poll_secs, leak_slope_mb_min: S.config.leak_slope_mb_min, leak_min_r2: S.config.leak_min_r2, protected: S.config.protected, config_path: S.configPath })),
  save_settings: cmd((a) => {
    const num = (camel, snake, d) => Number(a[camel] ?? a[snake] ?? d);
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Number.isFinite(v) ? v : lo));
    S.config.interval_ms = clamp(num("intervalMs", "interval_ms", 1000), 500, 10000);
    S.config.ai_poll_secs = clamp(num("aiPollSecs", "ai_poll_secs", 5), 2, 300);
    S.config.leak_slope_mb_min = clamp(num("leakSlopeMbMin", "leak_slope_mb_min", 4), 0.5, 1000);
    S.config.leak_min_r2 = clamp(num("leakMinR2", "leak_min_r2", 0.8), 0.3, 0.99);
    S.config.protected = (a.protected || []).map((p) => String(p).trim().toLowerCase()).filter(Boolean);
    saveConfig();
    restartSampler();
    return null;
  }),
  export_telemetry: cmd(({ format }) => exportTelemetry(format)),
};

// ---------------------------------------------------------------- lifecycle

function restartSampler() {
  if (!S.ctx) return;
  clearInterval(S.timers.sample);
  S.timers.sample = setInterval(() => sampleOnce().catch((e) => console.error("[binnacle] sample:", e)), S.config.interval_ms);
}

function aiLoop() {
  if (!S.ctx) return;
  refreshAi()
    .then((res) => S.ctx && S.ctx.emit("ai-status", res))
    .catch(() => {})
    .finally(() => {
      if (S.ctx) S.timers.ai = setTimeout(aiLoop, Math.max(2, S.config.ai_poll_secs) * 1000);
    });
}

module.exports = {
  commands,
  start(ctx) {
    loadConfig(ctx);
    S.ctx = ctx;
    if (!S.events.length) {
      event("info", "core", `Binnacle ${APP_VERSION} started on linux (GlassAI)`);
      if (L.isElevated()) event("warning", "core", "running with administrator privileges");
    }
    sampleOnce()
      .then(() => event("info", "gpu", S.gpuStatus))
      .catch((e) => console.error("[binnacle] sample:", e));
    restartSampler();
    aiLoop();
    // Test aid: GLASSAI_TOOL_THEME=light switches the page to its light theme (pages are picked with
    // GLASSAI_START_ARGS='{"page":"…"}', which GlassAI forwards as ?args=).
    if (process.env.GLASSAI_TOOL_THEME === "light") {
      setTimeout(() => {
        const { webContents } = require("electron");
        const wc = webContents.getAllWebContents().find((w) => /\/tools\/binnacle\/index\.html/.test(w.getURL()));
        if (wc) wc.executeJavaScript("document.documentElement.dataset.theme==='dark'&&document.getElementById('themeBtn').click();").catch(() => {});
      }, 4000);
    }
  },
  stop() {
    clearInterval(S.timers.sample);
    clearTimeout(S.timers.ai);
    S.timers = { sample: null, ai: null };
    S.ctx = null;
    if (S.stress.stop) S.stress.stop();
  },
  _test: { classifyProcess, hwmonSensors, parseBattery, parseNvidiaGpus, parseNvidiaApps, quickHealth, regression, leaks, hexAddr, parseNetTable, parseCpuList, parsePowerProfiles, validateUrl, prom, measure, executeRule, guard, defaultRules, state: S },
};
