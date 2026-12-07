// Bosun backend: id databases, classification, a fixture sysfs tree, audit log (runs on any OS).
// Fixtures avoid ':' in file names (forbidden on Windows) and symlinks; `subsystem` and
// `driver` are plain files holding the link target, as in the Rust tests.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { _test: T } = require("../tools/bosun");

const SAMPLE = "# comment\n8086  Intel Corporation\n\t1234  Test Device\n\t\t8086 0001  Subsystem\n\t46a6  Alder Lake-P GT2 [Iris Xe Graphics]\n10de  NVIDIA Corporation\n\t2504  GA106 [GeForce RTX 3060]\nC 03  Display controller\n\t00  VGA compatible controller\n";

test("pci.ids parser", () => {
  const db = T.parseIds(SAMPLE);
  assert.equal(db.vendor(0x8086), "Intel Corporation");
  assert.equal(db.device(0x8086, 0x46a6), "Alder Lake-P GT2 [Iris Xe Graphics]");
  assert.equal(db.device(0x10de, 0x2504), "GA106 [GeForce RTX 3060]");
  assert.equal(db.device(0x10de, 0x0000), null); // class section does not leak
  assert.equal(db.isEmpty(), false);
  assert.equal(T.parseIds("").isEmpty(), true);
});

test("classification and helpers", () => {
  assert.deepEqual(T.pciClass(0x030000), ["Display adapters", "display"]);
  assert.equal(T.pciClass(0x0c0330)[1], "usb");
  assert.equal(T.pciClass(0x028000)[1], "net");
  assert.equal(T.pciClass(0xff0000)[1], "unknown");
  assert.equal(T.usbClass(0x03)[1], "hid");
  assert.equal(T.usbClass(0x08)[0], "Disk drives");
  assert.equal(T.usbClass(0xe0)[1], "bluetooth");
  const u = T.parseUevent("A=1\nB = two\nbad line\n");
  assert.deepEqual(u, { A: "1", B: "two" });
  assert.deepEqual(T.cleanList([" A ", "", "B", "A"]), ["A", "B"]);
  assert.equal(T.sanitize("../../evil.html"), ".._.._evil.html");
  assert.equal(T.sanitize("a\\b:c.csv"), "a_b_c.csv");
  assert.equal(T.sanitize(".."), "report.txt");
});

test("normalizeTree drops missing parents and cycles", () => {
  const d = (id, parent) => ({ id, parent });
  const v = T.normalizeTree([d("root", null), d("a", "root"), d("b", "ghost"), d("x", "y"), d("y", "x"), d("s", "s")]);
  assert.equal(v[1].parent, "root");
  assert.equal(v[2].parent, null);
  assert.ok(v[3].parent === null || v[4].parent === null);
  assert.equal(v[5].parent, null);
});

function fixture() {
  const r = fs.mkdtempSync(path.join(os.tmpdir(), "bosun-sysfs-"));
  const put = (rel, content) => {
    const p = path.join(r, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
  };
  put("class/dmi/id/sys_vendor", "LENOVO\n");
  put("class/dmi/id/product_name", "ThinkPad X1\n");
  put("devices/pci0000_00/uevent", "");
  const gpu = "devices/pci0000_00/0000_00_02.0";
  put(`${gpu}/uevent`, "DRIVER=i915\nPCI_CLASS=30000\nPCI_SUBSYS_ID=17AA:22E4\nMODALIAS=pci:v00008086d000046A6sv000017AAsd000022E4bc03sc00i00\n");
  put(`${gpu}/subsystem`, "../../../bus/pci\n");
  put(`${gpu}/driver`, "../../../bus/pci/drivers/i915\n");
  put(`${gpu}/vendor`, "0x8086\n");
  put(`${gpu}/device`, "0x46a6\n");
  put(`${gpu}/class`, "0x030000\n");
  put(`${gpu}/power/uevent`, "");
  const x = "devices/pci0000_00/0000_00_14.0";
  put(`${x}/uevent`, "DRIVER=xhci_hcd\n");
  put(`${x}/subsystem`, "/sys/bus/pci");
  put(`${x}/driver`, "/sys/bus/pci/drivers/xhci_hcd");
  put(`${x}/vendor`, "0x8086");
  put(`${x}/device`, "0x51ed");
  put(`${x}/class`, "0x0c0330");
  const hub = `${x}/usb1`;
  put(`${hub}/uevent`, "DEVTYPE=usb_device\nDRIVER=usb\n");
  put(`${hub}/subsystem`, "/sys/bus/usb");
  put(`${hub}/driver`, "/sys/bus/usb/drivers/usb");
  put(`${hub}/idVendor`, "1d6b");
  put(`${hub}/idProduct`, "0002");
  put(`${hub}/bDeviceClass`, "09");
  put(`${hub}/product`, "xHCI Host Controller");
  const m = `${hub}/1-2`;
  put(`${m}/uevent`, "DEVTYPE=usb_device\nDRIVER=usb\n");
  put(`${m}/subsystem`, "/sys/bus/usb");
  put(`${m}/idVendor`, "046d");
  put(`${m}/idProduct`, "c077");
  put(`${m}/bDeviceClass`, "00");
  put(`${m}/product`, "USB Optical Mouse");
  put(`${m}/manufacturer`, "Logitech");
  put(`${m}/speed`, "1.5");
  const i = `${m}/1-2_1.0`;
  put(`${i}/uevent`, "DEVTYPE=usb_interface\nDRIVER=usbhid\nINTERFACE=3/1/2\n");
  put(`${i}/subsystem`, "/sys/bus/usb");
  put(`${i}/driver`, "/sys/bus/usb/drivers/usbhid");
  put(`${i}/bInterfaceClass`, "03");
  const nd = "devices/pci0000_00/0000_00_1f.4";
  put(`${nd}/uevent`, "PCI_CLASS=C0500\n");
  put(`${nd}/subsystem`, "/sys/bus/pci");
  put(`${nd}/vendor`, "0x8086");
  put(`${nd}/device`, "0x51a3");
  put(`${nd}/class`, "0x0c0500");
  put("devices/LNXSYSTM_00/uevent", "MODALIAS=acpi:LNXSYSTM:\n");
  put("devices/LNXSYSTM_00/subsystem", "/sys/bus/acpi");
  put("devices/LNXSYSTM_00/hid", "LNXSYSTM");
  put("devices/LNXSYSTM_00/PNP0C0A_00/uevent", "");
  put("devices/LNXSYSTM_00/PNP0C0A_00/subsystem", "/sys/bus/acpi");
  put("devices/LNXSYSTM_00/PNP0C0A_00/hid", "PNP0C0A");
  put("devices/LNXSYSTM_00/PNP0C0A_00/status", "0");
  put("devices/virtual/net/lo/uevent", "INTERFACE=lo\nIFINDEX=1\n");
  put("devices/virtual/net/lo/subsystem", "/sys/class/net");
  put("devices/virtual/net/lo/address", "00:00:00:00:00:00");
  put("devices/system/memory/memory0/uevent", "");
  put("devices/system/memory/memory0/subsystem", "/sys/bus/memory");
  put("module/i915/srcversion", "ABC123");
  return r;
}

const byId = (v, suffix) => {
  const d = v.find((x) => x.id.endsWith(suffix));
  assert.ok(d, `missing ${suffix}`);
  return d;
};

test("sysfs walk builds the connection tree with names and drivers", (t) => {
  const root = fixture();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const devs = new T.Sysfs(root, T.parseIds("8086  Intel Corporation\n\t46a6  Alder Lake-P GT2 [Iris Xe Graphics]\n"), T.parseIds("")).collect();

  assert.equal(devs[0].id, T.ROOT_ID);
  assert.equal(devs[0].name, "LENOVO ThinkPad X1");

  const gpu = byId(devs, "0000_00_02.0");
  assert.equal(gpu.id, "/sys/devices/pci0000_00/0000_00_02.0");
  assert.equal(gpu.name, "Alder Lake-P GT2 [Iris Xe Graphics]");
  assert.equal(gpu.manufacturer, "Intel Corporation");
  assert.equal(gpu.class, "Display adapters");
  assert.equal(gpu.parent, "/sys/devices/pci0000_00");
  assert.equal(gpu.driver.name, "i915");
  assert.equal(gpu.driver.version, "ABC123");
  assert.ok(gpu.hardwareIds.includes("PCI\\VEN_8086&DEV_46A6"));
  assert.ok(gpu.hardwareIds.some((h) => h.includes("SUBSYS_17AA22E4")));
  assert.equal(gpu.status, "ok");
  assert.equal(gpu.canToggle, true);

  const mouse = byId(devs, "/1-2");
  assert.equal(mouse.name, "USB Optical Mouse");
  assert.equal(mouse.manufacturer, "Logitech");
  assert.ok(mouse.parent.endsWith("/usb1"));
  assert.equal(mouse.hardwareIds[0], "USB\\VID_046D&PID_C077");
  assert.equal(mouse.description, "USB 1.5 Mbit/s");

  const iface = byId(devs, "1-2_1.0");
  assert.equal(iface.kind, "hid");
  assert.equal(iface.driver.name, "usbhid");
  assert.equal(byId(devs, "/usb1").class, "Universal Serial Bus controllers");
});

test("sysfs walk flags problems, hidden devices and filters noise", (t) => {
  const root = fixture();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const devs = new T.Sysfs(root, T.parseIds(""), T.parseIds("")).collect();

  const nodrv = byId(devs, "0000_00_1f.4");
  assert.equal(nodrv.status, "problem");
  assert.equal(nodrv.name, "PCI device 8086:51a3");

  const bat = byId(devs, "PNP0C0A_00");
  assert.equal(bat.class, "Batteries");
  assert.equal(bat.present, false);
  assert.equal(bat.hidden, true);
  assert.equal(bat.status, "notPresent");

  const lo = byId(devs, "virtual/net/lo");
  assert.equal(lo.hidden, true);
  assert.equal(lo.kind, "net");
  assert.equal(lo.canToggle, false);

  assert.ok(!devs.some((d) => d.id.includes("memory0")));
  assert.ok(!devs.some((d) => d.id.endsWith("/power")));

  // a device Bosun unbound shows as disabled; once it has a driver again it is forgotten
  const disabled = new Set([nodrv.id, "/sys/devices/gone", byId(devs, "0000_00_02.0").id]);
  assert.equal(T.applyDisabled(devs, disabled), true);
  assert.equal(nodrv.status, "disabled");
  assert.deepEqual([...disabled], [nodrv.id]);
});

test("action targets are validated against sysfs", (t) => {
  const root = fixture();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const r = T.resolveTarget("/sys/devices/pci0000_00/0000_00_02.0", root);
  assert.deepEqual(r, { bus: "pci", busId: "0000_00_02.0", driver: "i915" });
  assert.equal(T.resolveTarget("/sys/devices/pci0000_00/0000_00_1f.4", root).driver, "");
  assert.throws(() => T.resolveTarget("/sys/devices/../../etc", root), /Invalid/);
  assert.throws(() => T.resolveTarget("/etc/passwd", root), /Invalid/);
  assert.throws(() => T.resolveTarget("/sys/devices/virtual/net/lo", root), /PCI and USB/);
  assert.throws(() => T.resolveTarget("/sys/devices/nope", root), /no longer exists/);
});

test("audit log round trip, newest first", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bosun-audit-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  T.auditAppend(dir, T.auditEntry("device.disable", "/sys/devices/x", true, "ok", false));
  T.auditAppend(dir, T.auditEntry("devices.rescan", "", false, "denied", false));
  fs.appendFileSync(path.join(dir, "audit.log"), "{corrupt\n");
  const v = T.auditRead(dir, 10);
  assert.equal(v.length, 2);
  assert.equal(v[0].action, "devices.rescan");
  assert.equal(v[1].target, "/sys/devices/x");
  assert.equal(T.auditRead(dir, 1).length, 1);
  assert.deepEqual(T.auditRead(path.join(dir, "missing")), []);
});
