// NAVARCH backend: pure parsers with fixture strings (runs on any OS).
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { _test: T } = require("../tools/navarch");

test("meminfo is converted to bytes", () => {
  const m = T.parseMeminfo("MemTotal:       16303428 kB\nMemAvailable:    9000000 kB\nHugePages_Total:       0\n");
  assert.equal(m.MemTotal, 16303428 * 1024);
  assert.equal(m.MemAvailable, 9000000 * 1024);
  assert.equal(m.HugePages_Total, 0);
});

test("/proc/stat cpu usage from two samples", () => {
  const a = T.parseProcStat("cpu  100 0 100 800 0 0 0 0 0 0\ncpu0 50 0 50 400 0 0 0 0 0 0\nintr 1 2 3\n");
  const b = T.parseProcStat("cpu  150 0 150 900 0 0 0 0 0 0\ncpu0 100 0 50 450 0 0 0 0 0 0\n");
  assert.equal(a.length, 2);
  assert.equal(a[0].name, "cpu");
  assert.equal(T.cpuUsage(a[0], b[0]), 50);
  assert.equal(T.cpuUsage(a[1], b[1]), 50);
  assert.equal(T.cpuUsage(null, b[0]), 0);
});

test("diskstats and net/dev", () => {
  const d = T.parseDiskstats("   8       0 sda 100 0 2000 0 50 0 4000 0 0 0 0\n 259 0 nvme0n1 1 0 8 0 1 0 16 0 0 0 0\n");
  assert.deepEqual(d.sda, { read: 2000 * 512, write: 4000 * 512 });
  assert.equal(d.nvme0n1.write, 16 * 512);
  const n = T.parseNetDev(
    "Inter-|   Receive                                                |  Transmit\n face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed\n    lo:    1000      10    0    0    0     0          0         0     1000      10    0    0    0     0       0          0\n  eth0: 5000 20 0 0 0 0 0 0 7000 30 0 0 0 0 0 0\n"
  );
  assert.deepEqual(n.eth0, { rx: 5000, tx: 7000 });
  assert.deepEqual(n.lo, { rx: 1000, tx: 1000 });
});

test("/proc/<pid>/stat handles spaces and parentheses in the name", () => {
  const s = T.parseProcPidStat("1234 (Web Content (x)) S 1 1234 1234 0 -1 4194560 100 0 0 0 250 50 0 0 20 0 30 0 5000 123456789 2048 18446744073709551615");
  assert.equal(s.pid, 1234);
  assert.equal(s.name, "Web Content (x)");
  assert.equal(s.state, "S");
  assert.equal(s.utime, 250);
  assert.equal(s.stime, 50);
  assert.equal(s.threads, 30);
  assert.equal(s.rss, 2048);
});

test("cpuinfo brand and physical core count", () => {
  const c = T.parseCpuinfo(
    "processor\t: 0\nvendor_id\t: GenuineIntel\nmodel name\t: Intel(R) Core(TM) i7\ncpu MHz\t\t: 2400.123\nphysical id\t: 0\ncore id\t\t: 0\n\nprocessor\t: 1\nphysical id\t: 0\ncore id\t\t: 0\n\nprocessor\t: 2\nphysical id\t: 0\ncore id\t\t: 1\n"
  );
  assert.equal(c.brand, "Intel(R) Core(TM) i7");
  assert.equal(c.vendor, "GenuineIntel");
  assert.equal(c.mhz, 2400);
  assert.equal(c.physical, 2);
});

test("desktop entries: only visible applications", () => {
  assert.deepEqual(T.parseDesktop("[Desktop Entry]\nType=Application\nName=Firefox\nName[de]=Feuerfuchs\n", "System"), { name: "Firefox", version: "", publisher: "", source: "System" });
  assert.equal(T.parseDesktop("[Desktop Entry]\nType=Application\nName=Hidden\nNoDisplay=true\n", "System"), null);
  assert.equal(T.parseDesktop("[Desktop Entry]\nType=Link\nName=Web\n", "System"), null);
  assert.equal(T.parseDesktop("[Desktop Action new]\nName=New\n[Desktop Entry]\nType=Application\nName=App\n", "User").name, "App");
});

test("lspci -mm, services, journal and cron", () => {
  const l = T.parseLspciMM('00:02.0 "VGA compatible controller" "Intel Corporation" "UHD Graphics 620" -r07 "Lenovo" "ThinkPad"\n');
  assert.deepEqual(l[0].slice(0, 4), ["00:02.0", "VGA compatible controller", "Intel Corporation", "UHD Graphics 620"]);

  const rows = T.parseServices("cron.service loaded active running Regular background program processing daemon\n● bad.service not-found inactive dead bad.service\n", "cron.service enabled enabled\n");
  assert.deepEqual(rows[0], ["cron", "Regular background program processing daemon", "running", "enabled", "loaded"]);
  assert.equal(rows[1][0], "bad");
  assert.equal(rows[1][4], "not-found");

  const j = T.parseJournal(
    JSON.stringify({ __REALTIME_TIMESTAMP: "1700000000000000", PRIORITY: "3", MESSAGE: "disk failed\nmore", SYSLOG_IDENTIFIER: "kernel", _TRANSPORT: "kernel", _PID: "" }) +
      "\nnot json\n" +
      JSON.stringify({ __REALTIME_TIMESTAMP: "1700000001000000", PRIORITY: "4", MESSAGE: [1, 2], _COMM: "app", _TRANSPORT: "journal", _PID: "9" })
  );
  assert.equal(j.length, 2);
  assert.equal(j[0][1], "Warning"); // newest first
  assert.equal(j[0][5], "(binary message)");
  assert.equal(j[0][3], "app");
  assert.equal(j[1][1], "Error");
  assert.equal(j[1][5], "disk failed");

  const sys = T.parseCron("SHELL=/bin/sh\n# comment\n17 * * * * root cd / && run-parts --report /etc/cron.hourly\n", "/etc/crontab", true);
  assert.deepEqual(sys, [["cd / && run-parts --report /etc/cron.hourly", "17 * * * *", "as root", "/etc/crontab"]]);
  const user = T.parseCron("0 5 * * 1 /home/u/backup.sh\n", "User crontab", false);
  assert.deepEqual(user, [["/home/u/backup.sh", "0 5 * * 1", "Scheduled", "User crontab"]]);
});

test("users and groups from passwd/group", () => {
  const passwd = "root:x:0:0:root:/root:/bin/bash\ndaemon:x:1:1::/:/usr/sbin/nologin\nalice:x:1000:1000:Alice:/home/alice:/bin/bash\nnobody:x:65534:65534::/:/usr/sbin/nologin\n";
  const group = "root:x:0:\nsudo:x:27:alice\nalice:x:1000:\nusers:x:100:alice,bob\n";
  const u = T.parseUsers(passwd, group, "alice");
  assert.deepEqual(u.map((x) => x.name), ["alice", "root"]);
  assert.deepEqual(u[0].groups, ["alice", "sudo", "users"]);
  assert.equal(u[0].current, true);
  const g = T.parseGroups(group);
  assert.deepEqual(g.find((r) => r[0] === "users"), ["users", "100", "alice, bob"]);
});

test("environment masks secrets; tree paths reject traversal", () => {
  const rows = T.envRows({ HOME: "/home/a", GITHUB_TOKEN: "abc", api_key: "x" });
  assert.deepEqual(rows.find((r) => r[0] === "GITHUB_TOKEN")[1], "••••••••");
  assert.deepEqual(rows.find((r) => r[0] === "api_key")[1], "••••••••");
  assert.deepEqual(rows.find((r) => r[0] === "HOME")[1], "/home/a");
  assert.deepEqual(T.safeSegments("kernel/random/"), ["kernel", "random"]);
  assert.deepEqual(T.safeSegments(""), []);
  assert.throws(() => T.safeSegments("kernel/../../etc"));
});

test("size formatting", () => {
  assert.equal(T.size(512), "512 B");
  assert.equal(T.size(1024 ** 3 * 931.5), "931.5 GB");
});
