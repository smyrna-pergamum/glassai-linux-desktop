// Muster backend: pure parsers and safety rules (fixture strings, runs on any OS).
//   node --test electron/test/tools-muster.test.js
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const L = require("../tools/sysmon-linux");
const muster = require("../tools/muster");

const T = muster._test;

test("exports every command the frontend calls", () => {
  for (const c of ["app_info", "snapshot", "set_interval", "process_detail", "end_process", "set_priority", "startup_items", "users", "services", "service_control", "open_location", "save_file", "relaunch_elevated"]) {
    assert.equal(typeof muster.commands[c], "function", c);
  }
});

test("parseStat handles spaces and parentheses in comm", () => {
  const s = L.parseStat("4242 (Web (Content) x) S 1200 4242 4242 0 -1 4194560 100 0 0 0 250 75 0 0 20 5 31 0 98765 1048576000 51200 18446744073709551615 0 0 0 0 0 0 0 0 0 0 0 0 17 3 0 0 0 0 0");
  assert.equal(s.pid, 4242);
  assert.equal(s.comm, "Web (Content) x");
  assert.equal(s.state, "S");
  assert.equal(s.ppid, 1200);
  assert.equal(s.utime + s.stime, 325);
  assert.equal(s.nice, 5);
  assert.equal(s.threads, 31);
  assert.equal(s.starttime, 98765);
  assert.equal(s.rss, 51200);
  assert.equal(s.processor, 3);
  assert.equal(L.parseStat("garbage"), null);
});

test("parseProcStat / meminfo / cpuinfo", () => {
  const st = L.parseProcStat("cpu  100 0 50 800 50 0 0 0 0 0\ncpu0 50 0 25 400 25 0 0 0 0 0\ncpu1 50 0 25 400 25 0 0 0 0 0\nbtime 1700000000\nprocs_running 3\n");
  assert.equal(st.cores.length, 2);
  assert.equal(st.total.total, 1000);
  assert.equal(st.total.idle, 850);
  assert.equal(st.btime, 1700000000);
  const mi = L.parseMeminfo("MemTotal:       16000000 kB\nMemAvailable:    8000000 kB\nHugePages_Total:       0\n");
  assert.equal(mi.MemTotal, 16000000 * 1024);
  assert.equal(mi.HugePages_Total, 0);
  const ci = L.parseCpuinfo("processor\t: 0\nvendor_id\t: AuthenticAMD\nmodel name\t: AMD Ryzen 5\ncpu MHz\t\t: 2296.000\nphysical id\t: 0\ncore id\t\t: 0\n\nprocessor\t: 1\nmodel name\t: AMD Ryzen 5\ncpu MHz\t\t: 1400.5\nphysical id\t: 0\ncore id\t\t: 0\n\nprocessor\t: 2\ncpu MHz\t\t: 3000\nphysical id\t: 0\ncore id\t\t: 1\n");
  assert.equal(ci.brand, "AMD Ryzen 5");
  assert.equal(ci.vendor, "AuthenticAMD");
  assert.deepEqual(ci.mhz, [2296, 1401, 3000]);
  assert.equal(ci.physical, 2);
});

test("mounts → disk list skips virtual, loop and bind duplicates", () => {
  const m = L.parseMounts(["/dev/sda2 / ext4 rw,relatime 0 0", "proc /proc proc rw 0 0", "/dev/loop3 /snap/core/1 squashfs ro 0 0", "/dev/sda2 /var/lib/docker ext4 rw 0 0", "/dev/sdb1 /media/My\\040Disk vfat rw 0 0", "tmpfs /run tmpfs rw 0 0"].join("\n"));
  const d = L.pickDiskMounts(m);
  assert.deepEqual(d.map((x) => x.mount), ["/", "/media/My Disk"]);
});

test("net/dev and diskstats", () => {
  const n = L.parseNetDev("Inter-|   Receive\n face |bytes packets errs\n    lo: 100 1 0 0 0 0 0 0 100 1 0 0 0 0 0 0\n  eth0: 5000 10 2 0 0 0 0 0 7000 12 1 0 0 0 0 0\n");
  assert.deepEqual(n.map((x) => [x.name, x.rx, x.tx, x.rxErr, x.txErr]), [["lo", 100, 100, 0, 0], ["eth0", 5000, 7000, 2, 1]]);
  const ds = L.parseDiskstats("   8       0 sda 100 0 2000 0 50 0 4000 0 0 0 0\n");
  assert.deepEqual(ds.get("sda"), { read: 2000 * 512, written: 4000 * 512 });
});

test("XDG desktop entries", () => {
  const e = L.parseDesktopEntry("# c\n[Desktop Entry]\nType=Application\nName=Syncthing\nName[de]=Synchro\nExec=/usr/bin/syncthing serve\nX-GNOME-Autostart-enabled=false\n[Desktop Action x]\nName=Other\n");
  assert.deepEqual(e, { name: "Syncthing", exec: "/usr/bin/syncthing serve", hidden: false, enabled: false });
  assert.equal(L.parseDesktopEntry("[Desktop Entry]\nName=A\nHidden=true\n").hidden, true);
  assert.equal(L.parseDesktopEntry("Name=nothing"), null);
});

test("descendants are deepest first and skip PID reuse / cycles", () => {
  const n = (pid, ppid, start) => ({ pid, ppid, start_time: start });
  const d = L.descendants(10, [n(1, null, 1), n(10, 1, 5), n(11, 10, 6), n(12, 10, 7), n(13, 11, 8), n(20, 1, 9)]);
  assert.deepEqual(d, [13, 11, 12]);
  assert.deepEqual(L.descendants(10, [n(10, 1, 50), n(30, 10, 40), n(31, 10, 60)]), [31]);
  assert.deepEqual(L.descendants(5, [n(5, 6, 0), n(6, 5, 0)]), [6]);
});

test("protection rules", () => {
  const own = 5000;
  assert.match(T.protectedReason(own, 1, "electron", "", own), /GlassAI itself/);
  assert.match(T.protectedReason(1, null, "systemd", "", own), /init/);
  assert.match(T.protectedReason(77, 2, "kworker/0:1", "", own), /kernel thread/);
  assert.match(T.protectedReason(6000, own, "electron", "/opt/glassai/electron --type=renderer", own), /part of GlassAI/);
  assert.equal(T.protectedReason(4000, 1, "firefox", "firefox", own), null);
});

test("nice <-> level round trip", () => {
  for (const [level, nice] of Object.entries(L.NICE_FOR)) assert.equal(L.levelForNice(nice), level);
});

test("users: sessions and accounts", () => {
  const procs = [
    { user: "ana", cpu: 5, mem: 100, readBps: 1, writeBps: 0 },
    { user: "ana", cpu: 2.5, mem: 50, readBps: 0, writeBps: 2 },
    { user: null, cpu: 1, mem: 400 },
    { user: "bob", cpu: 0, mem: 10 },
  ];
  const s = T.sessions(procs);
  assert.equal(s[0].user, "(system)");
  const ana = s.find((x) => x.user === "ana");
  assert.deepEqual([ana.processes, ana.mem, ana.cpu], [2, 150, 7.5]);
  const acc = T.accounts(procs, "root:x:0:0:root:/root:/bin/bash\ndaemon:x:1:1::/:/usr/sbin/nologin\nana:x:1000:1000::/home/ana:/bin/bash\nbob:x:1001:1001::/home/bob:/bin/zsh\nnobody:x:65534:65534::/:/usr/sbin/nologin\n", "root:x:0:\nsudo:x:27:ana\nana:x:1000:\nbob:x:1001:\n");
  assert.deepEqual(acc.map((a) => a.name), ["ana", "bob", "root"]);
  assert.deepEqual(acc[0].groups, ["ana", "sudo"]);
  assert.equal(acc[0].active, true);
  assert.equal(acc[2].active, false);
});

test("systemctl parsing (JSON, text fallback, unit files, show)", () => {
  const units = T.parseUnitsJson(JSON.stringify([
    { unit: "ssh.service", load: "loaded", active: "active", sub: "running", description: "OpenBSD Secure Shell server" },
    { unit: "apt-daily.service", load: "loaded", active: "inactive", sub: "dead", description: "Daily apt download activities" },
  ]));
  assert.equal(units.length, 2);
  const text = T.parseUnitsText("● cron.service loaded failed failed Regular background program processing daemon\n  ssh.service  loaded active running OpenBSD Secure Shell server\n");
  assert.deepEqual(text.map((u) => [u.unit, u.active, u.description]), [["cron.service", "failed", "Regular background program processing daemon"], ["ssh.service", "active", "OpenBSD Secure Shell server"]]);
  const modes = T.parseUnitFiles(JSON.stringify([{ unit_file: "ssh.service", state: "enabled", preset: "enabled" }]));
  assert.equal(modes.get("ssh.service"), "enabled");
  assert.equal(T.parseUnitFiles("ssh.service enabled enabled\ncron.service masked -\n").get("cron.service"), "masked");
  const show = T.parseShow("Id=ssh.service\nMainPID=812\nUser=\nFragmentPath=/usr/lib/systemd/system/ssh.service\n\nId=cron.service\nMainPID=0\nUser=\nFragmentPath=\n");
  assert.equal(show.get("ssh.service").pid, 812);
  const svc = T.toService(units[0], modes, show);
  assert.deepEqual(
    { name: svc.name, state: svc.state, startMode: svc.startMode, pid: svc.pid, account: svc.account },
    { name: "ssh", state: "Running", startMode: "Auto", pid: 812, account: "root" },
  );
  assert.equal(T.toService(units[1], new Map(), new Map()).state, "Stopped");
});

test("service_control rejects bad names and critical units without running anything", async () => {
  await assert.rejects(muster.commands.service_control({ name: "a;rm -rf /", action: "stop" }), /Invalid service name/);
  await assert.rejects(muster.commands.service_control({ name: "ssh", action: "delete" }), /Unknown action/);
  assert.ok(T.CRITICAL_UNITS.has("dbus"));
});

test("safe file names", () => {
  assert.equal(L.safeFileName("../../etc/passwd"), "_.._etc_passwd");
  assert.equal(L.safeFileName(""), "export.txt");
});
