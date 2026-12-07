// Demo dataset for browser preview ONLY (the desktop build never uses it).
// Values are illustrative; the UI shows a "DEMO DATA" badge whenever this is active.

const GB = 1024 ** 3;
const boot = Date.now() / 1000 - (12 * 86400 + 6 * 3600 + 42 * 60);

let cpuT = 0;
let cpuLoad = 15;
const rnd = () => Math.random();

const procs = [
  ['msedge.exe', 1240], ['Code.exe', 864], ['System', 186], ['Teams.exe', 612], ['explorer.exe', 142],
  ['MsMpEng.exe', 228], ['svchost.exe', 96], ['dwm.exe', 118], ['Muster-Task-Manager.exe', 84], ['OneDrive.exe', 72],
  ['SearchHost.exe', 164], ['WmiPrvSE.exe', 38], ['RuntimeBroker.exe', 42], ['spoolsv.exe', 18], ['lsass.exe', 26],
  ['powershell.exe', 74], ['Slack.exe', 388], ['WINWORD.EXE', 302], ['audiodg.exe', 22], ['ctfmon.exe', 16],
].map(([name, mb], i) => ({
  name, pid: [8420, 12044, 4, 9568, 1780, 3920, 1124, 1376, 15220, 9012, 7744, 5100, 6672, 2980, 900, 13880, 11204, 14420, 6012, 7200][i],
  ppid: [1780, 892, 4, 892, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 892, 892, 4, 4][i],
  exe: name.endsWith('.exe') ? `C:\\Program Files\\${name.replace('.exe', '')}\\${name}` : `C:\\Windows\\${name}`,
  cmd: name, user: name === 'System' ? 'SYSTEM' : 'DESKTOP-2Q9J1H\\Admin', status: 'Running',
  cpu: Math.max(0, (20 - i) * 0.3 * rnd() * (cpuLoad / 15)), mem: (mb + rnd() * 20) * 1048576, virt: 0,
  readBps: rnd() * 2e5, writeBps: rnd() * 1e5, readTotal: rnd() * 4e9, writeTotal: rnd() * 2e9,
  startTime: boot + i * 300, runTime: 3600 + i * 37, threads: 4 + (i % 9),
}));

export const demo = {
  async call(cmd, args = {}) {
    await new Promise((r) => setTimeout(r, cmd === 'snapshot' ? 10 : 260 + Math.random() * 380));
    switch (cmd) {
      case 'app_info':
        return { name: 'Muster Task Manager', version: '0.1.0', platform: 'windows', elevated: false, hostname: 'DESKTOP-2Q9J1H', os: 'Microsoft Windows 11 Pro', kernel: '10.0.26100', arch: 'x64', bootTime: boot, user: 'DESKTOP-2Q9J1H\\Admin', pid: 1234 };
      case 'snapshot': {
        cpuT += 1;
        const cpu = 14 + 10 * Math.sin(cpuT / 7) + Math.random() * 9;
        const cores = Array.from({ length: 8 }, (_, i) => Math.max(1, Math.min(100, cpu + (Math.random() - 0.5) * 30 + (i < 2 ? 8 : -4))));
        const memTotal = 16 * GB;
        const memUsed = 8.4 * GB + Math.random() * 0.4 * GB;
        return {
          seq: 1, ts: Date.now() / 1000, uptime: Date.now() / 1000 - boot, cpu: { total: cpu, perCore: cores, brand: '12th Gen Intel(R) Core(TM) i7-12700H', frequency: 2688, logical: 8, physical: 4 },
          mem: { total: memTotal, used: memUsed, available: memTotal - memUsed, swapTotal: 4 * GB, swapUsed: 0.2 * GB },
          disks: [{ name: 'System', mount: 'C:\\', fs: 'NTFS', kind: 'SSD', total: 1000 * GB, available: 356 * GB, removable: false }],
          diskRead: 42e6, diskWrite: 8e6, nets: [{ name: 'Wi-Fi', mac: '7C-21-4A-9B-12-F0', rxBps: 1.8e6, txBps: 2.4e5, rxTotal: 12e9, txTotal: 3e9 }],
          netRx: 1.8e6 + Math.random() * 2.4e6, netTx: 2.4e5 + Math.random() * 3e5,
          procs: procs.map((p) => ({ ...p, cpu: Math.max(0, (20 - (p.name.length % 18)) * 0.3 * Math.random() * (cpu / 15)), mem: p.mem, virt: 0, readBps: p.readBps, writeBps: p.writeBps, readTotal: p.readTotal, writeTotal: p.writeTotal, startTime: p.startTime, runTime: p.runTime, threads: p.threads })),
          threadTotal: 412,
        };
      }
      case 'set_interval': return Math.max(500, Math.min(10000, args.ms || 2000));
      case 'process_detail': return { pid: args.pid, priority: 'normal', cwd: 'C:\\Users\\Admin', root: null, sessionId: 1, protected: args.pid === 4 ? 'System is a critical Windows process.' : null };
      case 'end_process': return { ok: true, message: `[demo] Ended process ${args.pid} (tree=${args.tree}, force=${args.force}) — nothing was terminated.`, done: [args.pid], failed: [] };
      case 'set_priority': return { ok: true, message: `[demo] Priority ${args.level} set for ${args.pid} — nothing was changed.`, done: [args.pid], failed: [] };
      case 'startup_items': return [
        { name: 'SecurityHealth', command: '%windir%\\system32\\SecurityHealthSystray.exe', location: 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run', source: 'Registry', scope: 'system', enabled: true, path: null },
        { name: 'OneDrive', command: '"C:\\Program Files\\Microsoft OneDrive\\OneDrive.exe" /background', location: 'HKU\\S-1-5-21-3623811015-3361044348-30300820-1001\\Run', source: 'Registry', scope: 'user', enabled: true, path: null },
        { name: 'Docker Desktop', command: 'C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe -Autostart', location: 'HKU\\S-1-5-21-3623811015-3361044348-30300820-1001\\Run', source: 'Registry', scope: 'user', enabled: true, path: null },
      ];
      case 'users': return { sessions: [{ user: 'DESKTOP-2Q9J1H\\Admin', processes: 128, cpu: 6, mem: 4 * GB, readBps: 0, writeBps: 0 }], accounts: [{ name: 'Admin', id: 'S-1-5-21-3623811015-3361044348-30300820-1001', groups: ['Administrators'], active: true }] };
      case 'services': return [
        { name: 'WinDefend', displayName: 'Windows Defender Antivirus Service', state: 'Running', startMode: 'Auto', pid: 3920, path: 'C:\\WINDOWS\\system32\\svchost.exe -k WinDefend', account: 'LocalSystem', description: 'Provides the Windows Defender Antivirus service.' },
        { name: 'Spooler', displayName: 'Print Spooler', state: 'Running', startMode: 'Auto', pid: 9012, path: 'C:\\WINDOWS\\system32\\spoolsv.exe', account: 'LocalSystem', description: 'Manages print jobs.' },
        { name: 'W32Time', displayName: 'Windows Time', state: 'Running', startMode: 'Manual', pid: 1124, path: 'C:\\WINDOWS\\system32\\svchost.exe -k W32Time', account: 'LocalSystem', description: 'Maintains system time.' },
      ];
      case 'service_control': return { ok: true, message: `[demo] Service ${args.name}: ${args.action} would run here — no change was made.`, done: [], failed: [] };
      case 'open_location': return null;
      case 'save_file': return `Downloads\\${args.name}`;
      case 'relaunch_elevated': throw new Error('UAC relaunch is only available in the desktop app');
      default: throw new Error(`Unknown command ${cmd}`);
    }
  },
};
