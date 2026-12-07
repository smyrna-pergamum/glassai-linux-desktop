// Binnacle backend: pure parsers and analytics (fixture strings, runs on any OS).
//   node --test electron/test/tools-binnacle.test.js
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const L = require("../tools/sysmon-linux");
const binnacle = require("../tools/binnacle");

const T = binnacle._test;

test("exports every command the frontend calls", () => {
  for (const c of [
    "get_host", "get_snapshot", "get_history", "get_events", "get_process_detail", "get_threads", "process_action", "set_priority", "set_affinity",
    "get_connections", "get_power", "set_power_plan", "relaunch_elevated", "ai_status", "ai_refresh", "ai_discover", "ai_save_endpoints", "ai_endpoints",
    "ai_unload", "get_insights", "get_dna", "optimizer_scan", "optimizer_apply", "automation_get", "automation_save", "integrity_scan", "stress_start",
    "stress_stop", "stress_status", "get_settings", "save_settings", "export_telemetry",
  ]) assert.equal(typeof binnacle.commands[c], "function", c);
});

test("regression detects linear growth", () => {
  const pts = Array.from({ length: 30 }, (_, i) => [i, 100 + 5 * i]);
  const [slope, , r2] = T.regression(pts);
  assert.ok(Math.abs(slope - 5) < 1e-9 && r2 > 0.999);
  assert.equal(T.regression([[0, 1], [1, 2]]), null);
});

test("leak hunter flags a growing process", () => {
  const samples = Array.from({ length: 40 }, (_, i) => ({ t: i * 5, mem: (500 + i * 3) * 1048576, cpu: 1, io: 0 }));
  const hist = new Map([["4242:1", { pid: 4242, name: "leaky", samples, threads: null, gpu_mem: null, ai: null }]]);
  const l = T.leaks(hist, { leak_slope_mb_min: 4, leak_min_r2: 0.8 }, 8 * 1073741824);
  assert.equal(l.length, 1);
  assert.ok(Math.abs(l[0].slope_mb_min - 36) < 0.5, `slope ${l[0].slope_mb_min}`);
  const flat = new Map([["1:1", { pid: 1, name: "flat", samples: samples.map((s) => ({ ...s, mem: 500 * 1048576 })) }]]);
  assert.equal(T.leaks(flat, { leak_slope_mb_min: 4, leak_min_r2: 0.8 }, 1e9).length, 0);
});

test("AI endpoint URL policy blocks remote hosts", () => {
  const ep = { url: "http://127.0.0.1:11434", allow_remote: false };
  assert.equal(T.validateUrl(ep), "http://127.0.0.1:11434");
  assert.throws(() => T.validateUrl({ ...ep, url: "http://10.0.0.5:11434" }), /loopback/);
  assert.equal(T.validateUrl({ url: "http://10.0.0.5:11434/", allow_remote: true }), "http://10.0.0.5:11434");
  assert.throws(() => T.validateUrl({ ...ep, url: "file:///etc/passwd" }), /http/);
  assert.ok(T.validateUrl({ ...ep, url: "http://[::1]:8080" }));
  assert.ok(T.validateUrl({ ...ep, url: "http://localhost:1234" }));
});

test("process classifier", () => {
  assert.equal(T.classifyProcess("ollama"), "ollama");
  assert.equal(T.classifyProcess("llama-server"), "llamacpp");
  assert.equal(T.classifyProcess("LM Studio"), "lmstudio");
  assert.equal(T.classifyProcess("firefox"), null);
});

test("prometheus text parsing", () => {
  const text = "# HELP x\nllamacpp:predicted_tokens_seconds 41.5\nllamacpp:requests_processing{slot=\"0\"} 1\nllamacpp:requests_processing{slot=\"1\"} 2\n";
  assert.equal(T.prom(text, "llamacpp:predicted_tokens_seconds"), 41.5);
  assert.equal(T.prom(text, "llamacpp:requests_processing"), 3);
  assert.equal(T.prom(text, "missing"), null);
});

test("/proc/net addresses and socket tables", () => {
  assert.equal(T.hexAddr("0100007F:1F90", false), "127.0.0.1:8080");
  assert.equal(T.hexAddr("00000000:2CAA", false), "0.0.0.0:11434");
  assert.equal(T.hexAddr("00000000000000000000000001000000:0035", true), "[::1]:53");
  assert.equal(T.hexAddr("00000000000000000000000000000000:2CAA", true), "[::]:11434");
  const rows = T.parseNetTable("  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode\n   0: 00000000:2CAA 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 31337 1 0000000000000000 100 0 0 10 0\n", "TCP", false);
  assert.deepEqual(rows[0], { proto: "TCP", local: "0.0.0.0:11434", remote: "0.0.0.0:0", state: "LISTEN", inode: 31337 });
});

test("cpu lists, power profiles, PSI", () => {
  assert.deepEqual(T.parseCpuList("0-3,8,10-11"), [0, 1, 2, 3, 8, 10, 11]);
  const plans = T.parsePowerProfiles("  performance:\n    CpuDriver:\tamd_pstate\n\n* balanced:\n    CpuDriver:\tamd_pstate\n\n  power-saver:\n    Degraded:  no\n");
  assert.deepEqual(plans, [
    { id: "performance", name: "performance", active: false },
    { id: "balanced", name: "balanced", active: true },
    { id: "power-saver", name: "power-saver", active: false },
  ]);
  assert.deepEqual(L.parsePsi("some avg10=1.50 avg60=0.20 avg300=0.00 total=1\nfull avg10=0.25 avg60=0.00 avg300=0.00 total=1\n"), { some: 1.5, full: 0.25 });
});

test("hwmon sensors and battery", () => {
  const s = T.hwmonSensors("/sys/class/hwmon/hwmon2", { name: "k10temp\n", temp1_input: "52125\n", temp1_label: "Tctl\n", temp1_crit: "100000\n", temp3_input: "40000\n" });
  assert.deepEqual(s, [
    { label: "k10temp Tctl", temp: 52.125, max: null, critical: 100 },
    { label: "k10temp temp3", temp: 40, max: null, critical: null },
  ]);
  const b = T.parseBattery("POWER_SUPPLY_TYPE=Battery\nPOWER_SUPPLY_STATUS=Discharging\nPOWER_SUPPLY_CAPACITY=64\nPOWER_SUPPLY_POWER_NOW=12000000\nPOWER_SUPPLY_ENERGY_NOW=36000000\nPOWER_SUPPLY_ENERGY_FULL=50000000\nPOWER_SUPPLY_ENERGY_FULL_DESIGN=57000000\nPOWER_SUPPLY_CYCLE_COUNT=-1\nPOWER_SUPPLY_TECHNOLOGY=Li-ion\nPOWER_SUPPLY_MODEL_NAME=5B10W13930\n");
  assert.equal(b.state, "discharging");
  assert.equal(b.percent, 64);
  assert.equal(b.power_w, 12);
  assert.equal(b.time_to_empty_s, 10800);
  assert.equal(b.cycle_count, null);
  assert.ok(Math.abs(b.health_pct - 87.72) < 0.01);
  assert.equal(T.parseBattery("POWER_SUPPLY_TYPE=Mains\nPOWER_SUPPLY_ONLINE=1\n"), null);
});

test("nvidia-smi CSV", () => {
  const g = T.parseNvidiaGpus("0, GPU-abc, NVIDIA GeForce RTX 4070, 37, 12, 4096, 12282, 55, 61.20, 200.00, 2520, 10501, 30, P2, 0, 0\n");
  assert.equal(g.length, 1);
  assert.deepEqual([g[0].name, g[0].util, g[0].vram_used, g[0].temp, g[0].pstate], ["NVIDIA GeForce RTX 4070", 37, 4096 * 1048576, 55, "P2"]);
  const nf = T.parseNvidiaGpus("0, GPU-x, Tesla, [N/A], [N/A], 10, 100, [N/A], [N/A], [N/A], [N/A], [N/A], [N/A], P0, [N/A], [N/A]\n");
  assert.equal(nf[0].util, null);
  assert.deepEqual(T.parseNvidiaApps("GPU-abc, 6188, 6100\n"), [{ uuid: "GPU-abc", pid: 6188, vram: 6100 * 1048576 }]);
});

test("health score and automation measurements", () => {
  const snap = {
    cpu: { total: 95 },
    memory: { used: 90, total: 100, swap_used: 0, swap_total: 0 },
    gpus: [],
    disks: [],
    sensors: [{ temp: 70 }],
    pressure: null,
    processes: [{ pid: 10, name: "cargo", cpu: 70, mem: 2 * 1048576, start_time: 1 }, { pid: 11, name: "bash", cpu: 1, mem: 1, start_time: 1 }],
  };
  assert.equal(T.quickHealth(snap), Math.round(100 - 10 * 1.2 - 5 * 1.5));
  const rule = { metric: "process_cpu", process: "cargo", op: "gt", threshold: 60, action: "lower_priority", dry_run: true };
  const [v, hits] = T.measure(rule, snap);
  assert.equal(v, 70);
  assert.deepEqual(hits.map((h) => h[0]), [10]);
  assert.match(T.executeRule(rule, v, hits), /DRY-RUN would lower priority → cargo\(10\)/);
  assert.equal(T.measure({ metric: "temp" }, snap)[0], 70);
});

test("guard refuses init, kernel and self", () => {
  assert.throws(() => T.guard(1, true), /kernel\/init/);
  assert.throws(() => T.guard(process.pid, true), /GlassAI/);
  assert.throws(() => T.guard(-4, true), /invalid pid/);
});
