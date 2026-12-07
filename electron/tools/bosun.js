// Bosun Device Manager — Linux backend for GlassAI.
// Port of src-tauri/src/{lib.rs, platform/linux.rs, ids.rs, classify.rs, model.rs, audit.rs}
// of smyrna-pergamum/bosun-device-manager.
//
// Reading is a read-only walk of sysfs (/sys/devices). Changes are limited to three
// actions, each confirmed in the UI first, run through pkexec (polkit) and recorded in a
// JSON-lines audit log in the GlassAI user-data folder:
//   device.disable  → unbind the device's driver   (/sys/bus/<bus>/drivers/<drv>/unbind)
//   device.enable   → re-probe drivers for it       (/sys/bus/<bus>/drivers_probe)
//   devices.rescan  → rescan the PCI bus            (/sys/bus/pci/rescan)
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const VERSION = "0.1.0";
const MAX_DEVICES = 8000;
const MAX_DEPTH = 24;
const ROOT_ID = "/sys/devices";
const ACTIONS = ["device.enable", "device.disable", "devices.rescan"];
const TOGGLE_BUSES = new Set(["pci", "usb"]);

// Class-only subsystems that would flood the tree with hundreds of entries.
const NOISE = new Set([
  "memory", "wakeup", "bdi", "workqueue", "msr", "cpuid", "event_source", "machinecheck", "clockevents", "clocksource",
  "scsi_disk", "scsi_device", "bsg", "scsi_generic", "vc", "mem", "tty", "graphics", "dma_heap", "nvme-generic", "hidraw", "edac",
]);
const SKIP_DIRS = new Set(["power", "driver", "subsystem", "firmware_node", "of_node", "iommu", "msi_irqs", "holders", "slaves", "queue", "mq", "trace"]);

// ---------------------------------------------------------------------------
// ids.rs — pci.ids / usb.ids
// ---------------------------------------------------------------------------

function parseIds(text) {
  const vendors = new Map();
  const devices = new Map();
  let vendor = null;
  for (const line of String(text).split("\n")) {
    if (!line || line[0] === "#") continue;
    if (line.startsWith("\t\t")) continue;
    if (line[0] === "\t") {
      const m = /^\t([0-9a-fA-F]{4})\s+(.*)$/.exec(line);
      if (m && vendor !== null) devices.set(`${vendor}:${parseInt(m[1], 16)}`, m[2].trim());
      continue;
    }
    vendor = null;
    const m = /^([0-9a-fA-F]{4})\s+(.*)$/.exec(line);
    if (m) {
      vendor = parseInt(m[1], 16);
      vendors.set(vendor, m[2].trim());
    }
  }
  return {
    vendor: (v) => vendors.get(v) || null,
    device: (v, d) => devices.get(`${v}:${d}`) || null,
    isEmpty: () => vendors.size === 0,
  };
}

function loadIds(paths) {
  for (const p of paths) {
    try {
      return parseIds(fs.readFileSync(p, "latin1"));
    } catch {
      /* next */
    }
  }
  return parseIds("");
}

// ---------------------------------------------------------------------------
// classify.rs
// ---------------------------------------------------------------------------

function pciClass(code) {
  const base = (code >> 16) & 0xff;
  const sub = (code >> 8) & 0xff;
  switch (base) {
    case 0x01: return sub === 0x06 ? ["IDE ATA/ATAPI controllers", "storage"] : ["Storage controllers", "storage"];
    case 0x02: return ["Network adapters", "net"];
    case 0x03: return ["Display adapters", "display"];
    case 0x04: return ["Sound, video and game controllers", "audio"];
    case 0x05: return ["Memory controllers", "memory"];
    case 0x06: return ["System devices", "bridge"];
    case 0x07: return ["Ports (COM & LPT)", "serial"];
    case 0x08: return ["System devices", "system"];
    case 0x09: return ["Human Interface Devices", "hid"];
    case 0x0b: return ["Processors", "cpu"];
    case 0x0c: return sub === 0x03 || sub === 0x0a ? ["Universal Serial Bus controllers", "usb"] : ["System devices", "system"];
    case 0x0d: return sub === 0x11 ? ["Bluetooth", "bluetooth"] : ["Network adapters", "net"];
    case 0x10: return ["Security devices", "security"];
    case 0x11: return ["Sensors", "sensor"];
    case 0x12: return ["Processing accelerators", "cpu"];
    default: return ["Other devices", "unknown"];
  }
}

function usbClass(c) {
  const m = {
    0x01: ["Audio inputs and outputs", "audio"], 0x02: ["Network adapters", "net"], 0x0a: ["Network adapters", "net"],
    0x03: ["Human Interface Devices", "hid"], 0x05: ["Human Interface Devices", "hid"], 0x06: ["Imaging devices", "camera"],
    0x07: ["Print queues", "printer"], 0x08: ["Disk drives", "disk"], 0x09: ["Universal Serial Bus controllers", "usb"],
    0x0b: ["Smart card readers", "security"], 0x0d: ["Security devices", "security"], 0x0e: ["Cameras", "camera"],
    0x0f: ["Health devices", "sensor"], 0x10: ["Sound, video and game controllers", "audio"], 0xe0: ["Bluetooth", "bluetooth"],
  };
  return m[c] || ["Universal Serial Bus devices", "usb"];
}

const ACPI_NAMES = {
  PNP0A03: "PCI Express Root Complex", PNP0A08: "PCI Express Root Complex", PNP0C0A: "ACPI Battery", PNP0C0C: "ACPI Power Button",
  PNP0C0D: "ACPI Lid", PNP0C0E: "ACPI Sleep Button", PNP0C09: "Embedded Controller", PNP0C14: "WMI Interface",
  PNP0B00: "System CMOS / real time clock", PNP0103: "High Precision Event Timer", PNP0C02: "Motherboard resources",
  PNP0C01: "System board", PNP0303: "PS/2 keyboard", PNP0F13: "PS/2 mouse", PNP0200: "DMA controller",
  PNP0000: "Programmable interrupt controller", PNP0100: "System timer", PNP0800: "System speaker", ACPI0003: "AC Adapter",
  ACPI0007: "Processor", LNXCPU: "Processor", ACPI000E: "Time and alarm device", LNXSYSTM: "ACPI x64-based PC",
  LNXSYBUS: "ACPI system bus", LNXPWRBN: "ACPI Power Button", LNXTHERM: "ACPI Thermal Zone", LNXVIDEO: "ACPI Video",
  MSFT0101: "Trusted Platform Module 2.0",
};

// ---------------------------------------------------------------------------
// model.rs helpers
// ---------------------------------------------------------------------------

function cleanList(items) {
  const seen = new Set();
  const out = [];
  for (const s of items) {
    const t = String(s).trim();
    if (t && !seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

/** Drops parents that do not exist and breaks parent cycles. */
function normalizeTree(devices) {
  const ids = new Set(devices.map((d) => d.id));
  for (const d of devices) if (d.parent && (!ids.has(d.parent) || d.parent === d.id)) d.parent = null;
  const parentOf = new Map(devices.map((d) => [d.id, d.parent]));
  for (const d of devices) {
    const seen = new Set([d.id]);
    let cur = d.parent;
    while (cur) {
      if (seen.has(cur)) {
        d.parent = null;
        parentOf.set(d.id, null);
        break;
      }
      seen.add(cur);
      cur = parentOf.get(cur) || null;
    }
  }
  return devices;
}

function parseUevent(text) {
  const out = {};
  for (const l of String(text).split("\n")) {
    const i = l.indexOf("=");
    if (i < 0) continue;
    out[l.slice(0, i).trim()] = l.slice(i + 1).trim();
  }
  return out;
}

const hex = (s) => {
  const t = String(s || "").trim().replace(/^0x/i, "");
  if (!/^[0-9a-fA-F]+$/.test(t)) return null;
  return parseInt(t, 16);
};
const h4 = (n) => n.toString(16).padStart(4, "0");

// ---------------------------------------------------------------------------
// linux.rs — the sysfs walker (root is injectable for tests)
// ---------------------------------------------------------------------------

function read(p) {
  try {
    return fs.readFileSync(p, "utf8").trim();
  } catch {
    return "";
  }
}

/** Final path component of a sysfs link, or of the path written into a fixture file. */
function linkName(p) {
  try {
    return path.basename(fs.readlinkSync(p));
  } catch {
    /* not a link */
  }
  const s = read(p);
  return s.split(/[/\\]/).pop() || "";
}

function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

class Sysfs {
  constructor(root, pci, usb) {
    this.root = root;
    this.pci = pci;
    this.usb = usb;
  }

  computer() {
    const dmi = path.join(this.root, "class/dmi/id");
    const vendor = read(path.join(dmi, "sys_vendor"));
    const product = read(path.join(dmi, "product_name"));
    const name = vendor && product ? `${vendor} ${product}` : product || os.hostname() || "This computer";
    const props = [];
    for (const k of ["sys_vendor", "product_name", "product_version", "board_vendor", "board_name", "bios_vendor", "bios_version", "bios_date"]) {
      const v = read(path.join(dmi, k));
      if (v) props.push([`DMI ${k}`, v]);
    }
    return device({ id: ROOT_ID, parent: null, name, description: "Computer", class: "Computer", kind: "computer", manufacturer: vendor, bus: "root", props });
  }

  collect() {
    const out = [this.computer()];
    this.walk(path.join(this.root, "devices"), ROOT_ID, 0, out);
    return out;
  }

  walk(dir, parent, depth, out) {
    if (depth > MAX_DEPTH || out.length >= MAX_DEVICES) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    const dirs = entries.filter((e) => e.isDirectory() && !e.isSymbolicLink() && !SKIP_DIRS.has(e.name)).map((e) => e.name).sort();
    for (const name of dirs) {
      const p = path.join(dir, name);
      let next = parent;
      if (isFile(path.join(p, "uevent"))) {
        const d = this.device(p, parent);
        if (!d) continue; // noise hides its subtree
        next = d.id;
        out.push(d);
        if (out.length >= MAX_DEVICES) return;
      }
      this.walk(p, next, depth + 1, out);
    }
  }

  relId(p) {
    const rel = path.relative(this.root, p).split(path.sep).join("/");
    return `/sys/${rel}`;
  }

  device(p, parent) {
    const dirName = path.basename(p);
    const uevent = parseUevent(read(path.join(p, "uevent")));
    const subsystem = linkName(path.join(p, "subsystem")) || uevent.SUBSYSTEM || "";
    if (NOISE.has(subsystem)) return null;
    const driverName = linkName(path.join(p, "driver")) || uevent.DRIVER || "";
    const id = this.relId(p);
    const virt = id.startsWith("/sys/devices/virtual");
    const devtype = uevent.DEVTYPE || "";
    const f = (n) => read(path.join(p, n));
    const d = device({ id, parent, name: dirName, bus: subsystem, location: dirName, hidden: virt });
    let cls = "System devices";
    let kind = "system";
    const set = ([c, k]) => {
      cls = c;
      kind = k;
    };

    if (subsystem === "pci") {
      const v = hex(f("vendor")) || 0;
      const dv = hex(f("device")) || 0;
      const cc = hex(f("class")) ?? hex(uevent.PCI_CLASS) ?? 0;
      set(pciClass(cc));
      d.manufacturer = this.pci.vendor(v) || "";
      d.name = this.pci.device(v, dv) || `PCI device ${h4(v)}:${h4(dv)}`;
      d.description = `PCI class ${cc.toString(16).padStart(6, "0")}`;
      d.hardwareIds.push(`PCI\\VEN_${h4(v).toUpperCase()}&DEV_${h4(dv).toUpperCase()}`);
      if (uevent.PCI_SUBSYS_ID) d.hardwareIds.push(`PCI\\VEN_${h4(v).toUpperCase()}&DEV_${h4(dv).toUpperCase()}&SUBSYS_${uevent.PCI_SUBSYS_ID.replace(":", "").toUpperCase()}`);
      d.compatibleIds.push(`PCI\\CC_${cc.toString(16).padStart(6, "0").toUpperCase()}`);
    } else if (subsystem === "usb" && (devtype === "usb_device" || isFile(path.join(p, "idVendor")))) {
      const v = hex(f("idVendor")) || 0;
      const pr = hex(f("idProduct")) || 0;
      const c = hex(f("bDeviceClass")) || 0;
      const product = f("product");
      const manu = f("manufacturer");
      d.name = product || this.usb.device(v, pr) || `USB device ${h4(v)}:${h4(pr)}`;
      d.manufacturer = manu || this.usb.vendor(v) || "";
      set(c === 0 || c === 0xef ? ["Universal Serial Bus devices", "usb"] : usbClass(c));
      if (c === 9 && !/hub/i.test(d.name)) d.name = `${d.name} (USB hub)`;
      d.hardwareIds.push(`USB\\VID_${h4(v).toUpperCase()}&PID_${h4(pr).toUpperCase()}`);
      const speed = f("speed");
      if (speed) d.description = `USB ${speed} Mbit/s`;
    } else if (subsystem === "usb") {
      const c = hex(f("bInterfaceClass")) || 0;
      set(usbClass(c));
      const iface = f("interface");
      d.name = iface || `USB interface ${dirName}`;
      d.description = `USB interface class ${c.toString(16).padStart(2, "0")}`;
      if (uevent.INTERFACE) d.compatibleIds.push(`USB\\Class_${uevent.INTERFACE.replace(/\//g, "&")}`);
    } else if (subsystem === "acpi") {
      const hid = f("hid") || dirName.split(/[:_]/)[0];
      d.name = ACPI_NAMES[hid] || `ACPI device ${hid}`;
      d.bus = "ACPI";
      d.hardwareIds.push(`ACPI\\${hid}`);
      const ap = f("path");
      if (ap) d.location = ap;
      const st = f("status");
      if (st !== "") {
        const sta = /^0x/i.test(st) ? hex(st) : Number(st);
        if (Number.isFinite(sta) && (sta & 1) === 0) {
          d.present = false;
          d.hidden = true;
        }
      }
      if (hid.startsWith("LNXCPU") || hid === "ACPI0007") set(["Processors", "cpu"]);
      else if (hid === "PNP0C0A") set(["Batteries", "battery"]);
      else if (hid === "MSFT0101") set(["Security devices", "security"]);
    } else if (subsystem === "net") {
      set(["Network adapters", "net"]);
      d.description = `Network interface ${dirName}`;
      const mac = f("address");
      if (mac) d.props.push(["MAC address", mac]);
      const op = f("operstate");
      if (op) d.props.push(["Link state", op]);
    } else if (subsystem === "block") {
      const sectors = Number(f("size")) || 0;
      const model = read(path.join(p, "device/model"));
      if (devtype === "partition") set(["Storage volumes", "disk"]);
      else {
        set(["Disk drives", "disk"]);
        if (model) d.name = `${model} (${dirName})`;
      }
      if (sectors > 0) d.description = `${((sectors * 512) / 1e9).toFixed(1)} GB`;
    } else if (subsystem === "nvme") {
      set(["Storage controllers", "storage"]);
      const model = f("model");
      if (model) d.name = `${model} (${dirName})`;
    } else if (subsystem === "input") {
      set(["Human Interface Devices", "hid"]);
      const n = f("name");
      if (n) d.name = n;
      const l = d.name.toLowerCase();
      if (l.includes("mouse") || l.includes("touchpad")) set(["Mice and other pointing devices", "mouse"]);
      else if (l.includes("keyboard")) set(["Keyboards", "keyboard"]);
    } else if (subsystem === "hid") {
      set(["Human Interface Devices", "hid"]);
      if (uevent.HID_NAME) d.name = uevent.HID_NAME;
    } else if (subsystem === "sound") {
      set(["Sound, video and game controllers", "audio"]);
      const sid = f("id");
      if (sid) d.name = `${sid} (${dirName})`;
    } else if (subsystem === "drm") {
      if (dirName.includes("-")) {
        set(["Monitors", "monitor"]);
        if (f("status") === "disconnected") {
          d.present = false;
          d.hidden = true;
        }
      } else set(["Display adapters", "display"]);
    } else if (subsystem === "power_supply") set(["Batteries", "battery"]);
    else if (subsystem === "bluetooth") set(["Bluetooth", "bluetooth"]);
    else if (subsystem === "hwmon" || subsystem === "thermal") {
      set(["Sensors", "sensor"]);
      const n = f("name");
      if (n) d.name = `${n} (${dirName})`;
    } else if (subsystem === "cpu") set(["Processors", "cpu"]);
    else if (subsystem === "video4linux" || subsystem === "media") {
      set(["Cameras", "camera"]);
      const n = f("name");
      if (n) d.name = n;
    } else if (subsystem === "tpm" || subsystem === "tpmrm") set(["Security devices", "security"]);
    else if (subsystem === "printer" || subsystem === "usbmisc") set(["Print queues", "printer"]);
    else if (subsystem !== "platform" && subsystem !== "") {
      const c = subsystem.replace(/_/g, " ");
      cls = c[0].toUpperCase() + c.slice(1);
    }
    if (virt && cls === "System devices") set(["Software devices", "software"]);
    d.class = cls;
    d.kind = kind;

    if (uevent.MODALIAS) d.hardwareIds.push(uevent.MODALIAS);
    d.hardwareIds = cleanList(d.hardwareIds);

    if (driverName) {
      const module = linkName(path.join(p, "driver/module")) || driverName;
      const mdir = path.join(this.root, "module", module);
      const version = read(path.join(mdir, "version"));
      const srcver = read(path.join(mdir, "srcversion"));
      const intree = fs.existsSync(path.join(mdir, "intree")) || read(path.join(mdir, "taint")) === "";
      d.driver = { name: driverName, provider: intree ? "Linux kernel" : "Out-of-tree module", version: version || srcver, date: "", inf: "", service: driverName, module };
    } else if (subsystem === "pci" || (subsystem === "usb" && devtype === "usb_interface")) {
      d.status = "problem";
      d.problemText = "No driver is bound to this device.";
      d.problemRemedy = "Load or install a kernel module that matches the device's modalias (see Hardware IDs).";
    }
    if (!d.present && d.status === "ok") d.status = "notPresent";
    // Driver bind/unbind is offered for PCI and USB devices only.
    d.canToggle = TOGGLE_BUSES.has(subsystem) && !virt;

    const props = [["Sysfs path", d.id], ["Subsystem", subsystem]];
    if (driverName) props.push(["Driver", driverName]);
    for (const [k, v] of Object.entries(uevent).sort((a, b) => a[0].localeCompare(b[0]))) props.push([`uevent ${k}`, v]);
    d.props = [...props, ...d.props];
    return d;
  }
}

function device(o) {
  return {
    id: "", parent: null, name: "", description: "", class: "", kind: "", manufacturer: "", bus: "", location: "",
    hardwareIds: [], compatibleIds: [], driver: null, status: "ok", problemCode: null, problemText: "", problemRemedy: "",
    present: true, hidden: false, props: [],
    ...o,
  };
}

// ---------------------------------------------------------------------------
// audit.rs — JSON lines, newest first
// ---------------------------------------------------------------------------

function auditEntry(action, target, ok, message, elevated) {
  return { ts: Math.floor(Date.now() / 1000), action, target, ok, message, elevated, user: process.env.USER || process.env.USERNAME || "" };
}

function auditAppend(dir, entry) {
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, "audit.log"), `${JSON.stringify(entry)}\n`);
}

function auditRead(dir, limit = 500) {
  let text = "";
  try {
    text = fs.readFileSync(path.join(dir, "audit.log"), "utf8");
  } catch {
    return [];
  }
  const rows = [];
  for (const l of text.split("\n")) {
    try {
      if (l.trim()) rows.push(JSON.parse(l));
    } catch {
      /* skip corrupt line */
    }
  }
  return rows.reverse().slice(0, limit);
}

function sanitize(name) {
  const s = [...String(name)].map((c) => (/[\p{L}\p{N}\-_. ]/u.test(c) ? c : "_")).slice(0, 120).join("");
  return s.replace(/^\.+|\.+$/g, "") === "" ? "report.txt" : s;
}

// ---------------------------------------------------------------------------
// actions (sysfs writes via pkexec)
// ---------------------------------------------------------------------------

function dataDir(ctx) {
  return path.join(ctx && ctx.userData ? ctx.userData : path.join(os.tmpdir(), "glassai"), "bosun");
}

const isRoot = () => typeof process.geteuid === "function" && process.geteuid() === 0;

/** Devices Bosun unbound, so they show as "disabled" rather than "no driver". */
function loadDisabled(dir) {
  try {
    return new Set(JSON.parse(fs.readFileSync(path.join(dir, "disabled.json"), "utf8")));
  } catch {
    return new Set();
  }
}
function saveDisabled(dir, set) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "disabled.json"), JSON.stringify([...set], null, 1));
}

/** Validates a device id from the UI and resolves bus, bus id and current driver. */
function resolveTarget(id, root = "/sys") {
  const s = String(id || "");
  if (!s.startsWith("/sys/devices/") || s.length > 512 || s.includes("\0") || s.split("/").some((x) => x === ".." || x === ".")) {
    throw new Error("Invalid device instance ID");
  }
  const p = path.join(root, s.slice(5));
  if (!fs.existsSync(path.join(p, "uevent"))) throw new Error("Device no longer exists");
  const bus = linkName(path.join(p, "subsystem"));
  if (!TOGGLE_BUSES.has(bus)) throw new Error(`Bosun can only enable or disable PCI and USB devices (this one is on "${bus || "?"}")`);
  const busId = path.basename(p);
  if (!/^[\w.:-]+$/.test(busId)) throw new Error("Unexpected sysfs name");
  const driver = linkName(path.join(p, "driver"));
  if (driver && !/^[\w.:-]+$/.test(driver)) throw new Error("Unexpected driver name");
  return { bus, busId, driver };
}

/** Writes `value` into a sysfs file as root: directly when root, otherwise `pkexec tee`. */
function writeSysfs(file, value) {
  return new Promise((resolve, reject) => {
    if (isRoot()) {
      try {
        fs.writeFileSync(file, value);
        return resolve();
      } catch (e) {
        return reject(new Error(`${file}: ${e.message}`));
      }
    }
    let child;
    try {
      child = spawn("pkexec", ["tee", file], { stdio: ["pipe", "ignore", "pipe"] });
    } catch (e) {
      return reject(new Error(`pkexec could not be started: ${e.message}`));
    }
    let err = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), 120000);
    child.stderr.on("data", (b) => (err += b));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new Error(e.code === "ENOENT" ? "pkexec is not installed (install polkit to change devices)" : e.message));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else if (code === 126) reject(new Error("Authorization was cancelled"));
      else if (code === 127) reject(new Error(`Not authorized: ${err.trim() || "no polkit authentication agent is running"}`));
      else reject(new Error(err.trim() || `pkexec tee exited with ${code}`));
    });
    child.stdin.end(value);
  });
}

async function act(kind, id, ctx) {
  const dir = dataDir(ctx);
  if (kind === "devices.rescan") {
    await writeSysfs("/sys/bus/pci/rescan", "1");
    return "PCI bus rescanned";
  }
  const t = resolveTarget(id);
  const disabled = loadDisabled(dir);
  if (kind === "device.disable") {
    if (!t.driver) throw new Error("No driver is bound to this device");
    await writeSysfs(`/sys/bus/${t.bus}/drivers/${t.driver}/unbind`, t.busId);
    disabled.add(id);
    saveDisabled(dir, disabled);
    return `Driver ${t.driver} unbound from ${t.busId}`;
  }
  // device.enable
  await writeSysfs(`/sys/bus/${t.bus}/drivers_probe`, t.busId);
  disabled.delete(id);
  saveDisabled(dir, disabled);
  const now = resolveTarget(id);
  return now.driver ? `Driver ${now.driver} bound to ${t.busId}` : `Probed ${t.busId}; no driver claimed it`;
}

// ---------------------------------------------------------------------------
// snapshot + commands
// ---------------------------------------------------------------------------

function osName() {
  const m = /^PRETTY_NAME=(.*)$/m.exec(read("/etc/os-release"));
  return m ? m[1].replace(/^"|"$/g, "") : "Linux";
}

let idsCache = null;
function ids() {
  if (!idsCache) {
    idsCache = {
      pci: loadIds(["/usr/share/hwdata/pci.ids", "/usr/share/misc/pci.ids", "/usr/share/pci.ids"]),
      usb: loadIds(["/usr/share/hwdata/usb.ids", "/usr/share/misc/usb.ids", "/usr/share/usb.ids", "/var/lib/usbutils/usb.ids"]),
    };
  }
  return idsCache;
}

/** Marks devices Bosun unbound as "disabled"; forgets ones that got a driver back. */
function applyDisabled(devices, disabled) {
  let changed = false;
  for (const d of devices) {
    if (!disabled.has(d.id)) continue;
    if (d.driver) {
      disabled.delete(d.id);
      changed = true;
      continue;
    }
    d.status = "disabled";
    d.problemText = "The driver was unbound from this device in Bosun.";
    d.problemRemedy = "Enable the device to let the kernel bind a driver again.";
  }
  for (const id of [...disabled]) {
    if (!devices.some((d) => d.id === id)) {
      disabled.delete(id);
      changed = true;
    }
  }
  return changed;
}

function snapshot(ctx) {
  const t0 = Date.now();
  const { pci, usb } = ids();
  const warnings = [];
  if (pci.isEmpty()) warnings.push("pci.ids not found: PCI devices are shown by vendor:device ID. Install the hwdata or pciutils package for names.");
  const devices = normalizeTree(new Sysfs("/sys", pci, usb).collect());
  const dir = dataDir(ctx);
  const disabled = loadDisabled(dir);
  if (applyDisabled(devices, disabled)) {
    try {
      saveDisabled(dir, disabled);
    } catch {
      /* read-only data dir */
    }
  }
  if (!fs.existsSync("/usr/bin/pkexec") && !fs.existsSync("/bin/pkexec") && !isRoot()) warnings.push("pkexec (polkit) is not installed: device changes are unavailable.");
  return {
    platform: "linux",
    source: "sysfs (/sys/devices)",
    host: os.hostname() || "This computer",
    os: osName(),
    collectedAt: Math.floor(Date.now() / 1000),
    elapsedMs: Date.now() - t0,
    elevated: isRoot(),
    canModify: true,
    warnings,
    devices,
  };
}

const commands = {
  app_info: async (_a, ctx) => ({ name: "Bosun Device Manager", version: VERSION, platform: "linux", elevated: isRoot(), canModify: true, dataDir: dataDir(ctx) }),
  snapshot: async (_a, ctx) => snapshot(ctx),
  action: async ({ kind, id }, ctx) => {
    kind = String(kind || "");
    id = id == null ? "" : String(id);
    if (!ACTIONS.includes(kind)) throw new Error(`Unknown action ${kind}`);
    if (id.length > 512 || id.includes("\0") || (kind !== "devices.rescan" && !id.trim())) throw new Error("Invalid device instance ID");
    let ok = true;
    let message;
    try {
      message = await act(kind, id, ctx);
    } catch (e) {
      ok = false;
      message = e.message;
    }
    try {
      auditAppend(dataDir(ctx), auditEntry(kind, id, ok, message, isRoot()));
    } catch (e) {
      console.error("[bosun] audit log write failed:", e.message);
    }
    if (!ok) throw new Error(message);
    return { ok: true, message };
  },
  audit_log: async (_a, ctx) => auditRead(dataDir(ctx), 500),
  relaunch_elevated: async () => {
    throw new Error("On Linux each change is authorized through polkit (pkexec); no restart is needed.");
  },
  save_report: async ({ name, content }, ctx) => {
    const { dialog, app } = require("electron");
    let base;
    try {
      base = path.join(app.getPath("documents"), "Bosun Device Manager");
    } catch {
      base = path.join(dataDir(ctx), "reports");
    }
    const res = await dialog.showSaveDialog(ctx.win, {
      title: "Export from Bosun",
      defaultPath: path.join(base, sanitize(name)),
    });
    if (res.canceled || !res.filePath) throw new Error("Export cancelled");
    fs.mkdirSync(path.dirname(res.filePath), { recursive: true });
    fs.writeFileSync(res.filePath, String(content ?? ""));
    return res.filePath;
  },
};

module.exports = {
  commands,
  _test: { parseIds, pciClass, usbClass, parseUevent, cleanList, normalizeTree, Sysfs, auditEntry, auditAppend, auditRead, sanitize, resolveTarget, applyDisabled, ROOT_ID },
};
