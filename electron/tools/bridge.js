// Bridge — Computer Management (Linux backend of the Bridge Computer Management port).
//
// The frontend's generic `query(module, args)` and `action(kind, args)` are answered with Linux
// providers: /proc, /sys, lsblk/findmnt, systemctl, journalctl, ip/ss/nmcli, dpkg/flatpak/snap,
// ufw/firewalld, AppArmor, mokutil, powerprofilesctl …  Everything read-only runs with the
// user's rights; every state change is confirmed in the UI, goes through `pkexec` when it needs
// root, and is written to a JSONL audit log.  Missing binaries degrade to empty data / a message.
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const net = require("net");
const { execFile } = require("child_process");
const P = require("./bridge-parsers");

// ───────────────────────────── process helpers ─────────────────────────────

const EXTRA_PATH = ["/usr/sbin", "/sbin", "/usr/local/sbin"];
const binCache = new Map();
/** absolute path of `bin` (PATH + sbin dirs) or null */
function which(bin) {
  if (binCache.has(bin)) return binCache.get(bin);
  const dirs = [...String(process.env.PATH || "").split(":"), ...EXTRA_PATH].filter(Boolean);
  let found = null;
  for (const d of dirs) {
    const p = path.join(d, bin);
    try {
      fs.accessSync(p, fs.constants.X_OK);
      found = p;
      break;
    } catch {
      /* next */
    }
  }
  binCache.set(bin, found);
  return found;
}

/** Run a program without a shell. Never throws: { code, stdout, stderr, missing, timedOut }. */
function run(cmd, args = [], { input, timeout = 15000, env } = {}) {
  const exe = cmd.includes("/") ? cmd : which(cmd);
  if (!exe) return Promise.resolve({ code: -1, stdout: "", stderr: `${cmd}: not installed`, missing: true });
  return new Promise((resolve) => {
    const child = execFile(exe, args, { timeout, maxBuffer: 128 * 1024 * 1024, encoding: "utf8", env: { ...process.env, LC_ALL: "C", ...env } }, (err, stdout, stderr) => {
      resolve({
        code: err ? (typeof err.code === "number" ? err.code : -1) : 0,
        stdout: stdout || "",
        stderr: String(stderr || (err && typeof err.code !== "number" ? err.message : "") || "").trim(),
        missing: !!err && err.code === "ENOENT",
        timedOut: !!err && !!err.killed,
      });
    });
    if (input !== undefined && child.stdin) child.stdin.end(input);
  });
}
const out = async (cmd, args, opts) => {
  const r = await run(cmd, args, opts);
  return r.code === 0 ? r.stdout : "";
};
const json = async (cmd, args, opts) => {
  const t = await out(cmd, args, opts);
  try {
    return t.trim() ? JSON.parse(t) : null;
  } catch {
    return null;
  }
};
const readText = (p) => {
  try {
    return fs.readFileSync(p, "utf8");
  } catch {
    return "";
  }
};
const readTrim = (p) => readText(p).trim();
const exists = (p) => {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
};
const ls = (p) => {
  try {
    return fs.readdirSync(p);
  } catch {
    return [];
  }
};
const elevated = () => typeof process.getuid === "function" && process.getuid() === 0;
const userName = () => {
  try {
    return os.userInfo().username;
  } catch {
    return process.env.USER || "";
  }
};

// ───────────────────────────── live telemetry ─────────────────────────────

const CLK_TCK = 100;
const PAGE = 4096;
const liveState = new Map();

function sample(id, top) {
  const st = liveState.get(id) || {};
  const nowMs = Date.now();
  const dt = st.t ? Math.max(0.2, (nowMs - st.t) / 1000) : 1;
  const stat = P.parseProcStat(readText("/proc/stat"));
  const pct = st.stat ? P.cpuPercent(st.stat.cpus, stat.cpus) : stat.cpus.map(() => 0);
  const mem = P.parseMeminfo(readText("/proc/meminfo"));
  const netNow = P.parseNetDev(readText("/proc/net/dev"));
  let rx = 0;
  let tx = 0;
  const interfaces = Object.entries(netNow).map(([name, v]) => {
    const p = st.net?.[name] || v;
    const r = Math.max(0, v.rx - p.rx) / dt;
    const t = Math.max(0, v.tx - p.tx) / dt;
    if (name !== "lo") {
      rx += r;
      tx += t;
    }
    return { name, rx: r, tx: t, totalRx: v.rx, totalTx: v.tx };
  });
  const totalJ = stat.cpus[0] ? stat.cpus[0][1] : 0;
  const dTotal = st.stat ? Math.max(1, totalJ - st.stat.cpus[0][1]) : 1;
  const procs = [];
  const prevP = st.procs || new Map();
  const nextP = new Map();
  for (const d of ls("/proc")) {
    if (!/^\d+$/.test(d)) continue;
    const s = P.parsePidStat(readText(`/proc/${d}/stat`));
    if (!s) continue;
    const io = P.parsePidIo(readText(`/proc/${d}/io`));
    const prev = prevP.get(d);
    nextP.set(d, { cpu: s.cpu, read: io.read, write: io.write });
    procs.push({
      name: s.name,
      pid: Number(d),
      // share of the whole machine (all cores), like the Windows build
      cpu: prev ? (Math.max(0, s.cpu - prev.cpu) / dTotal) * 100 : 0,
      memory: s.rss * PAGE,
      read: prev ? Math.max(0, io.read - prev.read) / dt : 0,
      write: prev ? Math.max(0, io.write - prev.write) / dt : 0,
      status: s.state,
      parent: s.ppid,
      start: stat.btime + s.start / CLK_TCK,
    });
  }
  procs.sort((a, b) => b.cpu - a.cpu || b.memory - a.memory);
  const list = procs.slice(0, top).map((p) => {
    let exe = null;
    try {
      exe = fs.readlinkSync(`/proc/${p.pid}/exe`);
    } catch {
      /* other user's process */
    }
    return { ...p, exe };
  });
  liveState.set(id, { t: nowMs, stat, net: netNow, procs: nextP });
  const mhz = Number(readTrim("/sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq")) / 1000 || P.parseCpuinfo(readText("/proc/cpuinfo")).mhz;
  const uptime = Number(readText("/proc/uptime").split(" ")[0]) || os.uptime();
  return {
    cpu: pct[0] || 0,
    cores: pct.slice(1),
    frequency: Math.round(mhz || 0),
    memTotal: mem.memTotal,
    memUsed: mem.memUsed,
    memAvailable: mem.memAvailable,
    swapTotal: mem.swapTotal,
    swapUsed: mem.swapUsed,
    rx,
    tx,
    interfaces,
    processCount: procs.length,
    processes: list,
    uptime: Math.floor(uptime),
    bootTime: stat.btime,
    hostname: os.hostname(),
    osVersion: P.parseKeyValue(readText("/etc/os-release")).PRETTY_NAME || "Linux",
    kernel: os.release(),
  };
}

const REAL_FS = /^(ext[234]|xfs|btrfs|vfat|exfat|ntfs3?|fuseblk|f2fs|zfs|jfs|reiserfs|9p|drvfs|virtiofs|nfs4?|cifs|smb3|hfsplus|bcachefs)$/;
function volumes() {
  const seen = new Set();
  const outv = [];
  for (const line of readText("/proc/mounts").split("\n")) {
    const [src, mnt, fstype, opts = ""] = line.split(" ");
    if (!mnt || !REAL_FS.test(fstype || "")) continue;
    const target = mnt.replace(/\\040/g, " ");
    // read-only system mounts (WSL drivers, kernel headers …) are not user volumes
    if (target !== "/" && (opts.split(",").includes("ro") || target.startsWith("/usr/lib/wsl"))) continue;
    if (/^\/(snap|var\/snap|boot\/efi\/.+|run\/user\/\d+\/doc)/.test(target) && target !== "/boot/efi") continue;
    let s;
    try {
      s = fs.statfsSync(target);
    } catch {
      continue;
    }
    const key = `${src}|${s.blocks}`;
    if (seen.has(key)) continue;
    seen.add(key);
    outv.push({ mount: target, name: src, fs: fstype, total: s.blocks * s.bsize, free: s.bavail * s.bsize, removable: /^\/(media|run\/media)\//.test(target), kind: fstype });
  }
  outv.sort((a, b) => (a.mount === "/" ? -1 : b.mount === "/" ? 1 : a.mount.localeCompare(b.mount)));
  return outv;
}

// ───────────────────────────── hardware ─────────────────────────────

let pciIds;
let usbIds;
const idsLookup = (kind) => {
  const files = kind === "pci" ? ["/usr/share/misc/pci.ids", "/usr/share/hwdata/pci.ids", "/usr/share/pci.ids"] : ["/usr/share/misc/usb.ids", "/usr/share/hwdata/usb.ids", "/var/lib/usbutils/usb.ids"];
  const f = files.find(exists);
  return f ? P.parseIds(readText(f)) : () => ({ vendor: "", device: "" });
};
const hex4 = (s) => String(s || "").replace(/^0x/, "").padStart(4, "0").toLowerCase();
const linkName = (p) => {
  try {
    return path.basename(fs.readlinkSync(p));
  } catch {
    return "";
  }
};

async function pciDevices() {
  const lspci = which("lspci") ? P.parseLspci(await out("lspci", ["-vmmnnk"])) : [];
  const bySlot = new Map(lspci.map((d) => [d.slot.includes(":") && d.slot.split(":").length === 2 ? `0000:${d.slot}` : d.slot, d]));
  const base = "/sys/bus/pci/devices";
  const rows = [];
  for (const slot of ls(base)) {
    const dir = `${base}/${slot}`;
    const v = hex4(readTrim(`${dir}/vendor`));
    const d = hex4(readTrim(`${dir}/device`));
    const cls = readTrim(`${dir}/class`);
    const l = bySlot.get(slot);
    let vendor = l?.vendor;
    let device = l?.device;
    if (!vendor || !device) {
      pciIds = pciIds || idsLookup("pci");
      const n = pciIds(v, d);
      vendor = vendor || n.vendor || `Vendor ${v}`;
      device = device || n.device || `Device ${d}`;
    }
    const driver = linkName(`${dir}/driver`) || l?.driver || "";
    const klass = P.pciClass(cls, l?.class);
    const isBridge = ((Number(cls) >> 16) & 0xff) === 0x06;
    rows.push({
      id: `PCI\\${slot}`,
      sys: dir,
      name: device,
      manufacturer: vendor,
      class: klass,
      classText: l?.class || P.pciClassName(cls),
      status: driver || isBridge ? "OK" : "Unknown",
      present: true,
      problem: driver || isBridge || klass === "System" ? 0 : 28,
      service: driver,
      bus: "PCI",
      hwid: `${v}:${d}`,
      modules: l?.modules || "",
      location: slot,
    });
  }
  return rows;
}

function usbDevices() {
  const base = "/sys/bus/usb/devices";
  const rows = [];
  for (const n of ls(base)) {
    if (n.includes(":")) continue; // interfaces
    const dir = `${base}/${n}`;
    const v = readTrim(`${dir}/idVendor`);
    if (!v) continue;
    const d = readTrim(`${dir}/idProduct`);
    usbIds = usbIds || idsLookup("usb");
    const ids = usbIds(v, d);
    const ifaces = ls(dir).filter((x) => x.startsWith(`${n}:`));
    const drivers = [...new Set(ifaces.map((i) => linkName(`${dir}/${i}/driver`)).filter(Boolean))];
    const product = readTrim(`${dir}/product`) || ids.device || `USB device ${v}:${d}`;
    const hub = readTrim(`${dir}/bDeviceClass`) === "09";
    rows.push({
      id: `USB\\${n}`,
      sys: dir,
      name: product,
      manufacturer: readTrim(`${dir}/manufacturer`) || ids.vendor,
      class: hub ? "USB" : /bluetooth/i.test(product) || drivers.includes("btusb") ? "Bluetooth" : drivers.some((x) => /hid/.test(x)) ? "HIDClass" : drivers.some((x) => /uvc/.test(x)) ? "Camera" : drivers.some((x) => /snd/.test(x)) ? "MEDIA" : drivers.some((x) => /storage|uas/.test(x)) ? "DiskDrive" : "USB",
      status: "OK",
      present: true,
      problem: 0,
      service: drivers.join(", ") || readTrim(`${dir}/driver`) || linkName(`${dir}/driver`),
      bus: "USB",
      hwid: `${v}:${d}`,
      location: `bus ${readTrim(`${dir}/busnum`)} port ${n}`,
      authorized: readTrim(`${dir}/authorized`) !== "0",
    });
  }
  return rows;
}

function classDevices() {
  const rows = [];
  for (const n of ls("/sys/class/net")) {
    if (n === "lo") continue;
    const virt = !exists(`/sys/class/net/${n}/device`);
    rows.push({ id: `NET\\${n}`, name: n, manufacturer: virt ? "Virtual interface" : "", class: "Net", status: readTrim(`/sys/class/net/${n}/operstate`) === "up" ? "OK" : "Idle", present: true, problem: 0, service: linkName(`/sys/class/net/${n}/device/driver`) || (virt ? "virtual" : ""), bus: virt ? "Virtual" : "Net", location: n });
  }
  for (const n of ls("/sys/block")) {
    if (/^(loop|ram|zram|dm-|md)/.test(n)) continue;
    const model = readTrim(`/sys/block/${n}/device/model`) || n;
    rows.push({ id: `BLOCK\\${n}`, name: model, manufacturer: readTrim(`/sys/block/${n}/device/vendor`), class: "DiskDrive", status: "OK", present: true, problem: 0, service: linkName(`/sys/block/${n}/device/driver`) || (n.startsWith("nvme") ? "nvme" : ""), bus: "Block", location: `/dev/${n}` });
  }
  for (const inp of P.parseInputDevices(readText("/proc/bus/input/devices"))) {
    if (!/kbd|mouse/.test(inp.handlers)) continue;
    rows.push({ id: `INPUT\\${inp.sysfs.split("/").pop() || inp.name}`, name: inp.name, manufacturer: "", class: /mouse/.test(inp.handlers) ? "Mouse" : "Keyboard", status: "OK", present: true, problem: 0, service: inp.handlers, bus: "Input", location: inp.phys });
  }
  for (const n of ls("/sys/class/power_supply")) {
    const ps = P.mapPowerSupply(n, readText(`/sys/class/power_supply/${n}/uevent`));
    rows.push({ id: `POWER\\${n}`, name: ps.model || n, manufacturer: "", class: ps.type === "Battery" ? "Battery" : "System", status: "OK", present: true, problem: 0, service: "", bus: "Power", location: n });
  }
  for (const n of ls("/sys/class/sound").filter((x) => /^card\d+$/.test(x))) {
    rows.push({ id: `SOUND\\${n}`, name: readTrim(`/sys/class/sound/${n}/id`) || n, manufacturer: "", class: "AudioEndpoint", status: "OK", present: true, problem: 0, service: linkName(`/sys/class/sound/${n}/device/driver`), bus: "Sound", location: n });
  }
  return rows;
}

async function devices() {
  return [...(await pciDevices()), ...usbDevices(), ...classDevices()];
}

async function deviceDetails(id) {
  const all = await devices();
  const d = all.find((x) => x.id === id);
  if (!d) throw new Error("Device not found");
  const mod = String(d.service || "").split(",")[0].trim();
  const mi = mod && which("modinfo") ? P.parseModinfo(await out("modinfo", [mod])) : {};
  const m = Object.values(mi)[0] || {};
  const sysPath = d.sys ? fs.realpathSync.native?.(d.sys) || d.sys : "";
  return {
    LocationInfo: d.location,
    EnumeratorName: d.bus,
    DriverProvider: m.intree === "Y" ? "Linux kernel (in-tree)" : m.filename ? "Out-of-tree module" : d.service ? "Kernel" : "",
    DriverVersion: m.version || m.vermagic?.split(" ")[0] || (d.service ? os.release() : ""),
    DriverDate: null,
    DriverInfPath: m.filename || "",
    HardwareIds: [d.hwid, d.classText].filter(Boolean).join("\n"),
    CompatibleIds: d.modules || "",
    Parent: sysPath ? path.dirname(sysPath) : "",
    FirstInstallDate: null,
    InstallDate: null,
    LastArrivalDate: null,
    Signer: m.signer || "",
    License: m.license || "",
    Description: m.description || "",
  };
}

async function drivers() {
  if (!exists("/proc/modules")) return [];
  const mods = P.parseLsmod(which("lsmod") ? await out("lsmod") : "Module Size Used by\n" + readText("/proc/modules").split("\n").map((l) => l.split(" ").slice(0, 4).join(" ")).join("\n"));
  const names = mods.map((m) => m.name);
  const info = {};
  for (let i = 0; i < names.length && which("modinfo"); i += 80) Object.assign(info, P.parseModinfo(await out("modinfo", names.slice(i, i + 80), { timeout: 20000 })));
  const devs = await devices().catch(() => []);
  return mods.map((m) => {
    const x = info[m.name] || {};
    const users = devs.filter((d) => String(d.service).split(/,\s*/).includes(m.name) || String(d.modules).split(/,\s*/).includes(m.name));
    return {
      id: m.name,
      device: users[0]?.name ? `${m.name} — ${users[0].name}` : m.name,
      class: users[0]?.class || (x.filename || "").split("/kernel/")[1]?.split("/")[1] || "",
      provider: x.intree === "Y" ? "Linux kernel" : x.filename ? "Third-party" : "Unknown",
      version: x.version || (x.vermagic || "").split(" ")[0] || "",
      date: null,
      inf: x.filename ? path.basename(x.filename) : "",
      path: x.filename || "",
      signed: x.sig_id || x.signer ? true : x.filename ? false : null,
      signer: x.signer || "",
      manufacturer: x.author || "",
      description: x.description || "",
      license: x.license || "",
      size: m.size,
      usedBy: m.usedBy.join(", "),
    };
  });
}

// ───────────────────────────── overview / health ─────────────────────────────

function edidName(buf) {
  if (!buf || buf.length < 128) return { name: "", year: null };
  let name = "";
  for (const o of [54, 72, 90, 108]) {
    if (buf[o] === 0 && buf[o + 1] === 0 && buf[o + 3] === 0xfc) name = buf.slice(o + 5, o + 18).toString("latin1").replace(/\n.*$/s, "").trim();
  }
  const mfg = String.fromCharCode(64 + ((buf[8] >> 2) & 31), 64 + (((buf[8] & 3) << 3) | (buf[9] >> 5)), 64 + (buf[9] & 31));
  return { name, manufacturer: mfg, year: buf[17] ? buf[17] + 1990 : null };
}

function secureBootState() {
  const f = ls("/sys/firmware/efi/efivars").find((x) => x.startsWith("SecureBoot-"));
  if (!f) return null;
  try {
    const b = fs.readFileSync(`/sys/firmware/efi/efivars/${f}`);
    return b[b.length - 1] === 1;
  } catch {
    return null;
  }
}

async function overview() {
  const osr = P.parseKeyValue(readText("/etc/os-release"));
  const cpu = P.parseCpuinfo(readText("/proc/cpuinfo"));
  const mem = P.parseMeminfo(readText("/proc/meminfo"));
  const dmi = (k) => readTrim(`/sys/class/dmi/id/${k}`);
  const cache = (lvl) => {
    for (const i of ls("/sys/devices/system/cpu/cpu0/cache")) {
      const d = `/sys/devices/system/cpu/cpu0/cache/${i}`;
      if (readTrim(`${d}/level`) === String(lvl) && readTrim(`${d}/type`) !== "Instruction") return parseInt(readTrim(`${d}/size`), 10) || 0;
    }
    return 0;
  };
  const maxMhz = Number(readTrim("/sys/devices/system/cpu/cpu0/cpufreq/cpuinfo_max_freq")) / 1000 || cpu.mhz;
  const pci = await pciDevices().catch(() => []);
  const gpus = pci.filter((d) => d.class === "Display").map((g) => ({ name: `${g.manufacturer} ${g.name}`.trim(), vram: null, driverVersion: g.service || "no driver", driverDate: null }));
  const monitors = ls("/sys/class/drm")
    .filter((c) => /-/.test(c) && readTrim(`/sys/class/drm/${c}/status`) === "connected")
    .map((c) => {
      let e = {};
      try {
        e = edidName(fs.readFileSync(`/sys/class/drm/${c}/edid`));
      } catch {
        /* none */
      }
      return { name: e.name || c.replace(/^card\d+-/, ""), manufacturer: e.manufacturer || "", year: e.year };
    });
  let installDate = null;
  try {
    const b = fs.statSync("/").birthtimeMs;
    installDate = b > 0 ? new Date(b).toISOString() : null;
  } catch {
    /* unknown */
  }
  if (!installDate && exists("/var/log/installer")) installDate = fs.statSync("/var/log/installer").mtime.toISOString();
  const tz = (await out("timedatectl", ["show", "-p", "Timezone", "--value"])).trim() || readTrim("/etc/timezone") || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const btime = P.parseProcStat(readText("/proc/stat")).btime;
  const sb = which("mokutil") ? P.parseSbState((await run("mokutil", ["--sb-state"])).stdout) : null;
  const virt = (await out("systemd-detect-virt")).trim();
  return {
    hostname: os.hostname(),
    manufacturer: dmi("sys_vendor") || (virt && virt !== "none" ? virt.toUpperCase() : ""),
    model: dmi("product_name") || (virt && virt !== "none" ? "Virtual machine" : "Computer"),
    osCaption: osr.PRETTY_NAME || "Linux",
    displayVersion: osr.VERSION_ID || "",
    osId: osr.ID || "",
    build: os.release(),
    kernel: os.release(),
    arch: os.arch() === "x64" ? "x86_64" : os.arch(),
    partOfDomain: false,
    domain: "",
    workgroup: "",
    virtualization: virt && virt !== "none" ? virt : "",
    user: userName(),
    elevated: elevated(),
    lastBoot: btime ? new Date(btime * 1000).toISOString() : null,
    installDate,
    firmware: exists("/sys/firmware/efi") ? "UEFI" : "BIOS",
    secureBoot: sb ?? secureBootState(),
    timezone: tz,
    cpus: [{ name: cpu.name, cores: cpu.cores, threads: cpu.threads, maxClock: Math.round(maxMhz), l2: cache(2), l3: cache(3), virtualization: cpu.virtualization }],
    hypervisor: cpu.hypervisor,
    board: [dmi("board_vendor"), dmi("board_name")].filter(Boolean).join(" "),
    biosVendor: dmi("bios_vendor"),
    biosVersion: dmi("bios_version"),
    biosDate: dmi("bios_date") ? new Date(dmi("bios_date").replace(/(\d+)\/(\d+)\/(\d+)/, "$3-$1-$2")).toISOString() : null,
    serial: dmi("product_serial") || "(root only)",
    systemType: `${os.arch() === "x64" ? "x86_64" : os.arch()} · Linux ${os.release()}`,
    totalMemory: mem.memTotal,
    memory: [],
    slotsTotal: 0,
    gpus,
    monitors,
  };
}

async function failedUnits() {
  return (await json("systemctl", ["list-units", "--failed", "--no-legend", "-o", "json"])) || [];
}

async function pendingUpdates() {
  const txt = readText("/var/lib/update-notifier/updates-available");
  const m = /(\d+) updates? can be applied/.exec(txt);
  const s = /(\d+) of these updates? (?:is a|are) (?:standard )?security/.exec(txt);
  if (m) return { count: Number(m[1]), security: s ? Number(s[1]) : 0, source: "update-notifier" };
  if (!which("apt")) return null;
  const list = P.parseAptUpgradable(await out("apt", ["list", "--upgradable"], { timeout: 30000 }));
  return { count: list.length, security: list.filter((x) => x.security).length, list, source: "apt" };
}

async function firewallState() {
  const list = [];
  if (which("ufw") || exists("/etc/ufw/ufw.conf")) {
    const st = elevated() ? P.parseUfw((await run("ufw", ["status", "verbose"])).stdout) : null;
    const conf = P.parseKeyValue(readText("/etc/ufw/ufw.conf"));
    const def = P.parseKeyValue(readText("/etc/default/ufw"));
    list.push({ name: "ufw", enabled: st ? st.enabled : /yes/i.test(conf.ENABLED || ""), inbound: st?.inbound || (def.DEFAULT_INPUT_POLICY || "").toLowerCase(), outbound: st?.outbound || (def.DEFAULT_OUTPUT_POLICY || "").toLowerCase(), rules: st?.rules || null });
  }
  if (which("firewall-cmd")) {
    const r = await run("firewall-cmd", ["--state"]);
    list.push({ name: "firewalld", enabled: r.stdout.trim() === "running", inbound: (await out("firewall-cmd", ["--get-default-zone"])).trim(), outbound: "accept", rules: null });
  }
  return list;
}

async function health() {
  const checks = [];
  const failed = await failedUnits();
  checks.push({ id: "services", name: "systemd units", state: failed.length ? "bad" : "ok", detail: failed.length ? `${failed.length} failed: ${failed.slice(0, 3).map((u) => u.unit).join(", ")}` : "No failed units" });
  const full = volumes().filter((v) => v.total && v.free / v.total < 0.1);
  checks.push({ id: "space", name: "Free disk space", state: full.length ? (full.some((v) => v.free / v.total < 0.03) ? "bad" : "warn") : "ok", detail: full.length ? full.map((v) => `${v.mount} ${Math.round((1 - v.free / v.total) * 100)}% full`).join(" · ") : "All volumes have >10 % free" });
  const reboot = exists("/var/run/reboot-required") || exists("/run/reboot-required");
  checks.push({ id: "reboot", name: "Restart pending", state: reboot ? "warn" : "ok", detail: reboot ? readTrim("/run/reboot-required.pkgs").split("\n").slice(0, 3).join(", ") || "A restart is required to finish updates" : "No restart required" });
  const errs = P.parseJournal(await out("journalctl", ["-p", "0..3", "--since", "-24h", "-o", "json", "-n", "1000", "--no-pager"], { timeout: 20000 }));
  const crit = errs.filter((e) => e.level === 1).length;
  checks.push({ id: "events", name: "Journal errors (24 h)", state: crit ? "bad" : errs.length > 50 ? "warn" : "ok", detail: `${crit} critical · ${errs.length - crit} errors` });
  const fw = await firewallState();
  checks.push({ id: "firewall", name: "Firewall", state: !fw.length ? "warn" : fw.some((f) => f.enabled) ? "ok" : "warn", detail: fw.length ? fw.map((f) => `${f.name} ${f.enabled ? "on" : "off"}`).join(" · ") : "No firewall front-end installed (ufw / firewalld)" });
  const upd = await pendingUpdates().catch(() => null);
  checks.push({ id: "updates", name: "Software updates", state: !upd ? "warn" : upd.security ? "bad" : upd.count > 20 ? "warn" : "ok", detail: upd ? `${upd.count} pending${upd.security ? ` · ${upd.security} security` : ""}` : "Package manager not detected" });
  const pci = await pciDevices().catch(() => []);
  const noDrv = pci.filter((d) => d.problem);
  checks.push({ id: "devices", name: "Devices without driver", state: noDrv.length ? "warn" : "ok", detail: noDrv.length ? noDrv.slice(0, 3).map((d) => d.name).join(", ") : `${pci.length} PCI devices bound` });
  const aa = readTrim("/sys/module/apparmor/parameters/enabled");
  const se = which("getenforce") ? (await out("getenforce")).trim() : "";
  checks.push({ id: "defender", name: "Mandatory access control", state: aa === "Y" || /Enforcing/i.test(se) ? "ok" : "warn", detail: aa === "Y" ? "AppArmor enabled" : se ? `SELinux ${se}` : "Neither AppArmor nor SELinux is active" });
  return checks;
}

// ───────────────────────────── disks ─────────────────────────────

async function disksModule() {
  const lsblk = await json("lsblk", ["-J", "-O", "-b"], { timeout: 20000 });
  const smart = {};
  if (which("smartctl") && lsblk) {
    for (const d of lsblk.blockdevices || []) {
      if (d.type !== "disk" || /^(loop|ram|zram)/.test(d.name)) continue;
      const r = await run("smartctl", ["-j", "-a", `/dev/${d.name}`], { timeout: 15000 });
      try {
        smart[d.name] = P.mapSmart(JSON.parse(r.stdout));
      } catch {
        /* needs root */
      }
    }
  }
  const { disks, partitions } = P.mapLsblk(lsblk || {}, smart);
  const fm = await json("findmnt", ["-J", "-b", "-o", "SOURCE,TARGET,FSTYPE,SIZE,AVAIL,USED,LABEL,OPTIONS", "--real"]);
  const vols = P.mapFindmnt(fm).filter((v) => !/^(squashfs|tmpfs|overlay|nsfs)$/.test(v.fs));
  return { disks, partitions, volumes: vols, smart: !!which("smartctl"), lsblk: !!lsblk };
}

// ───────────────────────────── services ─────────────────────────────

const SHOW_PROPS = "Id,Description,LoadState,ActiveState,SubState,UnitFileState,MainPID,User,DynamicUser,FragmentPath,ExecStart,Type,CanStop,Restart";
async function services() {
  const units = (await json("systemctl", ["list-units", "--type=service", "--all", "--no-legend", "-o", "json"])) || [];
  const files = (await json("systemctl", ["list-unit-files", "--type=service", "--no-legend", "-o", "json"])) || [];
  const names = [...new Set([...units.map((u) => u.unit), ...files.map((f) => f.unit_file)])].filter((n) => n && !/@\.service$/.test(n) && /^[\w@.:\\-]+\.service$/.test(n));
  const rows = [];
  for (let i = 0; i < names.length; i += 150) {
    const t = await out("systemctl", ["show", "-p", SHOW_PROPS, "--", ...names.slice(i, i + 150)], { timeout: 30000 });
    rows.push(...P.parseSystemctlShow(t));
  }
  const seen = new Set(); // aliases resolve to the same unit Id
  return rows.filter((o) => o.Id && o.LoadState !== "not-found" && !seen.has(o.Id) && seen.add(o.Id)).map(P.mapService);
}

async function serviceDetails(name) {
  checkUnit(name);
  const o = P.parseSystemctlShow(await out("systemctl", ["show", "-p", "Requires,Wants,Requisite,BindsTo,RequiredBy,WantedBy,Restart,RestartUSec,StartLimitBurst,StartLimitIntervalUSec,FragmentPath", "--", name]))[0] || {};
  const split = (...k) => [...new Set(k.flatMap((x) => String(o[x] || "").split(/\s+/)).filter(Boolean))];
  const unitText = (await run("systemctl", ["cat", "--no-pager", "--", name])).stdout;
  return {
    dependsOn: split("Requires", "Wants", "Requisite", "BindsTo"),
    dependents: split("RequiredBy", "WantedBy"),
    recovery: `Restart=${o.Restart || "no"} · RestartSec=${o.RestartUSec || "—"} · StartLimitBurst=${o.StartLimitBurst || "—"} per ${o.StartLimitIntervalUSec || "—"}`,
    sddl: unitText || o.FragmentPath || "",
  };
}

// ───────────────────────────── users ─────────────────────────────

async function users() {
  const pw = P.parsePasswd(readText("/etc/passwd"));
  const gr = P.parseGroup(readText("/etc/group"));
  const last = which("lastlog") ? P.parseLastlog(await out("lastlog")) : which("lastlog2") ? P.parseLastlog(await out("lastlog2")) : {};
  const defs = P.parseLoginDefs(readText("/etc/login.defs"));
  const uidMin = Number(defs.UID_MIN) || 1000;
  const uidMax = Number(defs.UID_MAX) || 60000;
  const ADMIN = ["sudo", "wheel", "admin"];
  const usersOut = pw.map((u) => {
    const primary = gr.find((g) => g.gid === u.gid);
    const groups = [...new Set([...(primary ? [primary.name] : []), ...gr.filter((g) => g.members.includes(u.name)).map((g) => g.name)])];
    const human = (u.uid >= uidMin && u.uid <= uidMax) || u.uid === 0;
    return { ...u, groups, human, system: !human, admin: u.uid === 0 || groups.some((g) => ADMIN.includes(g)), loginShell: !/(nologin|false|sync|halt|shutdown)$/.test(u.shell), lastLogon: last[u.name] ?? null };
  });
  const sessions = P.parseWho(await out("who"));
  return {
    users: usersOut,
    groups: gr.map((g) => ({ ...g, primaryOf: pw.filter((u) => u.gid === g.gid).map((u) => u.name), system: g.gid < uidMin })),
    sessions,
    policy: Object.fromEntries(["PASS_MAX_DAYS", "PASS_MIN_DAYS", "PASS_WARN_AGE", "UID_MIN", "UID_MAX", "UMASK", "ENCRYPT_METHOD", "LOGIN_RETRIES", "LOGIN_TIMEOUT"].filter((k) => defs[k]).map((k) => [k, defs[k]])),
    adminGroups: ADMIN.filter((a) => gr.some((g) => g.name === a)),
  };
}

// ───────────────────────────── events (journal) ─────────────────────────────

async function eventLogs() {
  const usage = (await out("journalctl", ["--disk-usage"])).match(/take up ([\d.]+\w?)/)?.[1] || "";
  const boots = ((await json("journalctl", ["--list-boots", "-o", "json"])) || []).slice(-5);
  const unitsRunning = ((await json("systemctl", ["list-units", "--type=service", "--state=running", "--no-legend", "-o", "json"])) || []).map((u) => u.unit);
  return [
    { name: "System", label: "All journal entries", usage },
    { name: "Kernel", label: "Kernel ring (-k)" },
    { name: "Current boot", label: "This boot (-b 0)" },
    ...boots.slice(0, -1).reverse().map((b, i) => ({ name: `Boot ${b.index}`, label: `Boot ${b.index}`, first: b.first_entry ? new Date(b.first_entry / 1000).toISOString() : null, idx: i })),
    ...unitsRunning.sort().map((u) => ({ name: `unit/${u}` })),
  ];
}

async function events(a) {
  const log = String(a.log || "System");
  const args = ["-o", "json", "--no-pager", "-r"];
  if (log === "Kernel") args.push("-k");
  else if (log === "Current boot") args.push("-b", "0");
  else if (/^Boot -?\d+$/.test(log)) args.push("-b", log.split(" ")[1]);
  else if (log.startsWith("unit/")) {
    const u = log.slice(5);
    checkUnit(u);
    args.push("-u", u);
  } else if (log !== "System") throw new Error(`Unknown log ${log}`);
  const range = P.LEVEL_RANGE[a.level];
  if (range) args.push("-p", range);
  const hours = Math.min(24 * 365, Math.max(1, Number(a.hours) || 168));
  args.push("--since", `-${hours}h`, "-n", String(Math.min(5000, Math.max(10, Number(a.max) || 500))));
  const r = await run("journalctl", args, { timeout: 30000 });
  if (r.missing) throw new Error("journalctl is not available on this system");
  return P.parseJournal(r.stdout);
}

async function eventSummary() {
  const rows = P.parseJournal(await out("journalctl", ["-p", "0..4", "--since", "-24h", "-o", "json", "-n", "5000", "--no-pager"], { timeout: 30000 }));
  return P.summarizeEvents(rows);
}

// ───────────────────────────── tasks (timers + cron) ─────────────────────────────

async function tasks() {
  const timers = P.mapTimers((await json("systemctl", ["list-timers", "--all", "--no-legend", "-o", "json"])) || []);
  const userTimers = P.mapTimers((await json("systemctl", ["--user", "list-timers", "--all", "--no-legend", "-o", "json"])) || []).map((t) => ({ ...t, source: "systemd --user", user: true }));
  const all = [...timers, ...userTimers];
  if (all.length) {
    const t = await out("systemctl", ["show", "-p", "Id,ActiveState,UnitFileState,Description,TimersCalendar,TimersMonotonic,LastTriggerUSec,Result", "--", ...timers.map((x) => x.unit)]);
    const info = new Map(P.parseSystemctlShow(t).map((o) => [o.Id, o]));
    for (const x of all) {
      const o = info.get(x.unit) || {};
      x.state = o.ActiveState === "active" ? "Ready" : o.UnitFileState === "disabled" ? "Disabled" : "Inactive";
      x.description = o.Description || "";
      x.schedule = (/OnCalendar=([^;]+)/.exec(o.TimersCalendar || "") || [])[1]?.trim() || (o.TimersMonotonic || "").replace(/[{}]/g, "").split(";")[0].trim() || "";
      x.result = o.Result || "";
      x.enabled = o.UnitFileState || "";
    }
  }
  const cron = [];
  const mine = await run("crontab", ["-l"]);
  if (mine.code === 0) cron.push(...P.parseCrontab(mine.stdout, `crontab (${userName()})`).map((c) => ({ ...c, user: userName(), editable: true })));
  cron.push(...P.parseCrontab(readText("/etc/crontab"), "/etc/crontab", true));
  for (const f of ls("/etc/cron.d")) if (!f.startsWith(".")) cron.push(...P.parseCrontab(readText(`/etc/cron.d/${f}`), `/etc/cron.d/${f}`, true));
  for (const per of ["hourly", "daily", "weekly", "monthly"]) for (const f of ls(`/etc/cron.${per}`)) if (!f.startsWith(".") && f !== "placeholder") cron.push({ kind: "cron", name: f, schedule: `@${per}`, command: `/etc/cron.${per}/${f}`, source: `/etc/cron.${per}`, user: "root" });
  return { timers: all, cron, cronInstalled: !mine.missing };
}

// ───────────────────────────── config ─────────────────────────────

async function config() {
  const host = P.parseColonBlock(await out("hostnamectl", ["status"]));
  const td = P.parseKeyValue(await out("timedatectl", ["show"]));
  const loc = P.parseColonBlock(await out("localectl", ["status"]));
  const envSys = P.parseKeyValue(readText("/etc/environment"));
  const env = [
    ...Object.entries(envSys).map(([name, value]) => ({ scope: "System", name, value })),
    ...Object.entries(process.env)
      .filter(([k]) => !/(KEY|TOKEN|SECRET|PASS)/i.test(k))
      .map(([name, value]) => ({ scope: "Session", name, value })),
  ];
  const tzs = (await out("timedatectl", ["list-timezones"])).split("\n").filter(Boolean);
  return {
    hostname: os.hostname(),
    staticHostname: host["Static hostname"] || readTrim("/etc/hostname"),
    prettyHostname: host["Pretty hostname"] || "",
    chassis: host.Chassis || "",
    deployment: host.Deployment || "",
    machineId: host["Machine ID"] || readTrim("/etc/machine-id"),
    bootId: host["Boot ID"] || "",
    virtualization: host.Virtualization || "",
    os: host["Operating System"] || "",
    kernel: host.Kernel || os.release(),
    firmware: host["Firmware Version"] || "",
    timezone: td.Timezone || readTrim("/etc/timezone"),
    ntp: td.NTP === "yes",
    ntpSynced: td.NTPSynchronized === "yes",
    canNtp: td.CanNTP === "yes",
    rtcLocal: td.LocalRTC === "yes",
    timeUSec: td.TimeUSec || "",
    locale: loc["System Locale"] || process.env.LANG || "",
    keymap: loc["VC Keymap"] || "",
    x11Layout: loc["X11 Layout"] || "",
    timezones: tzs,
    cmdline: readTrim("/proc/cmdline"),
    uptimeSince: new Date(Date.now() - os.uptime() * 1000).toISOString(),
    swaps: readText("/proc/swaps").split("\n").slice(1).filter(Boolean).map((l) => {
      const [name, type, size, used, prio] = l.split(/\s+/);
      return { name, type, size: Number(size) * 1024, used: Number(used) * 1024, priority: prio };
    }),
    shutdownScheduled: exists("/run/systemd/shutdown/scheduled") ? P.parseKeyValue(readText("/run/systemd/shutdown/scheduled")) : null,
    environment: env,
  };
}

// ───────────────────────────── network ─────────────────────────────

async function network() {
  const addrs = (await json("ip", ["-j", "addr"])) || [];
  const routes = (await json("ip", ["-j", "route"])) || [];
  const routes6 = (await json("ip", ["-j", "-6", "route"])) || [];
  const extra = {};
  for (const a of addrs) {
    const n = a.ifname;
    extra[n] = { virtual: !exists(`/sys/class/net/${n}/device`), wireless: exists(`/sys/class/net/${n}/wireless`) || exists(`/sys/class/net/${n}/phy80211`), speed: Number(readTrim(`/sys/class/net/${n}/speed`)) || 0, driver: linkName(`/sys/class/net/${n}/device/driver`) };
  }
  const adapters = P.mapAdapters(addrs, routes, extra);
  const dns = P.parseResolvConf(readText("/run/systemd/resolve/resolv.conf") || readText("/etc/resolv.conf"));
  adapters.forEach((a) => (a.dns = a.ipv4.length && a.media !== "Loopback" ? dns : []));
  const ssr = await run("ss", ["-tunapH"]);
  let connections = P.parseSs(ssr.stdout);
  if (ssr.missing) connections = [];
  let nm = null;
  if (which("nmcli")) {
    const devs = (await out("nmcli", ["-t", "-f", "DEVICE,TYPE,STATE,CONNECTION", "device"])).split("\n").filter(Boolean).map((l) => {
      const [device, type, state, connection] = l.split(":");
      return { device, type, state, connection };
    });
    const cons = (await out("nmcli", ["-t", "-f", "NAME,UUID,TYPE,DEVICE,AUTOCONNECT", "connection"])).split("\n").filter(Boolean).map((l) => {
      const [name, uuid, type, device, auto] = l.split(":");
      return { name, uuid, type, device, autoconnect: auto === "yes" };
    });
    const nmState = (await out("nmcli", ["-t", "-f", "RUNNING,STATE,CONNECTIVITY", "general"])).trim().split(":");
    nm = { running: nmState[0] === "running", state: nmState[1] || "", connectivity: nmState[2] || "", devices: devs, connections: cons };
    for (const a of adapters) {
      const d = devs.find((x) => x.device === a.name);
      if (d) Object.assign(a, { profile: d.connection, category: d.state, connectivity: nmState[2] || "" });
    }
  }
  return { adapters, connections, routes: [...P.mapRoutes(routes), ...P.mapRoutes(routes6)], firewall: await firewallState(), dns, nm, ssMissing: ssr.missing, proxy: process.env.https_proxy || process.env.HTTPS_PROXY || process.env.http_proxy || "" };
}

async function firewallRules() {
  if (which("ufw")) {
    const r = await run("ufw", ["status", "verbose"]);
    if (r.code === 0) return { tool: "ufw", rules: P.parseUfw(r.stdout).rules };
    return { tool: "ufw", rules: [], note: "Reading ufw rules needs root (ufw status). Run “Load rules (admin)” to read them through pkexec." };
  }
  if (which("firewall-cmd")) {
    const zone = (await out("firewall-cmd", ["--get-default-zone"])).trim();
    const t = P.parseColonBlock(await out("firewall-cmd", ["--list-all"]));
    return { tool: "firewalld", zone, rules: [...(t.services || "").split(/\s+/).filter(Boolean).map((s) => ({ to: s, action: "ALLOW", direction: "IN", from: "Anywhere" })), ...(t.ports || "").split(/\s+/).filter(Boolean).map((s) => ({ to: s, action: "ALLOW", direction: "IN", from: "Anywhere" }))] };
  }
  return { tool: null, rules: [], note: "Neither ufw nor firewalld is installed." };
}

// ───────────────────────────── software ─────────────────────────────

async function software() {
  const pkgs = which("dpkg-query") ? P.parseDpkg(await out("dpkg-query", ["-W", "-f", "${Package}\t${Version}\t${Installed-Size}\t${Status}\t${Section}\t${Maintainer}\t${Architecture}\t${binary:Summary}\n"], { timeout: 30000 })) : [];
  const rpm = !pkgs.length && which("rpm") ? (await out("rpm", ["-qa", "--qf", "%{NAME}\t%{VERSION}-%{RELEASE}\t%{SIZE}\t%{VENDOR}\t%{ARCH}\t%{SUMMARY}\n"], { timeout: 30000 })).split("\n").filter(Boolean).map((l) => {
    const [name, version, size, vendor, arch, summary] = l.split("\t");
    return { name, version, size: Number(size) || 0, publisher: vendor, arch, description: summary, section: "", source: "rpm" };
  }) : [];
  const flatpak = which("flatpak") ? P.parseFlatpak(await out("flatpak", ["list", "--app", "--columns=application,name,version,origin,installation,size"])) : [];
  const snapR = which("snap") ? await run("snap", ["list"], { timeout: 15000 }) : null;
  const snap = snapR && snapR.code === 0 ? P.parseSnap(snapR.stdout) : [];
  const autostart = [];
  const dirs = [[path.join(os.homedir(), ".config/autostart"), "User"], ["/etc/xdg/autostart", "System"]];
  for (const [d, scope] of dirs) {
    for (const f of ls(d).filter((x) => x.endsWith(".desktop"))) {
      const e = P.parseDesktopEntry(readText(path.join(d, f)));
      autostart.push({ name: e.Name || f, command: e.Exec || "", location: path.join(d, f), scope, hidden: e.Hidden === "true" || e["X-GNOME-Autostart-enabled"] === "false", onlyIn: e.OnlyShowIn || "", file: f });
    }
  }
  const upd = await pendingUpdates().catch(() => null);
  return { manager: pkgs.length ? "apt" : rpm.length ? "rpm" : "", packages: pkgs.length ? pkgs : rpm, flatpak, snap, autostart, updates: upd?.list || [], updateCount: upd?.count ?? null, securityCount: upd?.security ?? null, hasFlatpak: !!which("flatpak"), hasSnap: !!which("snap") };
}

// ───────────────────────────── security ─────────────────────────────

async function security() {
  const sysctl = (k) => readTrim(`/proc/sys/${k.replace(/\./g, "/")}`);
  const aaEnabled = readTrim("/sys/module/apparmor/parameters/enabled") === "Y";
  let aaProfiles = null;
  const aaRaw = readText("/sys/kernel/security/apparmor/profiles");
  if (aaRaw) {
    const lines = aaRaw.split("\n").filter(Boolean);
    aaProfiles = { total: lines.length, enforce: lines.filter((l) => /\(enforce\)/.test(l)).length, complain: lines.filter((l) => /\(complain\)/.test(l)).length };
  }
  const selinux = which("getenforce") ? (await out("getenforce")).trim() : "";
  const sb = which("mokutil") ? (await run("mokutil", ["--sb-state"])) : null;
  const secureBoot = sb && !sb.missing ? P.parseSbState(sb.stdout + sb.stderr) : secureBootState();
  const lsblk = await json("lsblk", ["-J", "-o", "NAME,TYPE,FSTYPE,MOUNTPOINTS,SIZE", "-b"]);
  const luks = [];
  const crypt = [];
  const walk = (list, parent) => {
    for (const d of list || []) {
      if (d.fstype === "crypto_LUKS") luks.push({ device: `/dev/${d.name}`, size: Number(d.size) || 0, opened: (d.children || []).some((c) => c.type === "crypt") });
      if (d.type === "crypt") crypt.push({ name: d.name, parent, mounts: (d.mountpoints || []).filter(Boolean) });
      walk(d.children, d.name);
    }
  };
  walk(lsblk?.blockdevices);
  const rootEncrypted = crypt.some((c) => c.mounts.includes("/")) || (await out("findmnt", ["-n", "-o", "SOURCE", "/"])).includes("/dev/mapper/");
  const sshd = P.parseKeyValue(readText("/etc/ssh/sshd_config").replace(/^\s*(\w+)\s+/gm, "$1="));
  const sshActive = (await run("systemctl", ["is-active", "ssh.service", "sshd.service"])).stdout.split("\n").includes("active");
  const autoUpd = P.parseKeyValue(readText("/etc/apt/apt.conf.d/20auto-upgrades").replace(/^\s*([\w:]+)\s+"?(\d)"?;?/gm, "$1=$2"));
  const upd = await pendingUpdates().catch(() => null);
  return {
    elevated: elevated(),
    firewall: await firewallState(),
    apparmor: { enabled: aaEnabled, profiles: aaProfiles, installed: !!which("aa-status") || exists("/sys/module/apparmor") },
    selinux,
    secureBoot,
    secureBootSource: sb && !sb.missing ? "mokutil" : "efivars",
    uefi: exists("/sys/firmware/efi"),
    lockdown: (readTrim("/sys/kernel/security/lockdown").match(/\[(\w+)\]/) || [])[1] || "",
    tpm: exists("/sys/class/tpm/tpm0") ? { present: true, version: readTrim("/sys/class/tpm/tpm0/tpm_version_major") || "" } : { present: false },
    luks,
    rootEncrypted,
    aslr: sysctl("kernel.randomize_va_space"),
    kptrRestrict: sysctl("kernel.kptr_restrict"),
    dmesgRestrict: sysctl("kernel.dmesg_restrict"),
    ptraceScope: sysctl("kernel.yama.ptrace_scope"),
    unprivUserns: sysctl("kernel.unprivileged_userns_clone") || sysctl("user.max_user_namespaces"),
    ssh: { active: sshActive, permitRootLogin: sshd.PermitRootLogin || "prohibit-password (default)", passwordAuth: sshd.PasswordAuthentication || "yes (default)" },
    autoUpdates: autoUpd["APT::Periodic::Unattended-Upgrade"] === "1",
    updates: upd ? { count: upd.count, security: upd.security } : null,
    rebootRequired: exists("/run/reboot-required"),
  };
}

// ───────────────────────────── power ─────────────────────────────

async function power() {
  const supplies = ls("/sys/class/power_supply").map((n) => P.mapPowerSupply(n, readText(`/sys/class/power_supply/${n}/uevent`)));
  const batteries = supplies.filter((s) => s.type === "Battery");
  const ac = supplies.find((s) => s.type === "Mains" || s.type === "USB");
  const hasPpd = !!which("powerprofilesctl");
  const profiles = hasPpd ? P.parsePowerProfiles(await out("powerprofilesctl", ["list"])) : [];
  const inhibitors = P.parseInhibitors(await out("systemd-inhibit", ["--list", "--no-pager"]));
  const logind = P.parseKeyValue(readText("/etc/systemd/logind.conf"));
  for (const f of ls("/etc/systemd/logind.conf.d")) Object.assign(logind, P.parseKeyValue(readText(`/etc/systemd/logind.conf.d/${f}`)));
  const swap = readText("/proc/swaps").split("\n").slice(1).filter(Boolean);
  return {
    batteries,
    onAC: ac ? ac.online : batteries.length ? !batteries.some((b) => /Discharging/i.test(b.status)) : null,
    profiles,
    hasProfiles: hasPpd,
    governor: readTrim("/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor"),
    governors: readTrim("/sys/devices/system/cpu/cpu0/cpufreq/scaling_available_governors"),
    epp: readTrim("/sys/devices/system/cpu/cpu0/cpufreq/energy_performance_preference"),
    sleepStates: readTrim("/sys/power/state"),
    memSleep: readTrim("/sys/power/mem_sleep"),
    disk: readTrim("/sys/power/disk"),
    hibernateSwap: swap.length > 0,
    lid: { ac: logind.HandleLidSwitchExternalPower || logind.HandleLidSwitch || "suspend (default)", dc: logind.HandleLidSwitch || "suspend (default)", docked: logind.HandleLidSwitchDocked || "ignore (default)" },
    powerKey: logind.HandlePowerKey || "poweroff (default)",
    idleAction: `${logind.IdleAction || "ignore"}${logind.IdleActionSec ? ` after ${logind.IdleActionSec}` : ""}`,
    inhibitors,
  };
}

// ───────────────────────────── storage analyzer (port of storage.rs) ─────────────────────────────

function walkFactory(deadline) {
  const w = { deadline, files: 0, dirs: 0, errors: 0, truncated: false, largest: [], ext: new Map(), dev: null };
  const note = (p, len, mtime) => {
    const base = path.basename(p);
    const i = base.lastIndexOf(".");
    const ext = i > 0 ? base.slice(i + 1).toLowerCase() : "(none)";
    const e = w.ext.get(ext) || [0, 0];
    e[0] += len;
    e[1]++;
    w.ext.set(ext, e);
    if (w.largest.length < 60 || len > w.largest[w.largest.length - 1][0]) {
      w.largest.push([len, p, mtime]);
      w.largest.sort((a, b) => b[0] - a[0]);
      w.largest.length = Math.min(60, w.largest.length);
    }
  };
  const size = (p) => {
    let total = 0;
    let count = 0;
    let entries;
    try {
      entries = fs.readdirSync(p, { withFileTypes: true });
    } catch {
      w.errors++;
      return [0, 0];
    }
    w.dirs++;
    for (const e of entries) {
      if (Date.now() > w.deadline) {
        w.truncated = true;
        break;
      }
      if (e.isSymbolicLink()) continue; // never follow links
      const full = path.join(p, e.name);
      if (e.isDirectory()) {
        let st;
        try {
          st = fs.lstatSync(full);
        } catch {
          w.errors++;
          continue;
        }
        if (w.dev !== null && st.dev !== w.dev) continue; // stay on one file system (skip /proc, /sys, mounts)
        const [s, c] = size(full);
        total += s;
        count += c;
      } else if (e.isFile()) {
        let st;
        try {
          st = fs.lstatSync(full);
        } catch {
          w.errors++;
          continue;
        }
        total += st.size;
        count++;
        w.files++;
        note(full, st.size, Math.floor(st.mtimeMs / 1000));
      }
    }
    return [total, count];
  };
  return { w, size, note };
}

function storageScan(root, budget) {
  root = String(root || "/");
  if (!path.isAbsolute(root)) throw new Error("Enter an absolute path, e.g. /home");
  let st;
  try {
    st = fs.statSync(root);
  } catch (e) {
    throw new Error(`Cannot open ${root}: ${e.message}`);
  }
  if (!st.isDirectory()) throw new Error("Path is not a folder");
  const start = Date.now();
  const { w, size, note } = walkFactory(start + Math.min(300, Math.max(3, Number(budget) || 25)) * 1000);
  w.dev = st.dev;
  const children = [];
  for (const e of fs.readdirSync(root, { withFileTypes: true })) {
    const full = path.join(root, e.name);
    if (e.isSymbolicLink()) {
      children.push({ name: e.name, path: full, dir: true, size: 0, items: 0, link: true });
      continue;
    }
    let s;
    try {
      s = fs.lstatSync(full);
    } catch {
      w.errors++;
      continue;
    }
    if (e.isDirectory()) {
      if (s.dev !== st.dev) {
        children.push({ name: e.name, path: full, dir: true, size: 0, items: 0, link: true, mount: true });
        continue;
      }
      const [sz, c] = size(full);
      children.push({ name: e.name, path: full, dir: true, size: sz, items: c });
    } else if (e.isFile()) {
      w.files++;
      note(full, s.size, Math.floor(s.mtimeMs / 1000));
      children.push({ name: e.name, path: full, dir: false, size: s.size, items: 1 });
    }
  }
  children.sort((a, b) => b.size - a.size);
  const ext = [...w.ext].map(([k, v]) => ({ ext: k, size: v[0], count: v[1] })).sort((a, b) => b.size - a.size).slice(0, 16);
  return { root, total: children.reduce((a, c) => a + c.size, 0), files: w.files, dirs: w.dirs, errors: w.errors, truncated: w.truncated, elapsedMs: Date.now() - start, children, largest: w.largest.map(([s, p, m]) => ({ size: s, path: p, modified: m })), extensions: ext };
}

function cleanupCandidates() {
  const home = os.homedir();
  const items = [
    ["User cache (~/.cache)", path.join(home, ".cache"), ""],
    ["Thumbnail cache", path.join(home, ".cache/thumbnails"), "storage.clean_thumbs"],
    ["Trash", path.join(home, ".local/share/Trash"), "storage.empty_recycle"],
    ["Temporary files (/tmp, yours, > 24 h)", "/tmp", "storage.clean_temp"],
    ["APT package cache", "/var/cache/apt/archives", ""],
    ["System journal", "/var/log/journal", ""],
    ["Crash reports", "/var/crash", ""],
    ["Flatpak (user)", path.join(home, ".local/share/flatpak"), ""],
    ["Downloads folder", path.join(home, "Downloads"), ""],
  ];
  const res = [];
  for (const [label, p, action] of items) {
    if (!exists(p)) continue;
    const { w, size } = walkFactory(Date.now() + 3000);
    try {
      w.dev = fs.statSync(p).dev;
    } catch {
      continue;
    }
    const [s, c] = size(p);
    res.push({ label, path: p, size: s, files: c, partial: w.truncated || w.errors > 0, action });
  }
  return res;
}

function rmContents(dir, filter = () => true) {
  let n = 0;
  let bytes = 0;
  for (const e of ls(dir)) {
    const p = path.join(dir, e);
    let st;
    try {
      st = fs.lstatSync(p);
    } catch {
      continue;
    }
    if (!filter(st, p)) continue;
    try {
      const sz = st.isDirectory() ? 0 : st.size;
      fs.rmSync(p, { recursive: true, force: true });
      n++;
      bytes += sz;
    } catch {
      /* in use / not ours */
    }
  }
  return { n, bytes };
}

// ───────────────────────────── remote ─────────────────────────────

function probePort(host, port, timeout = 1500) {
  return new Promise((resolve) => {
    const s = net.connect({ host, port, timeout });
    const done = (ok) => {
      s.destroy();
      resolve(ok);
    };
    s.on("connect", () => done(true));
    s.on("timeout", () => done(false));
    s.on("error", () => done(false));
  });
}
const checkHost = (h) => {
  if (!/^[A-Za-z0-9.:-]{1,253}$/.test(String(h || "")) || String(h).startsWith("-")) throw new Error("Invalid host name");
};
async function remoteProbe(host) {
  checkHost(host);
  const dnsr = await require("dns").promises.lookup(host).catch(() => null);
  const ping = await run("ping", ["-c", "1", "-W", "2", host], { timeout: 5000 });
  const ports = { ssh: 22, http: 80, https: 443, smb: 445, rdp: 3389, vnc: 5900, cockpit: 9090 };
  const res = Object.fromEntries(await Promise.all(Object.entries(ports).map(async ([k, p]) => [k, await probePort(host, p)])));
  const ms = /time=([\d.]+)/.exec(ping.stdout)?.[1];
  return { host, ip: dnsr?.address || "", ping: ping.code === 0, rtt: ms ? Number(ms) : null, pingMissing: ping.missing, ...res, checked: new Date().toISOString() };
}

// ───────────────────────────── audit + data folder ─────────────────────────────

const dataDir = (ctx) => path.join(ctx.userData || path.join(os.homedir(), ".config", "glassai-desktop"), "bridge");
function audit(ctx, action, args, result, admin) {
  try {
    fs.mkdirSync(dataDir(ctx), { recursive: true });
    const safe = { ...args };
    for (const [k, v] of Object.entries(safe)) if (typeof v === "string" && v.length > 120) safe[k] = `${v.slice(0, 120)}…`;
    fs.appendFileSync(path.join(dataDir(ctx), "audit.log"), `${JSON.stringify({ ts: Math.floor(Date.now() / 1000), action, args: safe, ok: !!result.ok, message: result.message || "", elevated: !!admin || elevated(), user: userName() })}\n`);
  } catch {
    /* never block the action */
  }
}
function readAudit(ctx, limit) {
  const rows = [];
  for (const l of readText(path.join(dataDir(ctx), "audit.log")).split("\n")) {
    try {
      if (l.trim()) rows.push(JSON.parse(l));
    } catch {
      /* skip */
    }
  }
  return rows.reverse().slice(0, limit);
}

// ───────────────────────────── actions ─────────────────────────────

function checkUnit(n) {
  if (!/^[\w@.:\\-]+\.(service|timer|socket|target|mount|path)$/.test(String(n || "")) || String(n).startsWith("-")) throw new Error(`Invalid unit name: ${n}`);
}
const checkName = (n, what = "name") => {
  if (!/^[a-z_][a-z0-9_.-]*\$?$/i.test(String(n || "")) || String(n).length > 64) throw new Error(`Invalid ${what}: ${n}`);
};
const checkPkg = (n) => {
  if (!/^[a-z0-9][a-z0-9+.:-]*$/.test(String(n || ""))) throw new Error(`Invalid package name: ${n}`);
};

/** Run a privileged command through pkexec (directly when already root). */
async function admin(cmd, args, opts = {}) {
  if (elevated()) return run(cmd, args, opts);
  if (!which("pkexec")) return { code: -1, stdout: "", stderr: "pkexec is not installed — install policykit-1 (polkit) to make system changes", missing: true };
  const exe = which(cmd) || cmd;
  return run("pkexec", [exe, ...args], { timeout: 120000, ...opts });
}
function result(r, okMsg) {
  if (r.code === 0) return { ok: true, message: okMsg, output: (r.stdout || "").slice(-2000) };
  if (r.code === 126) return { ok: false, message: "Authentication was cancelled — nothing was changed" };
  if (r.code === 127 && !r.missing) return { ok: false, message: "Not authorized (polkit refused the request)" };
  return { ok: false, message: (r.stderr || r.stdout || `exit ${r.code}`).split("\n").slice(-3).join(" ").slice(0, 400) };
}

const ACTIONS = {
  async "service.start"(a) { checkUnit(a.name); return [true, result(await admin("systemctl", ["start", "--", a.name]), `${a.name} started`)]; },
  async "service.stop"(a) { checkUnit(a.name); return [true, result(await admin("systemctl", ["stop", "--", a.name]), `${a.name} stopped`)]; },
  async "service.restart"(a) { checkUnit(a.name); return [true, result(await admin("systemctl", ["restart", "--", a.name]), `${a.name} restarted`)]; },
  async "service.startup"(a) {
    checkUnit(a.name);
    const mode = { auto: "enable", enable: "enable", demand: "disable", disable: "disable", disabled: "disable", mask: "mask", unmask: "unmask" }[a.mode];
    if (!mode) throw new Error(`Unknown startup mode ${a.mode}`);
    return [true, result(await admin("systemctl", [mode, "--", a.name]), `${a.name}: ${mode}d`)];
  },
  async "device.rescan"() { return [true, result(await admin("tee", ["/sys/bus/pci/rescan"], { input: "1\n" }), "PCI bus rescanned")]; },
  async "task.run"(a) { checkUnit(a.name); return [true, result(await admin("systemctl", ["start", "--", a.name]), `${a.name} started`)]; },
  async "task.enable"(a) { checkUnit(a.name); return [true, result(await admin("systemctl", ["enable", "--now", "--", a.name]), `${a.name} enabled`)]; },
  async "task.disable"(a) { checkUnit(a.name); return [true, result(await admin("systemctl", ["disable", "--now", "--", a.name]), `${a.name} disabled`)]; },
  async "user.lock"(a) { checkName(a.name, "user"); return [true, result(await admin("usermod", ["-L", "--", a.name]), `Password of ${a.name} locked`)]; },
  async "user.unlock"(a) { checkName(a.name, "user"); return [true, result(await admin("usermod", ["-U", "--", a.name]), `Password of ${a.name} unlocked`)]; },
  async "group.add"(a) { checkName(a.member, "user"); checkName(a.group, "group"); return [true, result(await admin("gpasswd", ["-a", a.member, a.group]), `${a.member} added to ${a.group}`)]; },
  async "group.remove"(a) { checkName(a.member, "user"); checkName(a.group, "group"); return [true, result(await admin("gpasswd", ["-d", a.member, a.group]), `${a.member} removed from ${a.group}`)]; },
  async "adapter.up"(a) {
    checkName(a.name, "interface");
    if (which("nmcli")) return [false, result(await run("nmcli", ["device", "connect", a.name], { timeout: 30000 }), `${a.name} connected`)];
    return [true, result(await admin("ip", ["link", "set", "dev", a.name, "up"]), `${a.name} up`)];
  },
  async "adapter.down"(a) {
    checkName(a.name, "interface");
    if (which("nmcli")) return [false, result(await run("nmcli", ["device", "disconnect", a.name], { timeout: 30000 }), `${a.name} disconnected`)];
    return [true, result(await admin("ip", ["link", "set", "dev", a.name, "down"]), `${a.name} down`)];
  },
  async "network.flushdns"() {
    const r = await run("resolvectl", ["flush-caches"]);
    if (r.code === 0 || r.missing) return [false, r.missing ? { ok: false, message: "systemd-resolved (resolvectl) is not available" } : result(r, "DNS cache flushed")];
    return [true, result(await admin("resolvectl", ["flush-caches"]), "DNS cache flushed")];
  },
  async "firewall.enable"() { return [true, result(await admin("ufw", ["--force", "enable"]), "ufw enabled")]; },
  async "firewall.rules"() {
    const r = await admin("ufw", ["status", "verbose"]);
    const res = result(r, "Rules read");
    if (res.ok) res.rules = P.parseUfw(r.stdout).rules;
    return [true, res];
  },
  async "power.profile"(a) {
    if (!/^[\w-]+$/.test(String(a.profile || ""))) throw new Error("Invalid profile");
    return [false, result(await run("powerprofilesctl", ["set", a.profile]), `Power profile: ${a.profile}`)];
  },
  async "config.hostname"(a) {
    if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,62}$/.test(String(a.name || ""))) throw new Error("Host names use letters, digits and - (max 63)");
    return [true, result(await admin("hostnamectl", ["set-hostname", a.name]), `Host name set to ${a.name}`)];
  },
  async "config.timezone"(a) {
    if (!/^[A-Za-z0-9_+\/-]{1,64}$/.test(String(a.tz || "")) || String(a.tz).includes("..")) throw new Error("Invalid time zone");
    return [true, result(await admin("timedatectl", ["set-timezone", a.tz]), `Time zone set to ${a.tz}`)];
  },
  async "config.ntp"(a) { const on = a.state === "on"; return [true, result(await admin("timedatectl", ["set-ntp", on ? "true" : "false"]), `Network time ${on ? "enabled" : "disabled"}`)]; },
  async "system.restart"() { return [true, result(await admin("shutdown", ["-r", "+2", "Restart scheduled by Bridge (GlassAI)"]), "Restart scheduled in 2 minutes")]; },
  async "system.abort"() { return [true, result(await admin("shutdown", ["-c"]), "Scheduled restart cancelled")]; },
  async "software.remove"(a) {
    if (a.source === "flatpak") {
      if (!/^[\w.-]+$/.test(String(a.name || ""))) throw new Error("Invalid application id");
      return [false, result(await run("flatpak", ["uninstall", "-y", "--noninteractive", a.name], { timeout: 300000 }), `${a.name} removed`)];
    }
    if (a.source === "snap") {
      checkPkg(a.name);
      return [true, result(await admin("snap", ["remove", a.name], { timeout: 300000 }), `${a.name} removed`)];
    }
    checkPkg(a.name);
    return [true, result(await admin("apt-get", ["remove", "-y", "--", a.name], { timeout: 600000, env: { DEBIAN_FRONTEND: "noninteractive" } }), `${a.name} removed`)];
  },
  async "storage.clean_temp"() {
    const uid = process.getuid?.();
    const cut = Date.now() - 24 * 3600e3;
    const r = rmContents("/tmp", (st) => st.uid === uid && st.mtimeMs < cut);
    return [false, { ok: true, message: `${r.n} item(s) removed from /tmp` }];
  },
  async "storage.clean_thumbs"() {
    const r = rmContents(path.join(os.homedir(), ".cache/thumbnails"));
    return [false, { ok: true, message: `Thumbnail cache cleared (${r.n} folder(s))` }];
  },
  async "storage.empty_recycle"() {
    const base = path.join(os.homedir(), ".local/share/Trash");
    const a = rmContents(path.join(base, "files"));
    rmContents(path.join(base, "info"));
    return [false, { ok: true, message: `Trash emptied (${a.n} item(s))` }];
  },
};

async function action(ctx, kind, args) {
  const fn = Object.prototype.hasOwnProperty.call(ACTIONS, kind) ? ACTIONS[kind] : null;
  if (!fn) throw new Error(`This action is not available on Linux: ${kind}`);
  let res;
  let isAdmin = false;
  try {
    [isAdmin, res] = await fn(args || {}, ctx);
  } catch (e) {
    res = { ok: false, message: e.message };
  }
  audit(ctx, kind, args || {}, res, isAdmin && res.ok);
  return res;
}

// ───────────────────────────── launch (GlassAI apps instead of .msc consoles) ─────────────────────────────

const LAUNCH = { taskmgr: "muster", resmon: "binnacle", perfmon: "binnacle", msinfo32: "navarch", sysdm: "navarch", devmgmt: "bosun", regedit: "logbook", logbook: "logbook", muster: "muster", binnacle: "binnacle", navarch: "navarch", bosun: "bosun", settings: "settings", files: "files", agent: "agent" };

// ───────────────────────────── commands ─────────────────────────────

const QUERIES = {
  overview: () => overview(),
  health: () => health(),
  devices: () => devices(),
  device_details: (a) => deviceDetails(a.id),
  drivers: () => drivers(),
  async driver_updates() {
    if (!which("fwupdmgr")) throw new Error("fwupd (fwupdmgr) is not installed — firmware updates are unavailable");
    const r = await run("fwupdmgr", ["get-updates", "--json"], { timeout: 120000 });
    let j = null;
    try {
      j = JSON.parse(r.stdout);
    } catch {
      /* no updates prints text */
    }
    return (j?.Devices || []).flatMap((d) => (d.Releases || []).map((rel) => ({ title: `${d.Name} ${rel.Version}`, model: d.Vendor || "", size: rel.Size || 0 })));
  },
  disks: () => disksModule(),
  services: () => services(),
  service_details: (a) => serviceDetails(a.name),
  users: () => users(),
  event_logs: () => eventLogs(),
  events: (a) => events(a),
  event_summary: () => eventSummary(),
  tasks: () => tasks(),
  config: () => config(),
  network: () => network(),
  firewall_rules: () => firewallRules(),
  software: () => software(),
  security: () => security(),
  power: () => power(),
  remote_probe: (a) => remoteProbe(a.host),
};

const commands = {
  async app_info(_a, ctx) {
    return { name: "Bridge Computer Management", version: "glassai", elevated: elevated(), windows: false, linux: true, dataDir: dataDir(ctx), user: userName(), pkexec: !!which("pkexec"), hostname: os.hostname() };
  },
  live: (a, ctx) => sample(ctx.id || "bridge", Math.min(200, Number(a.top) || 40)),
  volumes: () => volumes(),
  async query(a) {
    const fn = Object.prototype.hasOwnProperty.call(QUERIES, a.module) ? QUERIES[a.module] : null;
    if (!fn) throw new Error(`Not available on Linux: ${a.module}`);
    return fn(a.args || {});
  },
  action: (a, ctx) => action(ctx, String(a.kind), a.args || {}),
  storage_scan: (a) => storageScan(a.path, a.budget),
  cleanup_candidates: () => cleanupCandidates(),
  audit_log: (_a, ctx) => readAudit(ctx, 500),
  registry_backups: () => [],
  save_report(a, ctx) {
    const dir = exists(path.join(os.homedir(), "Documents")) ? path.join(os.homedir(), "Documents", "Bridge Reports") : path.join(dataDir(ctx), "reports");
    fs.mkdirSync(dir, { recursive: true });
    const name = String(a.name || "report.txt").replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 120) || "report.txt";
    const p = path.join(dir, name);
    fs.writeFileSync(p, String(a.content ?? ""));
    return p;
  },
  async open_data_folder(a, ctx) {
    const d = dataDir(ctx);
    fs.mkdirSync(d, { recursive: true });
    const { shell } = require("electron");
    const err = await shell.openPath(d);
    if (err) throw new Error(err);
  },
  async launch(a, ctx) {
    const target = LAUNCH[a.tool];
    if (!target) throw new Error(`“${a.tool}” has no Linux / GlassAI counterpart`);
    ctx.openApp(target);
  },
  relaunch_elevated() {
    throw new Error("Bridge does not run as root on GlassAI: each system change asks for authentication through pkexec (polkit) when you apply it.");
  },
  remote_hosts(a, ctx) {
    const file = path.join(dataDir(ctx), "remote-hosts.json");
    if (Array.isArray(a.set)) {
      for (const h of a.set) checkHost(h.host);
      fs.mkdirSync(dataDir(ctx), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(a.set, null, 2));
      return a.set;
    }
    try {
      return JSON.parse(readText(file) || "[]");
    } catch {
      return [];
    }
  },
};

module.exports = {
  commands,
  stop(ctx) {
    liveState.delete(ctx.id || "bridge");
  },
  _test: { which, run, volumes, sample, storageScan, cleanupCandidates, ACTIONS, QUERIES, checkUnit, checkName, checkPkg, result, edidName },
};
