// Demo dataset for browser preview ONLY (the desktop build never uses it).
// Values are illustrative; the UI shows a "DEMO DATA" badge whenever this is active.

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const iso = (hoursAgo) => new Date(Date.now() - hoursAgo * 3600e3).toISOString();
const GB = 1024 ** 3;

const boot = Date.now() / 1000 - (12 * 86400 + 6 * 3600 + 42 * 60);
let cpuT = 0;
const procs = [
  ['msedge.exe', 1240], ['Code.exe', 864], ['System', 186], ['Teams.exe', 612], ['explorer.exe', 142], ['MsMpEng.exe', 228], ['svchost.exe', 96],
  ['dwm.exe', 118], ['Bridge-Computer-Management.exe', 84], ['OneDrive.exe', 72], ['SearchHost.exe', 164], ['WmiPrvSE.exe', 38], ['RuntimeBroker.exe', 42], ['spoolsv.exe', 18],
  ['lsass.exe', 26], ['powershell.exe', 74], ['Slack.exe', 388], ['WINWORD.EXE', 302], ['audiodg.exe', 22], ['ctfmon.exe', 16],
].map(([name, mb], i) => ({ name, mb, pid: [8420, 12044, 4, 9568, 1780, 3920, 1124, 1376, 15220, 9012, 7744, 5100, 6672, 2980, 900, 13880, 11204, 14420, 6012, 7200][i] }));

const services = [
  ['AudioSrv', 'Windows Audio', 'Running', 'Auto', 'NT AUTHORITY\\LocalService'], ['BITS', 'Background Intelligent Transfer Service', 'Stopped', 'Manual', 'LocalSystem'],
  ['BFE', 'Base Filtering Engine', 'Running', 'Auto', 'NT AUTHORITY\\LocalService'], ['CryptSvc', 'Cryptographic Services', 'Running', 'Auto', 'NT Authority\\NetworkService'],
  ['Dhcp', 'DHCP Client', 'Running', 'Auto', 'NT Authority\\LocalService'], ['Dnscache', 'DNS Client', 'Running', 'Auto', 'NT AUTHORITY\\NetworkService'],
  ['EventLog', 'Windows Event Log', 'Running', 'Auto', 'NT AUTHORITY\\LocalService'], ['LanmanServer', 'Server', 'Running', 'Auto', 'LocalSystem'],
  ['LanmanWorkstation', 'Workstation', 'Running', 'Auto', 'NT AUTHORITY\\NetworkService'], ['mpssvc', 'Windows Defender Firewall', 'Running', 'Auto', 'NT Authority\\LocalService'],
  ['Spooler', 'Print Spooler', 'Running', 'Auto', 'LocalSystem'], ['RemoteRegistry', 'Remote Registry', 'Stopped', 'Disabled', 'NT AUTHORITY\\LocalService'],
  ['Schedule', 'Task Scheduler', 'Running', 'Auto', 'LocalSystem'], ['W32Time', 'Windows Time', 'Running', 'Manual', 'NT AUTHORITY\\LocalService'],
  ['WinDefend', 'Microsoft Defender Antivirus Service', 'Running', 'Auto', 'LocalSystem'], ['WinRM', 'Windows Remote Management (WS-Management)', 'Stopped', 'Manual', 'NT AUTHORITY\\NetworkService'],
  ['wuauserv', 'Windows Update', 'Running', 'Manual', 'LocalSystem'], ['WSearch', 'Windows Search', 'Running', 'Auto (Delayed)', 'LocalSystem'],
  ['TermService', 'Remote Desktop Services', 'Stopped', 'Manual', 'NT Authority\\NetworkService'], ['SysMain', 'SysMain', 'Running', 'Auto', 'LocalSystem'],
  ['TrkWks', 'Distributed Link Tracking Client', 'Running', 'Auto', 'LocalSystem'], ['VSS', 'Volume Shadow Copy', 'Stopped', 'Manual', 'LocalSystem'],
  ['WlanSvc', 'WLAN AutoConfig', 'Running', 'Auto', 'LocalSystem'], ['Winmgmt', 'Windows Management Instrumentation', 'Running', 'Auto', 'localSystem'],
  ['gupdate', 'Google Update Service (gupdate)', 'Stopped', 'Auto (Delayed)', 'LocalSystem'], ['ssh-agent', 'OpenSSH Authentication Agent', 'Stopped', 'Disabled', 'LocalSystem'],
  ['DiagTrack', 'Connected User Experiences and Telemetry', 'Running', 'Auto', 'LocalSystem'], ['Fax', 'Fax', 'Stopped', 'Manual', 'NT AUTHORITY\\NetworkService'],
  ['MSSQL$SQLEXPRESS', 'SQL Server (SQLEXPRESS)', 'Stopped', 'Auto', 'NT Service\\MSSQL$SQLEXPRESS'], ['PlugPlay', 'Plug and Play', 'Running', 'Manual', 'LocalSystem'],
].map(([name, display, state, start, account]) => ({ name, display, state, start, account, pid: state === 'Running' ? 1000 + Math.floor(rnd() * 14000) : 0, path: `C:\\WINDOWS\\system32\\svchost.exe -k ${name}`, description: `${display} — provides ${display.toLowerCase()} functionality for Windows.`, type: 'Share Process', canStop: state === 'Running' }));

const devClasses = {
  Display: ['NVIDIA GeForce RTX 3060 Laptop GPU', 'Intel(R) Iris(R) Xe Graphics'], Processor: Array(4).fill('12th Gen Intel(R) Core(TM) i7-12700H'),
  Net: ['Intel(R) Wi-Fi 6E AX211 160MHz', 'Realtek PCIe GbE Family Controller', 'Bluetooth Device (Personal Area Network)', 'WAN Miniport (IKEv2)', 'Hyper-V Virtual Ethernet Adapter'],
  DiskDrive: ['Samsung SSD 980 PRO 1TB', 'WD Elements 25A3 USB Device'], USB: ['USB Root Hub (USB 3.0)', 'Intel(R) USB 3.20 eXtensible Host Controller', 'Generic USB Hub', 'USB Composite Device'],
  HIDClass: ['HID-compliant mouse', 'HID Keyboard Device', 'I2C HID Device', 'HID-compliant consumer control device'], AudioEndpoint: ['Speakers (Realtek(R) Audio)', 'Microphone Array (Intel® Smart Sound)'],
  Bluetooth: ['Intel(R) Wireless Bluetooth(R)', 'Microsoft Bluetooth Enumerator'], Monitor: ['Generic PnP Monitor', 'DELL U2723QE'], Camera: ['Integrated Webcam'],
  SecurityDevices: ['Trusted Platform Module 2.0'], System: ['ACPI Fan', 'High precision event timer', 'Intel(R) Management Engine Interface', 'PCI Express Root Port', 'System CMOS/real time clock', 'Microsoft ACPI-Compliant System'],
  Battery: ['Microsoft ACPI-Compliant Control Method Battery'], SCSIAdapter: ['Standard NVM Express Controller'], Biometric: ['Synaptics FS7605 Touch Fingerprint Sensor'],
};
const devices = Object.entries(devClasses).flatMap(([cls, names]) => names.map((n, i) => ({
  name: n, class: cls, status: n.includes('WD Elements') ? 'Unknown' : n.includes('Fingerprint') ? 'Error' : 'OK', present: !n.includes('WD Elements'),
  manufacturer: n.split(' ')[0].replace(/\(R\)/, ''), id: `${cls === 'USB' ? 'USB' : 'PCI'}\\VEN_${(8086 + i).toString(16).toUpperCase()}&DEV_${Math.floor(rnd() * 0xffff).toString(16).toUpperCase()}\\3&11583659&0&${i}${cls.length}`,
  problem: n.includes('Fingerprint') ? 28 : n.includes('WD Elements') ? 45 : 0, service: cls.toLowerCase(),
})));

const drivers = devices.filter((d) => d.present).map((d) => ({
  device: d.name, class: d.class.toUpperCase(), version: `${Math.floor(rnd() * 30) + 1}.${Math.floor(rnd() * 9)}.${Math.floor(rnd() * 9999)}.${Math.floor(rnd() * 999)}`,
  date: iso(24 * Math.floor(rnd() * 1400)), provider: /NVIDIA/.test(d.name) ? 'NVIDIA' : /Intel/.test(d.name) ? 'Intel' : /Realtek/.test(d.name) ? 'Realtek' : 'Microsoft',
  inf: `oem${Math.floor(rnd() * 90)}.inf`, signed: true, signer: 'Microsoft Windows Hardware Compatibility Publisher', manufacturer: d.manufacturer, id: d.id,
}));

const logs = ['System', 'Application', 'Security', 'Setup', 'Microsoft-Windows-PowerShell/Operational', 'Microsoft-Windows-Windows Defender/Operational', 'Microsoft-Windows-TaskScheduler/Operational', 'Microsoft-Windows-WLAN-AutoConfig/Operational'];
const providers = ['Service Control Manager', 'Microsoft-Windows-Kernel-Power', 'Microsoft-Windows-DistributedCOM', 'Microsoft-Windows-WindowsUpdateClient', 'Application Error', 'Microsoft-Windows-Security-Auditing', 'disk', 'Microsoft-Windows-DNS-Client', 'Microsoft-Windows-Time-Service', 'ESENT', 'Microsoft-Windows-Kernel-General', 'volmgr'];
const msgs = [
  [7036, 4, 'The Windows Update service entered the running state.'], [10016, 3, 'The application-specific permission settings do not grant Local Activation permission for the COM Server application with CLSID {2593F8B9-4EAF-457C-B68A-50F6B8EA6B54} to the user NT AUTHORITY\\SYSTEM.'],
  [41, 1, 'The system has rebooted without cleanly shutting down first. This error could be caused if the system stopped responding, crashed, or lost power unexpectedly.'],
  [1000, 2, 'Faulting application name: Teams.exe, version: 24.1.100.0, faulting module name: KERNELBASE.dll, exception code: 0xe0434352.'], [19, 4, 'Installation Successful: Windows successfully installed the following update: 2026-11 Cumulative Update for Windows 11 Version 24H2 (KB5048667).'],
  [7000, 2, 'The MSSQL$SQLEXPRESS service failed to start due to the following error: The service did not respond to the start or control request in a timely fashion.'], [4624, 4, 'An account was successfully logged on.'],
  [1014, 3, 'Name resolution for the name wpad timed out after none of the configured DNS servers responded.'], [153, 3, 'The IO operation at logical block address 0x1a2b3c for Disk 1 was retried.'], [6005, 4, 'The Event log service was started.'],
  [129, 3, 'Reset to device, \\Device\\RaidPort0, was issued.'], [37, 3, 'The speed of processor 3 in group 0 is being limited by system firmware.'],
];
const events = Array.from({ length: 260 }, (_, i) => { const m = pick(msgs); return { time: iso(i * 0.6 + rnd()), id: m[0], level: m[1], levelName: ['', 'Critical', 'Error', 'Warning', 'Information'][m[1]], provider: pick(providers), task: 'None', record: 184220 - i, machine: 'BRIDGE-WS01', user: 'S-1-5-18', keywords: 'Classic', message: m[2] }; });

const tasks = [
  ['\\Microsoft\\Windows\\Defrag\\', 'ScheduledDefrag', 'Ready', 'Weekly', '%windir%\\system32\\defrag.exe -c -h -o -$'], ['\\Microsoft\\Windows\\WindowsUpdate\\', 'Scheduled Start', 'Ready', 'Daily', 'C:\\Windows\\system32\\sc.exe start wuauserv'],
  ['\\', 'MicrosoftEdgeUpdateTaskMachineCore', 'Ready', 'Logon', 'C:\\Program Files (x86)\\Microsoft\\EdgeUpdate\\MicrosoftEdgeUpdate.exe /c'], ['\\', 'OneDrive Reporting Task', 'Ready', 'Daily', 'OneDriveStandaloneUpdater.exe /reporting'],
  ['\\Microsoft\\Windows\\Windows Defender\\', 'Windows Defender Scheduled Scan', 'Ready', 'Daily', 'MpCmdRun.exe Scan -ScheduleJob'], ['\\Microsoft\\Windows\\Diagnosis\\', 'Scheduled', 'Ready', 'Weekly', 'COM handler {C1F85EF8-BCC2-4606-BB39-70C523715EB3}'],
  ['\\Microsoft\\Windows\\DiskCleanup\\', 'SilentCleanup', 'Ready', 'Idle', '%windir%\\system32\\cleanmgr.exe /autoclean /d %systemdrive%'], ['\\Bridge\\', 'Nightly Backup', 'Running', 'Daily', 'C:\\Tools\\backup.ps1'],
  ['\\Microsoft\\Windows\\Time Synchronization\\', 'SynchronizeTime', 'Ready', 'Weekly', '%windir%\\system32\\sc.exe start w32time task_started'], ['\\', 'GoogleUpdateTaskMachineUA', 'Disabled', 'Daily', 'GoogleUpdate.exe /ua /installsource scheduler'],
  ['\\Microsoft\\Windows\\Chkdsk\\', 'ProactiveScan', 'Ready', 'Idle', 'COM handler {CF4270F5-2E43-4468-83B3-A8C45BB33EA1}'], ['\\Microsoft\\Windows\\Maintenance\\', 'WinSAT', 'Ready', 'Idle', 'COM handler {A9A33436-678B-4C9C-A211-7CC38785E79D}'],
].map(([folder, name, state, trig, act], i) => ({ name, folder, path: folder + name, state, enabled: state !== 'Disabled', lastRun: iso(i * 7 + 2), nextRun: state === 'Disabled' ? null : iso(-(i * 5 + 3)), lastResult: i === 3 ? '0x1' : i === 7 ? '0x41301' : '0x0', author: folder.startsWith('\\Microsoft') ? 'Microsoft Corporation' : 'BRIDGE-WS01\\Admin', description: `${name} task`, actions: act, triggers: `${trig} · 2026-01-0${(i % 9) + 1}T03:00:00`, runAs: i % 3 ? 'SYSTEM' : 'Admin', highest: i % 2 === 0, hidden: false, missed: 0 }));

const apps = [
  ['Microsoft Edge', '131.0.2903.70', 'Microsoft Corporation', 612], ['Visual Studio Code', '1.96.2', 'Microsoft Corporation', 398], ['Google Chrome', '131.0.6778.205', 'Google LLC', 524],
  ['7-Zip 24.08 (x64)', '24.08', 'Igor Pavlov', 6], ['Git', '2.47.1', 'The Git Development Community', 342], ['Node.js', '22.12.0', 'Node.js Foundation', 96], ['Python 3.13.1 (64-bit)', '3.13.1', 'Python Software Foundation', 112],
  ['Microsoft 365 Apps for business - en-us', '16.0.18227.20162', 'Microsoft Corporation', 3120], ['NVIDIA Graphics Driver 566.36', '566.36', 'NVIDIA Corporation', 1480], ['Wireshark 4.4.2 x64', '4.4.2', 'The Wireshark developer community', 256],
  ['Docker Desktop', '4.37.1', 'Docker Inc.', 2840], ['VLC media player', '3.0.21', 'VideoLAN', 168], ['Zoom Workplace', '6.3.1', 'Zoom Video Communications', 312], ['Microsoft Teams', '24335.206', 'Microsoft Corporation', 420],
  ['Rust (MSVC 64-bit)', '1.83.0', 'Rust Foundation', 1300], ['Notepad++ (64-bit x64)', '8.7.4', 'Notepad++ Team', 14], ['Microsoft Visual C++ 2015-2022 Redistributable (x64)', '14.42.34433', 'Microsoft Corporation', 23],
  ['Sysinternals Suite', '2024.12', 'Microsoft', 88], ['OpenVPN 2.6.12-I001 amd64', '2.6.12', 'OpenVPN, Inc.', 12], ['Adobe Acrobat (64-bit)', '24.005.20320', 'Adobe', 1080],
].map(([name, version, publisher, mb], i) => ({ name, version, publisher, installDate: `2026${String(1 + (i % 11)).padStart(2, '0')}${String(1 + i).padStart(2, '0')}`, size: mb * 1024 * 1024, location: `C:\\Program Files\\${name.split(' ')[0]}`, uninstall: true, quiet: i % 3 === 0, scope: i % 5 === 4 ? 'User' : 'Machine', arch: i % 4 === 3 ? '32-bit' : '64-bit', key: `HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{${i}}`, msi: i % 2 === 0 }));

const users = {
  users: [
    { name: 'Administrator', fullName: '', enabled: false, lastLogon: null, passwordLastSet: iso(24 * 400), passwordRequired: true, sid: 'S-1-5-21-…-500', description: 'Built-in account for administering the computer/domain', source: 'Local' },
    { name: 'Admin', fullName: 'Mehmet Zahit', enabled: true, lastLogon: iso(3), passwordLastSet: iso(24 * 42), passwordRequired: true, passwordExpires: null, sid: 'S-1-5-21-…-1001', description: '', source: 'Local' },
    { name: 'DefaultAccount', fullName: '', enabled: false, lastLogon: null, passwordRequired: false, sid: 'S-1-5-21-…-503', description: 'A user account managed by the system.', source: 'Local' },
    { name: 'Guest', fullName: '', enabled: false, lastLogon: null, passwordRequired: false, sid: 'S-1-5-21-…-501', description: 'Built-in account for guest access', source: 'Local' },
    { name: 'svc-backup', fullName: 'Backup service', enabled: true, lastLogon: iso(20), passwordLastSet: iso(24 * 210), passwordRequired: true, sid: 'S-1-5-21-…-1004', description: 'Service account for nightly backup', source: 'Local' },
    { name: 'WDAGUtilityAccount', fullName: '', enabled: false, lastLogon: null, passwordRequired: true, sid: 'S-1-5-21-…-504', description: 'Windows Defender Application Guard', source: 'Local' },
  ],
  groups: [
    ['Administrators', ['BRIDGE-WS01\\Admin', 'BRIDGE-WS01\\Administrator']], ['Users', ['NT AUTHORITY\\INTERACTIVE', 'NT AUTHORITY\\Authenticated Users', 'BRIDGE-WS01\\svc-backup']],
    ['Remote Desktop Users', []], ['Backup Operators', ['BRIDGE-WS01\\svc-backup']], ['Event Log Readers', []], ['Hyper-V Administrators', ['BRIDGE-WS01\\Admin']],
    ['Guests', ['BRIDGE-WS01\\Guest']], ['Performance Log Users', []], ['Remote Management Users', []], ['docker-users', ['BRIDGE-WS01\\Admin']],
  ].map(([name, m]) => ({ name, description: `Members of ${name}`, sid: 'S-1-5-32-5xx', members: m.map((x) => ({ name: x, type: 'User', source: 'Local' })) })),
  policy: { 'Force user logoff how long after time expires?': 'Never', 'Minimum password age (days)': '0', 'Maximum password age (days)': '42', 'Minimum password length': '8', 'Length of password history maintained': '5', 'Lockout threshold': '10', 'Lockout duration (minutes)': '10', 'Lockout observation window (minutes)': '10' },
  sessions: ['Admin   console   1  Active   none   30.11.2026 08:14'],
};

const regTree = {
  'HKLM': ['BCD00000000', 'HARDWARE', 'SAM', 'SECURITY', 'SOFTWARE', 'SYSTEM'], 'HKCU': ['AppEvents', 'Console', 'Control Panel', 'Environment', 'Keyboard Layout', 'Network', 'Printers', 'SOFTWARE', 'System'],
  'HKLM\\SOFTWARE': ['Classes', 'Clients', 'Google', 'Intel', 'Microsoft', 'NVIDIA Corporation', 'ODBC', 'Policies', 'RegisteredApplications', 'WOW6432Node'],
  'HKLM\\SOFTWARE\\Microsoft': ['Windows', 'Windows Defender', 'Windows NT', 'Cryptography', 'Edge', '.NETFramework'], 'HKLM\\SOFTWARE\\Microsoft\\Windows': ['CurrentVersion'],
  'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion': ['App Paths', 'Explorer', 'Policies', 'Run', 'RunOnce', 'Uninstall', 'WindowsUpdate'],
};

function regRead(path) {
  const subs = regTree[path] || (path.split('\\').length < 6 ? ['Settings', 'Parameters', 'Security'] : []);
  const values = path.endsWith('Run') ? [
    { name: 'SecurityHealth', kind: 'ExpandString', data: '%windir%\\system32\\SecurityHealthSystray.exe' }, { name: 'RtkAudUService', kind: 'String', data: '"C:\\WINDOWS\\System32\\DriverStore\\FileRepository\\realtekservice.inf_amd64\\RtkAudUService64.exe" -background' },
  ] : [
    { name: '(Default)', kind: 'String', data: '' }, { name: 'ProgramFilesDir', kind: 'String', data: 'C:\\Program Files' }, { name: 'CommonFilesDir', kind: 'String', data: 'C:\\Program Files\\Common Files' },
    { name: 'EnableLUA', kind: 'DWord', data: '0x00000001 (1)' }, { name: 'InstallDate', kind: 'DWord', data: '0x6735A1C0 (1731568064)' }, { name: 'DigitalProductId', kind: 'Binary', data: 'A4 00 00 00 03 00 00 00 30 30 33 33 30 2D 38 30 … (164 bytes)' },
    { name: 'PathExt', kind: 'MultiString', data: '.COM\n.EXE\n.BAT\n.CMD' },
  ];
  return { path, subkeys: subs, values, count: subs.length };
}

const queries = {
  overview: () => ({
    hostname: 'BRIDGE-WS01', user: 'BRIDGE-WS01\\Admin', elevated: false, osCaption: 'Microsoft Windows 11 Pro', displayVersion: '24H2', build: '26100.2605', edition: 'Professional', arch: '64-bit',
    installDate: iso(24 * 380), lastBoot: new Date(boot * 1000).toISOString(), registeredOwner: 'Admin', organization: 'Januam', windowsDir: 'C:\\WINDOWS', locale: 'de-DE', timezone: '(UTC+01:00) Amsterdam, Berlin, Bern, Rome, Stockholm, Vienna',
    manufacturer: 'Dell Inc.', model: 'XPS 15 9520', domain: 'WORKGROUP', partOfDomain: false, workgroup: 'WORKGROUP', domainRole: 0, totalMemory: 34089877504, systemType: 'x64-based PC', hypervisor: true, systemFamily: 'XPS',
    biosVendor: 'Dell Inc.', biosVersion: '1.27.0', biosDate: iso(24 * 160), serial: 'DEMO-7XK2Q3', board: 'Dell Inc. 0RH1JY', firmware: 'UEFI', secureBoot: 1,
    cpus: [{ name: '12th Gen Intel(R) Core(TM) i7-12700H', cores: 14, threads: 20, maxClock: 2300, socket: 'U3E1', l2: 11776, l3: 24576, virtualization: true, manufacturer: 'GenuineIntel' }],
    gpus: [{ name: 'NVIDIA GeForce RTX 3060 Laptop GPU', driverVersion: '32.0.15.6636', driverDate: iso(24 * 30), vram: 6 * GB, resolution: null, refresh: null, status: 'OK' }, { name: 'Intel(R) Iris(R) Xe Graphics', driverVersion: '32.0.101.6299', driverDate: iso(24 * 70), vram: 2 * GB, resolution: '3456 x 2160', refresh: 60, status: 'OK' }],
    memory: [{ slot: 'DIMM A', bank: 'BANK 0', capacity: 16 * GB, speed: 4800, manufacturer: 'SK Hynix', part: 'HMCG78AGBSA092N', formFactor: 12 }, { slot: 'DIMM B', bank: 'BANK 1', capacity: 16 * GB, speed: 4800, manufacturer: 'SK Hynix', part: 'HMCG78AGBSA092N', formFactor: 12 }],
    slotsTotal: 2, monitors: [{ name: 'DELL U2723QE', manufacturer: 'DEL', year: 2023 }, { name: '', manufacturer: 'SDC', year: 2022 }],
  }),
  health: () => [
    { id: 'defender', name: 'Microsoft Defender', state: 'ok', detail: 'Real-time protection on · signatures 0 day(s) old' }, { id: 'firewall', name: 'Windows Firewall', state: 'ok', detail: 'All profiles enabled' },
    { id: 'reboot', name: 'Pending restart', state: 'ok', detail: 'No restart pending' }, { id: 'devices', name: 'Device status', state: 'warn', detail: '1 device(s) report a problem' },
    { id: 'services', name: 'Automatic services', state: 'warn', detail: 'Stopped: MSSQL$SQLEXPRESS' }, { id: 'disks', name: 'Disk health', state: 'ok', detail: 'All physical disks healthy' },
    { id: 'space', name: 'Free space', state: 'ok', detail: 'All fixed volumes above 10% free' }, { id: 'events', name: 'System events (24h)', state: 'bad', detail: '1 critical, 6 error(s)' },
    { id: 'updates', name: 'Windows Update', state: 'ok', detail: 'Last install 2026-11-27' },
  ],
  devices: () => devices,
  device_details: () => ({ DriverVersion: '32.0.15.6636', DriverDate: iso(24 * 30), DriverProvider: 'NVIDIA', DriverInfPath: 'oem42.inf', LocationInfo: 'PCI bus 1, device 0, function 0', Parent: 'PCI\\VEN_8086&DEV_460D\\3&11583659&0&08', HardwareIds: 'PCI\\VEN_10DE&DEV_2560&SUBSYS_0A671028\nPCI\\VEN_10DE&DEV_2560', EnumeratorName: 'PCI', FirstInstallDate: iso(24 * 380) }),
  drivers: () => drivers,
  driver_updates: () => [{ title: 'Intel - System - 2442.6.6.0', model: 'Intel(R) Management Engine Interface #1', provider: 'Intel', manufacturer: 'Intel', class: 'System', date: iso(24 * 40), size: 2.4e6 }],
  disks: () => ({
    disks: [
      { number: 0, name: 'Samsung SSD 980 PRO 1TB', serial: '0025_38B2_1144_DEMO', bus: 'NVMe', style: 'GPT', size: 1000204886016, allocated: 1000203837440, health: 'Healthy', status: 'Online', boot: true, system: true, offline: false, readOnly: false, media: 'SSD', firmware: '5B2QGXA7', temperature: 41, wear: 3, powerOnHours: 5120, readErrors: 0 },
      { number: 1, name: 'WD Elements 25A3', serial: 'WX12A8DEMO', bus: 'USB', style: 'MBR', size: 2000365289472, allocated: 2000363192320, health: 'Healthy', status: 'Online', boot: false, system: false, offline: false, readOnly: false, media: 'HDD', firmware: '1021', temperature: 35, wear: null, powerOnHours: 9214, readErrors: 0 },
    ],
    partitions: [
      { disk: 0, number: 1, letter: null, offset: 1048576, size: 272629760, type: 'System', boot: false, system: true, hidden: false }, { disk: 0, number: 2, letter: null, offset: 273678336, size: 16777216, type: 'Reserved', hidden: true },
      { disk: 0, number: 3, letter: 'C', offset: 290455552, size: 998088507392, type: 'Basic', boot: true }, { disk: 0, number: 4, letter: null, offset: 998378962944, size: 1824522240, type: 'Recovery', hidden: true },
      { disk: 1, number: 1, letter: 'E', offset: 1048576, size: 2000363192320, type: 'IFS' },
    ],
    volumes: [
      { letter: 'C', label: 'Windows', fs: 'NTFS', type: 'Fixed', health: 'Healthy', size: 998088507392, free: 356120000000, path: '\\\\?\\Volume{a1}\\' }, { letter: 'E', label: 'Backup', fs: 'NTFS', type: 'Fixed', health: 'Healthy', size: 2000363192320, free: 812000000000, path: '\\\\?\\Volume{b2}\\' },
      { letter: null, label: 'SYSTEM', fs: 'FAT32', type: 'Fixed', health: 'Healthy', size: 272629760, free: 198000000, path: '\\\\?\\Volume{c3}\\' }, { letter: null, label: 'Recovery', fs: 'NTFS', type: 'Fixed', health: 'Healthy', size: 1824522240, free: 1060000000, path: '\\\\?\\Volume{d4}\\' },
    ],
  }),
  services: () => services,
  service_details: () => ({ dependsOn: ['RPCSS'], dependents: ['NcaSvc'], recovery: '[SC] QueryServiceConfig2 SUCCESS\n\nSERVICE_NAME: demo\n        RESET_PERIOD (in seconds)    : 86400\n        FAILURE_ACTIONS              : RESTART -- Delay = 60000 milliseconds.\n                                       RESTART -- Delay = 60000 milliseconds.', sddl: 'D:(A;;CCLCSWRPWPDTLOCRRC;;;SY)(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;BA)', image: 'C:\\WINDOWS\\system32\\svchost.exe -k netsvcs -p' }),
  users: () => users,
  event_logs: () => logs.map((name, i) => ({ name, records: [24890, 18233, 31220, 412, 2210, 980, 6120, 144][i], size: [20, 20, 20, 1, 15, 2, 10, 1][i] * 1024 * 1024, max: 20 * 1024 * 1024, enabled: true, mode: 'Circular', lastWrite: iso(i * 0.3) })),
  events: (a) => events.filter((e) => !+a.level || e.level === +a.level),
  event_summary: () => ({ hours: Array.from({ length: 24 }, (_, i) => ({ hour: iso(24 - i), critical: i === 15 ? 1 : 0, error: Math.floor(rnd() * 3), warning: Math.floor(rnd() * 7) })), top: providers.slice(0, 7).map((p, i) => ({ provider: p, count: 40 - i * 5 })), critical: 1, error: 26, warning: 84 }),
  tasks: () => tasks,
  config: () => ({
    hostname: 'BRIDGE-WS01', dnsHostname: 'BRIDGE-WS01', domain: 'WORKGROUP', partOfDomain: false, workgroup: 'WORKGROUP', description: 'Security engineering workstation', primaryDnsSuffix: '', rdpEnabled: false, rdpNla: true,
    timeSource: 'time.windows.com,0x9', timeStatus: ['Leap Indicator: 0(no warning)', 'Stratum: 4 (secondary reference - syncd by (S)NTP)', 'Last Successful Sync Time: 30.11.2026 07:12:44', 'Source: time.windows.com,0x9', 'Poll Interval: 10 (1024s)'],
    timezone: '(UTC+01:00) Amsterdam, Berlin', pagefiles: [{ name: 'C:\\pagefile.sys', allocated: 4864, current: 412, peak: 980 }], pagefileAuto: true, crashDump: 7, autoReboot: true, dumpFile: '%SystemRoot%\\MEMORY.DMP',
    environment: [['System', 'ComSpec', '%SystemRoot%\\system32\\cmd.exe'], ['System', 'NUMBER_OF_PROCESSORS', '20'], ['System', 'OS', 'Windows_NT'], ['System', 'Path', 'C:\\WINDOWS\\system32;C:\\WINDOWS;C:\\Program Files\\Git\\cmd;C:\\Program Files\\nodejs\\'], ['System', 'PROCESSOR_ARCHITECTURE', 'AMD64'], ['System', 'TEMP', '%SystemRoot%\\TEMP'], ['User', 'OneDrive', 'C:\\Users\\Admin\\OneDrive'], ['User', 'Path', '%USERPROFILE%\\.cargo\\bin;%USERPROFILE%\\AppData\\Local\\Microsoft\\WindowsApps'], ['User', 'TEMP', '%USERPROFILE%\\AppData\\Local\\Temp']].map(([scope, name, value]) => ({ scope, name, value })),
    restorePoints: [{ seq: 41, description: 'Windows Modules Installer', time: iso(72), type: 0 }, { seq: 40, description: 'Installed Docker Desktop', time: iso(24 * 9), type: 0 }],
    features: ['Microsoft-Hyper-V-All', 'VirtualMachinePlatform', 'Microsoft-Windows-Subsystem-Linux', 'NetFx4-AdvSrvs', 'SmbDirect', 'Printing-PrintToPDFServices-Features', 'Containers-DisposableClientVM'],
    uptimeSince: new Date(boot * 1000).toISOString(), locale: 'de-DE', uiLanguage: 'en-US',
  }),
  network: () => ({
    adapters: [
      { name: 'Wi-Fi', description: 'Intel(R) Wi-Fi 6E AX211 160MHz', status: 'Up', speed: '1.2 Gbps', mac: '7C-21-4A-9B-12-F0', index: 14, media: 'Native 802.11', physical: true, virtual: false, driver: '23.80.0.3', mtu: 1500, ipv4: ['192.168.178.42/24'], ipv6: ['fe80::4a1:9b3c:2e:1f%14/64'], dns: ['192.168.178.1', '1.1.1.1'], gateway: ['192.168.178.1'], dhcp: 'Enabled', profile: 'FRITZ!Box 7590', category: 'Private', connectivity: 'Internet' },
      { name: 'Ethernet', description: 'Realtek PCIe GbE Family Controller', status: 'Disconnected', speed: '0 bps', mac: '00-E0-4C-68-12-AA', index: 9, media: '802.3', physical: true, virtual: false, driver: '10.68.815.2023', mtu: 1500, ipv4: [], ipv6: [], dns: [], gateway: [], dhcp: 'Enabled' },
      { name: 'vEthernet (WSL)', description: 'Hyper-V Virtual Ethernet Adapter', status: 'Up', speed: '10 Gbps', mac: '00-15-5D-A2-01-1B', index: 31, media: '802.3', physical: false, virtual: true, mtu: 1500, ipv4: ['172.24.112.1/20'], ipv6: [], dns: [], gateway: [], dhcp: 'Disabled', category: 'Public', connectivity: 'NoTraffic' },
      { name: 'OpenVPN Data Channel Offload', description: 'OpenVPN Data Channel Offload', status: 'Disconnected', speed: '1 Gbps', mac: '', index: 22, media: 'Unspecified', physical: false, virtual: true, mtu: 1500, ipv4: [], ipv6: [], dns: [], gateway: [], dhcp: 'Disabled' },
    ],
    firewall: [{ name: 'Domain', enabled: true, inbound: 'Block', outbound: 'Allow' }, { name: 'Private', enabled: true, inbound: 'Block', outbound: 'Allow' }, { name: 'Public', enabled: true, inbound: 'Block', outbound: 'Allow' }],
    connections: [['TCP', '0.0.0.0:135', '0.0.0.0:0', 'Listen', 1124, 'svchost'], ['TCP', '0.0.0.0:445', '0.0.0.0:0', 'Listen', 4, 'System'], ['TCP', '127.0.0.1:5173', '0.0.0.0:0', 'Listen', 13880, 'node'], ['TCP', '192.168.178.42:52114', '20.42.73.29:443', 'Established', 8420, 'msedge'], ['TCP', '192.168.178.42:52210', '52.112.100.4:443', 'Established', 9568, 'Teams'], ['TCP', '192.168.178.42:52388', '140.82.121.4:443', 'Established', 12044, 'Code'], ['UDP', '0.0.0.0:5353', '*:*', 'Listen', 8420, 'msedge'], ['UDP', '0.0.0.0:123', '*:*', 'Listen', 1544, 'svchost']].map(([proto, local, remote, state, pid, process]) => ({ proto, local, remote, state, pid, process })),
    routes: [{ destination: '0.0.0.0/0', nextHop: '192.168.178.1', interface: 'Wi-Fi', metric: 0 }, { destination: '192.168.178.0/24', nextHop: '0.0.0.0', interface: 'Wi-Fi', metric: 256 }, { destination: '172.24.112.0/20', nextHop: '0.0.0.0', interface: 'vEthernet (WSL)', metric: 256 }],
    dnsCache: [{ name: 'github.com', type: 'A', data: '140.82.121.4', ttl: 42 }, { name: 'januam.org', type: 'A', data: '185.199.108.153', ttl: 3500 }, { name: 'login.microsoftonline.com', type: 'CNAME', data: 'ak.privatelink.msidentity.com', ttl: 120 }],
    proxy: null, proxyEnabled: false, shares: [{ name: 'ADMIN$', path: 'C:\\WINDOWS', description: 'Remote Admin', special: true }, { name: 'C$', path: 'C:\\', description: 'Default share', special: true }, { name: 'IPC$', path: '', description: 'Remote IPC', special: true }],
  }),
  firewall_rules: () => Array.from({ length: 140 }, (_, i) => ({ name: `rule-${i}`, display: pick(['Core Networking - DNS (UDP-Out)', 'Remote Desktop - User Mode (TCP-In)', 'File and Printer Sharing (Echo Request - ICMPv4-In)', 'Microsoft Edge (mDNS-In)', 'Windows Remote Management (HTTP-In)', 'Docker Desktop Backend', 'Microsoft Teams', 'Network Discovery (SSDP-In)']), group: pick(['Core Networking', 'Remote Desktop', 'File and Printer Sharing', 'Microsoft Edge', '', 'Network Discovery']), direction: pick(['Inbound', 'Outbound']), action: rnd() > 0.1 ? 'Allow' : 'Block', enabled: rnd() > 0.45, profile: pick(['Any', 'Domain, Private', 'Public', 'Private']), source: 'Local' })),
  software: () => ({ apps, store: ['Microsoft.WindowsTerminal', 'Microsoft.WindowsCalculator', 'Microsoft.Paint', 'Microsoft.WindowsNotepad', 'Microsoft.ScreenSketch', 'Microsoft.WindowsStore', 'Microsoft.XboxGamingOverlay', 'MicrosoftCorporationII.QuickAssist', 'Microsoft.PowerAutomateDesktop', 'SpotifyAB.SpotifyMusic'].map((n, i) => ({ name: n, version: `1.${i}.${2400 + i * 7}.0`, publisher: n.startsWith('Spotify') ? 'Spotify AB' : 'Microsoft Corporation', arch: 'X64', signature: n.startsWith('Spotify') ? 'Store' : 'System', family: `${n}_8wekyb3d8bbwe`, nonRemovable: i === 5 })), startup: [{ name: 'SecurityHealth', command: '%windir%\\system32\\SecurityHealthSystray.exe', location: 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run', user: 'Public' }, { name: 'OneDrive', command: '"C:\\Program Files\\Microsoft OneDrive\\OneDrive.exe" /background', location: 'HKU\\S-1-5-21-…\\Run', user: 'BRIDGE-WS01\\Admin' }, { name: 'Docker Desktop', command: 'C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe -Autostart', location: 'HKU\\S-1-5-21-…\\Run', user: 'BRIDGE-WS01\\Admin' }, { name: 'Teams', command: 'ms-teams.exe msteams:system-initiated', location: 'Startup', user: 'BRIDGE-WS01\\Admin' }], hotfixes: ['KB5048667', 'KB5046617', 'KB5044284', 'KB5043080', 'KB5042098'].map((id, i) => ({ id, description: i ? 'Update' : 'Security Update', installedOn: iso(24 * (3 + i * 28)), by: 'NT AUTHORITY\\SYSTEM' })), winget: 'available' }),
  security: () => ({
    defender: { service: true, antivirus: true, realtime: true, behavior: true, ioav: true, network: true, tamper: true, signatureVersion: '1.421.1544.0', signatureUpdated: iso(5), engine: '1.1.24090.11', product: '4.18.24090.11', quickScan: iso(18), fullScan: iso(24 * 21), mode: 'Normal' },
    threats: [{ id: 2147735503, time: iso(24 * 12), resources: 'file:_C:\\Users\\Admin\\Downloads\\keygen.zip', action: true, process: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' }],
    antivirus: [{ name: 'Windows Defender', enabled: true, upToDate: true, path: 'windowsdefender://' }], uac: { enabled: true, consentAdmin: 5, consentUser: 3, secureDesktop: true },
    bitlocker: [{ drive: 'C:', state: 'On', raw: 1 }, { drive: 'E:', state: 'Off', raw: 2 }], tpm: { present: true, ready: true, enabled: true, activated: true, owned: true },
    deviceGuard: { vbs: 2, running: [2], configured: [1, 2] }, firewall: [{ name: 'Domain', enabled: true, inbound: 'Block' }, { name: 'Private', enabled: true, inbound: 'Block' }, { name: 'Public', enabled: true, inbound: 'Block' }],
    secureBoot: 1, lsaPpl: 2, smartScreen: 'Warn', smb1: false, rdp: false, lastUpdate: iso(72), autorun: 255, elevated: false,
  }),
  registry: (a) => regRead(a.path),
  power: () => ({
    plans: [{ guid: '381b4222-f694-41f0-9685-ff5bb260df2e', name: 'Balanced', active: true }, { guid: '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c', name: 'High performance', active: false }, { guid: 'a1841308-3541-4fab-bc81-f71556f20b4a', name: 'Power saver', active: false }, { guid: 'e9a42b02-d5df-448d-aa00-03f14749eb61', name: 'Ultimate Performance', active: false }],
    settings: { monitor: { ac: 600, dc: 300 }, sleep: { ac: 1800, dc: 900 }, hibernate: { ac: 0, dc: 10800 }, disk: { ac: 1200, dc: 600 }, lid: { ac: 1, dc: 1 }, button: { ac: 1, dc: 1 }, cpuMin: { ac: 5, dc: 5 }, cpuMax: { ac: 100, dc: 100 } },
    batteries: [{ name: 'DELL M59JH2B', charge: 86, status: 2, runtime: 71582788, chemistry: 6 }], designCapacity: 86000, fullCapacity: 74820,
    sleepStates: 'The following sleep states are available on this system:\n    Standby (S0 Low Power Idle) Network Connected\n    Hibernate\n    Fast Startup\n\nThe following sleep states are not available on this system:\n    Standby (S1)\n        The system firmware does not support this standby state.',
    requests: 'DISPLAY:\nNone.\n\nSYSTEM:\nNone.\n\nAWAYMODE:\nNone.\n\nEXECUTION:\nNone.', hibernate: true, fastStartup: true, onAC: true,
  }),
  remote_probe: (a) => ({ host: a.host, ip: '192.168.178.' + (10 + (a.host.length % 40)), ping: true, winrm: a.host.length % 2 === 0, rdp: true, smb: true, rpc: true, checked: new Date().toISOString() }),
  remote_inventory: (a) => ({ hostname: a.host.toUpperCase(), os: 'Microsoft Windows 11 Enterprise', build: '26100', lastBoot: iso(52), model: 'LENOVO ThinkPad T14 Gen 4', memory: 32 * GB, freeMemory: 14 * GB, domain: 'corp.januam.org', user: 'CORP\\operator', disks: [{ drive: 'C:', size: 512 * GB, free: 188 * GB }], stoppedAutoServices: ['sppsvc'] }),
};

const remote = [{ host: 'FILESRV01', group: 'Servers', note: 'File server' }, { host: 'PC-RECEPTION', group: 'Workstations', note: 'Front desk' }, { host: '192.168.178.20', group: 'Lab', note: 'Test VM' }];
const audit = [
  { ts: Date.now() / 1000 - 3600, action: 'service.restart', args: { name: 'Spooler' }, ok: true, message: 'Service Spooler restarted', elevated: true, user: 'Admin' },
  { ts: Date.now() / 1000 - 7200, action: 'registry.set', args: { path: 'HKCU\\Software\\Bridge', name: 'Theme', type: 'String', data: 'dark' }, ok: true, message: 'Value saved · backup: 1764500000-HKCU_Software_Bridge.reg', elevated: false, user: 'Admin' },
  { ts: Date.now() / 1000 - 86400, action: 'device.disable', args: { id: 'USB\\VID_046D&PID_C52B\\5&2D3' }, ok: false, message: 'Access is denied.', elevated: false, user: 'Admin' },
];

export const demo = {
  async call(cmd, args = {}) {
    await new Promise((r) => setTimeout(r, cmd === 'live' ? 10 : 260 + rnd() * 380));
    switch (cmd) {
      case 'app_info': return { name: 'Bridge Computer Management', version: '0.2.0', elevated: false, windows: false, demo: true, dataDir: 'C:\\Users\\Admin\\AppData\\Roaming\\io.github.smyrna-pergamum.bridge-computer-management', user: 'Admin' };
      case 'live': {
        cpuT += 1;
        const cpu = 14 + 10 * Math.sin(cpuT / 7) + rnd() * 9;
        const cores = Array.from({ length: 20 }, (_, i) => Math.max(1, Math.min(100, cpu + (rnd() - 0.5) * 30 + (i < 6 ? 8 : -4))));
        return {
          cpu, cores, frequency: 2688, memTotal: 34089877504, memUsed: 21.4 * GB + rnd() * 0.4 * GB, memAvailable: 10.3 * GB, swapTotal: 4.75 * GB, swapUsed: 0.4 * GB,
          rx: 1.8e6 + rnd() * 2.4e6, tx: 2.4e5 + rnd() * 3e5, interfaces: [], processCount: 287, uptime: Date.now() / 1000 - boot, bootTime: boot, hostname: 'BRIDGE-WS01', osVersion: 'Windows 11 Pro 24H2',
          processes: procs.map((p, i) => ({ name: p.name, pid: p.pid, cpu: Math.max(0, (20 - i) * 0.3 * rnd() * (cpu / 15)), memory: (p.mb + rnd() * 20) * 1048576, read: rnd() * 2e5, write: rnd() * 1e5, status: 'Run', exe: `C:\\Program Files\\${p.name}`, parent: 1780, start: boot + i * 300 })).sort((a, b) => b.cpu - a.cpu),
        };
      }
      case 'volumes': return [{ mount: 'C:\\', name: 'Windows', fs: 'NTFS', total: 998088507392, free: 356120000000, removable: false, kind: 'SSD' }, { mount: 'E:\\', name: 'Backup', fs: 'NTFS', total: 2000363192320, free: 812000000000, removable: true, kind: 'HDD' }];
      case 'query': if (!queries[args.module]) throw new Error('Unknown module'); return queries[args.module](args.args || {});
      case 'action': return { ok: true, message: `[demo] ${args.kind} would run here — no changes were made.` };
      case 'storage_scan': {
        const names = ['Windows', 'Program Files', 'Users', 'Program Files (x86)', 'ProgramData', '$Recycle.Bin', 'Tools', 'pagefile.sys', 'hiberfil.sys', 'Recovery', 'PerfLogs'];
        const sizes = [38, 26, 182, 9, 14, 3.2, 6.4, 4.8, 12.6, 0.8, 0.001];
        const children = names.map((n, i) => ({ name: n, path: `${args.path.replace(/\\$/, '')}\\${n}`, dir: !n.includes('.sys'), size: sizes[i] * GB, items: Math.floor(sizes[i] * 9000) })).sort((a, b) => b.size - a.size);
        return { root: args.path, total: children.reduce((a, c) => a + c.size, 0), files: 812440, dirs: 168220, errors: 412, truncated: false, elapsedMs: 18420, children,
          largest: [['C:\\Users\\Admin\\Videos\\conference-2026.mp4', 8.4], ['C:\\hiberfil.sys', 12.6], ['C:\\Users\\Admin\\AppData\\Local\\Docker\\wsl\\disk\\docker_data.vhdx', 46.2], ['C:\\pagefile.sys', 4.8], ['C:\\Users\\Admin\\Downloads\\Win11_24H2_English_x64.iso', 5.4], ['C:\\Users\\Admin\\AppData\\Local\\Packages\\CanonicalGroupLimited.Ubuntu\\LocalState\\ext4.vhdx', 22.1], ['C:\\Windows\\MEMORY.DMP', 2.1], ['C:\\ProgramData\\Microsoft\\Windows Defender\\Definition Updates\\Backup\\mpavbase.vdm', 0.18]].map(([path, g]) => ({ path, size: g * GB, modified: Date.now() / 1000 - rnd() * 8e6 })).sort((a, b) => b.size - a.size),
          extensions: [['vhdx', 68.3], ['sys', 17.4], ['mp4', 14.2], ['dll', 11.8], ['iso', 5.4], ['exe', 4.9], ['pak', 3.1], ['msi', 2.6], ['dmp', 2.1], ['(none)', 1.9], ['jpg', 1.6], ['pdf', 0.9]].map(([ext, g]) => ({ ext, size: g * GB, count: Math.floor(rnd() * 40000) })) };
      }
      case 'cleanup_candidates': return [['User temporary files', 'C:\\Users\\Admin\\AppData\\Local\\Temp', 3.4, 'storage.clean_temp'], ['Windows temporary files', 'C:\\Windows\\Temp', 0.9, ''], ['Windows Update download cache', 'C:\\Windows\\SoftwareDistribution\\Download', 2.7, ''], ['Delivery Optimization cache', 'C:\\Windows\\ServiceProfiles\\…\\DeliveryOptimization', 1.2, ''], ['Crash dumps', 'C:\\Users\\Admin\\AppData\\Local\\CrashDumps', 0.6, ''], ['Edge cache', 'C:\\Users\\Admin\\AppData\\Local\\Microsoft\\Edge\\User Data\\Default\\Cache', 0.8, ''], ['Downloads folder', 'C:\\Users\\Admin\\Downloads', 14.6, '']].map(([label, path, g, action]) => ({ label, path, size: g * GB, files: Math.floor(g * 3000), partial: false, action }));
      case 'audit_log': return audit;
      case 'registry_backups': return [{ file: '1764500000-HKCU_Software_Bridge.reg', size: 2048 }];
      case 'remote_hosts': if (args.set) { remote.splice(0, remote.length, ...args.set); } return remote;
      case 'launch': case 'open_data_folder': return null;
      case 'relaunch_elevated': throw new Error('UAC relaunch is only available in the desktop app');
      case 'save_report': return `Documents\\Bridge Computer Management\\Reports\\${args.name}`;
      default: throw new Error(`Unknown command ${cmd}`);
    }
  },
};
