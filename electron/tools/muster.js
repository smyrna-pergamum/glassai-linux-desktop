// Muster Task Manager — Linux backend for GlassAI (port of the Tauri/Rust app
// smyrna-pergamum/muster-task-manager). Same command names and return shapes as
// src-tauri/src/main.rs; data comes from /proc, /sys and systemctl.
//
// Safety rules kept from the original:
//  * every process action re-checks PID + start time right before acting
//  * PID 1/2, kernel threads, GlassAI itself and its Electron helpers are refused
//  * "End process tree" ends the children first (deepest first)
//  * other users' processes / services go through polkit (pkexec), never silently
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const L = require("./sysmon-linux");

const VERSION = "0.1.0-glassai";

// ---------------------------------------------------------------- sampling

const sampler = new L.Sampler();
let latest = null;
let latestAt = 0;
let intervalMs = 2000;
let timer = null;
let seq = 0;

function toSnapshot(raw) {
  const h = L.host();
  seq += 1;
  return {
    seq,
    ts: Math.floor(raw.ts / 1000),
    uptime: raw.uptime,
    cpu: {
      total: raw.cpu.total,
      perCore: raw.cpu.perCore,
      brand: h.brand,
      frequency: raw.cpu.freq[0] || 0,
      logical: h.logical,
      physical: h.physical,
    },
    mem: { total: raw.mem.total, used: raw.mem.used, available: raw.mem.available, swapTotal: raw.mem.swapTotal, swapUsed: raw.mem.swapUsed },
    disks: raw.disks.map((d) => ({ name: d.name, mount: d.mount, fs: d.fs, kind: d.kind, total: d.total, available: d.available, removable: d.removable, readBps: d.readBps, writeBps: d.writeBps })),
    diskRead: raw.diskRead,
    diskWrite: raw.diskWrite,
    nets: raw.nets.filter((n) => !n.loopback).map((n) => ({ name: n.name, mac: n.mac, rxBps: n.rxBps, txBps: n.txBps, rxTotal: n.rxTotal, txTotal: n.txTotal })),
    netRx: raw.netRx,
    netTx: raw.netTx,
    procs: raw.procs.map((p) => ({
      pid: p.pid,
      ppid: p.ppid,
      name: p.name,
      exe: p.exe,
      cmd: p.cmd,
      user: p.user,
      status: L.STATE_LONG[p.state] || p.state,
      cpu: p.cpu,
      mem: p.mem,
      virt: p.virt,
      readBps: p.readBps,
      writeBps: p.writeBps,
      readTotal: p.readTotal,
      writeTotal: p.writeTotal,
      startTime: p.startTime,
      runTime: p.runTime,
      threads: p.threads,
    })),
    threadTotal: raw.threadTotal,
  };
}

function tick() {
  try {
    latest = toSnapshot(sampler.sample());
    latestAt = Date.now();
  } catch (e) {
    console.error("[muster] sample:", e);
  }
}

async function freshSnapshot() {
  if (!latest || Date.now() - latestAt > intervalMs * 2) {
    if (!sampler.prev) {
      tick();
      await new Promise((r) => setTimeout(r, 300));
    }
    tick();
  }
  return latest;
}

// ---------------------------------------------------------------- protection

/** Why a process must not be ended, or null when it may be. */
function protectedReason(pid, ppid, name, cmd, ownPid = process.pid) {
  if (pid === ownPid) return "This is GlassAI itself (Muster runs inside it). Close the window instead.";
  if (pid <= 2) return `${name} (PID ${pid}) is the init system or the kernel thread daemon.`;
  if (ppid === 2) return `${name} is a kernel thread and cannot be ended from user space.`;
  if (ppid === ownPid && /(^|\s)--type=/.test(cmd || "")) return `${name} is part of GlassAI (an Electron helper process). Close the GlassAI window it belongs to instead.`;
  return null;
}

function findProc(snap, pid) {
  return (snap.procs || []).find((p) => p.pid === pid);
}

function absBin(name) {
  for (const d of ["/usr/bin", "/bin", "/usr/sbin", "/sbin"]) {
    const p = path.join(d, name);
    if (fs.existsSync(p)) return p;
  }
  return name;
}

async function pkexec(args, timeout = 120000) {
  if (!L.has("pkexec")) return { ok: false, code: -1, missing: true, stderr: "pkexec missing" };
  return L.run("pkexec", args, { timeout });
}

// ---------------------------------------------------------------- actions

async function endProcess({ pid, startTime, tree, force }) {
  pid = Number(pid);
  startTime = Number(startTime) || 0;
  const snap = await freshSnapshot();
  const target = findProc(snap, pid);
  if (!target) throw new Error(`PID ${pid} is no longer running`);
  if (startTime && target.startTime && Math.abs(target.startTime - startTime) > 1) {
    throw new Error(`PID ${pid} now belongs to a different process; refresh and try again`);
  }
  const order = tree ? L.descendants(pid, snap.procs.map((p) => ({ pid: p.pid, ppid: p.ppid, start_time: p.startTime }))) : [];
  order.push(pid);
  for (const p of order) {
    const info = findProc(snap, p);
    if (!info) continue;
    const why = protectedReason(p, info.ppid, info.name, info.cmd);
    if (why) throw new Error(why);
  }
  const sig = force ? "SIGKILL" : "SIGTERM";
  const res = { ok: false, message: "", done: [], failed: [] };
  const needRoot = [];
  for (const p of order) {
    const expected = (findProc(snap, p) || {}).startTime || 0;
    const live = L.liveProc(p);
    if (!live) {
      res.done.push(p); // already gone
      continue;
    }
    if (expected && Math.abs(live.startTime - expected) > 1) {
      res.failed.push(`${p}: PID was reused, skipped`);
      continue;
    }
    try {
      process.kill(p, sig);
      res.done.push(p);
    } catch (e) {
      if (e.code === "ESRCH") res.done.push(p);
      else if (e.code === "EPERM") needRoot.push(p);
      else res.failed.push(`${live.comm} (${p}): ${e.message}`);
    }
  }
  if (needRoot.length) {
    // One polkit prompt for every process owned by someone else (re-checked just above).
    const r = await pkexec([absBin("kill"), "-s", force ? "KILL" : "TERM", ...needRoot.map(String)]);
    if (r.ok) res.done.push(...needRoot);
    else for (const p of needRoot) res.failed.push(`${(findProc(snap, p) || {}).name || "?"} (${p}): ${L.pkexecError(r)}`);
  }
  res.ok = res.failed.length === 0;
  res.message = res.ok
    ? tree
      ? `Ended ${target.name} and ${order.length - 1} child process(es)`
      : `Ended ${target.name} (PID ${pid})`
    : `Could not end: ${res.failed.join(", ")}`;
  return res;
}

async function setPriority({ pid, level }) {
  pid = Number(pid);
  if (!Object.prototype.hasOwnProperty.call(L.NICE_FOR, level)) throw new Error(`Unknown priority level ${level}`);
  const snap = await freshSnapshot();
  const target = findProc(snap, pid);
  if (!target) throw new Error(`PID ${pid} is no longer running`);
  const why = protectedReason(pid, target.ppid, target.name, target.cmd, -1);
  if (why) throw new Error(why);
  const live = L.liveProc(pid);
  if (!live || (target.startTime && Math.abs(live.startTime - target.startTime) > 1)) throw new Error(`PID ${pid} now belongs to a different process; refresh and try again`);
  const nice = L.NICE_FOR[level];
  let via = "";
  try {
    os.setPriority(pid, nice);
  } catch (e) {
    if (e.code !== "EACCES" && e.code !== "EPERM" && !/permission|denied/i.test(e.message)) throw new Error(`setpriority failed: ${e.message}`);
    const r = await pkexec([absBin("renice"), "-n", String(nice), "-p", String(pid)]);
    if (!r.ok) throw new Error(`Raising priority or changing another user's process needs root: ${L.pkexecError(r)}`);
    via = " (through polkit)";
  }
  return { ok: true, message: `${target.name} priority set to ${level.replace("_", " ")}${via}`, done: [pid], failed: [] };
}

function processDetail({ pid }) {
  pid = Number(pid);
  const st = L.liveProc(pid);
  let priority = null;
  try {
    const n = os.getPriority(pid);
    priority = `${L.levelForNice(n)} (nice ${n})`;
  } catch {
    if (st) priority = `${L.levelForNice(st.nice)} (nice ${st.nice})`;
  }
  const cmd = (L.read(`/proc/${pid}/cmdline`) || "").split("\0").join(" ");
  return {
    pid,
    priority,
    cwd: L.readLink(`/proc/${pid}/cwd`),
    root: L.readLink(`/proc/${pid}/root`),
    sessionId: st ? st.session : null,
    protected: st ? protectedReason(pid, st.ppid, st.comm, cmd) : null,
  };
}

// ---------------------------------------------------------------- startup (XDG autostart)

function startupItems() {
  const home = os.homedir();
  const userDir = path.join(process.env.XDG_CONFIG_HOME || path.join(home, ".config"), "autostart");
  const sysDirs = [...new Set((process.env.XDG_CONFIG_DIRS || "/etc/xdg").split(":").filter(Boolean).map((d) => path.join(d, "autostart")))];
  const out = [];
  const seen = new Set();
  for (const [dir, scope] of [[userDir, "user"], ...sysDirs.map((d) => [d, "system"])]) {
    let files = [];
    try {
      files = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".desktop")).sort();
    } catch {
      continue;
    }
    for (const file of files) {
      if (seen.has(file)) continue; // a user file overrides the system one
      seen.add(file);
      const full = path.join(dir, file);
      const e = L.parseDesktopEntry(L.read(full));
      if (!e) continue;
      out.push({ name: e.name || file, command: e.exec, location: dir, source: "XDG autostart", scope, enabled: !e.hidden && e.enabled, path: full });
    }
  }
  return out.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}

// ---------------------------------------------------------------- users

function sessions(procs) {
  const map = new Map();
  for (const p of procs) {
    const user = p.user || "(system)";
    const s = map.get(user) || { user, processes: 0, cpu: 0, mem: 0, readBps: 0, writeBps: 0 };
    s.processes += 1;
    s.cpu += p.cpu || 0;
    s.mem += p.mem || 0;
    s.readBps += p.readBps || 0;
    s.writeBps += p.writeBps || 0;
    map.set(user, s);
  }
  return [...map.values()].sort((a, b) => b.mem - a.mem || a.user.localeCompare(b.user));
}

function accounts(procs, passwdText = L.read("/etc/passwd"), groupText = L.read("/etc/group")) {
  const active = new Set(procs.map((p) => p.user).filter(Boolean));
  const groups = L.parseGroup(groupText);
  return L.parsePasswd(passwdText)
    .filter((u) => u.uid === 0 || (u.uid >= 1000 && u.uid < 65534) || active.has(u.name))
    .map((u) => ({
      name: u.name,
      id: String(u.uid),
      groups: [...new Set(groups.filter((g) => g.gid === u.gid || g.members.includes(u.name)).map((g) => g.name))].sort(),
      active: active.has(u.name),
    }))
    .sort((a, b) => Number(b.active) - Number(a.active) || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}

// ---------------------------------------------------------------- services (systemd)

const UNIT_RE = /^[A-Za-z0-9@._:\\-]+$/;
// Stopping these ends the graphical session or the system bus — refused outright.
const CRITICAL_UNITS = new Set(["dbus", "dbus-broker", "systemd-journald", "systemd-logind", "systemd-udevd", "polkit", "display-manager", "gdm", "gdm3", "lightdm", "sddm", "lxdm", "greetd", "systemd-networkd", "NetworkManager", "user@0"]);

const STATE_FOR = { active: "Running", inactive: "Stopped", failed: "Failed", activating: "Starting", deactivating: "Stopping", reloading: "Running", maintenance: "Stopping" };
const MODE_FOR = { enabled: "Auto", "enabled-runtime": "Auto", disabled: "Manual", static: "Static", masked: "Disabled", "masked-runtime": "Disabled", indirect: "Indirect", generated: "Generated", transient: "Transient", alias: "Alias", linked: "Linked" };

/** `systemctl list-units --output=json` text → [{unit, load, active, sub, description}] */
function parseUnitsJson(text) {
  const v = JSON.parse(text);
  if (!Array.isArray(v)) throw new Error("unexpected systemctl JSON");
  return v.map((u) => ({ unit: u.unit, load: u.load, active: u.active, sub: u.sub, description: u.description || "" }));
}

/** Plain `systemctl list-units --no-legend --plain` text → same shape. */
function parseUnitsText(text) {
  const out = [];
  for (const raw of String(text || "").split("\n")) {
    const line = raw.replace(/^[●*\s]+/, "").trim();
    if (!line) continue;
    const m = /^(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s*(.*)$/.exec(line);
    if (m && m[1].includes(".")) out.push({ unit: m[1], load: m[2], active: m[3], sub: m[4], description: m[5] || "" });
  }
  return out;
}

/** `systemctl list-unit-files` JSON or text → Map(unit → state) */
function parseUnitFiles(text) {
  const m = new Map();
  const t = String(text || "").trim();
  if (t.startsWith("[")) {
    for (const u of JSON.parse(t)) m.set(u.unit_file, u.state);
    return m;
  }
  for (const line of t.split("\n")) {
    const f = line.trim().split(/\s+/);
    if (f.length >= 2 && f[0].includes(".")) m.set(f[0], f[1]);
  }
  return m;
}

/** `systemctl show -p Id,MainPID,User,FragmentPath a b c` → Map(Id → {pid,user,path}) */
function parseShow(text) {
  const m = new Map();
  for (const block of String(text || "").split(/\n\s*\n/)) {
    const o = {};
    for (const line of block.split("\n")) {
      const i = line.indexOf("=");
      if (i > 0) o[line.slice(0, i)] = line.slice(i + 1);
    }
    if (o.Id) m.set(o.Id, { pid: Number(o.MainPID) || null, user: o.User || null, path: o.FragmentPath || null });
  }
  return m;
}

function toService(u, modes, details) {
  const name = u.unit.replace(/\.service$/, "");
  const d = details.get(u.unit) || {};
  const mode = modes.get(u.unit);
  return {
    name,
    displayName: u.description || name,
    state: u.active === "active" && u.sub === "exited" ? "Running" : STATE_FOR[u.active] || u.active,
    startMode: mode ? MODE_FOR[mode] || mode : u.load === "not-found" ? "Not found" : "Static",
    pid: d.pid || null,
    path: d.path || null,
    account: d.pid ? d.user || "root" : d.user || null,
    description: `${u.description || ""}${u.sub ? ` (${u.active}/${u.sub})` : ""}`.trim(),
  };
}

async function services() {
  if (!L.has("systemctl")) return [];
  let units;
  const j = await L.run("systemctl", ["list-units", "--type=service", "--all", "--output=json", "--no-pager"], { timeout: 8000 });
  try {
    if (!j.ok) throw new Error(j.stderr);
    units = parseUnitsJson(j.stdout);
  } catch {
    const t = await L.run("systemctl", ["list-units", "--type=service", "--all", "--no-legend", "--no-pager", "--plain"], { timeout: 8000 });
    if (!t.ok) throw new Error(`systemctl: ${(t.stderr || "").trim() || "not available (is systemd running?)"}`);
    units = parseUnitsText(t.stdout);
  }
  // units that are only referenced (load=not-found) are not installed services
  units = units.filter((u) => u.unit && u.unit.endsWith(".service") && u.load !== "not-found");
  let modes = new Map();
  let f = await L.run("systemctl", ["list-unit-files", "--type=service", "--output=json", "--no-pager"], { timeout: 8000 });
  if (!f.ok || !f.stdout.trim().startsWith("[")) f = await L.run("systemctl", ["list-unit-files", "--type=service", "--no-legend", "--no-pager"], { timeout: 8000 });
  try {
    if (f.ok) modes = parseUnitFiles(f.stdout);
  } catch {
    /* start types stay unknown */
  }
  // installed but never loaded units (e.g. disabled ones) are listed too, like services.msc
  const known = new Set(units.map((u) => u.unit));
  for (const [unit, state] of modes) {
    if (!known.has(unit) && !unit.includes("@.") && state !== "alias") units.push({ unit, load: "loaded", active: "inactive", sub: "dead", description: "" });
  }
  let details = new Map();
  const active = units.filter((u) => u.active !== "inactive").map((u) => u.unit);
  for (let i = 0; i < active.length; i += 150) {
    const s = await L.run("systemctl", ["show", "-p", "Id,MainPID,User,FragmentPath", "--no-pager", ...active.slice(i, i + 150)], { timeout: 8000 });
    if (s.ok) details = new Map([...details, ...parseShow(s.stdout)]);
  }
  return units.map((u) => toService(u, modes, details)).sort((a, b) => a.name.localeCompare(b.name));
}

async function serviceControl({ name, action }) {
  name = String(name || "");
  if (!UNIT_RE.test(name)) throw new Error(`Invalid service name: ${name}`);
  if (!["start", "stop", "restart"].includes(action)) throw new Error(`Unknown action ${action}`);
  if (!L.has("systemctl")) throw new Error("systemctl is not available — this system does not run systemd");
  const base = name.replace(/\.service$/, "");
  if (action !== "start" && CRITICAL_UNITS.has(base)) throw new Error(`${base} keeps the system bus or the graphical session alive; Muster will not ${action} it.`);
  const unit = `${base}.service`;
  const r = L.isElevated()
    ? await L.run("systemctl", [action, unit], { timeout: 90000 })
    : await pkexec([absBin("systemctl"), action, unit]);
  if (!r.ok) throw new Error(r.missing || r.code === 126 || r.code === 127 ? L.pkexecError(r) : `systemctl ${action} ${unit}: ${(r.stderr || r.stdout).trim()}`);
  const verb = { start: "started", stop: "stopped", restart: "restarted" }[action];
  return { ok: true, message: `Service ${base} ${verb}`, done: [], failed: [] };
}

// ---------------------------------------------------------------- misc

function openLocation({ path: p }) {
  p = String(p || "").replace(/ \(deleted\)$/, "");
  if (!p || !fs.existsSync(p)) throw new Error(`${p} does not exist`);
  const dir = fs.statSync(p).isDirectory() ? p : path.dirname(p);
  if (!L.has("xdg-open")) throw new Error(`No file manager launcher (xdg-open) — the folder is ${dir}`);
  const child = spawn("xdg-open", [dir], { detached: true, stdio: "ignore" });
  child.on("error", () => {});
  child.unref();
  return null;
}

function saveFile({ name, content }) {
  const p = path.join(L.downloadsDir(), L.safeFileName(name));
  try {
    fs.writeFileSync(p, String(content ?? ""));
  } catch (e) {
    throw new Error(`Could not write ${p}: ${e.message}`);
  }
  return p;
}

function appInfo() {
  const h = L.host();
  return {
    name: "Muster Task Manager",
    version: VERSION,
    platform: "linux",
    elevated: L.isElevated(),
    hostname: os.hostname(),
    os: h.osName,
    kernel: h.kernel,
    arch: h.arch,
    bootTime: h.btime,
    user: os.userInfo().username,
    pid: process.pid,
    // GlassAI addition: the Services page is backed by systemd here
    services: L.has("systemctl"),
  };
}

module.exports = {
  commands: {
    app_info: async () => appInfo(),
    snapshot: async () => freshSnapshot(),
    set_interval: async ({ ms }) => {
      intervalMs = Math.max(500, Math.min(10000, Number(ms) || 2000));
      if (timer) {
        clearInterval(timer);
        timer = setInterval(tick, intervalMs);
      }
      return intervalMs;
    },
    process_detail: async (a) => processDetail(a),
    end_process: async (a) => endProcess(a),
    set_priority: async (a) => setPriority(a),
    startup_items: async () => startupItems(),
    users: async () => {
      const snap = await freshSnapshot();
      return { sessions: sessions(snap.procs), accounts: accounts(snap.procs) };
    },
    services: async () => services(),
    service_control: async (a) => serviceControl(a),
    open_location: async (a) => openLocation(a),
    save_file: async (a) => saveFile(a),
    relaunch_elevated: async () => {
      throw new Error("GlassAI keeps Muster unprivileged: actions on other users' processes and on services ask for your password through polkit (pkexec) one at a time.");
    },
  },
  start(ctx) {
    if (!sampler.prev) sampler.sample(); // prime the CPU / I/O deltas
    setTimeout(tick, 300);
    timer = setInterval(tick, intervalMs);
    // Test aid: GLASSAI_TOOL_THEME=light switches the page to its light theme (pages are picked with
    // GLASSAI_START_ARGS='{"page":"…"}', which GlassAI forwards as ?args=).
    if (process.env.GLASSAI_TOOL_THEME === "light") {
      setTimeout(() => {
        const { webContents } = require("electron");
        const wc = webContents.getAllWebContents().find((w) => /\/tools\/muster\/index\.html/.test(w.getURL()));
        if (wc) wc.executeJavaScript("localStorage.setItem('mt-theme','light');window.dispatchEvent(new Event('mt:prefs'));").catch(() => {});
      }, 4000);
    }
  },
  stop() {
    clearInterval(timer);
    timer = null;
  },
  _test: { protectedReason, sessions, accounts, parseUnitsJson, parseUnitsText, parseUnitFiles, parseShow, toService, CRITICAL_UNITS },
};
