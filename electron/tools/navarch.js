// NAVARCH System Properties — Linux backend for GlassAI.
// Port of src-tauri/src/{sampler.rs, platform/linux.rs, platform/linux_ext.rs, main.rs}
// of smyrna-pergamum/NAVARCH-system-properties. Read-only: /proc, /sys, /etc and a few
// optional commands (systemctl, journalctl, lspci, crontab), each with a timeout.
"use strict";

const fs = require("fs");
const fsp = fs.promises;
const os = require("os");
const net = require("net");
const path = require("path");
const { execFile, spawn } = require("child_process");

const APP_VERSION = "0.2.0";
const REPO = "https://github.com/smyrna-pergamum/NAVARCH-system-properties";

// ---------------------------------------------------------------------------
// small helpers
// ---------------------------------------------------------------------------

function run(cmd, args, timeout = 4000, maxBuffer = 16 * 1024 * 1024) {
  return new Promise((resolve) => {
    try {
      execFile(cmd, args, { timeout, maxBuffer, windowsHide: true, env: { ...process.env, LC_ALL: "C" } }, (err, stdout) => {
        resolve(err ? null : String(stdout).trim());
      });
    } catch {
      resolve(null);
    }
  });
}

function readTrim(p) {
  try {
    const s = fs.readFileSync(p, "utf8").trim();
    return s || null;
  } catch {
    return null;
  }
}

function readText(p) {
  try {
    return fs.readFileSync(p, "utf8");
  } catch {
    return "";
  }
}

function readDir(p) {
  try {
    return fs.readdirSync(p);
  } catch {
    return [];
  }
}

function exists(p) {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
}

function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

const pathCache = new Map();
function inPath(name) {
  if (pathCache.has(name)) return pathCache.get(name);
  const dirs = (process.env.PATH || "/usr/local/bin:/usr/bin:/bin").split(path.delimiter);
  const found = dirs.some((d) => {
    try {
      fs.accessSync(path.join(d, name), fs.constants.X_OK);
      return fs.statSync(path.join(d, name)).isFile();
    } catch {
      return false;
    }
  });
  pathCache.set(name, found);
  return found;
}

function size(bytes) {
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  let v = bytes;
  let i = 0;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return i === 0 ? `${bytes} B` : `${v.toFixed(1)} ${units[i]}`;
}

const pad = (n) => String(n).padStart(2, "0");
/** Local "YYYY-MM-DD HH:MM:SS" for Unix seconds. */
function formatTime(secs) {
  const d = new Date(secs * 1000);
  if (Number.isNaN(d.getTime())) return String(secs);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function currentUser() {
  return process.env.USER || process.env.LOGNAME || process.env.USERNAME || (() => {
    try {
      return os.userInfo().username;
    } catch {
      return "";
    }
  })();
}

function portOpen(port, host = "127.0.0.1", timeout = 300) {
  return new Promise((resolve) => {
    const s = net.connect({ port, host });
    const done = (ok) => {
      s.destroy();
      resolve(ok);
    };
    s.setTimeout(timeout, () => done(false));
    s.once("connect", () => done(true));
    s.once("error", () => done(false));
  });
}

const table = (columns, rows = [], note = null) => ({ columns, rows, note });
const item = (id, label, state, detail) => ({ id, label, state, detail });

// ---------------------------------------------------------------------------
// pure parsers (exported for tests)
// ---------------------------------------------------------------------------

function parseKeyValue(text, sep = "=") {
  const out = {};
  for (const line of String(text).split("\n")) {
    const i = line.indexOf(sep);
    if (i <= 0) continue;
    const k = line.slice(0, i).trim();
    let v = line.slice(i + 1).trim();
    if (sep === "=") v = v.replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1");
    out[k] = v;
  }
  return out;
}

/** /proc/meminfo → bytes */
function parseMeminfo(text) {
  const out = {};
  for (const line of String(text).split("\n")) {
    const m = /^(\w+(?:\(\w+\))?):\s+(\d+)(?:\s+kB)?/.exec(line);
    if (m) out[m[1]] = Number(m[2]) * (line.includes("kB") ? 1024 : 1);
  }
  return out;
}

/** /proc/stat cpu lines → [{ name, idle, total }] (first entry is the aggregate). */
function parseProcStat(text) {
  const cpus = [];
  for (const line of String(text).split("\n")) {
    if (!/^cpu\d*\s/.test(line)) continue;
    const f = line.trim().split(/\s+/);
    const v = f.slice(1, 9).map(Number);
    const idle = (v[3] || 0) + (v[4] || 0);
    const total = v.reduce((a, b) => a + (b || 0), 0);
    cpus.push({ name: f[0], idle, total });
  }
  return cpus;
}

function cpuUsage(prev, cur) {
  if (!prev) return 0;
  const dt = cur.total - prev.total;
  const di = cur.idle - prev.idle;
  return dt > 0 ? Math.min(100, Math.max(0, ((dt - di) / dt) * 100)) : 0;
}

/** /proc/diskstats → { name: { read: bytes, write: bytes } } */
function parseDiskstats(text) {
  const out = {};
  for (const line of String(text).split("\n")) {
    const f = line.trim().split(/\s+/);
    if (f.length < 10) continue;
    out[f[2]] = { read: Number(f[5]) * 512, write: Number(f[9]) * 512 };
  }
  return out;
}

/** /proc/net/dev → { iface: { rx, tx } } */
function parseNetDev(text) {
  const out = {};
  for (const line of String(text).split("\n").slice(2)) {
    const i = line.indexOf(":");
    if (i < 0) continue;
    const name = line.slice(0, i).trim();
    const f = line.slice(i + 1).trim().split(/\s+/).map(Number);
    out[name] = { rx: f[0] || 0, tx: f[8] || 0 };
  }
  return out;
}

/** /proc/<pid>/stat → { pid, name, state, utime, stime, rss(pages) } */
function parseProcPidStat(text) {
  const s = String(text);
  const a = s.indexOf("(");
  const b = s.lastIndexOf(")");
  if (a < 0 || b < 0) return null;
  const rest = s.slice(b + 2).split(" ");
  return {
    pid: Number(s.slice(0, a).trim()),
    name: s.slice(a + 1, b),
    state: rest[0],
    ppid: Number(rest[1]),
    utime: Number(rest[11]),
    stime: Number(rest[12]),
    threads: Number(rest[17]),
    starttime: Number(rest[19]),
    rss: Number(rest[21]),
  };
}

const PROC_STATE = { R: "Run", S: "Sleep", D: "UninterruptibleDiskSleep", Z: "Zombie", T: "Stop", t: "Tracing", X: "Dead", I: "Idle", W: "Waking", P: "Parked", K: "Wakekill" };

/** /proc/cpuinfo → { brand, vendor, mhz, physical } */
function parseCpuinfo(text) {
  const blocks = String(text).split(/\n\s*\n/).filter((b) => b.trim());
  const first = parseKeyValue(blocks[0] || "", ":");
  const cores = new Set();
  for (const b of blocks) {
    const kv = parseKeyValue(b, ":");
    if (kv["core id"] !== undefined) cores.add(`${kv["physical id"] || 0}:${kv["core id"]}`);
  }
  return {
    brand: (first["model name"] || first["Hardware"] || first["cpu model"] || first["Model"] || "").trim(),
    vendor: (first["vendor_id"] || first["CPU implementer"] || "").trim(),
    mhz: Math.round(Number(first["cpu MHz"]) || 0),
    physical: cores.size || null,
  };
}

/** One `.desktop` file → { name, version, publisher, source } or null. */
function parseDesktop(text, source) {
  let inEntry = false;
  let name = null;
  let kind = null;
  let hidden = false;
  let version = "";
  for (const raw of String(text).split("\n")) {
    const line = raw.trim();
    if (line.startsWith("[")) {
      inEntry = line === "[Desktop Entry]";
      continue;
    }
    if (!inEntry) continue;
    if (line.startsWith("Name=")) name = name ?? line.slice(5);
    else if (line.startsWith("Type=")) kind = line.slice(5);
    else if (line === "NoDisplay=true" || line === "Hidden=true") hidden = true;
    else if (line.startsWith("X-AppImage-Version=")) version = line.slice(19);
  }
  if (hidden || kind !== "Application" || !name) return null;
  return { name, version, publisher: "", source };
}

/** `lspci -mm` → [[slot, class, vendor, device, ...]] */
function parseLspciMM(text) {
  return String(text)
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => l.split('"').map((s) => s.trim()).filter(Boolean));
}

/** `systemctl list-units --type=service --all --no-legend --plain` + unit-files map → rows */
function parseServices(unitsText, filesText) {
  const startup = {};
  for (const l of String(filesText || "").split("\n")) {
    const f = l.trim().split(/\s+/);
    if (f.length >= 2) startup[f[0]] = f[1];
  }
  const rows = [];
  for (const line of String(unitsText || "").split("\n")) {
    const f = line.trim().replace(/^●\s*/, "").split(/\s+/);
    if (f.length < 4) continue;
    const unit = f[0];
    if (!unit) continue;
    rows.push([unit.replace(/\.service$/, ""), f.slice(4).join(" "), f[3], startup[unit] || "", f[1]]);
  }
  return rows;
}

/** journalctl -o json lines → event rows (newest first). */
function parseJournal(text) {
  const rows = [];
  for (const line of String(text || "").split("\n")) {
    let v;
    try {
      v = JSON.parse(line);
    } catch {
      continue;
    }
    const s = (k) => (typeof v[k] === "string" ? v[k] : "");
    const us = Number(s("__REALTIME_TIMESTAMP")) || 0;
    const p = s("PRIORITY");
    const level = ["0", "1", "2"].includes(p) ? "Critical" : p === "3" ? "Error" : "Warning";
    const msg = typeof v.MESSAGE === "string" ? v.MESSAGE.split("\n")[0] : "(binary message)";
    const source = s("SYSLOG_IDENTIFIER") || s("_COMM");
    rows.push([formatTime(Math.floor(us / 1e6)), level, s("_TRANSPORT"), source, s("_PID"), msg]);
  }
  return rows.reverse();
}

/** cron lines → rows. `system` files carry a user column. */
function parseCron(text, file, system) {
  const rows = [];
  for (const raw of String(text).split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || /^\w+=/.test(line)) continue;
    const p = line.split(/\s+/);
    if (system && p.length >= 7) rows.push([p.slice(6).join(" "), p.slice(0, 5).join(" "), `as ${p[5]}`, file]);
    else if (!system && p.length >= 6) rows.push([p.slice(5).join(" "), p.slice(0, 5).join(" "), "Scheduled", file]);
  }
  return rows;
}

/** /etc/passwd + /etc/group → users with groups. */
function parseUsers(passwd, group, me) {
  const groups = String(group)
    .split("\n")
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => l.split(":"))
    .filter((f) => f.length >= 4);
  const out = [];
  for (const line of String(passwd).split("\n")) {
    const f = line.split(":");
    if (f.length < 7 || line.startsWith("#")) continue;
    const [name, , uidS, gidS] = f;
    const uid = Number(uidS);
    if (name.startsWith("_") || !(uid === 0 || (uid >= 1000 && uid < 60000))) continue;
    const g = new Set();
    for (const gf of groups) {
      if (gf[2] === gidS) g.add(gf[0]);
      if (gf[3].split(",").map((x) => x.trim()).includes(name)) g.add(gf[0]);
    }
    out.push({ name, id: String(uid), groups: [...g].sort(), current: name.toLowerCase() === String(me).toLowerCase() });
  }
  out.sort((a, b) => (b.current - a.current) || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  return out;
}

function parseGroups(text) {
  const rows = [];
  for (const line of String(text).split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const f = line.split(":");
    if (f.length >= 4 && !f[0].startsWith("_")) rows.push([f[0], f[2], f[3].split(",").filter(Boolean).join(", ")]);
  }
  rows.sort((a, b) => a[0].toLowerCase().localeCompare(b[0].toLowerCase()));
  return rows;
}

const SECRET = ["KEY", "TOKEN", "SECRET", "PASSWORD", "PASSWD", "CREDENTIAL", "AUTH"];
function envRows(env) {
  return Object.entries(env)
    .sort((a, b) => a[0].toLowerCase().localeCompare(b[0].toLowerCase()))
    .map(([k, v]) => [k, SECRET.some((s) => k.toUpperCase().includes(s)) ? "••••••••" : String(v)]);
}

/** Rejects ".." etc. in tree paths coming from the UI. */
function safeSegments(p) {
  const segs = String(p || "").split(/[/\\]/).filter(Boolean);
  if (segs.some((s) => s === ".." || s === "." || s.includes("\0"))) throw new Error("invalid path");
  return segs;
}

// ---------------------------------------------------------------------------
// static info
// ---------------------------------------------------------------------------

function osExtra() {
  const de = process.env.XDG_CURRENT_DESKTOP || process.env.DESKTOP_SESSION || "";
  const st = process.env.XDG_SESSION_TYPE || "";
  const desktop = de ? (st ? `${de.replace(/:/g, " / ")} (${st})` : de) : "GlassAI";
  const rel = parseKeyValue(readText("/etc/os-release"));
  let install = null;
  for (const p of ["/var/log/installer", "/lost+found", "/root"]) {
    try {
      const s = fs.statSync(p);
      const t = s.birthtimeMs > 0 ? s.birthtimeMs : 0;
      if (t) {
        install = Math.floor(t / 1000);
        break;
      }
    } catch {
      /* next */
    }
  }
  const code = rel.VERSION_CODENAME || "";
  return {
    name: rel.PRETTY_NAME || rel.NAME || null,
    display_version: code ? code[0].toUpperCase() + code.slice(1) : null,
    build: rel.BUILD_ID || rel.VERSION_ID || null,
    edition: rel.VARIANT || null,
    install_date: install,
    desktop,
    model: readTrim("/sys/class/dmi/id/product_name") || readTrim("/sys/firmware/devicetree/base/model")?.replace(/\0/g, "") || null,
    id: rel.ID || "linux",
    version: rel.VERSION_ID || rel.VERSION || "",
  };
}

const clean = (v) => {
  const s = (v || "").trim();
  if (!s || /^to be filled by o\.?e\.?m\.?$/i.test(s) || s === "Default string" || /^not (applicable|specified)$/i.test(s)) return null;
  return s;
};

let pciDb = null;
function pciNames() {
  if (pciDb) return pciDb;
  pciDb = { vendors: new Map(), devices: new Map() };
  for (const p of ["/usr/share/hwdata/pci.ids", "/usr/share/misc/pci.ids", "/usr/share/pci.ids"]) {
    const t = readText(p);
    if (!t) continue;
    let v = null;
    for (const line of t.split("\n")) {
      if (!line || line[0] === "#" || line.startsWith("\t\t")) continue;
      if (line[0] === "\t") {
        const m = /^\t([0-9a-f]{4})\s+(.*)$/.exec(line);
        if (m && v) pciDb.devices.set(`${v}:${m[1]}`, m[2].trim());
        continue;
      }
      const m = /^([0-9a-f]{4})\s+(.*)$/.exec(line);
      v = m ? m[1] : null;
      if (m) pciDb.vendors.set(m[1], m[2].trim());
    }
    break;
  }
  return pciDb;
}

const GPU_VENDOR = { "0x10de": "NVIDIA", "0x1002": "AMD", "0x8086": "Intel", "0x1af4": "Red Hat (virtio)", "0x15ad": "VMware", "0x80ee": "VirtualBox", "0x1234": "QEMU" };

/** GPUs from /sys/class/drm/card*. */
function gpuList() {
  const seen = new Set();
  const out = [];
  for (const c of readDir("/sys/class/drm")) {
    if (!/^card\d+$/.test(c)) continue;
    const dev = `/sys/class/drm/${c}/device`;
    let real;
    try {
      real = fs.realpathSync(dev);
    } catch {
      continue;
    }
    if (seen.has(real)) continue;
    seen.add(real);
    const vendor = readTrim(`${dev}/vendor`) || "";
    if (!vendor) continue; // software-only DRM devices (faux, vkms)
    const device = readTrim(`${dev}/device`) || "";
    const db = pciNames();
    const vk = vendor.replace(/^0x/, "");
    const dk = device.replace(/^0x/, "");
    const model = db.devices.get(`${vk}:${dk}`) || (vendor ? `GPU ${vk}:${dk}` : readTrim(`${dev}/uevent`)?.match(/DRIVER=(\S+)/)?.[1] || c);
    const vramTotal = Number(readTrim(`${dev}/mem_info_vram_total`)) || null;
    out.push({ card: c, dev, vendor: GPU_VENDOR[vendor] || db.vendors.get(vk) || vendor, model, vram_total: vramTotal });
  }
  if (!out.length) {
    // No DRM card (VMs, WSL): fall back to PCI display controllers.
    const db = pciNames();
    for (const slot of readDir("/sys/bus/pci/devices")) {
      const dev = `/sys/bus/pci/devices/${slot}`;
      if (!(readTrim(`${dev}/class`) || "").startsWith("0x03")) continue;
      const vendor = readTrim(`${dev}/vendor`) || "";
      const vk = vendor.replace(/^0x/, "");
      const dk = (readTrim(`${dev}/device`) || "").replace(/^0x/, "");
      out.push({ card: slot, dev, vendor: GPU_VENDOR[vendor] || db.vendors.get(vk) || vendor, model: db.devices.get(`${vk}:${dk}`) || `GPU ${vk}:${dk}`, vram_total: null });
    }
  }
  return out;
}

async function nvidiaSmi() {
  if (!inPath("nvidia-smi")) return [];
  const out = await run("nvidia-smi", ["--query-gpu=name,utilization.gpu,memory.used,memory.total", "--format=csv,noheader,nounits"], 2500);
  if (!out) return [];
  return out.split("\n").map((l) => {
    const [name, u, mu, mt] = l.split(",").map((x) => x.trim());
    return { model: name, usage: Number(u), mem_used: Number(mu) * 1048576, mem_total: Number(mt) * 1048576 };
  });
}

function staticInfo() {
  const extra = osExtra();
  const cpu = parseCpuinfo(readText("/proc/cpuinfo"));
  const mem = parseMeminfo(readText("/proc/meminfo"));
  const cpus = os.cpus();
  const dmi = (k) => clean(readTrim(`/sys/class/dmi/id/${k}`));
  let kernel = os.release();
  try {
    kernel = `Linux ${os.release()}`;
  } catch {
    /* keep */
  }
  return {
    app_version: APP_VERSION,
    platform: "linux",
    os_name: extra.name || `Linux ${os.release()}`,
    os_version: extra.version,
    display_version: extra.display_version,
    build: extra.build,
    edition: extra.edition,
    kernel,
    arch: os.arch() === "x64" ? "x86_64" : os.arch() === "arm64" ? "aarch64" : os.arch(),
    hostname: os.hostname(),
    username: currentUser(),
    distro_id: extra.id,
    desktop: extra.desktop,
    install_date: extra.install_date,
    boot_time: Math.floor(Date.now() / 1000 - os.uptime()),
    cpu: {
      brand: cpu.brand || cpus[0]?.model || "",
      vendor: cpu.vendor,
      physical_cores: cpu.physical,
      logical_cores: cpus.length,
      frequency_mhz: cpu.mhz || cpus[0]?.speed || 0,
    },
    memory_total: mem.MemTotal || os.totalmem(),
    swap_total: mem.SwapTotal || 0,
    gpus: gpuList().map((g) => ({ vendor: g.vendor, model: g.model, vram_total: g.vram_total })),
    board_vendor: dmi("board_vendor"),
    board_name: dmi("board_name"),
    product_vendor: dmi("sys_vendor"),
    product_name: dmi("product_name"),
    model: extra.model,
    tree_label: "Kernel Parameters",
  };
}

// ---------------------------------------------------------------------------
// live sampling (state kept between calls, like sysinfo's refresh)
// ---------------------------------------------------------------------------

const PAGE = 4096;
const HZ = 100;
const REAL_FS = new Set(["ext2", "ext3", "ext4", "btrfs", "xfs", "zfs", "f2fs", "vfat", "exfat", "ntfs", "ntfs3", "fuseblk", "jfs", "reiserfs", "bcachefs", "hfsplus", "nilfs2", "9p", "virtiofs", "drvfs"]);

const state = {
  last: 0,
  cpu: null,
  disk: null,
  net: null,
  procs: new Map(), // pid -> { t, r, w }
  processes: [],
  uids: null,
};

function uidMap() {
  if (state.uids) return state.uids;
  state.uids = new Map();
  for (const line of readText("/etc/passwd").split("\n")) {
    const f = line.split(":");
    if (f.length >= 3) state.uids.set(f[2], f[0]);
  }
  return state.uids;
}

function blockOf(dev) {
  // /dev/sda1 → sda1 ; /dev/mapper/x → dm-N ; /dev/nvme0n1p2 → nvme0n1p2
  if (!dev.startsWith("/dev/")) return null;
  try {
    return path.basename(fs.realpathSync(dev));
  } catch {
    return path.basename(dev);
  }
}

function parentDisk(part) {
  if (exists(`/sys/block/${part}`)) return part;
  for (const d of readDir("/sys/block")) if (exists(`/sys/block/${d}/${part}`)) return d;
  return part;
}

async function readProcesses(dt, logical) {
  const uids = uidMap();
  const now = new Map();
  const list = [];
  const pids = readDir("/proc").filter((d) => /^\d+$/.test(d));
  await Promise.all(
    pids.map(async (pid) => {
      let st;
      try {
        st = parseProcPidStat(await fsp.readFile(`/proc/${pid}/stat`, "utf8"));
      } catch {
        return;
      }
      if (!st) return;
      let uid = "";
      try {
        const m = /\nUid:\s+(\d+)/.exec(await fsp.readFile(`/proc/${pid}/status`, "utf8"));
        uid = m ? m[1] : "";
      } catch {
        /* gone */
      }
      let rb = 0;
      let wb = 0;
      try {
        const io = parseKeyValue(await fsp.readFile(`/proc/${pid}/io`, "utf8"), ":");
        rb = Number(io.read_bytes) || 0;
        wb = Number(io.write_bytes) || 0;
      } catch {
        /* not ours */
      }
      let exe = "";
      try {
        exe = await fsp.readlink(`/proc/${pid}/exe`);
      } catch {
        /* not ours / kernel thread */
      }
      const ticks = st.utime + st.stime;
      const prev = state.procs.get(pid);
      now.set(pid, { t: ticks, r: rb, w: wb, start: st.starttime });
      const same = prev && prev.start === st.starttime;
      const cpu = same && dt > 0 ? Math.min(100, ((ticks - prev.t) / HZ / dt) * 100 / logical) : 0;
      list.push({
        pid: st.pid,
        name: st.name,
        cpu: Math.max(0, cpu),
        memory: st.rss * PAGE,
        read_bps: same && dt > 0 ? Math.max(0, (rb - prev.r) / dt) : 0,
        write_bps: same && dt > 0 ? Math.max(0, (wb - prev.w) / dt) : 0,
        user: uids.get(uid) || uid,
        status: PROC_STATE[st.state] || st.state,
        exe,
      });
    })
  );
  state.procs = now;
  return list;
}

const SENSOR_LABEL = { coretemp: "CPU", k10temp: "CPU", zenpower: "CPU", amdgpu: "GPU", nouveau: "GPU", nvme: "NVMe SSD", acpitz: "ACPI", iwlwifi_1: "Wi-Fi", pch_cannonlake: "Chipset" };

function temps() {
  const out = [];
  for (const h of readDir("/sys/class/hwmon")) {
    const base = `/sys/class/hwmon/${h}`;
    const name = readTrim(`${base}/name`) || h;
    for (const f of readDir(base)) {
      const m = /^temp(\d+)_input$/.exec(f);
      if (!m) continue;
      const v = Number(readTrim(`${base}/${f}`)) / 1000;
      if (!(v > 0 && v < 150)) continue;
      const lbl = readTrim(`${base}/temp${m[1]}_label`);
      const max = Number(readTrim(`${base}/temp${m[1]}_max`)) / 1000 || null;
      const crit = Number(readTrim(`${base}/temp${m[1]}_crit`)) / 1000 || null;
      out.push({ label: lbl ? `${SENSOR_LABEL[name] || name} ${lbl}` : SENSOR_LABEL[name] || name, temp: v, max, critical: crit });
    }
  }
  if (!out.length) {
    for (const z of readDir("/sys/class/thermal")) {
      if (!z.startsWith("thermal_zone")) continue;
      const v = Number(readTrim(`/sys/class/thermal/${z}/temp`)) / 1000;
      if (v > 0 && v < 150) out.push({ label: readTrim(`/sys/class/thermal/${z}/type`) || z, temp: v, max: null, critical: null });
    }
  }
  return out.slice(0, 24);
}

async function sample() {
  const nowMs = Date.now();
  const dt = state.last ? Math.max(0.05, (nowMs - state.last) / 1000) : 0;
  state.last = nowMs;

  // CPU
  const cpus = parseProcStat(readText("/proc/stat"));
  const prevCpu = state.cpu;
  state.cpu = cpus;
  const cpuUse = (i) => cpuUsage(prevCpu?.[i], cpus[i]);
  const cpu_usage = cpus.length ? cpuUse(0) : 0;
  const cpu_cores = cpus.slice(1).map((_, i) => cpuUse(i + 1));
  let cpu_mhz = 0;
  for (const c of os.cpus()) cpu_mhz = Math.max(cpu_mhz, c.speed || 0);
  if (!cpu_mhz) for (const m of readText("/proc/cpuinfo").matchAll(/^cpu MHz\s*:\s*([\d.]+)/gm)) cpu_mhz = Math.max(cpu_mhz, Math.round(Number(m[1])));
  const logical = Math.max(1, cpu_cores.length);

  // memory
  const mem = parseMeminfo(readText("/proc/meminfo"));
  const mem_total = mem.MemTotal || os.totalmem();
  const mem_available = mem.MemAvailable ?? os.freemem();
  const swap_total = mem.SwapTotal || 0;

  // processes
  const procs = await readProcesses(dt, logical);
  const process_count = procs.length;
  procs.sort((a, b) => b.cpu - a.cpu || b.memory - a.memory);
  state.processes = procs.slice(0, 400);

  // disks
  const ds = parseDiskstats(readText("/proc/diskstats"));
  const prevDs = state.disk;
  state.disk = ds;
  const rate = (name, k) => (prevDs && dt > 0 && prevDs[name] && ds[name] ? Math.max(0, (ds[name][k] - prevDs[name][k]) / dt) : 0);
  const disks = [];
  const seenDev = new Set();
  for (const line of readText("/proc/mounts").split("\n")) {
    const [dev, mnt, fstype, opts = ""] = line.split(" ");
    if (!mnt || !REAL_FS.has(fstype) || (mnt !== "/" && opts.split(",").includes("ro"))) continue;
    const unoct = (s) => s.replace(/\\([0-7]{3})/g, (_m, o) => String.fromCharCode(parseInt(o, 8)));
    const mount = unoct(mnt);
    if (mount.startsWith("/snap/") || mount.startsWith("/var/lib/docker")) continue;
    if (seenDev.has(dev)) continue;
    seenDev.add(dev);
    let total = 0;
    let available = 0;
    try {
      const s = await fsp.statfs(mount);
      total = s.blocks * s.bsize;
      available = s.bavail * s.bsize;
    } catch {
      continue;
    }
    if (!total) continue;
    const blk = blockOf(dev);
    const disk = blk ? parentDisk(blk) : null;
    const rot = disk ? readTrim(`/sys/block/${disk}/queue/rotational`) : null;
    const removable = disk ? readTrim(`/sys/block/${disk}/removable`) === "1" : false;
    disks.push({
      name: blk || unoct(dev),
      mount,
      fs: fstype,
      kind: rot === "1" ? "HDD" : rot === "0" ? "SSD" : "Drive",
      total,
      available,
      removable,
      read_bps: blk ? rate(blk, "read") : 0,
      write_bps: blk ? rate(blk, "write") : 0,
    });
  }
  // whole-disk totals (no double counting of partitions)
  let disk_read_bps = 0;
  let disk_write_bps = 0;
  for (const name of Object.keys(ds)) {
    if (!exists(`/sys/block/${name}`) || /^(loop|ram|zram|dm-|sr|fd|md)/.test(name)) continue;
    disk_read_bps += rate(name, "read");
    disk_write_bps += rate(name, "write");
  }
  if (disk_read_bps + disk_write_bps === 0) {
    disk_read_bps = procs.reduce((a, p) => a + p.read_bps, 0);
    disk_write_bps = procs.reduce((a, p) => a + p.write_bps, 0);
  }

  // network
  const nd = parseNetDev(readText("/proc/net/dev"));
  const prevNd = state.net;
  state.net = nd;
  const addrs = os.networkInterfaces();
  const interfaces = Object.keys(nd).map((name) => {
    const base = `/sys/class/net/${name}`;
    const list = (addrs[name] || []).slice().sort((a, b) => {
      const r = (x) => (x.family === "IPv4" || x.family === 4 ? 0 : /^fe80/i.test(x.address) ? 2 : 1);
      return r(a) - r(b);
    });
    const ips = list.map((a) => a.address);
    const oper = readTrim(`${base}/operstate`);
    const speed = Number(readTrim(`${base}/speed`));
    const p = prevNd?.[name];
    return {
      name,
      mac: readTrim(`${base}/address`) || "00:00:00:00:00:00",
      ips,
      up: oper === "up" || (name === "lo" && ips.length > 0) || (oper === "unknown" && ips.length > 0),
      rx_bps: p && dt > 0 ? Math.max(0, (nd[name].rx - p.rx) / dt) : 0,
      tx_bps: p && dt > 0 ? Math.max(0, (nd[name].tx - p.tx) / dt) : 0,
      total_rx: nd[name].rx,
      total_tx: nd[name].tx,
      mtu: Number(readTrim(`${base}/mtu`)) || 0,
      link_mbps: speed > 0 ? speed : null,
    };
  });
  interfaces.sort((a, b) => b.total_rx - a.total_rx);
  const virt = (n) => n === "lo" || n.startsWith("loopback") || n.includes("pseudo");
  const net_rx_bps = interfaces.filter((i) => !virt(i.name)).reduce((a, i) => a + i.rx_bps, 0);
  const net_tx_bps = interfaces.filter((i) => !virt(i.name)).reduce((a, i) => a + i.tx_bps, 0);

  // GPUs
  const smi = await nvidiaSmi();
  const gpus = gpuList().map((g) => {
    const n = smi.find((x) => x.model && g.model && (x.model.includes(g.model) || g.model.includes(x.model)));
    if (n) return n;
    const busy = readTrim(`${g.dev}/gpu_busy_percent`);
    const used = Number(readTrim(`${g.dev}/mem_info_vram_used`)) || null;
    return { model: g.model, usage: busy !== null ? Number(busy) : null, mem_used: used, mem_total: g.vram_total };
  });
  for (const n of smi) if (!gpus.includes(n)) if (!gpus.some((g) => g.model === n.model)) gpus.push(n);

  return {
    ts: Math.floor(nowMs / 1000),
    uptime: Math.floor(os.uptime()),
    cpu_usage,
    cpu_cores,
    cpu_mhz,
    mem_total,
    mem_used: Math.max(0, mem_total - mem_available),
    mem_available,
    swap_total,
    swap_used: Math.max(0, swap_total - (mem.SwapFree || 0)),
    gpus,
    disks,
    disk_read_bps,
    disk_write_bps,
    net_rx_bps,
    net_tx_bps,
    interfaces,
    temps: temps(),
    load_avg: os.loadavg(),
    process_count,
  };
}

// ---------------------------------------------------------------------------
// checks
// ---------------------------------------------------------------------------

async function security() {
  const items = [];
  const ufw = inPath("ufw") || exists("/usr/sbin/ufw") ? readText("/etc/ufw/ufw.conf") : "";
  const firewalld = inPath("firewall-cmd") ? await run("firewall-cmd", ["--state"], 4000) : null;
  if (ufw) {
    items.push(/^\s*ENABLED\s*=\s*yes\s*$/im.test(ufw) ? item("firewall", "Firewall", "on", "ufw enabled") : item("firewall", "Firewall", "off", "ufw installed but disabled"));
  } else if (firewalld) {
    items.push(firewalld.includes("running") ? item("firewall", "Firewall", "on", "firewalld running") : item("firewall", "Firewall", "off", "firewalld not running"));
  } else if (inPath("nft") || inPath("iptables") || exists("/usr/sbin/nft") || exists("/usr/sbin/iptables")) {
    items.push(item("firewall", "Firewall", "unknown", "nftables/iptables present, rules need root to read"));
  } else items.push(item("firewall", "Firewall", "off", "No firewall front-end found"));

  const apparmor = readTrim("/sys/module/apparmor/parameters/enabled") === "Y";
  const selinux = readTrim("/sys/fs/selinux/enforce");
  if (selinux === "1") items.push(item("mac", "SELinux", "on", "Enforcing"));
  else if (selinux !== null) items.push(item("mac", "SELinux", "partial", "Permissive"));
  else if (apparmor) items.push(item("mac", "AppArmor", "on", "Enabled"));
  else items.push(item("mac", "Access control", "off", "Neither SELinux nor AppArmor active"));

  const efi = exists("/sys/firmware/efi");
  let sb = null;
  const sbFile = readDir("/sys/firmware/efi/efivars").find((f) => f.startsWith("SecureBoot-"));
  if (sbFile) {
    try {
      const b = fs.readFileSync(`/sys/firmware/efi/efivars/${sbFile}`);
      sb = b[b.length - 1];
    } catch {
      /* unreadable */
    }
  }
  if (sb === 1) items.push(item("secureboot", "Secure Boot", "on", "UEFI Secure Boot enabled"));
  else if (efi && sb !== null) items.push(item("secureboot", "Secure Boot", "off", "UEFI Secure Boot disabled"));
  else if (efi) items.push(item("secureboot", "Secure Boot", "unknown", "UEFI system, state not readable"));
  else items.push(item("secureboot", "Secure Boot", "off", "Not supported (legacy BIOS boot)"));

  const luks = readDir("/sys/block").some((b) => (readTrim(`/sys/block/${b}/dm/uuid`) || "").startsWith("CRYPT-"));
  items.push(luks ? item("encryption", "Disk encryption", "on", "dm-crypt / LUKS volume active") : item("encryption", "Disk encryption", "off", "No encrypted volume found"));

  const apt = readText("/etc/apt/apt.conf.d/20auto-upgrades");
  const dnf = exists("/etc/systemd/system/timers.target.wants/dnf-automatic.timer") || exists("/etc/systemd/system/timers.target.wants/dnf-automatic-install.timer");
  items.push(/Unattended-Upgrade\s+"1"/.test(apt) || dnf ? item("updates", "Automatic updates", "on", "Unattended upgrades enabled") : item("updates", "Automatic updates", "unknown", "No unattended upgrade service found"));

  const lock = readTrim("/sys/kernel/security/lockdown");
  if (lock) {
    const active = (lock.split(/\s+/).find((w) => w.startsWith("[")) || "[none]").replace(/[[\]]/g, "");
    items.push(item("lockdown", "Kernel lockdown", active === "none" ? "info" : "on", `Mode: ${active}`));
  }
  return items;
}

async function unitActive(names) {
  if (!inPath("systemctl")) return false;
  for (const n of names) if ((await run("systemctl", ["is-active", n], 3000)) === "active") return true;
  return false;
}

async function remote() {
  const [p22, p3389, p5900, p5901] = await Promise.all([portOpen(22), portOpen(3389), portOpen(5900), portOpen(5901)]);
  const ssh = p22 || (await unitActive(["ssh", "sshd"]));
  const vnc = p5900 || p5901;
  const gnome = await unitActive(["gnome-remote-desktop"]);
  return [
    item("ssh", "SSH server", ssh ? "on" : "off", ssh ? "sshd running · port 22" : "Not running"),
    item("rdp", "Remote Desktop (RDP)", p3389 ? "on" : "off", p3389 ? "Port 3389 listening (xrdp / GNOME)" : "No RDP server listening"),
    item("vnc", "VNC", vnc ? "on" : "off", vnc ? "VNC server listening" : "No VNC server listening"),
    item("gnome", "Desktop sharing", gnome ? "on" : "off", gnome ? "gnome-remote-desktop active" : "Not active"),
  ];
}

async function protection() {
  const items = [];
  const ts = exists("/etc/timeshift/timeshift.json") || exists("/etc/timeshift.json");
  const tsBin = inPath("timeshift");
  items.push(item("timeshift", "Timeshift", ts ? "on" : tsBin ? "partial" : "off", ts ? "Configured" : tsBin ? "Installed, not configured" : "Not installed"));
  const snapper = readDir("/etc/snapper/configs");
  items.push(item("snapper", "Snapper snapshots", snapper.length ? "on" : "off", snapper.length ? `Configs: ${snapper.join(", ")}` : "No snapper configuration"));
  const root = readText("/proc/mounts").split("\n").map((l) => l.split(" ")).find((f) => f[1] === "/");
  const rootFs = root?.[2] || "unknown";
  items.push(item("fs", "Snapshot-capable root", ["btrfs", "zfs"].includes(rootFs) ? "on" : "info", `Root file system: ${rootFs}`));
  const dd = inPath("deja-dup");
  const borg = inPath("borg");
  const restic = inPath("restic");
  items.push(item("backup", "Backup tool", dd || borg || restic ? "info" : "off", dd ? "Déjà Dup installed" : borg ? "BorgBackup installed" : restic ? "restic installed" : "No backup tool found"));
  const rescue = readDir("/boot").some((f) => f.includes("rescue"));
  items.push(item("recovery", "Rescue kernel", rescue ? "on" : "info", rescue ? "Rescue boot entry present in /boot" : "No rescue kernel in /boot"));
  return items;
}

// ---------------------------------------------------------------------------
// software, tables, tree
// ---------------------------------------------------------------------------

async function software() {
  const home = os.homedir();
  const dirs = [
    ["/usr/share/applications", "System"],
    ["/usr/local/share/applications", "Local"],
    ["/var/lib/flatpak/exports/share/applications", "Flatpak"],
    [`${home}/.local/share/flatpak/exports/share/applications`, "Flatpak"],
    ["/var/lib/snapd/desktop/applications", "Snap"],
    [`${home}/.local/share/applications`, "User"],
  ];
  let apps = [];
  for (const [dir, source] of dirs) {
    for (const f of readDir(dir)) {
      if (!f.endsWith(".desktop")) continue;
      const a = parseDesktop(readText(path.join(dir, f)), source);
      if (a) apps.push(a);
    }
  }
  apps.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  apps = apps.filter((a, i) => i === 0 || !(a.name.toLowerCase() === apps[i - 1].name.toLowerCase() && a.version === apps[i - 1].version));

  const packages = [];
  const dpkg = readText("/var/lib/dpkg/status");
  if (dpkg) packages.push(["dpkg", dpkg.split("\n\n").filter((b) => b.includes("Status: install ok installed")).length]);
  if (isDir("/var/lib/pacman/local")) packages.push(["pacman", readDir("/var/lib/pacman/local").filter((d) => isDir(`/var/lib/pacman/local/${d}`)).length]);
  if (!dpkg && inPath("rpm")) {
    const out = await run("rpm", ["-qa"], 10000);
    if (out) packages.push(["rpm", out.split("\n").length]);
  }
  for (const [name, dir] of [["flatpak", "/var/lib/flatpak/app"], ["snap", "/snap"]]) {
    const n = readDir(dir).filter((e) => e !== "bin" && isDir(`${dir}/${e}`)).length;
    if (n) packages.push([name, n]);
  }
  return { apps, packages };
}

const PCI_CLASS = { "01": "Storage controller", "02": "Network controller", "03": "Display controller", "04": "Multimedia", "05": "Memory controller", "06": "Bridge", "07": "Communication", "08": "System peripheral", "09": "Input device", "0c": "Serial bus controller", "0d": "Wireless controller", "10": "Encryption controller", "11": "Signal processing" };

async function devices() {
  const t = table(["Device", "Class", "Manufacturer", "Status"]);
  const lspci = inPath("lspci") ? parseLspciMM((await run("lspci", ["-mm"], 15000)) || "") : [];
  const db = pciNames();
  for (const slot of readDir("/sys/bus/pci/devices")) {
    const p = `/sys/bus/pci/devices/${slot}`;
    const cls = (readTrim(`${p}/class`) || "").replace(/^0x/, "");
    let driver = null;
    try {
      driver = path.basename(fs.readlinkSync(`${p}/driver`));
    } catch {
      /* none */
    }
    const short = slot.includes(":") ? slot.slice(slot.indexOf(":") + 1) : slot;
    const named = lspci.find((f) => f[0] && short.endsWith(f[0]));
    const vk = (readTrim(`${p}/vendor`) || "").replace(/^0x/, "");
    const dk = (readTrim(`${p}/device`) || "").replace(/^0x/, "");
    const name = named && named.length >= 4 ? named[3] : db.devices.get(`${vk}:${dk}`) || `PCI ${vk}:${dk}`;
    const maker = named && named.length >= 4 ? named[2] : db.vendors.get(vk) || "";
    const className = named?.[1] || PCI_CLASS[cls.slice(0, 2)] || "PCI device";
    t.rows.push([name, className, maker, driver ? `OK (${driver})` : "No driver"]);
  }
  for (const d of readDir("/sys/bus/usb/devices")) {
    const p = `/sys/bus/usb/devices/${d}`;
    const product = readTrim(`${p}/product`);
    if (!product || product.includes("Host Controller") || product.startsWith("xHCI")) continue;
    t.rows.push([product, "USB device", readTrim(`${p}/manufacturer`) || "", "OK"]);
  }
  for (const block of readText("/proc/bus/input/devices").split("\n\n")) {
    const m = /^N: Name="?(.*?)"?$/m.exec(block);
    if (m && m[1] && !t.rows.some((r) => r[0] === m[1])) t.rows.push([m[1], "Input device", "", "OK"]);
  }
  t.rows.sort((a, b) => a[1].localeCompare(b[1]) || a[0].localeCompare(b[0]));
  if (!lspci.length && !db.vendors.size) t.note = "Install pciutils (lspci) or hwdata to see PCI device names";
  return t;
}

function physicalDisks() {
  const t = table(["Disk", "Model", "Type", "Size", "Partitions", "Status"]);
  const names = readDir("/sys/block");
  if (!names.length) return table(t.columns, [], "Could not read /sys/block");
  for (const name of names) {
    if (/^(loop|ram|zram|dm-|sr|fd|md)/.test(name)) continue;
    const base = `/sys/block/${name}`;
    const sectors = Number(readTrim(`${base}/size`)) || 0;
    if (!sectors) continue;
    const rot = readTrim(`${base}/queue/rotational`) === "1";
    const rem = readTrim(`${base}/removable`) === "1";
    const kind = name.startsWith("nvme") ? "NVMe SSD" : rem ? "Removable" : rot ? "HDD" : "SSD";
    const parts = readDir(base).filter((p) => p.startsWith(name)).length;
    const st = readTrim(`${base}/device/state`) || "running";
    t.rows.push([`/dev/${name}`, readTrim(`${base}/device/model`) || "", kind, size(sectors * 512), String(parts), st === "running" || st === "live" ? "OK" : st]);
  }
  t.rows.sort((a, b) => a[0].localeCompare(b[0]));
  return t;
}

async function services() {
  const cols = ["Service", "Description", "Status", "Startup", "Load"];
  if (!inPath("systemctl")) return table(cols, [], "systemd is not available on this system");
  const [files, units] = await Promise.all([
    run("systemctl", ["list-unit-files", "--type=service", "--no-legend", "--no-pager"], 15000),
    run("systemctl", ["list-units", "--type=service", "--all", "--no-legend", "--plain", "--no-pager"], 15000),
  ]);
  if (units === null) return table(cols, [], "systemctl did not answer (is systemd running as PID 1?)");
  return table(cols, parseServices(units, files));
}

async function events() {
  const cols = ["Time", "Level", "Log", "Source", "Event ID", "Message"];
  if (!inPath("journalctl")) return table(cols, [], "journalctl is not available; no systemd journal to read");
  const out = await run("journalctl", ["-n", "200", "-p", "0..4", "--no-pager", "-o", "json"], 15000, 64 * 1024 * 1024);
  const rows = parseJournal(out || "");
  return table(cols, rows, rows.length ? "Latest critical, error and warning entries from the systemd journal" : "No entries visible. Add your user to the systemd-journal or adm group to read system logs.");
}

async function tasks() {
  const t = table(["Task", "Schedule", "Status", "Source"]);
  if (inPath("systemctl")) {
    const json = await run("systemctl", ["list-timers", "--all", "--no-pager", "-o", "json"], 15000);
    let list = null;
    try {
      list = JSON.parse(json);
    } catch {
      list = null;
    }
    if (Array.isArray(list)) {
      for (const v of list) {
        const next = Number(v.next) > 0 ? formatTime(Math.floor(Number(v.next) / 1e6)) : null;
        t.rows.push([String(v.unit || "").replace(/\.timer$/, ""), `runs ${v.activates || ""}`, next ? `Next ${next}` : "Waiting", "systemd timer"]);
      }
    } else {
      const out = (await run("systemctl", ["list-timers", "--all", "--no-legend", "--no-pager"], 15000)) || "";
      for (const line of out.split("\n")) {
        const f = line.trim().split(/\s+/);
        const i = f.findIndex((w) => w.endsWith(".timer"));
        if (i >= 0) t.rows.push([f[i].replace(/\.timer$/, ""), `runs ${f[i + 1] || ""}`, "Scheduled", "systemd timer"]);
      }
    }
  }
  const files = ["/etc/crontab", ...readDir("/etc/cron.d").map((f) => `/etc/cron.d/${f}`)];
  for (const f of files) t.rows.push(...parseCron(readText(f), f, true));
  for (const period of ["hourly", "daily", "weekly", "monthly"]) {
    for (const e of readDir(`/etc/cron.${period}`)) if (!e.startsWith(".")) t.rows.push([e, period, "Scheduled", `/etc/cron.${period}`]);
  }
  if (inPath("crontab")) t.rows.push(...parseCron((await run("crontab", ["-l"], 3000)) || "", "User crontab", false));
  return t;
}

function tree(p) {
  const segs = safeSegments(p);
  const dir = path.posix.join("/proc/sys", ...segs);
  const level = { path: segs.join("/"), keys: [], values: [], note: segs.length ? null : "Kernel parameters from /proc/sys (the values sysctl shows), read only" };
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    throw new Error(`cannot open ${dir}: ${e.code || e.message}`);
  }
  for (const e of entries) {
    const full = `${dir}/${e.name}`;
    if (e.isDirectory()) level.keys.push(e.name);
    else {
      let v;
      try {
        v = fs.readFileSync(full, "utf8");
      } catch {
        continue; // write-only or root-only
      }
      v = v.trim().replace(/[\t\n]+/g, " ");
      const kind = v && v.split(/\s+/).every((w) => /^-?\d+$/.test(w)) ? "integer" : "text";
      level.values.push([e.name, kind, v.slice(0, 400)]);
    }
  }
  level.keys.sort();
  level.values.sort((a, b) => a[0].localeCompare(b[0]));
  return level;
}

// ---------------------------------------------------------------------------
// quick-access tools: GlassAI's own tools first, then common Linux programs
// ---------------------------------------------------------------------------

const TOOLS = [
  // [id, label, icon, glassai app/tool id, fallback binaries, args for the GlassAI tool]
  ["monitor", "Task Manager", "activity", "muster", ["gnome-system-monitor", "plasma-systemmonitor", "ksysguard", "xfce4-taskmanager", "mate-system-monitor", "lxtask"]],
  ["devices", "Device Manager", "chip", "bosun", ["hardinfo2", "hardinfo", "kinfocenter", "cpu-x"]],
  ["disks", "Disk Management", "drive", "bridge", ["gnome-disks", "partitionmanager", "gparted"], { module: "disks" }],
  ["services", "Services", "layers", "bridge", [], { module: "services" }],
  ["events", "Event Viewer", "log", "bridge", ["gnome-logs", "ksystemlog"], { module: "events" }],
  ["registry", "Settings Registry", "database", "logbook", ["dconf-editor"]],
  ["terminal", "Terminal", "terminal", null, ["x-terminal-emulator", "gnome-terminal", "kgx", "ptyxis", "konsole", "xfce4-terminal", "tilix", "alacritty", "kitty", "xterm"]],
  ["files", "Files", "folder", "files", ["nautilus", "dolphin", "thunar", "nemo", "caja", "pcmanfm"]],
  ["settings", "Settings", "settings", "settings", ["gnome-control-center", "systemsettings", "xfce4-settings-manager"]],
  ["software", "Software Center", "package", null, ["gnome-software", "plasma-discover", "mintinstall", "pamac-manager"]],
];
const GLASS_APPS = new Set(["files", "settings"]); // GlassAI shell apps (always present)

function glassAvailable(app) {
  if (!app) return false;
  if (GLASS_APPS.has(app)) return true;
  try {
    const reg = require("./index");
    return !!reg.TOOLS[app] && reg.isBuilt(app);
  } catch {
    return false;
  }
}

function resolveTool(id) {
  const t = TOOLS.find((x) => x[0] === id);
  if (!t) return null;
  if (glassAvailable(t[3])) return { app: t[3], args: t[5] || {} };
  const bin = t[4].find((b) => inPath(b));
  return bin ? { bin } : null;
}

function spawnDetached(bin, args = []) {
  const child = spawn(bin, args, { detached: true, stdio: "ignore" });
  child.on("error", () => {});
  child.unref();
}

// ---------------------------------------------------------------------------
// commands
// ---------------------------------------------------------------------------

const cache = { tables: new Map(), checks: new Map(), software: null, online: null, report: null };

const commands = {
  get_static: async () => staticInfo(),
  get_live: async () => sample(),
  get_processes: async () => {
    if (!state.last) await sample();
    return state.processes;
  },
  get_checks: async ({ kind, force }) => {
    if (!force && cache.checks.has(kind)) return cache.checks.get(kind);
    const fn = { security, remote, protection }[kind];
    if (!fn) throw new Error(`unknown check ${kind}`);
    const v = await fn();
    cache.checks.set(kind, v);
    return v;
  },
  get_software: async ({ force }) => {
    if (!force && cache.software) return cache.software;
    cache.software = await software();
    return cache.software;
  },
  get_table: async ({ kind, force }) => {
    if (!force && cache.tables.has(kind)) return cache.tables.get(kind);
    const fn = {
      devices,
      disks: physicalDisks,
      services,
      events,
      tasks,
      groups: () => table(["Group", "ID", "Members"], parseGroups(readText("/etc/group"))),
      environment: () => table(["Variable", "Value"], envRows(process.env)),
    }[kind];
    if (!fn) throw new Error(`unknown table ${kind}`);
    const t = await fn();
    cache.tables.set(kind, t);
    return t;
  },
  get_tree: async ({ path: p }) => tree(p),
  get_users: async () => parseUsers(readText("/etc/passwd"), readText("/etc/group"), currentUser()),
  get_tools: async () => TOOLS.map(([id, label, icon]) => ({ id, label, icon, available: !!resolveTool(id) })),
  open_tool: async ({ id }, ctx) => {
    const r = resolveTool(String(id));
    if (!r) throw new Error("no matching program is installed");
    if (r.app) await ctx.openApp(r.app, r.args);
    else spawnDetached(r.bin);
    return null;
  },
  open_link: async ({ which }) => {
    const url = which === "repo" ? REPO : which === "issues" ? `${REPO}/issues` : null;
    if (!url) throw new Error("unknown link");
    await require("electron").shell.openExternal(url);
    return null;
  },
  check_online: async () => {
    if (cache.online && Date.now() - cache.online.at < 30000) return cache.online.ok;
    const ok = (await Promise.all([portOpen(443, "1.1.1.1", 1500), portOpen(53, "8.8.8.8", 1500)])).some(Boolean);
    cache.online = { at: Date.now(), ok };
    return ok;
  },
  save_report: async ({ contents }, ctx) => {
    const text = String(contents || "");
    if (text.length > 32 * 1024 * 1024) throw new Error("report is too large");
    try {
      JSON.parse(text);
    } catch {
      throw new Error("report is not valid JSON");
    }
    const { dialog, app } = require("electron");
    let dir;
    try {
      dir = app.getPath("downloads");
    } catch {
      dir = os.homedir();
    }
    const res = await dialog.showSaveDialog(ctx.win, {
      title: "Save NAVARCH report",
      defaultPath: path.join(dir, `navarch-report-${Math.floor(Date.now() / 1000)}.json`),
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (res.canceled || !res.filePath) throw new Error("cancelled");
    await fsp.writeFile(res.filePath, text);
    cache.report = res.filePath;
    return res.filePath;
  },
  reveal_report: async () => {
    if (!cache.report) throw new Error("no report saved yet");
    require("electron").shell.showItemInFolder(cache.report);
    return null;
  },
};

module.exports = {
  commands,
  start() {
    // fresh deltas for each window
    state.last = 0;
    state.cpu = state.disk = state.net = null;
    state.procs = new Map();
  },
  _test: {
    parseKeyValue,
    parseMeminfo,
    parseProcStat,
    cpuUsage,
    parseDiskstats,
    parseNetDev,
    parseProcPidStat,
    parseCpuinfo,
    parseDesktop,
    parseLspciMM,
    parseServices,
    parseJournal,
    parseCron,
    parseUsers,
    parseGroups,
    envRows,
    safeSegments,
    size,
    formatTime,
  },
};
