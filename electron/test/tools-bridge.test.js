// Bridge backend: Linux command-output parsers with fixture strings, input guards, action
// results and the action audit trail (runs on any OS; no Linux tools are executed).
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const P = require("../tools/bridge-parsers");
const { _test: T } = require("../tools/bridge");

test("key=value and colon blocks", () => {
  assert.deepEqual(P.parseKeyValue('NAME="Ubuntu"\n# c\nID=ubuntu\nVERSION_ID=\'24.04\''), { NAME: "Ubuntu", ID: "ubuntu", VERSION_ID: "24.04" });
  const h = P.parseColonBlock(" Static hostname: box\n       Icon name: computer-vm\n  Operating System: Ubuntu 24.04 LTS\n");
  assert.equal(h["Static hostname"], "box");
  assert.equal(h["Operating System"], "Ubuntu 24.04 LTS");
});

test("/proc parsers", () => {
  const m = P.parseMeminfo("MemTotal:       16000000 kB\nMemAvailable:    6000000 kB\nSwapTotal:       2000000 kB\nSwapFree:        1500000 kB\n");
  assert.equal(m.memTotal, 16000000 * 1024);
  assert.equal(m.memUsed, 10000000 * 1024);
  assert.equal(m.swapUsed, 500000 * 1024);
  const a = P.parseProcStat("cpu  100 0 100 800 0 0 0 0 0 0\ncpu0 100 0 100 800 0 0 0 0 0 0\nbtime 1700000000\n");
  const b = P.parseProcStat("cpu  150 0 150 900 0 0 0 0 0 0\ncpu0 150 0 150 900 0 0 0 0 0 0\nbtime 1700000000\n");
  assert.equal(a.btime, 1700000000);
  assert.deepEqual(P.cpuPercent(a.cpus, b.cpus).map(Math.round), [50, 50]);
  const nd = P.parseNetDev("Inter-|   Receive\n face |bytes\n  eth0: 1000 10 0 0 0 0 0 0 2000 20 0 0 0 0 0 0\n    lo: 5 1 0 0 0 0 0 0 5 1 0 0 0 0 0 0\n");
  assert.deepEqual(nd.eth0, { rx: 1000, tx: 2000 });
  const st = P.parsePidStat("1234 (my (odd) proc) S 1 1234 1234 0 -1 4194560 100 0 0 0 30 20 0 0 20 0 1 0 500 1000000 250 18446744073709551615");
  assert.equal(st.name, "my (odd) proc");
  assert.equal(st.ppid, 1);
  assert.equal(st.cpu, 50);
  assert.equal(st.rss, 250);
});

test("lspci -vmmnnk, lsusb, lsmod, modinfo", () => {
  const pci = P.parseLspci("Slot:\t00:02.0\nClass:\tVGA compatible controller [0300]\nVendor:\tIntel Corporation [8086]\nDevice:\tAlder Lake-P GT2 [46a6]\nRev:\t0c\nDriver:\ti915\nModule:\ti915\n\nSlot:\t00:14.0\nClass:\tUSB controller [0c03]\nVendor:\tIntel Corporation [8086]\nDevice:\tUSB 3.2 xHCI [51ed]\n");
  assert.equal(pci.length, 2);
  assert.deepEqual([pci[0].classId, pci[0].vendorId, pci[0].deviceId, pci[0].driver], ["0300", "8086", "46a6", "i915"]);
  assert.equal(pci[1].driver, "");
  const usb = P.parseLsusb("Bus 001 Device 002: ID 046D:C52B Logitech, Inc. Unifying Receiver\nBus 002 Device 001: ID 1d6b:0003\n");
  assert.equal(usb[0].id, "046d:c52b");
  assert.equal(usb[1].name, "USB device");
  const mods = P.parseLsmod("Module                  Size  Used by\nsnd_hda_intel          61440  3\nsnd_pcm               196608  2 snd_hda_intel,snd_hda_codec\n");
  assert.deepEqual(mods[1].usedBy, ["snd_hda_intel", "snd_hda_codec"]);
  assert.deepEqual(mods[0].usedBy, []);
  const info = P.parseModinfo("filename:       /lib/modules/6.8.0/kernel/drivers/gpu/drm/i915/i915.ko.zst\nlicense:        GPL and additional rights\nauthor:         A\nauthor:         B\nsigner:         Build key\nfilename:       (builtin)\nname:           ext4\nlicense:        GPL\n");
  assert.equal(info.i915.license, "GPL and additional rights");
  assert.equal(info.i915.author, "A, B");
  assert.equal(info.ext4.filename, "(builtin)");
});

test("lsblk / findmnt / smartctl mapping", () => {
  const lsblk = { blockdevices: [
    { name: "nvme0n1", path: "/dev/nvme0n1", type: "disk", size: 512110190592, model: "Samsung SSD 980", serial: "S1", rota: false, tran: "nvme", pttype: "gpt", rev: "1B4Q", mountpoints: [null], children: [
      { name: "nvme0n1p1", path: "/dev/nvme0n1p1", type: "part", size: 536870912, fstype: "vfat", parttypename: "EFI System", start: 2048, partn: 1, mountpoints: ["/boot/efi"], fsused: "6291456", fsavail: "530579456" },
      { name: "nvme0n1p2", path: "/dev/nvme0n1p2", type: "part", size: 511571132416, fstype: "crypto_LUKS", parttypename: "Linux filesystem", start: 1050624, partn: 2, mountpoints: [null], children: [
        { name: "dm_crypt-0", path: "/dev/mapper/dm_crypt-0", type: "crypt", size: 511554355200, fstype: "ext4", mountpoints: ["/"] } ] } ] },
    { name: "loop0", type: "loop", size: 1000 },
    { name: "sr0", type: "rom", size: 1024, rm: true },
  ] };
  const { disks, partitions } = P.mapLsblk(lsblk, { nvme0n1: P.mapSmart({ smart_status: { passed: true }, nvme_smart_health_information_log: { temperature: 38, percentage_used: 3, power_on_hours: 1200 } }) });
  assert.equal(disks.length, 2);
  assert.deepEqual([disks[0].media, disks[0].bus, disks[0].style, disks[0].health, disks[0].temperature, disks[0].wear], ["SSD", "NVME", "GPT", "Healthy", 38, 3]);
  assert.equal(disks[1].media, "Optical");
  assert.equal(partitions.length, 3);
  assert.equal(partitions[0].system, true);
  assert.equal(partitions[0].offset, 2048 * 512);
  assert.equal(partitions[1].encrypted, true);
  assert.deepEqual([partitions[2].depth, partitions[2].kind, partitions[2].mounts[0]], [1, "crypt", "/"]);
  const fm = P.mapFindmnt({ filesystems: [{ target: "/", source: "/dev/mapper/x", fstype: "ext4", size: 100, avail: 40, used: 60, children: [{ target: "/home", source: "/dev/sdb1", fstype: "xfs", size: 10, avail: 5, used: 5 }] }] });
  assert.deepEqual(fm.map((v) => v.mount), ["/", "/home"]);
  assert.equal(fm[0].free, 40);
  assert.equal(P.mapSmart({ smart_status: { passed: false } }).health, "Failing");
  assert.equal(P.mapSmart({ ata_smart_attributes: { table: [{ id: 231, value: 90 }] } }).wear, 10);
});

test("systemctl show → services", () => {
  const blocks = P.parseSystemctlShow("Id=ssh.service\nDescription=OpenBSD Secure Shell server\nActiveState=active\nSubState=running\nUnitFileState=enabled\nMainPID=812\nUser=\nFragmentPath=/usr/lib/systemd/system/ssh.service\nExecStart={ path=/usr/sbin/sshd ; argv[]=/usr/sbin/sshd -D ; }\nType=notify\n\nId=foo.service\nActiveState=failed\nSubState=failed\nUnitFileState=masked\nMainPID=0\nDynamicUser=yes\n");
  assert.equal(blocks.length, 2);
  const [a, b] = blocks.map(P.mapService);
  assert.deepEqual([a.name, a.state, a.start, a.pid, a.path, a.account], ["ssh.service", "Running", "Enabled", 812, "/usr/sbin/sshd", "root"]);
  assert.deepEqual([b.state, b.start, b.account, b.display], ["Failed", "Masked", "(dynamic)", "foo.service"]);
});

test("passwd, group, lastlog, who, login.defs", () => {
  const pw = P.parsePasswd("root:x:0:0:root:/root:/bin/bash\njan:x:1000:1000:Jan Doe,,,:/home/jan:/bin/zsh\n#c\n");
  assert.deepEqual(pw[1], { name: "jan", uid: 1000, gid: 1000, fullName: "Jan Doe", home: "/home/jan", shell: "/bin/zsh" });
  const gr = P.parseGroup("sudo:x:27:jan,ops\njan:x:1000:\n");
  assert.deepEqual(gr[0].members, ["jan", "ops"]);
  assert.deepEqual(gr[1].members, []);
  const ll = P.parseLastlog("Username         Port     From             Latest\nroot                                       **Never logged in**\njan              pts/0    10.0.0.5         Tue Mar  4 10:15:02 +0100 2025\n");
  assert.equal(ll.root, null);
  assert.equal(ll.jan, "2025-03-04T09:15:02.000Z");
  const who = P.parseWho("jan      seat0        2025-03-04 10:15 (login screen)\njan      pts/1        2025-03-04 11:00 (10.0.0.5)\n");
  assert.deepEqual(who[1], { user: "jan", line: "pts/1", since: "2025-03-04 11:00", from: "10.0.0.5" });
  assert.deepEqual(P.parseWho("root     pts/3        Dec  7 15:27 (:0)\n")[0], { user: "root", line: "pts/3", since: "Dec  7 15:27", from: ":0" });
  assert.equal(P.parseLoginDefs("# x\nPASS_MAX_DAYS\t99999\nUID_MIN 1000\n").UID_MIN, "1000");
});

test("journal → events and 24 h summary", () => {
  const now = Date.parse("2025-03-04T12:00:00Z");
  const us = (iso) => String(Date.parse(iso) * 1000);
  const text = [
    { PRIORITY: "3", MESSAGE: "disk error", SYSLOG_IDENTIFIER: "kernel", __REALTIME_TIMESTAMP: us("2025-03-04T11:30:00Z"), _TRANSPORT: "kernel", __CURSOR: "c1" },
    { PRIORITY: "4", MESSAGE: [104, 105], _COMM: "app", _PID: "77", __REALTIME_TIMESTAMP: us("2025-03-04T10:10:00Z"), _SYSTEMD_UNIT: "app.service", _UID: "1000" },
    { PRIORITY: "2", MESSAGE: "old", SYSLOG_IDENTIFIER: "x", __REALTIME_TIMESTAMP: us("2025-03-01T10:00:00Z") },
    { PRIORITY: "6", MESSAGE: "info", SYSLOG_IDENTIFIER: "y", __REALTIME_TIMESTAMP: us("2025-03-04T11:59:00Z") },
  ].map((o) => JSON.stringify(o)).join("\n") + "\nnot json\n";
  const rows = P.parseJournal(text);
  assert.equal(rows.length, 4);
  assert.deepEqual([rows[0].level, rows[0].levelName, rows[0].provider], [2, "Error", "kernel"]);
  assert.deepEqual([rows[1].message, rows[1].id, rows[1].task, rows[1].user], ["hi", 77, "app.service", "uid 1000"]);
  assert.equal(P.journalLevel(0)[1], "Emergency");
  assert.equal(P.LEVEL_RANGE[3], "4");
  const s = P.summarizeEvents(rows, now);
  assert.deepEqual([s.critical, s.error, s.warning], [0, 1, 1]);
  assert.equal(s.hours.length, 24);
  assert.equal(s.hours[23].error, 1);
  assert.equal(s.top.length, 2);
});

test("timers and crontab", () => {
  const t = P.mapTimers([{ unit: "apt-daily.timer", activates: "apt-daily.service", next: 1741089600000000, last: 0 }]);
  assert.equal(t[0].nextRun, "2025-03-04T12:00:00.000Z");
  assert.equal(t[0].lastRun, null);
  const c = P.parseCrontab("SHELL=/bin/sh\n# m h dom mon dow user command\n17 * * * * root cd / && run-parts --report /etc/cron.hourly\n@reboot root /opt/x\n", "/etc/crontab", true);
  assert.equal(c.length, 2);
  assert.deepEqual([c[0].schedule, c[0].user, c[0].command], ["17 * * * *", "root", "cd / && run-parts --report /etc/cron.hourly"]);
  assert.deepEqual([c[1].schedule, c[1].user, c[1].command], ["@reboot", "root", "/opt/x"]);
  assert.equal(P.parseCrontab("*/5 * * * * echo hi\n", "crontab (jan)")[0].command, "echo hi");
});

test("network: ss, ip -j, resolv.conf, ufw", () => {
  const ss = P.parseSs('tcp   LISTEN 0      4096   127.0.0.53%lo:53        0.0.0.0:*     users:(("systemd-resolve",pid=600,fd=14))\ntcp   ESTAB  0      0      10.0.0.2:22     10.0.0.5:51000\nudp   UNCONN 0      0      0.0.0.0:5353    0.0.0.0:*\n');
  assert.deepEqual(ss.map((x) => x.state), ["Listen", "Established", "Listen"]);
  assert.deepEqual([ss[0].process, ss[0].pid, ss[1].process], ["systemd-resolve", 600, ""]);
  const addrs = [
    { ifindex: 1, ifname: "lo", flags: ["LOOPBACK", "UP", "LOWER_UP"], operstate: "UNKNOWN", link_type: "loopback", address: "00:00:00:00:00:00", mtu: 65536, addr_info: [{ family: "inet", local: "127.0.0.1", prefixlen: 8 }] },
    { ifindex: 2, ifname: "wlp2s0", flags: ["BROADCAST", "UP", "LOWER_UP"], operstate: "UP", link_type: "ether", address: "aa:bb", mtu: 1500, addr_info: [{ family: "inet", local: "192.168.1.20", prefixlen: 24, dynamic: true }, { family: "inet6", local: "fe80::1", prefixlen: 64 }] },
    { ifindex: 3, ifname: "eth0", flags: ["BROADCAST"], operstate: "DOWN", link_type: "ether", address: "cc:dd", mtu: 1500, addr_info: [] },
  ];
  const routes = [{ dst: "default", gateway: "192.168.1.1", dev: "wlp2s0", protocol: "dhcp", metric: 600 }, { dst: "192.168.1.0/24", dev: "wlp2s0", protocol: "kernel", scope: "link", prefsrc: "192.168.1.20" }];
  const ad = P.mapAdapters(addrs, routes, { wlp2s0: { wireless: true, speed: 0 }, eth0: { speed: 1000 } });
  assert.deepEqual(ad.map((a) => a.status), ["Up", "Up", "Disabled"]);
  assert.deepEqual([ad[0].media, ad[1].media, ad[1].dhcp, ad[1].gateway[0], ad[2].speed], ["Loopback", "Wi-Fi", "Dynamic", "192.168.1.1", "1 Gbps"]);
  assert.deepEqual(P.mapRoutes(routes).map((r) => r.nextHop), ["192.168.1.1", "on-link"]);
  assert.deepEqual(P.parseResolvConf("# x\nnameserver 1.1.1.1\nnameserver  9.9.9.9\nsearch lan\n"), ["1.1.1.1", "9.9.9.9"]);
  const ufw = P.parseUfw("Status: active\nLogging: on (low)\nDefault: deny (incoming), allow (outgoing), disabled (routed)\nNew profiles: skip\n\nTo                         Action      From\n--                         ------      ----\n22/tcp                     ALLOW IN    Anywhere\n80,443/tcp (Nginx Full)    DENY IN     10.0.0.0/8\n");
  assert.equal(ufw.enabled, true);
  assert.deepEqual([ufw.inbound, ufw.outbound], ["deny", "allow"]);
  assert.deepEqual(ufw.rules[1], { to: "80,443/tcp (Nginx Full)", action: "DENY", direction: "IN", from: "10.0.0.0/8" });
  assert.equal(P.parseUfw("Status: inactive\n").enabled, false);
});

test("software: dpkg, flatpak, snap, apt, desktop entries", () => {
  const d = P.parseDpkg("bash\t5.2-1\t1800\tinstall ok installed\tshells\tUbuntu Devs <u@x>\tamd64\tGNU Bourne Again SHell\nold\t1\t1\tdeinstall ok config-files\tmisc\tX\tall\tgone\n");
  assert.equal(d.length, 1);
  assert.deepEqual([d[0].size, d[0].publisher, d[0].source], [1800 * 1024, "Ubuntu Devs", "apt"]);
  const f = P.parseFlatpak("org.gnome.Calculator\tCalculator\t46.1\tflathub\tsystem\t12.3 MB\n");
  assert.deepEqual([f[0].id, f[0].scope, f[0].sizeText], ["org.gnome.Calculator", "system", "12.3 MB"]);
  const s = P.parseSnap("Name     Version   Rev    Tracking       Publisher   Notes\ncore22   20240111  1122   latest/stable  canonical✓  base\nfirefox  123.0     3836   latest/stable  mozilla✓    -\n");
  assert.deepEqual([s[0].name, s[0].publisher, s[0].notes, s[1].rev], ["core22", "canonical", "base", "3836"]);
  const u = P.parseAptUpgradable("Listing...\nopenssl/noble-security 3.0.13-0ubuntu3.1 amd64 [upgradable from: 3.0.13-0ubuntu3]\nvim/noble-updates 2:9.1 amd64 [upgradable from: 2:9.0]\n");
  assert.deepEqual(u.map((x) => [x.name, x.security]), [["openssl", true], ["vim", false]]);
  const e = P.parseDesktopEntry("[Desktop Entry]\nName=Thing\nName[de]=Ding\nExec=thing --bg\nX-GNOME-Autostart-enabled=false\n[Desktop Action x]\nName=Other\n");
  assert.deepEqual([e.Name, e.Exec, e["X-GNOME-Autostart-enabled"]], ["Thing", "thing --bg", "false"]);
});

test("power and security helpers", () => {
  const b = P.mapPowerSupply("BAT0", "POWER_SUPPLY_TYPE=Battery\nPOWER_SUPPLY_STATUS=Discharging\nPOWER_SUPPLY_CAPACITY=81\nPOWER_SUPPLY_CYCLE_COUNT=-1\nPOWER_SUPPLY_ENERGY_FULL_DESIGN=57000000\nPOWER_SUPPLY_ENERGY_FULL=51300000\nPOWER_SUPPLY_POWER_NOW=7500000\nPOWER_SUPPLY_MANUFACTURER=LGC\nPOWER_SUPPLY_MODEL_NAME=5B10\n");
  assert.deepEqual([b.type, b.charge, b.cycles, b.designCapacity, b.fullCapacity, b.powerNow, b.model], ["Battery", 81, null, 57000, 51300, 7.5, "LGC 5B10"]);
  const ac = P.mapPowerSupply("AC", "POWER_SUPPLY_TYPE=Mains\nPOWER_SUPPLY_ONLINE=1\n");
  assert.equal(ac.online, true);
  assert.deepEqual(P.parsePowerProfiles("  performance:\n    Driver: intel_pstate\n\n* balanced:\n    Driver: intel_pstate\n\n  power-saver:\n"), [{ name: "performance", active: false }, { name: "balanced", active: true }, { name: "power-saver", active: false }]);
  assert.equal(P.parseSbState("SecureBoot enabled\n"), true);
  assert.equal(P.parseSbState("SecureBoot disabled\n"), false);
  assert.equal(P.parseSbState("EFI variables are not supported on this system\n"), null);
  const inh = P.parseInhibitors("WHO            UID  USER PID  COMM           WHAT         WHY                       MODE\nNetworkManager 0    root 812  NetworkManager sleep        NetworkManager needs to … delay\n\n1 inhibitors listed.\n");
  assert.equal(inh.length, 1);
  assert.deepEqual([inh[0].who, inh[0].what, inh[0].mode], ["NetworkManager", "sleep", "delay"]);
});

test("input guards reject option injection and bad names", () => {
  T.checkUnit("ssh.service");
  T.checkUnit("getty@tty1.service");
  T.checkUnit("apt-daily.timer");
  for (const bad of ["-x.service", "ssh", "a b.service", "../x.service", "x.service;rm"]) assert.throws(() => T.checkUnit(bad), /Invalid unit/);
  T.checkName("jan", "user");
  T.checkName("ops-team", "group");
  for (const bad of ["-o", "a:b", "x y", "", "a".repeat(70)]) assert.throws(() => T.checkName(bad, "user"));
  T.checkPkg("libc6");
  T.checkPkg("g++-13");
  for (const bad of ["-y", "Foo", "a b", "x;y"]) assert.throws(() => T.checkPkg(bad));
});

test("pkexec exit codes map to clear results", () => {
  assert.deepEqual(T.result({ code: 0, stdout: "done" }, "ok"), { ok: true, message: "ok", output: "done" });
  assert.match(T.result({ code: 126 }).message, /cancelled/);
  assert.match(T.result({ code: 127 }).message, /Not authorized/);
  assert.match(T.result({ code: 127, missing: true, stderr: "pkexec is not installed" }).message, /not installed/);
  assert.match(T.result({ code: 1, stderr: "a\nb\nFailed to start foo.service: Unit not found." }).message, /Unit not found/);
});

test("actions validate input before anything runs", async () => {
  await assert.rejects(T.ACTIONS["service.start"]({ name: "--now.service" }), /Invalid unit/);
  await assert.rejects(T.ACTIONS["service.startup"]({ name: "ssh.service", mode: "weird" }), /Unknown startup mode/);
  await assert.rejects(T.ACTIONS["config.hostname"]({ name: "-bad" }), /Host names/);
  await assert.rejects(T.ACTIONS["config.timezone"]({ tz: "../../etc/shadow" }), /Invalid time zone/);
  await assert.rejects(T.ACTIONS["software.remove"]({ name: "-y", source: "apt" }), /Invalid package/);
  await assert.rejects(T.ACTIONS["power.profile"]({ profile: "x; rm" }), /Invalid profile/);
});

test("storage scan of a fixture tree", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bridge-test-"));
  try {
    fs.mkdirSync(path.join(dir, "a"));
    fs.writeFileSync(path.join(dir, "a", "big.bin"), Buffer.alloc(4096));
    fs.writeFileSync(path.join(dir, "small.txt"), "hello");
    const r = T.storageScan(dir, 5);
    assert.equal(r.files, 2);
    assert.ok(r.total >= 4101);
    assert.equal(r.children[0].name || path.basename(r.children[0].path), "a");
    assert.ok(r.largest[0].path.endsWith("big.bin"));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
