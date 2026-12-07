// Shared Linux telemetry for the Muster and Binnacle backends (electron/tools/muster.js,
// electron/tools/binnacle.js). Reads /proc and /sys directly; helper binaries go through
// execFile with a timeout. No npm dependencies. Every parser takes a string so it can be
// unit-tested on any OS (electron/test/tools-muster.test.js, tools-binnacle.test.js).
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");

const IS_LINUX = process.platform === "linux";
const CLK_TCK = 100; // USER_HZ is 100 on every mainstream Linux architecture
const SECTOR = 512;

// ---------------------------------------------------------------- small helpers

function read(p) {
  try {
    return fs.readFileSync(p, "utf8");
  } catch {
    return null;
  }
}

function readLink(p) {
  try {
    return fs.readlinkSync(p);
  } catch {
    return null;
  }
}

function readNum(p) {
  const s = read(p);
  if (s == null) return null;
  const n = Number(s.trim());
  return Number.isFinite(n) ? n : null;
}

/**
 * Run a helper binary with a hard timeout. Never throws.
 * Resolves { ok, code, stdout, stderr, missing } — missing=true when the binary is absent.
 */
function run(cmd, args = [], { timeout = 5000, maxBuffer = 16 * 1024 * 1024, env } = {}) {
  return new Promise((resolve) => {
    try {
      execFile(cmd, args, { timeout, maxBuffer, env: env || { ...process.env, LC_ALL: "C" }, windowsHide: true }, (err, stdout, stderr) => {
        if (!err) return resolve({ ok: true, code: 0, stdout: String(stdout), stderr: String(stderr), missing: false });
        resolve({
          ok: false,
          code: typeof err.code === "number" ? err.code : -1,
          stdout: String(stdout || ""),
          stderr: String(stderr || "") || err.message,
          missing: err.code === "ENOENT",
          timedOut: !!err.killed,
        });
      });
    } catch (e) {
      resolve({ ok: false, code: -1, stdout: "", stderr: e.message, missing: true });
    }
  });
}

const whichCache = new Map();
/** Is a binary on PATH? (cached) */
function has(bin) {
  if (whichCache.has(bin)) return whichCache.get(bin);
  let found = false;
  for (const dir of (process.env.PATH || "/usr/bin:/bin").split(":").concat(["/usr/sbin", "/sbin", "/usr/bin", "/bin"])) {
    try {
      fs.accessSync(path.join(dir, bin), fs.constants.X_OK);
      found = true;
      break;
    } catch {
      /* keep looking */
    }
  }
  whichCache.set(bin, found);
  return found;
}

/** Human message for a pkexec failure. */
function pkexecError(r) {
  if (r.missing) return "pkexec is not installed (polkit) — run the action from a root shell instead";
  if (r.code === 126) return "Authorization was cancelled or denied (polkit)";
  if (r.code === 127) return "No polkit authentication agent is running — cannot ask for the password";
  return (r.stderr || r.stdout || `exit code ${r.code}`).trim();
}

// ---------------------------------------------------------------- parsers (pure)

/** /proc/<pid>/stat → fields. comm may contain spaces and parentheses. */
function parseStat(text) {
  if (!text) return null;
  const open = text.indexOf("(");
  const close = text.lastIndexOf(")");
  if (open < 0 || close < open) return null;
  const f = text.slice(close + 2).trim().split(/\s+/);
  const n = (i) => Number(f[i]) || 0;
  return {
    pid: Number(text.slice(0, open).trim()),
    comm: text.slice(open + 1, close),
    state: f[0],
    ppid: n(1),
    pgrp: n(2),
    session: n(3),
    utime: n(11),
    stime: n(12),
    priority: n(15),
    nice: Number(f[16]) || 0,
    threads: n(17),
    starttime: n(19), // clock ticks after boot
    vsize: n(20),
    rss: n(21), // pages
    processor: f[36] != null ? Number(f[36]) : null,
  };
}

/** /proc/stat → { cpus: [{user,nice,system,idle,iowait,irq,softirq,steal}], btime } (cpus[0] = aggregate) */
function parseProcStat(text) {
  const out = { total: null, cores: [], btime: 0, procsRunning: 0 };
  for (const line of String(text || "").split("\n")) {
    if (line.startsWith("cpu")) {
      const p = line.trim().split(/\s+/);
      const v = p.slice(1, 9).map((x) => Number(x) || 0);
      const idle = v[3] + v[4];
      const total = v.reduce((a, b) => a + b, 0);
      const rec = { idle, total };
      if (p[0] === "cpu") out.total = rec;
      else out.cores.push(rec);
    } else if (line.startsWith("btime ")) out.btime = Number(line.split(/\s+/)[1]) || 0;
    else if (line.startsWith("procs_running ")) out.procsRunning = Number(line.split(/\s+/)[1]) || 0;
  }
  return out;
}

/** /proc/meminfo → { Key: bytes } */
function parseMeminfo(text) {
  const m = {};
  for (const line of String(text || "").split("\n")) {
    const r = /^([\w()]+):\s+(\d+)(\s+kB)?/.exec(line);
    if (r) m[r[1]] = Number(r[2]) * (r[3] ? 1024 : 1);
  }
  return m;
}

/** /proc/cpuinfo → { brand, vendor, mhz: [..], physical } */
function parseCpuinfo(text) {
  let brand = "";
  let vendor = "";
  const mhz = [];
  const cores = new Set();
  let phys = null;
  let coreId = null;
  for (const line of String(text || "").split("\n")) {
    const i = line.indexOf(":");
    if (i < 0) {
      if (phys != null && coreId != null) cores.add(`${phys}:${coreId}`);
      phys = coreId = null;
      continue;
    }
    const k = line.slice(0, i).trim();
    const v = line.slice(i + 1).trim();
    if (k === "model name" && !brand) brand = v;
    else if ((k === "Hardware" || k === "Model") && !brand) brand = v;
    else if (k === "vendor_id" && !vendor) vendor = v;
    else if (k === "CPU implementer" && !vendor) vendor = v;
    else if (k === "cpu MHz") mhz.push(Math.round(Number(v) || 0));
    else if (k === "physical id") phys = v;
    else if (k === "core id") coreId = v;
  }
  if (phys != null && coreId != null) cores.add(`${phys}:${coreId}`);
  return { brand, vendor, mhz, physical: cores.size || null };
}

/** /etc/passwd → [{ name, uid, gid, home, shell }] */
function parsePasswd(text) {
  return String(text || "")
    .split("\n")
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => l.split(":"))
    .filter((p) => p.length >= 7)
    .map((p) => ({ name: p[0], uid: Number(p[2]), gid: Number(p[3]), gecos: p[4], home: p[5], shell: p[6] }));
}

/** /etc/group → [{ name, gid, members[] }] */
function parseGroup(text) {
  return String(text || "")
    .split("\n")
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => l.split(":"))
    .filter((p) => p.length >= 4)
    .map((p) => ({ name: p[0], gid: Number(p[2]), members: p[3] ? p[3].split(",").filter(Boolean) : [] }));
}

/** /proc/net/dev → [{ name, rx, tx, rxErr, txErr }] */
function parseNetDev(text) {
  const out = [];
  for (const line of String(text || "").split("\n").slice(2)) {
    const i = line.indexOf(":");
    if (i < 0) continue;
    const name = line.slice(0, i).trim();
    const f = line.slice(i + 1).trim().split(/\s+/).map(Number);
    out.push({ name, rx: f[0] || 0, rxErr: f[2] || 0, tx: f[8] || 0, txErr: f[10] || 0 });
  }
  return out;
}

/** /proc/diskstats → Map(name → { read, written }) bytes */
function parseDiskstats(text) {
  const m = new Map();
  for (const line of String(text || "").split("\n")) {
    const f = line.trim().split(/\s+/);
    if (f.length < 10) continue;
    m.set(f[2], { read: (Number(f[5]) || 0) * SECTOR, written: (Number(f[9]) || 0) * SECTOR });
  }
  return m;
}

/** /proc/mounts → [{ dev, mount, fs, opts[] }] (octal escapes decoded) */
function parseMounts(text) {
  const dec = (s) => s.replace(/\\(\d{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8)));
  return String(text || "")
    .split("\n")
    .map((l) => l.split(" "))
    .filter((p) => p.length >= 4)
    .map((p) => ({ dev: dec(p[0]), mount: dec(p[1]), fs: p[2], opts: p[3].split(",") }));
}

const REAL_FS = new Set(["ext2", "ext3", "ext4", "xfs", "btrfs", "f2fs", "vfat", "exfat", "ntfs", "ntfs3", "fuseblk", "zfs", "jfs", "reiserfs", "bcachefs", "hfsplus", "udf", "iso9660"]);

/** Pick the mounts worth showing as "disks": block devices with a real filesystem, one per device. */
function pickDiskMounts(mounts) {
  const seen = new Map();
  for (const m of mounts) {
    if (!REAL_FS.has(m.fs)) continue;
    if (m.fs !== "zfs" && !m.dev.startsWith("/dev/")) continue;
    if (/^\/dev\/loop/.test(m.dev)) continue;
    if (/^\/(snap|var\/snap)\//.test(m.mount + "/") && m.mount !== "/") continue;
    const prev = seen.get(m.dev);
    // prefer the shortest mount point ("/" over bind mounts deeper down)
    if (!prev || m.mount.length < prev.mount.length) seen.set(m.dev, m);
  }
  return [...seen.values()].sort((a, b) => a.mount.localeCompare(b.mount));
}

/** freedesktop .desktop [Desktop Entry] → { name, exec, hidden, enabled } */
function parseDesktopEntry(text) {
  let inGroup = false;
  let seen = false;
  const e = { name: "", exec: "", hidden: false, enabled: true };
  for (let line of String(text || "").split("\n")) {
    line = line.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("[")) {
      inGroup = line === "[Desktop Entry]";
      seen = seen || inGroup;
      continue;
    }
    if (!inGroup) continue;
    const i = line.indexOf("=");
    if (i < 0) continue;
    const k = line.slice(0, i).trim();
    const v = line.slice(i + 1).trim();
    const truthy = v.toLowerCase() === "true";
    if (k === "Name") e.name = v;
    else if (k === "Exec") e.exec = v;
    else if (k === "Hidden") e.hidden = truthy;
    else if (k === "X-GNOME-Autostart-enabled") e.enabled = truthy;
  }
  return seen ? e : null;
}

/** PSI file (/proc/pressure/x) → { some, full } avg10 */
function parsePsi(text) {
  const r = { some: null, full: null };
  for (const line of String(text || "").split("\n")) {
    const m = /avg10=([\d.]+)/.exec(line);
    if (!m) continue;
    if (line.startsWith("some")) r.some = Number(m[1]);
    else if (line.startsWith("full")) r.full = Number(m[1]);
  }
  return r;
}

/** /etc/os-release → PRETTY_NAME etc. */
function parseOsRelease(text) {
  const o = {};
  for (const line of String(text || "").split("\n")) {
    const m = /^([A-Z_]+)=(.*)$/.exec(line.trim());
    if (m) o[m[1]] = m[2].replace(/^"(.*)"$/, "$1");
  }
  return o;
}

// Unix nice <-> priority level (same table as both Rust apps)
const NICE_FOR = { idle: 19, below_normal: 10, normal: 0, above_normal: -5, high: -10 };
function levelForNice(n) {
  if (n <= -8) return "high";
  if (n <= -1) return "above_normal";
  if (n === 0) return "normal";
  if (n <= 14) return "below_normal";
  return "idle";
}

/** Every descendant of root, deepest first (children are ended before parents). */
function descendants(root, nodes) {
  const byPid = new Map(nodes.map((n) => [n.pid, n]));
  const children = new Map();
  for (const n of nodes) {
    if (n.ppid == null || n.ppid === n.pid) continue;
    const parent = byPid.get(n.ppid);
    if (!parent) continue;
    if (n.start_time && parent.start_time && n.start_time < parent.start_time) continue; // stale parent PID
    if (!children.has(n.ppid)) children.set(n.ppid, []);
    children.get(n.ppid).push(n.pid);
  }
  for (const v of children.values()) v.sort((a, b) => a - b);
  const seen = new Set([root]);
  const out = [];
  const walk = (pid) => {
    for (const k of children.get(pid) || []) {
      if (seen.has(k)) continue;
      seen.add(k);
      walk(k);
      out.push(k);
    }
  };
  walk(root);
  return out;
}

const STATE_LONG = { R: "Runnable", S: "Sleeping", D: "Disk sleep", T: "Stopped", t: "Tracing", Z: "Zombie", X: "Dead", I: "Idle", P: "Parked", W: "Waking" };
const STATE_SHORT = { R: "Run", S: "Sleep", D: "UninterruptibleDiskSleep", T: "Stop", t: "Tracing", Z: "Zombie", X: "Dead", I: "Idle", P: "Parked", W: "Wakekill" };

// ---------------------------------------------------------------- host facts (cached)

let hostCache = null;
function host() {
  if (hostCache) return hostCache;
  const ci = parseCpuinfo(read("/proc/cpuinfo"));
  const osr = parseOsRelease(read("/etc/os-release") || read("/usr/lib/os-release"));
  const st = parseProcStat(read("/proc/stat"));
  hostCache = {
    brand: ci.brand || (os.cpus()[0] && os.cpus()[0].model) || "",
    vendor: ci.vendor,
    physical: ci.physical,
    logical: os.cpus().length || st.cores.length || 1,
    osName: osr.PRETTY_NAME || osr.NAME || "Linux",
    osVersion: osr.VERSION_ID || null,
    kernel: os.release(),
    arch: { x64: "x86_64", arm64: "aarch64", ia32: "x86", arm: "arm" }[process.arch] || process.arch,
    btime: st.btime || Math.floor(Date.now() / 1000 - os.uptime()),
  };
  return hostCache;
}

let usersCache = null;
let usersAt = 0;
function usersByUid() {
  if (!usersCache || Date.now() - usersAt > 60000) {
    usersCache = new Map(parsePasswd(read("/etc/passwd")).map((u) => [u.uid, u.name]));
    usersAt = Date.now();
  }
  return usersCache;
}

function blockInfo(dev) {
  // dev: "/dev/nvme0n1p2" → kind/removable from the parent disk's sysfs
  const name = path.basename(dev);
  let sys = null;
  try {
    sys = fs.realpathSync(`/sys/class/block/${name}`);
  } catch {
    return { kind: "Unknown", removable: false, disk: name };
  }
  const isPart = fs.existsSync(path.join(sys, "partition"));
  const disk = isPart ? path.dirname(sys) : sys;
  const rot = readNum(path.join(disk, "queue/rotational"));
  return {
    kind: rot === 0 ? "SSD" : rot === 1 ? "HDD" : "Unknown",
    removable: readNum(path.join(disk, "removable")) === 1,
    disk: path.basename(disk),
  };
}

// ---------------------------------------------------------------- the sampler

/**
 * Stateful collector: every sample() returns a raw view of the machine with
 * rates computed against the previous sample.
 */
class Sampler {
  constructor() {
    this.prev = null; // { t, cpu, procs: Map(pid → {ticks, read, write, st}), disks, nets }
    this.static = new Map(); // `${pid}:${starttime}` → { name, exe, cmd, user }
  }

  sample() {
    const t = Date.now();
    const h = host();
    const prev = this.prev;
    const dt = prev ? Math.max(0.001, (t - prev.t) / 1000) : 1;

    // ---- CPU
    const ps = parseProcStat(read("/proc/stat"));
    const pct = (a, b) => {
      if (!a || !b) return 0;
      const dTot = a.total - b.total;
      const dIdle = a.idle - b.idle;
      return dTot > 0 ? Math.min(100, Math.max(0, ((dTot - dIdle) / dTot) * 100)) : 0;
    };
    const cpuTotal = prev ? pct(ps.total, prev.cpu.total) : 0;
    const perCore = ps.cores.map((c, i) => (prev ? pct(c, prev.cpu.cores[i]) : 0));
    const ci = parseCpuinfo(read("/proc/cpuinfo"));
    let freq = ci.mhz;
    if (!freq.length || freq.every((f) => !f)) {
      freq = ps.cores.map((_, i) => Math.round((readNum(`/sys/devices/system/cpu/cpu${i}/cpufreq/scaling_cur_freq`) || 0) / 1000));
    }
    if (freq.every((f) => !f)) freq = os.cpus().map((c) => c.speed || 0);

    // ---- memory
    const mi = parseMeminfo(read("/proc/meminfo"));
    const memTotal = mi.MemTotal || os.totalmem();
    const memAvail = mi.MemAvailable != null ? mi.MemAvailable : os.freemem();
    const mem = {
      total: memTotal,
      available: memAvail,
      used: Math.max(0, memTotal - memAvail),
      free: mi.MemFree || 0,
      swapTotal: mi.SwapTotal || 0,
      swapUsed: Math.max(0, (mi.SwapTotal || 0) - (mi.SwapFree || 0)),
      info: mi,
    };

    // ---- processes
    const uids = usersByUid();
    const procs = [];
    const curProcs = new Map();
    const logical = h.logical;
    let threadTotal = 0;
    let dirs = [];
    try {
      dirs = fs.readdirSync("/proc").filter((d) => /^\d+$/.test(d));
    } catch {
      /* not Linux */
    }
    const alive = new Set();
    for (const d of dirs) {
      const pid = Number(d);
      const st = parseStat(read(`/proc/${pid}/stat`));
      if (!st) continue;
      const key = `${pid}:${st.starttime}`;
      alive.add(key);
      let s = this.static.get(key);
      if (!s) {
        let uid = null;
        try {
          uid = fs.statSync(`/proc/${pid}`).uid;
        } catch {
          /* gone */
        }
        const rawCmd = read(`/proc/${pid}/cmdline`) || "";
        const cmd = rawCmd.split("\0").filter(Boolean);
        let exe = readLink(`/proc/${pid}/exe`);
        if (exe === "") exe = null;
        let name = st.comm;
        // comm is truncated to 15 chars: prefer the executable's file name when it extends it
        if (name.length >= 15) {
          const base = exe ? path.basename(exe.replace(/ \(deleted\)$/, "")) : cmd[0] ? path.basename(cmd[0]) : "";
          if (base.startsWith(name)) name = base;
        }
        s = { name, exe, cmd: cmd.join(" "), cmdv: cmd, uid, user: uid != null ? uids.get(uid) || String(uid) : null, kthread: st.ppid === 2 || pid === 2 };
        this.static.set(key, s);
      }
      const ticks = st.utime + st.stime;
      const io = read(`/proc/${pid}/io`);
      let rd = null;
      let wr = null;
      if (io) {
        const r1 = /read_bytes:\s*(\d+)/.exec(io);
        const w1 = /write_bytes:\s*(\d+)/.exec(io);
        rd = r1 ? Number(r1[1]) : null;
        wr = w1 ? Number(w1[1]) : null;
      }
      const p0 = prev && prev.procs.get(pid);
      const same = p0 && p0.st === st.starttime;
      const cpu = same ? Math.min(100, Math.max(0, ((ticks - p0.ticks) / CLK_TCK / dt / logical) * 100)) : 0;
      const readBps = same && rd != null && p0.read != null ? Math.max(0, (rd - p0.read) / dt) : 0;
      const writeBps = same && wr != null && p0.write != null ? Math.max(0, (wr - p0.write) / dt) : 0;
      curProcs.set(pid, { ticks, read: rd, write: wr, st: st.starttime });
      threadTotal += st.threads;
      const startTime = Math.floor(h.btime + st.starttime / CLK_TCK);
      procs.push({
        pid,
        ppid: st.ppid || null,
        name: s.name,
        exe: s.exe,
        cmd: s.cmd,
        cmdv: s.cmdv,
        user: s.user,
        uid: s.uid,
        state: st.state,
        cpu,
        cpuTicks: ticks,
        mem: st.rss * 4096,
        virt: st.vsize,
        readBps,
        writeBps,
        readTotal: rd || 0,
        writeTotal: wr || 0,
        threads: st.threads,
        nice: st.nice,
        startTime,
        runTime: Math.max(0, Math.floor(t / 1000) - startTime),
        kthread: s.kthread,
      });
    }
    for (const k of this.static.keys()) if (!alive.has(k)) this.static.delete(k);

    // ---- disks
    const ds = parseDiskstats(read("/proc/diskstats"));
    const disks = [];
    let diskRead = 0;
    let diskWrite = 0;
    for (const m of pickDiskMounts(parseMounts(read("/proc/mounts")))) {
      let total = 0;
      let avail = 0;
      try {
        const sf = fs.statfsSync(m.mount);
        total = sf.blocks * sf.bsize;
        avail = sf.bavail * sf.bsize;
      } catch {
        continue;
      }
      const bi = m.dev.startsWith("/dev/") ? blockInfo(m.dev) : { kind: "Unknown", removable: false, disk: null };
      const devName = path.basename(m.dev);
      const cur = ds.get(devName);
      const p0 = prev && prev.disks.get(devName);
      const rb = cur && p0 ? Math.max(0, (cur.read - p0.read) / dt) : 0;
      const wb = cur && p0 ? Math.max(0, (cur.written - p0.written) / dt) : 0;
      disks.push({
        name: m.dev,
        mount: m.mount,
        fs: m.fs,
        kind: bi.kind,
        total,
        available: avail,
        removable: bi.removable,
        readOnly: m.opts.includes("ro"),
        readBps: rb,
        writeBps: wb,
      });
    }
    // machine-wide disk throughput: whole disks only (no partitions / loop / ram)
    for (const [name, cur] of ds) {
      if (/^(loop|ram|zram|sr|fd|dm-)/.test(name)) continue;
      if (!fs.existsSync(`/sys/block/${name}`)) continue;
      const p0 = prev && prev.disks.get(name);
      if (p0) {
        diskRead += Math.max(0, (cur.read - p0.read) / dt);
        diskWrite += Math.max(0, (cur.written - p0.written) / dt);
      }
    }

    // ---- network
    const nd = parseNetDev(read("/proc/net/dev"));
    const ifs = os.networkInterfaces();
    const nets = [];
    let netRx = 0;
    let netTx = 0;
    const curNets = new Map();
    for (const n of nd) {
      const p0 = prev && prev.nets.get(n.name);
      const rx = p0 ? Math.max(0, (n.rx - p0.rx) / dt) : 0;
      const tx = p0 ? Math.max(0, (n.tx - p0.tx) / dt) : 0;
      curNets.set(n.name, n);
      const loop = n.name === "lo" || /loopback/i.test(n.name);
      if (!loop) {
        netRx += rx;
        netTx += tx;
      }
      nets.push({
        name: n.name,
        loopback: loop,
        mac: (read(`/sys/class/net/${n.name}/address`) || "").trim(),
        mtu: readNum(`/sys/class/net/${n.name}/mtu`) || 0,
        ips: (ifs[n.name] || []).map((a) => `${a.address}/${a.cidr ? a.cidr.split("/")[1] : ""}`),
        rxBps: rx,
        txBps: tx,
        rxTotal: n.rx,
        txTotal: n.tx,
        rxErr: n.rxErr,
        txErr: n.txErr,
      });
    }

    this.prev = { t, cpu: ps, procs: curProcs, disks: ds, nets: curNets };
    const la = os.loadavg();
    return {
      ts: t,
      uptime: Math.floor(os.uptime()),
      cpu: { total: cpuTotal, perCore, freq, loadAvg: la },
      mem,
      procs,
      threadTotal,
      disks,
      diskRead,
      diskWrite,
      nets,
      netRx,
      netTx,
      primed: !!prev,
    };
  }
}

// ---------------------------------------------------------------- live process checks

/** Fresh /proc read of one process (or null when it is gone). */
function liveProc(pid) {
  const st = parseStat(read(`/proc/${pid}/stat`));
  if (!st) return null;
  return { ...st, startTime: Math.floor(host().btime + st.starttime / CLK_TCK) };
}

function isElevated() {
  return typeof process.geteuid === "function" && process.geteuid() === 0;
}

/** Downloads folder (XDG user-dirs aware), falling back to $HOME. */
function downloadsDir() {
  const home = os.homedir();
  const ud = read(path.join(home, ".config/user-dirs.dirs"));
  const m = ud && /XDG_DOWNLOAD_DIR="([^"]+)"/.exec(ud);
  const cands = [m ? m[1].replace("$HOME", home) : null, path.join(home, "Downloads"), path.join(home, "İndirilenler")].filter(Boolean);
  for (const c of cands) if (fs.existsSync(c)) return c;
  return home;
}

function safeFileName(name) {
  let s = String(name || "")
    .replace(/[^A-Za-z0-9._\- ]/g, "_")
    .replace(/^[. ]+|[. ]+$/g, "");
  if (!s) s = "export.txt";
  return s.slice(0, 120);
}

module.exports = {
  IS_LINUX,
  CLK_TCK,
  read,
  readLink,
  readNum,
  run,
  has,
  pkexecError,
  parseStat,
  parseProcStat,
  parseMeminfo,
  parseCpuinfo,
  parsePasswd,
  parseGroup,
  parseNetDev,
  parseDiskstats,
  parseMounts,
  pickDiskMounts,
  parseDesktopEntry,
  parsePsi,
  parseOsRelease,
  NICE_FOR,
  levelForNice,
  descendants,
  STATE_LONG,
  STATE_SHORT,
  host,
  usersByUid,
  Sampler,
  liveProc,
  isElevated,
  downloadsDir,
  safeFileName,
};
