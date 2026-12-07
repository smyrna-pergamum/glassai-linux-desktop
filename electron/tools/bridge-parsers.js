// Bridge — pure parsers for Linux command output and /proc, /sys files.
// No I/O here: every function takes text (or parsed JSON) and returns plain data, so the
// unit tests (electron/test/tools-bridge.test.js) run on any OS with fixture strings.
"use strict";

/** KEY=VALUE lines (os-release, timedatectl show, uevent …). Quotes are removed. */
function parseKeyValue(text, sep = "=") {
  const out = {};
  for (const line of String(text || "").split("\n")) {
    const i = line.indexOf(sep);
    if (i <= 0 || line.trimStart().startsWith("#")) continue;
    let v = line.slice(i + sep.length).trim();
    if (v.length >= 2 && (v[0] === '"' || v[0] === "'") && v.endsWith(v[0])) v = v.slice(1, -1);
    out[line.slice(0, i).trim()] = v;
  }
  return out;
}

/** "  Static hostname: box" style status output (hostnamectl, localectl). */
function parseColonBlock(text) {
  const out = {};
  let last = null;
  for (const line of String(text || "").split("\n")) {
    const m = /^\s*([^:]+?):\s(.*)$/.exec(line);
    if (m) {
      last = m[1].trim();
      out[last] = m[2].trim();
    } else if (last && line.trim()) out[last] += `, ${line.trim()}`;
  }
  return out;
}

/** /proc/meminfo → bytes */
function parseMeminfo(text) {
  const kv = {};
  for (const line of String(text || "").split("\n")) {
    const m = /^(\w+(?:\(\w+\))?):\s+(\d+)(?:\s+kB)?/.exec(line);
    if (m) kv[m[1]] = Number(m[2]) * (/kB/.test(line) ? 1024 : 1);
  }
  const total = kv.MemTotal || 0;
  const avail = kv.MemAvailable ?? (kv.MemFree || 0) + (kv.Cached || 0) + (kv.Buffers || 0);
  return { memTotal: total, memAvailable: avail, memUsed: Math.max(0, total - avail), swapTotal: kv.SwapTotal || 0, swapUsed: Math.max(0, (kv.SwapTotal || 0) - (kv.SwapFree || 0)), raw: kv };
}

/** /proc/cpuinfo → model, thread/core counts, clock, virtualization flags. */
function parseCpuinfo(text) {
  const blocks = String(text || "").split(/\n\s*\n/).filter((b) => b.trim());
  const procs = blocks.map((b) => parseKeyValue(b, ":"));
  const first = procs[0] || {};
  const cores = new Set(procs.map((p) => `${p["physical id"] ?? 0}:${p["core id"] ?? p.processor}`));
  const flags = String(first.flags || "").split(/\s+/);
  const mhz = procs.map((p) => Number(p["cpu MHz"]) || 0);
  return {
    name: first["model name"] || first.Model || first.Hardware || first["cpu model"] || "Processor",
    vendor: first.vendor_id || "",
    threads: procs.length,
    cores: procs.some((p) => p["core id"] !== undefined) ? cores.size : Number(first["cpu cores"]) || procs.length,
    mhz: mhz.length ? Math.max(...mhz) : 0,
    cacheKb: Number(String(first["cache size"] || "").replace(/\D/g, "")) || 0,
    virtualization: flags.includes("vmx") || flags.includes("svm"),
    hypervisor: flags.includes("hypervisor"),
  };
}

/** /proc/stat → per-CPU [busy, total] jiffies (index 0 = aggregate). */
function parseProcStat(text) {
  const out = [];
  let btime = 0;
  for (const line of String(text || "").split("\n")) {
    if (/^cpu\d*\s/.test(line)) {
      const n = line.trim().split(/\s+/).slice(1).map(Number);
      const idle = (n[3] || 0) + (n[4] || 0);
      const total = n.slice(0, 8).reduce((a, b) => a + (b || 0), 0);
      out.push([total - idle, total]);
    } else if (line.startsWith("btime ")) btime = Number(line.split(/\s+/)[1]);
  }
  return { cpus: out, btime };
}

/** % busy between two parseProcStat().cpus snapshots */
function cpuPercent(prev, cur) {
  return cur.map(([b, t], i) => {
    const [pb, pt] = prev[i] || [0, 0];
    const dt = t - pt;
    return dt > 0 ? Math.min(100, Math.max(0, ((b - pb) / dt) * 100)) : 0;
  });
}

/** /proc/net/dev → { iface: {rx, tx} } (bytes) */
function parseNetDev(text) {
  const out = {};
  for (const line of String(text || "").split("\n").slice(2)) {
    const m = /^\s*([^:]+):\s*(.*)$/.exec(line);
    if (!m) continue;
    const n = m[2].trim().split(/\s+/).map(Number);
    out[m[1].trim()] = { rx: n[0] || 0, tx: n[8] || 0 };
  }
  return out;
}

/** /proc/<pid>/stat → name, state, ppid, cpu jiffies (utime+stime), start (jiffies after boot), rss pages */
function parsePidStat(text) {
  const s = String(text || "");
  const a = s.indexOf("(");
  const b = s.lastIndexOf(")");
  if (a < 0 || b < a) return null;
  const rest = s.slice(b + 2).split(" ");
  return { name: s.slice(a + 1, b), state: rest[0], ppid: Number(rest[1]), cpu: Number(rest[11]) + Number(rest[12]), start: Number(rest[19]), rss: Number(rest[21]) };
}

/** /proc/<pid>/io → read/write bytes */
function parsePidIo(text) {
  const kv = parseKeyValue(text, ":");
  return { read: Number(kv.read_bytes) || 0, write: Number(kv.write_bytes) || 0 };
}

/** `lspci -vmmnnk` → [{slot, class, classId, vendor, vendorId, device, deviceId, driver, modules}] */
function parseLspci(text) {
  return String(text || "")
    .split(/\n\s*\n/)
    .filter((b) => b.trim())
    .map((b) => {
      const kv = {};
      for (const line of b.split("\n")) {
        const m = /^(\w+):\s*(.*)$/.exec(line);
        if (m) kv[m[1]] = m[2];
      }
      const split = (v) => {
        const m = /^(.*?)\s*\[([0-9a-fA-F]{4})\]$/.exec(v || "");
        return m ? [m[1], m[2].toLowerCase()] : [v || "", ""];
      };
      const [cls, classId] = split(kv.Class);
      const [vendor, vendorId] = split(kv.Vendor);
      const [device, deviceId] = split(kv.Device);
      return { slot: kv.Slot, class: cls, classId, vendor, vendorId, device, deviceId, driver: kv.Driver || "", modules: kv.Module || "", rev: kv.Rev || "" };
    });
}

/** `lsusb` → [{bus, dev, id, name}] */
function parseLsusb(text) {
  const out = [];
  for (const line of String(text || "").split("\n")) {
    const m = /^Bus (\d+) Device (\d+): ID ([0-9a-f]{4}:[0-9a-f]{4})\s*(.*)$/i.exec(line.trim());
    if (m) out.push({ bus: m[1], dev: m[2], id: m[3].toLowerCase(), name: m[4] || "USB device" });
  }
  return out;
}

/** pci.ids / usb.ids → lookup(vendorId, deviceId) */
function parseIds(text) {
  const vendors = new Map();
  let cur = null;
  for (const line of String(text || "").split("\n")) {
    if (!line || line[0] === "#") continue;
    if (line.startsWith("C ")) break; // class section
    let m;
    if ((m = /^([0-9a-f]{4})\s+(.*)$/.exec(line))) {
      cur = { name: m[2], devices: new Map() };
      vendors.set(m[1], cur);
    } else if (cur && (m = /^\t([0-9a-f]{4})\s+(.*)$/.exec(line))) cur.devices.set(m[1], m[2]);
  }
  return (v, d) => {
    const ven = vendors.get(String(v).toLowerCase());
    return { vendor: ven?.name || "", device: ven?.devices.get(String(d).toLowerCase()) || "" };
  };
}

/** PCI class code (0x030000) → Device Manager class name used by the UI icons */
function pciClass(code, text = "") {
  const c = (Number(code) >> 8) & 0xffff;
  const base = c >> 8;
  if (base === 0x03 || /VGA|3D|Display/i.test(text)) return "Display";
  if (base === 0x02 || /Network|Ethernet/i.test(text)) return "Net";
  if (base === 0x04 || /Audio|Multimedia/i.test(text)) return "MEDIA";
  if (base === 0x01 || /SATA|NVMe|Non-Volatile|RAID|SCSI|IDE/i.test(text)) return "SCSIAdapter";
  if (c === 0x0c03 || /USB/i.test(text)) return "USB";
  if (base === 0x0d || /Bluetooth|Wireless/i.test(text)) return "Bluetooth";
  if (base === 0x10 || /Encryption/i.test(text)) return "SecurityDevices";
  if (base === 0x0b || /Processor/i.test(text)) return "Processor";
  return "System";
}
const PCI_CLASS_NAMES = { 0x00: "Unclassified device", 0x01: "Mass storage controller", 0x02: "Network controller", 0x03: "Display controller", 0x04: "Multimedia controller", 0x05: "Memory controller", 0x06: "Bridge", 0x07: "Communication controller", 0x08: "Generic system peripheral", 0x09: "Input device controller", 0x0c: "Serial bus controller", 0x0d: "Wireless controller", 0x10: "Encryption controller", 0x11: "Signal processing controller", 0x12: "Processing accelerator" };
const pciClassName = (code) => PCI_CLASS_NAMES[(Number(code) >> 16) & 0xff] || "PCI device";

/** `/proc/bus/input/devices` → [{name, phys, sysfs, handlers}] */
function parseInputDevices(text) {
  return String(text || "")
    .split(/\n\s*\n/)
    .filter((b) => b.trim())
    .map((b) => {
      const o = {};
      for (const line of b.split("\n")) {
        const m = /^([A-Z]): (\w+)=(.*)$/.exec(line);
        if (m) o[m[2]] = m[3].replace(/^"|"$/g, "");
        const id = /^I: Bus=(\w+) Vendor=(\w+) Product=(\w+)/.exec(line);
        if (id) Object.assign(o, { bus: id[1], vendorId: id[2], productId: id[3] });
      }
      return { name: o.Name || "Input device", phys: o.Phys || "", sysfs: o.Sysfs || "", handlers: o.Handlers || "", bus: o.bus, vendorId: o.vendorId, productId: o.productId };
    });
}

/** `lsmod` → [{name, size, usedBy:[...], refs}] */
function parseLsmod(text) {
  return String(text || "")
    .split("\n")
    .slice(1)
    .filter((l) => l.trim())
    .map((l) => {
      const [name, size, refs, used = ""] = l.trim().split(/\s+/);
      return { name, size: Number(size), refs: Number(refs), usedBy: used.split(",").filter((x) => x && x !== "-") };
    });
}

/** `modinfo a b c` (several modules) → { name: {filename, version, author, description, license, signer, sig_id, intree, vermagic} } */
function parseModinfo(text) {
  const out = {};
  let cur = null;
  for (const line of String(text || "").split("\n")) {
    const m = /^([\w.-]+):\s*(.*)$/.exec(line);
    if (!m) continue;
    const [, k, v] = m;
    if (k === "filename") {
      const base = v.split("/").pop().replace(/\.ko(\.(xz|zst|gz))?$/, "");
      cur = { filename: v, name: base.replace(/-/g, "_") };
      out[cur.name] = cur;
      continue;
    }
    if (k === "name" && cur && cur.filename === "(builtin)") {
      delete out[cur.name];
      cur.name = v;
      out[v] = cur;
      continue;
    }
    if (!cur) continue;
    if (cur[k] === undefined) cur[k] = v;
    else if (k === "author" || k === "alias") cur[k] += `, ${v}`;
  }
  return out;
}

/** lsblk -J -O -b → { disks, partitions } shaped for the Disk Management page */
function mapLsblk(json, smart = {}) {
  const devs = (json && json.blockdevices) || [];
  const disks = [];
  const partitions = [];
  let n = 0;
  const mounts = (d) => (d.mountpoints || [d.mountpoint]).filter(Boolean);
  for (const d of devs) {
    if (!["disk", "rom"].includes(d.type) || /^(loop|ram|zram)/.test(d.name)) continue;
    const number = n++;
    const sm = smart[d.name] || {};
    disks.push({
      number,
      dev: d.path || `/dev/${d.name}`,
      kname: d.name,
      name: (d.model || d.vendor || d.name || "").trim(),
      serial: d.serial || "",
      media: d.type === "rom" ? "Optical" : d.rota ? "HDD" : "SSD",
      bus: (d.tran || (String(d.name).startsWith("nvme") ? "nvme" : d.subsystems?.split(":")[0] || "")).toUpperCase(),
      style: d.pttype ? (d.pttype === "dos" ? "MBR" : d.pttype.toUpperCase()) : d.fstype ? "No table" : "Raw",
      size: Number(d.size) || 0,
      readOnly: !!d.ro,
      removable: !!(d.rm || d.hotplug),
      firmware: d.rev || "",
      health: sm.health || "Unknown",
      temperature: sm.temperature ?? null,
      wear: sm.wear ?? null,
      powerOnHours: sm.powerOnHours ?? null,
      fstype: d.fstype || "",
      mounts: mounts(d),
    });
    const walk = (list, depth) => {
      for (const p of list || []) {
        partitions.push({
          disk: number,
          number: p.partn ?? null,
          dev: p.path || `/dev/${p.name}`,
          name: p.name,
          kind: p.type,
          depth,
          type: p.parttypename || p.fstype || p.type,
          fs: p.fstype || "",
          label: p.label || p.partlabel || "",
          uuid: p.uuid || "",
          offset: p.start !== null && p.start !== undefined ? Number(p.start) * 512 : null,
          size: Number(p.size) || 0,
          mounts: mounts(p),
          used: p.fsused !== null && p.fsused !== undefined ? Number(p.fsused) : null,
          avail: p.fsavail !== null && p.fsavail !== undefined ? Number(p.fsavail) : null,
          encrypted: p.fstype === "crypto_LUKS",
          system: /EFI System/i.test(p.parttypename || ""),
          boot: /boot|esp/i.test(p.partflags || "") || /EFI System|BIOS boot/i.test(p.parttypename || ""),
        });
        walk(p.children, depth + 1);
      }
    };
    walk(d.children, 0);
  }
  return { disks, partitions };
}

/** findmnt -J -b -o … → volumes */
function mapFindmnt(json) {
  const out = [];
  const walk = (list) => {
    for (const f of list || []) {
      out.push({ mount: f.target, source: f.source, fs: f.fstype, size: Number(f.size) || 0, free: Number(f.avail) || 0, used: Number(f.used) || 0, label: f.label || "", options: f.options || "" });
      walk(f.children);
    }
  };
  walk(json && json.filesystems);
  return out;
}

/** smartctl -j -a → { health, temperature, wear, powerOnHours } */
function mapSmart(j) {
  if (!j || typeof j !== "object") return {};
  const nv = j.nvme_smart_health_information_log || {};
  const attr = (id) => (j.ata_smart_attributes?.table || []).find((a) => a.id === id);
  return {
    health: j.smart_status ? (j.smart_status.passed ? "Healthy" : "Failing") : "Unknown",
    temperature: j.temperature?.current ?? nv.temperature ?? null,
    wear: nv.percentage_used ?? (attr(231) ? 100 - attr(231).value : null),
    powerOnHours: j.power_on_time?.hours ?? nv.power_on_hours ?? null,
  };
}

/** `systemctl show unit1 unit2 …` → [{Id, …}] (blocks separated by blank lines) */
function parseSystemctlShow(text) {
  return String(text || "")
    .split(/\n\s*\n/)
    .filter((b) => b.trim())
    .map((b) => {
      const o = {};
      for (const line of b.split("\n")) {
        const i = line.indexOf("=");
        if (i > 0) o[line.slice(0, i)] = line.slice(i + 1);
      }
      return o;
    });
}

const STATE = { active: "Running", inactive: "Stopped", failed: "Failed", activating: "Start Pending", deactivating: "Stop Pending", reloading: "Running", maintenance: "Running" };
const START = { enabled: "Enabled", "enabled-runtime": "Enabled", disabled: "Disabled", static: "Static", masked: "Masked", "masked-runtime": "Masked", indirect: "Indirect", generated: "Generated", transient: "Transient", alias: "Alias", linked: "Linked", "": "—" };

/** one `systemctl show` block → service row in the Windows page's shape */
function mapService(o) {
  const exec = /path=([^ ;]+)/.exec(o.ExecStart || "");
  return {
    name: o.Id,
    display: o.Description || o.Id,
    description: o.Description || "",
    state: STATE[o.ActiveState] || o.ActiveState || "Unknown",
    sub: o.SubState || "",
    start: START[o.UnitFileState ?? ""] || o.UnitFileState,
    account: o.User || (o.DynamicUser === "yes" ? "(dynamic)" : "root"),
    pid: Number(o.MainPID) || 0,
    path: exec ? exec[1] : o.FragmentPath || "",
    unitFile: o.FragmentPath || "",
    type: o.Type || "",
    canStop: o.CanStop !== "no",
    loaded: o.LoadState || "",
    restart: o.Restart || "",
  };
}

/** /etc/passwd */
function parsePasswd(text) {
  return String(text || "")
    .split("\n")
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => {
      const [name, , uid, gid, gecos, home, shell] = l.split(":");
      return { name, uid: Number(uid), gid: Number(gid), fullName: (gecos || "").split(",")[0], home, shell: shell || "" };
    })
    .filter((u) => u.name);
}

/** /etc/group */
function parseGroup(text) {
  return String(text || "")
    .split("\n")
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => {
      const [name, , gid, members = ""] = l.split(":");
      return { name, gid: Number(gid), members: members.split(",").filter(Boolean) };
    })
    .filter((g) => g.name);
}

/** `lastlog` (util-linux / shadow) → { user: Date|null } */
function parseLastlog(text) {
  const out = {};
  const lines = String(text || "").split("\n");
  const head = lines[0] || "";
  const latestAt = head.indexOf("Latest");
  for (const line of lines.slice(1)) {
    if (!line.trim()) continue;
    const user = line.split(/\s+/)[0];
    if (/Never logged in/.test(line)) {
      out[user] = null;
      continue;
    }
    const tail = latestAt > 0 ? line.slice(latestAt).trim() : line.split(/\s{2,}/).pop();
    const t = Date.parse(tail.replace(/^(\w{3}) (\w{3})\s+(\d+) ([\d:]+) ([+-]\d{4}) (\d{4})$/, "$2 $3 $6 $4 $5"));
    out[user] = Number.isFinite(t) ? new Date(t).toISOString() : null;
  }
  return out;
}

/** systemd-journald priority → Windows-style level used by the Event Viewer page */
function journalLevel(p) {
  const n = Number(p);
  if (n <= 2) return [1, ["Emergency", "Alert", "Critical"][n] || "Critical"];
  if (n === 3) return [2, "Error"];
  if (n === 4) return [3, "Warning"];
  if (n <= 6) return [4, n === 5 ? "Notice" : "Information"];
  return [5, "Debug"];
}
/** page level filter (1 critical … 4 information) → journalctl -p range */
const LEVEL_RANGE = { 1: "0..2", 2: "3", 3: "4", 4: "5..6", 5: "7" };

/** one `journalctl -o json` line → event row */
function mapJournal(o) {
  const msg = Array.isArray(o.MESSAGE) ? Buffer.from(o.MESSAGE).toString("utf8") : String(o.MESSAGE ?? "");
  const [level, levelName] = journalLevel(o.PRIORITY ?? 6);
  const us = Number(o.__REALTIME_TIMESTAMP || 0);
  return {
    level,
    levelName,
    priority: Number(o.PRIORITY ?? 6),
    time: us ? new Date(us / 1000).toISOString() : null,
    provider: o.SYSLOG_IDENTIFIER || o._COMM || (o._TRANSPORT === "kernel" ? "kernel" : "?"),
    id: Number(o._PID || o.SYSLOG_PID) || "",
    message: msg,
    record: o.__CURSOR || "",
    task: o._SYSTEMD_UNIT || o.UNIT || "",
    keywords: o._TRANSPORT || "",
    user: o._UID !== undefined ? `uid ${o._UID}` : "",
    machine: o._HOSTNAME || "",
    boot: o._BOOT_ID || "",
  };
}

/** journal lines (JSON, one per line) → rows; bad lines are skipped */
function parseJournal(text) {
  const out = [];
  for (const l of String(text || "").split("\n")) {
    if (!l.trim()) continue;
    try {
      out.push(mapJournal(JSON.parse(l)));
    } catch {
      /* skip */
    }
  }
  return out;
}

/** summary of the last 24 h (critical/error/warning per hour + top sources) */
function summarizeEvents(rows, nowMs = Date.now()) {
  const hours = Array.from({ length: 24 }, (_, i) => ({ hour: new Date(nowMs - (23 - i) * 3600e3).toISOString(), critical: 0, error: 0, warning: 0 }));
  const s = { critical: 0, error: 0, warning: 0, hours, top: [] };
  const top = {};
  for (const e of rows) {
    const t = Date.parse(e.time);
    const k = e.level === 1 ? "critical" : e.level === 2 ? "error" : e.level === 3 ? "warning" : null;
    if (!k || !Number.isFinite(t) || nowMs - t > 24 * 3600e3) continue;
    s[k]++;
    const idx = 23 - Math.floor((nowMs - t) / 3600e3);
    if (hours[idx]) hours[idx][k]++;
    top[e.provider] = (top[e.provider] || 0) + 1;
  }
  s.top = Object.entries(top)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([provider, count]) => ({ provider, count }));
  return s;
}

const usToIso = (us) => (us && Number(us) > 0 ? new Date(Number(us) / 1000).toISOString() : null);

/** `systemctl list-timers --all -o json` */
function mapTimers(list) {
  return (Array.isArray(list) ? list : []).map((t) => ({
    kind: "timer",
    name: t.unit,
    unit: t.unit,
    activates: t.activates || "",
    nextRun: usToIso(t.next),
    lastRun: usToIso(t.last),
    schedule: "",
    command: t.activates || "",
    source: "systemd",
  }));
}

/** crontab text → entries */
function parseCrontab(text, source, withUser = false) {
  const out = [];
  for (const raw of String(text || "").split("\n")) {
    const l = raw.trim();
    if (!l || l.startsWith("#") || /^[A-Z_][A-Z0-9_]*\s*=/.test(l)) continue;
    let m;
    if ((m = /^(@\w+)\s+(.*)$/.exec(l))) {
      const [user, cmd] = withUser ? splitUser(m[2]) : ["", m[2]];
      out.push({ kind: "cron", schedule: m[1], user, command: cmd, source });
    } else {
      const parts = l.split(/\s+/);
      if (parts.length < (withUser ? 7 : 6)) continue;
      const schedule = parts.slice(0, 5).join(" ");
      const user = withUser ? parts[5] : "";
      out.push({ kind: "cron", schedule, user, command: parts.slice(withUser ? 6 : 5).join(" "), source });
    }
  }
  return out.map((e, i) => ({ ...e, name: `${source.split("/").pop()} #${i + 1}` }));
}
function splitUser(s) {
  const i = s.search(/\s/);
  return i < 0 ? [s, ""] : [s.slice(0, i), s.slice(i).trim()];
}

/** `ss -tunapH` → connections */
function parseSs(text) {
  const out = [];
  for (const line of String(text || "").split("\n")) {
    const p = line.trim().split(/\s+/);
    if (p.length < 6) continue;
    const [proto, state, , , local, remote, ...rest] = p;
    const users = rest.join(" ");
    const m = /\("([^"]+)",pid=(\d+)/.exec(users);
    out.push({
      proto: proto.toUpperCase(),
      state: state === "LISTEN" || (proto === "udp" && state === "UNCONN") ? "Listen" : state === "ESTAB" ? "Established" : state[0] + state.slice(1).toLowerCase(),
      local,
      remote,
      process: m ? m[1] : "",
      pid: m ? Number(m[2]) : "",
    });
  }
  return out;
}

/** ip -j addr + ip -j route (+ /sys extras) → adapters */
function mapAdapters(addrs, routes = [], extra = {}) {
  return (Array.isArray(addrs) ? addrs : []).map((a) => {
    const x = extra[a.ifname] || {};
    const v4 = (a.addr_info || []).filter((i) => i.family === "inet").map((i) => `${i.local}/${i.prefixlen}`);
    const v6 = (a.addr_info || []).filter((i) => i.family === "inet6").map((i) => `${i.local}/${i.prefixlen}`);
    const gw = (routes || []).filter((r) => r.dst === "default" && r.dev === a.ifname && r.gateway).map((r) => r.gateway);
    const up = (a.flags || []).includes("UP");
    const lower = (a.flags || []).includes("LOWER_UP");
    return {
      name: a.ifname,
      index: a.ifindex,
      status: !up ? "Disabled" : lower || a.operstate === "UP" ? "Up" : "Disconnected",
      operstate: a.operstate,
      mac: a.address || "",
      mtu: a.mtu,
      media: a.link_type === "loopback" ? "Loopback" : x.wireless ? "Wi-Fi" : a.link_type || "",
      virtual: !!x.virtual,
      physical: !x.virtual && a.link_type !== "loopback",
      wireless: !!x.wireless,
      speed: x.speed && x.speed > 0 ? (x.speed >= 1000 ? `${x.speed / 1000} Gbps` : `${x.speed} Mbps`) : "",
      driver: x.driver || "",
      ipv4: v4,
      ipv6: v6,
      gateway: gw,
      dhcp: (a.addr_info || []).some((i) => i.dynamic) ? "Dynamic" : v4.length ? "Static" : "",
    };
  });
}

/** `ip -j route` → rows */
function mapRoutes(list) {
  return (Array.isArray(list) ? list : []).map((r) => ({ destination: r.dst, nextHop: r.gateway || "on-link", interface: r.dev || "", metric: r.metric ?? "", protocol: r.protocol || "", scope: r.scope || "", source: r.prefsrc || "" }));
}

/** `resolvectl dns` / resolv.conf → nameserver list */
function parseResolvConf(text) {
  return String(text || "")
    .split("\n")
    .map((l) => /^\s*nameserver\s+(\S+)/.exec(l))
    .filter(Boolean)
    .map((m) => m[1]);
}

/** `ufw status verbose` (root) → { enabled, inbound, outbound, rules } */
function parseUfw(text) {
  const t = String(text || "");
  const enabled = /Status:\s*active/i.test(t);
  const def = /Default:\s*(\w+) \(incoming\),\s*(\w+) \(outgoing\)/i.exec(t);
  const rules = [];
  let inTable = false;
  for (const line of t.split("\n")) {
    if (/^--/.test(line)) {
      inTable = true;
      continue;
    }
    if (!inTable || !line.trim()) continue;
    const m = /^(.+?)\s{2,}(ALLOW|DENY|REJECT|LIMIT)(?: (IN|OUT|FWD))?\s{2,}(.+?)\s*$/.exec(line);
    if (m) rules.push({ to: m[1].trim(), action: m[2], direction: m[3] || "IN", from: m[4].trim() });
  }
  return { enabled, inbound: def ? def[1] : "", outbound: def ? def[2] : "", rules };
}

/** dpkg-query -W -f '${Package}\t${Version}\t${Installed-Size}\t${Status}\t${Section}\t${Maintainer}\t${Architecture}\t${binary:Summary}\n' */
function parseDpkg(text) {
  return String(text || "")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => {
      const [name, version, size, status, section, maintainer, arch, summary] = l.split("\t");
      return { name, version, size: (Number(size) || 0) * 1024, status: status || "", installed: /install ok installed/.test(status || ""), section: section || "", publisher: (maintainer || "").replace(/\s*<.*>$/, ""), arch: arch || "", description: summary || "", source: "apt" };
    })
    .filter((p) => p.installed);
}

/** flatpak list --columns=application,name,version,origin,installation,size */
function parseFlatpak(text) {
  return String(text || "")
    .split("\n")
    .filter((l) => l.trim() && l.includes("\t"))
    .map((l) => {
      const [id, name, version, origin, installation, size] = l.split("\t");
      return { id, name: name || id, version: version || "", origin: origin || "", scope: installation || "", sizeText: size || "", source: "flatpak" };
    });
}

/** snap list */
function parseSnap(text) {
  return String(text || "")
    .split("\n")
    .slice(1)
    .filter((l) => l.trim())
    .map((l) => {
      const [name, version, rev, tracking, publisher, notes = ""] = l.trim().split(/\s+/);
      return { name, version, rev, tracking, publisher: (publisher || "").replace(/\*$|✓$/, ""), notes, source: "snap" };
    });
}

/** `apt list --upgradable` */
function parseAptUpgradable(text) {
  return String(text || "")
    .split("\n")
    .map((l) => /^([^/\s]+)\/(\S+)\s+(\S+)\s+(\S+)(?:\s+\[upgradable from: ([^\]]+)\])?/.exec(l))
    .filter(Boolean)
    .map((m) => ({ name: m[1], suite: m[2], version: m[3], arch: m[4], from: m[5] || "", security: /security/.test(m[2]) }));
}

/** .desktop file → { Name, Exec, Hidden, … } of the [Desktop Entry] group */
function parseDesktopEntry(text) {
  const out = {};
  let inGroup = false;
  for (const line of String(text || "").split("\n")) {
    if (/^\[.*\]$/.test(line.trim())) {
      inGroup = line.trim() === "[Desktop Entry]";
      continue;
    }
    if (!inGroup) continue;
    const i = line.indexOf("=");
    if (i > 0) {
      const k = line.slice(0, i).trim();
      if (!(k in out)) out[k] = line.slice(i + 1).trim();
    }
  }
  return out;
}

/** /sys/class/power_supply/X/uevent → battery / AC info */
function mapPowerSupply(name, uevent) {
  const kv = parseKeyValue(uevent);
  const g = (k) => kv[`POWER_SUPPLY_${k}`];
  const num = (k) => (g(k) !== undefined && Number(g(k)) >= 0 ? Number(g(k)) : null);
  const type = g("TYPE") || "";
  // energy_* in µWh → mWh; charge_* in µAh (×V for mWh)
  const v = num("VOLTAGE_MIN_DESIGN") || num("VOLTAGE_NOW");
  const toMwh = (e, c) => (num(e) !== null ? num(e) / 1000 : num(c) !== null && v ? (num(c) * v) / 1e9 : null);
  return {
    name,
    type,
    online: g("ONLINE") !== undefined ? g("ONLINE") === "1" : null,
    status: g("STATUS") || "",
    charge: num("CAPACITY"),
    model: [g("MANUFACTURER"), g("MODEL_NAME")].filter(Boolean).join(" "),
    technology: g("TECHNOLOGY") || "",
    cycles: num("CYCLE_COUNT"),
    designCapacity: toMwh("ENERGY_FULL_DESIGN", "CHARGE_FULL_DESIGN"),
    fullCapacity: toMwh("ENERGY_FULL", "CHARGE_FULL"),
    now: toMwh("ENERGY_NOW", "CHARGE_NOW"),
    powerNow: num("POWER_NOW") !== null ? num("POWER_NOW") / 1e6 : null,
  };
}

/** `powerprofilesctl list` → [{name, active}] */
function parsePowerProfiles(text) {
  const out = [];
  for (const line of String(text || "").split("\n")) {
    const m = /^(\*?)\s*([\w-]+):\s*$/.exec(line);
    if (m) out.push({ name: m[2], active: m[1] === "*" });
  }
  return out;
}

/** `mokutil --sb-state` → true/false/null */
function parseSbState(text) {
  const t = String(text || "");
  if (/SecureBoot enabled/i.test(t)) return true;
  if (/SecureBoot disabled/i.test(t)) return false;
  return null;
}

/** `systemd-inhibit --list --no-pager` → rows */
function parseInhibitors(text) {
  const lines = String(text || "").split("\n");
  const head = lines[0] || "";
  if (!/WHO/.test(head)) return [];
  const cols = ["WHO", "UID", "USER", "PID", "COMM", "WHAT", "WHY", "MODE"].map((c) => [c, head.indexOf(c)]).filter(([, i]) => i >= 0);
  return lines
    .slice(1)
    .filter((l) => l.trim() && !/inhibitors listed/.test(l))
    .map((l) => Object.fromEntries(cols.map(([c, i], k) => [c.toLowerCase(), l.slice(i, k + 1 < cols.length ? cols[k + 1][1] : undefined).trim()])));
}

/** `who` → sessions */
function parseWho(text) {
  return String(text || "")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => {
      const m = /^(\S+)\s+(\S+)\s+(\d{4}-\d{2}-\d{2} \d{2}:\d{2}|[A-Z][a-z]{2}\s+\d{1,2}\s+\d{2}:\d{2})\s*(?:\((.*)\))?/.exec(l);
      return m ? { user: m[1], line: m[2], since: m[3], from: m[4] || "" } : { user: l.trim(), line: "", since: "", from: "" };
    });
}

/** /etc/login.defs → password policy */
function parseLoginDefs(text) {
  const out = {};
  for (const l of String(text || "").split("\n")) {
    const m = /^\s*([A-Z_]+)\s+(\S+)/.exec(l);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

module.exports = {
  parseKeyValue, parseColonBlock, parseMeminfo, parseCpuinfo, parseProcStat, cpuPercent, parseNetDev, parsePidStat, parsePidIo,
  parseLspci, parseLsusb, parseIds, pciClass, pciClassName, parseInputDevices, parseLsmod, parseModinfo,
  mapLsblk, mapFindmnt, mapSmart, parseSystemctlShow, mapService, parsePasswd, parseGroup, parseLastlog,
  journalLevel, LEVEL_RANGE, mapJournal, parseJournal, summarizeEvents, mapTimers, parseCrontab, parseSs, mapAdapters, mapRoutes,
  parseResolvConf, parseUfw, parseDpkg, parseFlatpak, parseSnap, parseAptUpgradable, parseDesktopEntry, mapPowerSupply,
  parsePowerProfiles, parseSbState, parseInhibitors, parseWho, parseLoginDefs,
};
