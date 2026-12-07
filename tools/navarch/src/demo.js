// Demo backend for the browser preview (`npm run dev`) and the README screenshots.
// It mimics the Tauri commands with made-up but plausible data.

const G = 1024 ** 3;
const now = () => Math.floor(Date.now() / 1000);
const BOOT = now() - (2 * 86400 + 14 * 3600 + 32 * 60);
let t = 0;
const wave = (base, amp, speed, seed) => Math.max(0, base + amp * Math.sin(t * speed + seed) + (Math.random() - 0.5) * amp * 0.9);

const STATIC = {
  app_version: '0.2.0',
  platform: 'windows',
  os_name: 'Windows 11 Pro',
  os_version: '11 (26100)',
  display_version: '24H2',
  build: '26100.2894',
  edition: 'Professional',
  kernel: '10.0.26100',
  arch: 'x86_64',
  hostname: 'NAVARCH-PC',
  username: 'Administrator',
  distro_id: 'windows',
  desktop: null,
  install_date: now() - 86400 * 212,
  boot_time: BOOT,
  cpu: { brand: 'Intel(R) Core(TM) Ultra 7 155H', vendor: 'GenuineIntel', physical_cores: 16, logical_cores: 22, frequency_mhz: 3210 },
  memory_total: 15.9 * G,
  swap_total: 4 * G,
  gpus: [{ vendor: 'NVIDIA', model: 'NVIDIA GeForce RTX 4060 Laptop GPU', vram_total: 8 * G }],
  board_vendor: 'Northwind Systems',
  board_name: 'NW-155H',
  product_vendor: 'Northwind Systems',
  product_name: 'Aurora 16',
  model: null,
  tree_label: 'Windows Registry',
};

const IFACES = [
  { name: 'Ethernet 2', mac: '3c:7c:3f:a1:42:9e', ips: ['192.168.1.45', 'fe80::1c2a:9f3e:7b10:4c21'], up: true, mtu: 1500, link_mbps: 1000 },
  { name: 'Wi-Fi', mac: '8c:17:59:2d:e0:11', ips: [], up: false, mtu: 1500, link_mbps: null },
  { name: 'vEthernet (WSL)', mac: '00:15:5d:aa:10:01', ips: ['172.29.160.1'], up: true, mtu: 1500, link_mbps: 10000 },
  { name: 'Loopback Pseudo-Interface 1', mac: '00:00:00:00:00:00', ips: ['127.0.0.1', '::1'], up: true, mtu: 1500, link_mbps: null },
];
const totals = IFACES.map(() => [Math.random() * 40 * G, Math.random() * 6 * G]);

const PROCS = [
  ['chrome.exe', 6.1, 1.21], ['Code.exe', 4.2, 0.86], ['navarch-system-properties.exe', 1.4, 0.09], ['explorer.exe', 0.9, 0.18],
  ['MsMpEng.exe', 1.8, 0.27], ['Teams.exe', 1.1, 0.52], ['Spotify.exe', 0.6, 0.31], ['dwm.exe', 1.3, 0.12], ['svchost.exe', 0.4, 0.06],
  ['OneDrive.exe', 0.2, 0.09], ['SearchHost.exe', 0.1, 0.14], ['nvcontainer.exe', 0.3, 0.05], ['RuntimeBroker.exe', 0.1, 0.03],
  ['steam.exe', 0.5, 0.21], ['Discord.exe', 0.7, 0.33], ['powershell.exe', 0.2, 0.08], ['WindowsTerminal.exe', 0.3, 0.07],
  ['audiodg.exe', 0.4, 0.02], ['lsass.exe', 0.1, 0.02], ['csrss.exe', 0.1, 0.01], ['ctfmon.exe', 0.0, 0.02], ['sihost.exe', 0.0, 0.03],
];

export function live() {
  t += 1;
  const cpu = Math.min(100, wave(12, 6, 0.35, 0));
  const memUsed = (6.7 + Math.sin(t / 3) * 0.35 + (Math.random() - 0.5) * 0.4) * G;
  const rx = wave(8.7, 4, 0.5, 1) * 125000;
  const tx = wave(1.2, 0.7, 0.6, 2) * 125000;
  IFACES.forEach((_, i) => { if (i === 0) { totals[i][0] += rx * 2; totals[i][1] += tx * 2; } });
  return {
    ts: now(),
    uptime: now() - BOOT,
    cpu_usage: cpu,
    cpu_cores: Array.from({ length: 22 }, (_, i) => Math.min(100, wave(cpu, 14, 0.4, i))),
    cpu_mhz: Math.round(3210 + Math.sin(t / 3) * 380),
    mem_total: STATIC.memory_total,
    mem_used: memUsed,
    mem_available: STATIC.memory_total - memUsed,
    swap_total: 4 * G,
    swap_used: 0.6 * G,
    gpus: [{ model: STATIC.gpus[0].model, usage: Math.min(100, wave(18, 7, 0.45, 3)), mem_used: 1.2 * G, mem_total: 8 * G }],
    disks: [
      { name: 'System', mount: 'C:\\', fs: 'NTFS', kind: 'SSD', total: 200 * G, available: 143.7 * G, removable: false, read_bps: wave(2, 2, 0.7, 4) * 1e6, write_bps: wave(1, 1, 0.8, 5) * 1e6 },
      { name: 'Data', mount: 'D:\\', fs: 'NTFS', kind: 'SSD', total: 931 * G, available: 611 * G, removable: false, read_bps: 0, write_bps: 0 },
      { name: 'Archive', mount: 'E:\\', fs: 'exFAT', kind: 'HDD', total: 1863 * G, available: 1743 * G, removable: true, read_bps: 0, write_bps: 0 },
    ],
    disk_read_bps: wave(2, 2, 0.7, 4) * 1e6,
    disk_write_bps: wave(1, 1, 0.8, 5) * 1e6,
    net_rx_bps: rx,
    net_tx_bps: tx,
    interfaces: IFACES.map((f, i) => ({ ...f, rx_bps: i === 0 ? rx : 0, tx_bps: i === 0 ? tx : 0, total_rx: totals[i][0], total_tx: totals[i][1] })),
    temps: [
      { label: 'CPU Package', temp: 54 + Math.sin(t / 4) * 4, max: 71, critical: 100 },
      { label: 'GPU', temp: 47 + Math.sin(t / 5) * 3, max: 63, critical: 95 },
      { label: 'NVMe SSD', temp: 41, max: 48, critical: 80 },
    ],
    load_avg: null,
    process_count: 247,
  };
}

function processes() {
  return PROCS.map(([name, cpu, gb], i) => ({
    pid: 1000 + i * 412,
    name,
    cpu: Math.max(0, cpu + (Math.random() - 0.5) * cpu * 0.6),
    memory: gb * G,
    read_bps: i < 5 ? Math.random() * 400000 : 0,
    write_bps: i < 3 ? Math.random() * 200000 : 0,
    user: i % 5 === 4 ? 'SYSTEM' : 'Administrator',
    status: 'Run',
    exe: `C:\\Program Files\\${name.replace('.exe', '')}\\${name}`,
  })).sort((a, b) => b.cpu - a.cpu);
}

const SECURITY = [
  { id: 'firewall', label: 'Firewall', state: 'on', detail: 'Domain, Private, Public profiles on' },
  { id: 'antivirus', label: 'Antivirus', state: 'on', detail: 'Microsoft Defender Antivirus' },
  { id: 'definitions', label: 'Virus definitions', state: 'on', detail: 'Up to date' },
  { id: 'uac', label: 'User Account Control', state: 'on', detail: 'On, notify on app changes' },
  { id: 'secureboot', label: 'Secure Boot', state: 'on', detail: 'UEFI Secure Boot enabled' },
  { id: 'hvci', label: 'Memory integrity', state: 'on', detail: 'Core isolation on' },
  { id: 'encryption', label: 'BitLocker', state: 'on', detail: 'C: encrypted' },
];
const REMOTE = [
  { id: 'rdp', label: 'Remote Desktop', state: 'off', detail: 'Incoming connections not allowed' },
  { id: 'assist', label: 'Remote Assistance', state: 'on', detail: 'Invitations allowed' },
  { id: 'ssh', label: 'SSH server', state: 'off', detail: 'OpenSSH service not installed' },
  { id: 'winrm', label: 'Windows Remote Management', state: 'off', detail: 'Service manual' },
  { id: 'vnc', label: 'VNC', state: 'off', detail: 'No VNC server listening' },
];
const PROTECTION = [
  { id: 'restore', label: 'System Restore', state: 'on', detail: 'Protection on for the system drive' },
  { id: 'points', label: 'Restore points', state: 'on', detail: '4 available · latest 2026-11-28 09:12 (Windows Update)' },
  { id: 'vss', label: 'Volume Shadow Copy', state: 'on', detail: 'Service manual' },
  { id: 'filehistory', label: 'File History', state: 'info', detail: 'Service manual' },
  { id: 'recovery', label: 'Recovery environment', state: 'on', detail: 'Recovery partition files present' },
];

const APPS = [
  ['7-Zip 24.08 (x64)', '24.08', 'Igor Pavlov'], ['Adobe Acrobat (64-bit)', '25.001.20432', 'Adobe'], ['Discord', '1.0.9172', 'Discord Inc.'],
  ['Git', '2.47.1', 'The Git Development Community'], ['Google Chrome', '131.0.6778.86', 'Google LLC'], ['Microsoft 365 Apps for business', '16.0.18227', 'Microsoft Corporation'],
  ['Microsoft Edge', '131.0.2903.70', 'Microsoft Corporation'], ['Microsoft Teams', '24295.606.3238', 'Microsoft Corporation'], ['Microsoft Visual C++ 2015-2022 Redistributable (x64)', '14.42.34433', 'Microsoft Corporation'],
  ['Microsoft Visual Studio Code', '1.95.3', 'Microsoft Corporation'], ['Mozilla Firefox (x64 en-US)', '133.0', 'Mozilla'], ['Node.js', '22.11.0', 'Node.js Foundation'],
  ['NVIDIA Graphics Driver 566.14', '566.14', 'NVIDIA Corporation'], ['NVIDIA PhysX System Software', '9.23.1019', 'NVIDIA Corporation'], ['OBS Studio', '30.2.3', 'OBS Project'],
  ['PowerToys (Preview) x64', '0.86.0', 'Microsoft Corporation'], ['Python 3.13.0 (64-bit)', '3.13.150.0', 'Python Software Foundation'], ['Realtek Audio Driver', '6.0.9733.1', 'Realtek Semiconductor Corp.'],
  ['Rustup: the Rust toolchain installer', '1.27.1', 'The Rust Project Developers'], ['Spotify', '1.2.52.442', 'Spotify AB'], ['Steam', '2.10.91.91', 'Valve Corporation'],
  ['VLC media player', '3.0.21', 'VideoLAN'], ['Windows Subsystem for Linux', '2.3.26.0', 'Microsoft Corporation'], ['Zoom Workplace', '6.2.11', 'Zoom Video Communications, Inc.'],
].map(([name, version, publisher], i) => ({ name, version, publisher, source: i % 6 === 5 ? 'User' : 'System' }));

const tbl = (columns, rows, note = null) => ({ columns, rows, note });

const TABLES = {
  devices: tbl(['Device', 'Class', 'Manufacturer', 'Status'], [
    ['Realtek Audio', 'MEDIA', 'Realtek', 'OK'], ['NVIDIA High Definition Audio', 'MEDIA', 'NVIDIA', 'OK'], ['Intel(R) Smart Sound Technology', 'MEDIA', 'Intel Corporation', 'OK'],
    ['Bluetooth LE Generic Attribute Service', 'Bluetooth', 'Microsoft', 'OK'], ['Intel(R) Wireless Bluetooth(R)', 'Bluetooth', 'Intel Corporation', 'OK'],
    ['Integrated Camera', 'Camera', 'Microsoft', 'OK'], ['Intel(R) Core(TM) Ultra 7 155H', 'Processor', 'Intel', 'OK'],
    ['NVIDIA GeForce RTX 4060 Laptop GPU', 'Display', 'NVIDIA', 'OK'], ['Intel(R) Arc(TM) Graphics', 'Display', 'Intel Corporation', 'OK'],
    ['Samsung SSD 990 PRO 1TB', 'DiskDrive', '(Standard disk drives)', 'OK'], ['WDC WD20SPZX-22UA7T0 USB Device', 'DiskDrive', '(Standard disk drives)', 'OK'],
    ['HID Keyboard Device', 'Keyboard', '(Standard keyboards)', 'OK'], ['HID-compliant mouse', 'Mouse', 'Microsoft', 'OK'],
    ['Generic Monitor (DELL U2723QE)', 'Monitor', '(Standard monitor types)', 'OK'], ['Intel(R) Ethernet Connection I219-V', 'Net', 'Intel', 'OK'],
    ['Intel(R) Wi-Fi 6E AX211 160MHz', 'Net', 'Intel Corporation', 'OK'], ['WAN Miniport (IKEv2)', 'Net', 'Microsoft', 'OK'],
    ['USB Root Hub (USB 3.0)', 'USB', '(Standard USB HUBs)', 'OK'], ['Unknown USB Device (Device Descriptor Request Failed)', 'USB', '(Standard USB Host Controller)', 'Error 43'],
    ['Trusted Platform Module 2.0', 'SecurityDevices', '(Standard)', 'OK'], ['Microsoft ACPI-Compliant System', 'System', 'Microsoft', 'OK'],
    ['High precision event timer', 'System', '(Standard system devices)', 'OK'], ['PCI Express Root Port', 'System', 'Intel', 'OK'],
  ]),
  disks: tbl(['Disk', 'Model', 'Interface', 'Size', 'Partitions', 'Status'], [
    ['Disk 0', 'Samsung SSD 990 PRO 1TB', 'SCSI', '931.5 GB', '4', 'OK'],
    ['Disk 1', 'WDC WD20SPZX-22UA7T0 USB Device', 'USB', '1.8 TB', '1', 'OK'],
  ]),
  services: tbl(['Service', 'Display name', 'Status', 'Startup', 'Account'], [
    ['AudioSrv', 'Windows Audio', 'Running', 'Auto', 'NT AUTHORITY\\LocalService'], ['BITS', 'Background Intelligent Transfer Service', 'Running', 'Manual', 'LocalSystem'],
    ['BthServ', 'Bluetooth Support Service', 'Running', 'Manual', 'NT AUTHORITY\\LocalService'], ['CryptSvc', 'Cryptographic Services', 'Running', 'Auto', 'NT Authority\\NetworkService'],
    ['DiagTrack', 'Connected User Experiences and Telemetry', 'Stopped', 'Disabled', 'LocalSystem'], ['Dnscache', 'DNS Client', 'Running', 'Auto', 'NT AUTHORITY\\NetworkService'],
    ['EventLog', 'Windows Event Log', 'Running', 'Auto', 'NT AUTHORITY\\LocalService'], ['Fax', 'Fax', 'Stopped', 'Manual', 'NT AUTHORITY\\NetworkService'],
    ['MpsSvc', 'Windows Defender Firewall', 'Running', 'Auto', 'NT Authority\\LocalService'], ['NVDisplay.ContainerLocalSystem', 'NVIDIA Display Container LS', 'Running', 'Auto', 'LocalSystem'],
    ['Spooler', 'Print Spooler', 'Running', 'Auto', 'LocalSystem'], ['sshd', 'OpenSSH SSH Server', 'Stopped', 'Manual', 'LocalSystem'],
    ['TermService', 'Remote Desktop Services', 'Stopped', 'Manual', 'NT Authority\\NetworkService'], ['Themes', 'Themes', 'Running', 'Auto', 'LocalSystem'],
    ['W32Time', 'Windows Time', 'Stopped', 'Manual', 'NT AUTHORITY\\LocalService'], ['WinDefend', 'Microsoft Defender Antivirus Service', 'Running', 'Auto', 'LocalSystem'],
    ['WinRM', 'Windows Remote Management (WS-Management)', 'Stopped', 'Manual', 'NT AUTHORITY\\NetworkService'], ['wuauserv', 'Windows Update', 'Running', 'Manual', 'LocalSystem'],
    ['WSearch', 'Windows Search', 'Running', 'Auto', 'LocalSystem'], ['VSS', 'Volume Shadow Copy', 'Stopped', 'Manual', 'LocalSystem'],
  ]),
  events: tbl(['Time', 'Level', 'Log', 'Source', 'Event ID', 'Message'], [
    ['2026-12-04 10:12:44', 'Warning', 'System', 'Microsoft-Windows-Time-Service', '134', 'NtpClient was unable to set a manual peer to use as a time source.'],
    ['2026-12-04 09:58:03', 'Error', 'Application', 'Application Error', '1000', 'Faulting application name: legacy-updater.exe, version: 2.1.0.0'],
    ['2026-12-04 09:31:17', 'Warning', 'System', 'Microsoft-Windows-DNS-Client', '1014', 'Name resolution for the name wpad timed out after none of the configured DNS servers responded.'],
    ['2026-12-04 08:47:52', 'Error', 'System', 'Microsoft-Windows-WindowsUpdateClient', '20', 'Installation Failure: Windows failed to install the following update with error 0x80073D02.'],
    ['2026-12-03 22:15:09', 'Warning', 'Application', 'Microsoft-Windows-Search', '10023', 'The protocol host process did not respond and is being forcibly terminated.'],
    ['2026-12-03 19:02:41', 'Critical', 'System', 'Microsoft-Windows-Kernel-Power', '41', 'The system has rebooted without cleanly shutting down first.'],
    ['2026-12-03 18:55:30', 'Warning', 'System', 'Microsoft-Windows-Kernel-PnP', '219', 'The driver \\Driver\\WudfRd failed to load for the device USB\\VID_0000.'],
    ['2026-12-03 14:20:11', 'Error', 'System', 'Service Control Manager', '7000', 'The Example Updater service failed to start due to the following error.'],
    ['2026-12-03 11:06:58', 'Warning', 'Application', 'VSS', '8224', 'The VSS service is shutting down due to idle timeout.'],
    ['2026-12-02 21:44:27', 'Error', 'Application', '.NET Runtime', '1026', 'Application: helper.exe CoreCLR Version: 8.0.1124.51707'],
  ], 'Latest critical, error and warning events from the System and Application logs'),
  tasks: tbl(['Task', 'Folder', 'Status', 'Triggers', 'Author'], [
    ['GoogleUpdaterTaskSystem', '\\', 'Ready', 'Daily, Logon', 'Google LLC'], ['MicrosoftEdgeUpdateTaskMachineCore', '\\', 'Ready', 'Logon, Daily', 'Microsoft Corporation'],
    ['NvDriverUpdateCheckDaily', '\\', 'Ready', 'Daily', 'NVIDIA Corporation'], ['OneDrive Standalone Update Task', '\\', 'Ready', 'Time', 'Microsoft Corporation'],
    ['ScheduledDefrag', '\\Microsoft\\Windows\\Defrag\\', 'Ready', '', 'Microsoft Corporation'], ['ProactiveScan', '\\Microsoft\\Windows\\Chkdsk\\', 'Ready', '', 'Microsoft Corporation'],
    ['Windows Defender Scheduled Scan', '\\Microsoft\\Windows\\Windows Defender\\', 'Ready', '', 'Microsoft Corporation'], ['SR', '\\Microsoft\\Windows\\SystemRestore\\', 'Ready', 'Daily, Boot', 'Microsoft Corporation'],
    ['Schedule Scan', '\\Microsoft\\Windows\\UpdateOrchestrator\\', 'Ready', 'Time', 'Microsoft Corporation'], ['QueueReporting', '\\Microsoft\\Windows\\Windows Error Reporting\\', 'Ready', 'Logon', 'Microsoft Corporation'],
    ['Consolidator', '\\Microsoft\\Windows\\Customer Experience Improvement Program\\', 'Disabled', 'Time', 'Microsoft Corporation'], ['BackupTask', '\\Microsoft\\Windows\\Registry\\', 'Ready', '', 'Microsoft Corporation'],
  ]),
  groups: tbl(['Group', 'Members'], [
    ['Administrators', 'Administrator'], ['Device Owners', ''], ['Distributed COM Users', ''], ['Event Log Readers', ''], ['Guests', 'Guest'], ['Hyper-V Administrators', ''],
    ['Performance Log Users', ''], ['Remote Desktop Users', ''], ['Remote Management Users', ''], ['Users', 'Administrator, Guest'],
  ]),
  environment: tbl(['Variable', 'Value'], [
    ['ComSpec', 'C:\\WINDOWS\\system32\\cmd.exe'], ['COMPUTERNAME', 'NAVARCH-PC'], ['GITHUB_TOKEN', '••••••••'], ['NUMBER_OF_PROCESSORS', '22'], ['OS', 'Windows_NT'],
    ['Path', 'C:\\WINDOWS\\system32;C:\\WINDOWS;C:\\Program Files\\Git\\cmd;C:\\Users\\Administrator\\.cargo\\bin'], ['PROCESSOR_ARCHITECTURE', 'AMD64'],
    ['ProgramFiles', 'C:\\Program Files'], ['SystemDrive', 'C:'], ['SystemRoot', 'C:\\WINDOWS'], ['TEMP', 'C:\\Users\\Administrator\\AppData\\Local\\Temp'],
    ['USERNAME', 'Administrator'], ['USERPROFILE', 'C:\\Users\\Administrator'], ['windir', 'C:\\WINDOWS'],
  ]),
};

const TREE = {
  '': { keys: ['HKEY_LOCAL_MACHINE', 'HKEY_CURRENT_USER', 'HKEY_CLASSES_ROOT', 'HKEY_USERS', 'HKEY_CURRENT_CONFIG'], values: [], note: 'Read-only view of the Windows registry' },
  HKEY_LOCAL_MACHINE: { keys: ['BCD00000000', 'HARDWARE', 'SAM', 'SECURITY', 'SOFTWARE', 'SYSTEM'], values: [] },
  'HKEY_LOCAL_MACHINE/SOFTWARE': { keys: ['Classes', 'Clients', 'Google', 'Intel', 'Microsoft', 'NVIDIA Corporation', 'ODBC', 'Policies', 'Realtek', 'WOW6432Node'], values: [] },
  'HKEY_LOCAL_MACHINE/SOFTWARE/Microsoft': { keys: ['Windows', 'Windows Defender', 'Windows NT'], values: [] },
  'HKEY_LOCAL_MACHINE/SOFTWARE/Microsoft/Windows NT': { keys: ['CurrentVersion'], values: [] },
  'HKEY_LOCAL_MACHINE/SOFTWARE/Microsoft/Windows NT/CurrentVersion': {
    keys: ['AppCompatFlags', 'Fonts', 'Image File Execution Options', 'NetworkList', 'ProfileList', 'Winlogon'],
    values: [
      ['CurrentBuild', 'REG_SZ', '26100'], ['CurrentMajorVersionNumber', 'REG_DWORD', '0x0000000a (10)'], ['DisplayVersion', 'REG_SZ', '24H2'],
      ['EditionID', 'REG_SZ', 'Professional'], ['InstallationType', 'REG_SZ', 'Client'], ['ProductName', 'REG_SZ', 'Windows 10 Pro'],
      ['RegisteredOwner', 'REG_SZ', 'Administrator'], ['SystemRoot', 'REG_SZ', 'C:\\WINDOWS'], ['UBR', 'REG_DWORD', '0x00000b4e (2894)'],
    ],
  },
};

const USERS = [
  { name: 'Administrator', id: 'S-1-5-21-1004', groups: ['Administrators', 'Users'], current: true },
  { name: 'Guest', id: 'S-1-5-21-501', groups: ['Guests'], current: false },
  { name: 'DefaultAccount', id: 'S-1-5-21-503', groups: ['System Managed Accounts Group'], current: false },
];

const TOOLS = [
  ['monitor', 'Task Manager', 'activity'], ['devices', 'Device Manager', 'chip'], ['disks', 'Disk Management', 'drive'], ['services', 'Services', 'layers'],
  ['events', 'Event Viewer', 'log'], ['tasks', 'Task Scheduler', 'clock'], ['registry', 'Registry Editor', 'database'], ['terminal', 'Terminal', 'terminal'],
  ['sysinfo', 'System Information', 'info'], ['protection', 'System Protection', 'shield'], ['remote', 'Remote Desktop', 'monitor'], ['settings', 'Settings', 'settings'],
].map(([id, label, icon]) => ({ id, label, icon, available: true }));

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

export async function demoInvoke(cmd, args = {}) {
  switch (cmd) {
    case 'get_static': return structuredClone(STATIC);
    case 'get_live': return live();
    case 'get_processes': return processes();
    case 'get_checks': await delay(150); return structuredClone({ security: SECURITY, remote: REMOTE, protection: PROTECTION }[args.kind] || []);
    case 'get_software': await delay(200); return { apps: APPS, packages: [] };
    case 'get_users': return USERS;
    case 'get_tools': return TOOLS;
    case 'get_table': await delay(200); return structuredClone(TABLES[args.kind] || tbl(['Name'], []));
    case 'get_tree': {
      const node = TREE[args.path || ''];
      if (!node) return { path: args.path, keys: [], values: [], note: 'Demo data covers HKEY_LOCAL_MACHINE/SOFTWARE/Microsoft/Windows NT/CurrentVersion' };
      return { path: args.path || '', keys: node.keys, values: node.values, note: node.note || null };
    }
    case 'check_online': return true;
    case 'open_tool': case 'open_link': return null;
    case 'save_report': return 'Downloads/navarch-report.json';
    case 'reveal_report': return null;
    default: throw new Error(`demo: unknown command ${cmd}`);
  }
}
