// DEMO DATA for the browser preview (`npm run dev`). Nothing here is read from the
// real machine: it is a fictional Windows 11 workstation used to show the UI.

const devices = [];
const ROOT = 'HTREE\\ROOT\\0';

function add(id, parent, name, cls, kind, o = {}) {
  const d = {
    id, parent, name, description: o.description || name, class: cls, kind,
    manufacturer: o.mfr || '', bus: o.bus || id.split('\\')[0], location: o.location || '',
    hardwareIds: o.hw || [], compatibleIds: o.compat || [],
    driver: o.driver === null ? null : {
      name: o.drvName || name, provider: o.provider || o.mfr || 'Microsoft', version: o.version || '10.0.26100.1',
      date: o.date || '2006-06-21', inf: o.inf || 'machine.inf', service: o.service || '', module: o.section || '',
      ...(o.driver || {}),
    },
    status: o.status || 'ok', problemCode: o.code ?? null, problemText: o.problem || '',
    present: o.present !== false, hidden: !!o.hidden || o.present === false, props: [],
  };
  d.props = [
    ['Device description', d.description], ['Device instance path', id], ['Hardware IDs', d.hardwareIds.join('\n')],
    ['Compatible IDs', d.compatibleIds.join('\n')], ['Class', cls], ['Manufacturer', d.manufacturer], ['Enumerator', d.bus],
    ['Location information', d.location], ['Parent', parent || ''], ...(d.driver ? [['Service', d.driver.service], ['Driver provider', d.driver.provider], ['Driver version', d.driver.version], ['Driver date', d.driver.date], ['INF name', d.driver.inf]] : []),
    ['Is present', d.present ? 'True' : 'False'], ['Status flags', d.status === 'ok' ? '0x0180200a' : '0x01802400'],
  ].filter(([, v]) => v);
  devices.push(d);
  return id;
}

const pci = (ven, dev, sub, rev, cc) => ({ hw: [`PCI\\VEN_${ven}&DEV_${dev}&SUBSYS_${sub}&REV_${rev}`, `PCI\\VEN_${ven}&DEV_${dev}&SUBSYS_${sub}`, `PCI\\VEN_${ven}&DEV_${dev}`], compat: [`PCI\\VEN_${ven}&CC_${cc}`, `PCI\\CC_${cc}`] });
const usb = (vid, pid) => ({ hw: [`USB\\VID_${vid}&PID_${pid}&REV_0100`, `USB\\VID_${vid}&PID_${pid}`] });

add(ROOT, null, 'HELM-WS01', 'Computer', 'computer', { bus: 'ROOT', driver: null });
const acpi = add('ROOT\\ACPI_HAL\\0000', ROOT, 'ACPI x64-based PC', 'Computer', 'computer', { mfr: '(Standard computers)', hw: ['acpiapic'], service: '', inf: 'hal.inf' });
const sys = add('ACPI_HAL\\PNP0C08\\0', acpi, 'Microsoft ACPI-Compliant System', 'System devices', 'system', { mfr: 'Microsoft', service: 'ACPI', inf: 'acpi.inf', hw: ['ACPI_HAL\\PNP0C08', '*PNP0C08'] });
const pcie = add('ACPI\\PNP0A08\\0', sys, 'PCI Express Root Complex', 'System devices', 'bridge', { mfr: '(Standard system devices)', service: 'pci', inf: 'machine.inf', hw: ['ACPI\\PNP0A08', '*PNP0A08'], location: 'PCI bus 0' });
add('ACPI\\GenuineIntel_-_Intel64_Family_6_Model_183\\_0', sys, '13th Gen Intel(R) Core(TM) i7-13700K', 'Processors', 'cpu', { mfr: 'Intel', service: 'intelppm', inf: 'cpu.inf', hw: ['ACPI\\GenuineIntel_-_Intel64_Family_6_Model_183', '*GenuineIntel'] });
add('ACPI\\GenuineIntel_-_Intel64_Family_6_Model_183\\_1', sys, '13th Gen Intel(R) Core(TM) i7-13700K', 'Processors', 'cpu', { mfr: 'Intel', service: 'intelppm', inf: 'cpu.inf' });
add('ACPI\\PNP0C0C\\2&DABA3FF&1', sys, 'ACPI Power Button', 'System devices', 'system', { service: 'button', inf: 'machine.inf', hw: ['ACPI\\PNP0C0C'] });
add('ACPI\\PNP0C02\\1', sys, 'Motherboard resources', 'System devices', 'system', { inf: 'machine.inf' });
add('ACPI\\PNP0B00\\4&1D401FB5&0', sys, 'System CMOS/real time clock', 'System devices', 'system', { inf: 'machine.inf' });
add('ACPI\\MSFT0101\\1', sys, 'Trusted Platform Module 2.0', 'Security devices', 'security', { service: 'TPM', inf: 'tpm.inf', hw: ['ACPI\\MSFT0101'] });
add('ACPI\\INT33A1\\1', sys, 'Intel(R) Power Engine Plug-in', 'System devices', 'system', { mfr: 'Intel', provider: 'Intel', version: '30.100.2051.4', date: '2023-02-14', inf: 'oem14.inf' });
add('ACPI\\PNP0C14\\MSI_WMI', sys, 'Microsoft Windows Management Interface for ACPI', 'System devices', 'system', { service: 'WmiAcpi', inf: 'wmiacpi.inf' });
add('ACPI\\FIXEDBUTTON\\2&DABA3FF&1', sys, 'ACPI Fixed Feature Button', 'System devices', 'system', { inf: 'machine.inf' });
add('ACPI\\INT3F0D\\2&DABA3FF&1', sys, 'Intel(R) Watchdog Timer Driver (INT3F0D)', 'Other devices', 'unknown', { driver: null, status: 'problem', code: 28, problem: 'The drivers for this device are not installed. (Code 28)', hw: ['ACPI\\VEN_INT&DEV_3F0D', 'ACPI\\INT3F0D', '*PNP0C02'] });

const igpu = add('PCI\\VEN_8086&DEV_A780&SUBSYS_7D981462&REV_04\\3&11583659&0&10', pcie, 'Intel(R) UHD Graphics 770', 'Display adapters', 'display', { mfr: 'Intel Corporation', provider: 'Intel Corporation', version: '31.0.101.5186', date: '2024-01-04', inf: 'oem62.inf', service: 'igfxn', location: 'PCI bus 0, device 2, function 0', ...pci('8086', 'A780', '7D981462', '04', '030000') });
add('DISPLAY\\GSM5BBF\\4&9E1C3A5&0&UID4352', igpu, 'Generic PnP Monitor', 'Monitors', 'monitor', { mfr: '(Standard monitor types)', service: 'monitor', inf: 'monitor.inf', bus: 'DISPLAY', hw: ['MONITOR\\GSM5BBF'] });
const rp1 = add('PCI\\VEN_8086&DEV_A70D&SUBSYS_7D981462&REV_01\\3&11583659&0&08', pcie, 'Intel(R) PCI Express Root Port #1 - A70D', 'System devices', 'bridge', { mfr: 'Intel', service: 'pci', inf: 'machine.inf', location: 'PCI bus 0, device 1, function 0', ...pci('8086', 'A70D', '7D981462', '01', '060400') });
const dgpu = add('PCI\\VEN_10DE&DEV_2782&SUBSYS_51151462&REV_A1\\4&2A8F6E3D&0&0008', rp1, 'NVIDIA GeForce RTX 4070 Ti', 'Display adapters', 'display', { mfr: 'NVIDIA', provider: 'NVIDIA', version: '32.0.15.6094', date: '2024-08-14', inf: 'oem71.inf', service: 'nvlddmkm', location: 'PCI bus 1, device 0, function 0', ...pci('10DE', '2782', '51151462', 'A1', '030000') });
add('DISPLAY\\DELA1F6\\5&3A1F0B&0&UID4353', dgpu, 'Dell U2723QE (DisplayPort)', 'Monitors', 'monitor', { mfr: 'Dell', service: 'monitor', inf: 'monitor.inf', bus: 'DISPLAY', hw: ['MONITOR\\DELA1F6'] });
add('PCI\\VEN_10DE&DEV_22BC&SUBSYS_51151462&REV_A1\\4&2A8F6E3D&0&0108', rp1, 'NVIDIA High Definition Audio', 'Sound, video and game controllers', 'audio', { mfr: 'NVIDIA', provider: 'NVIDIA', version: '1.4.0.1', date: '2023-06-27', inf: 'oem35.inf', service: 'NVHDA', ...pci('10DE', '22BC', '51151462', 'A1', '040300') });
const rp2 = add('PCI\\VEN_8086&DEV_7A38&SUBSYS_7D981462&REV_11\\3&11583659&0&E0', pcie, 'Intel(R) PCI Express Root Port #9 - 7A38', 'System devices', 'bridge', { mfr: 'Intel', service: 'pci', inf: 'machine.inf', ...pci('8086', '7A38', '7D981462', '11', '060400') });
const nvme = add('PCI\\VEN_144D&DEV_A80C&SUBSYS_A801144D&REV_00\\4&1F4A5C3&0&00E0', rp2, 'Standard NVM Express Controller', 'Storage controllers', 'storage', { mfr: 'Standard NVM Express Controller', service: 'stornvme', inf: 'stornvme.inf', ...pci('144D', 'A80C', 'A801144D', '00', '010802') });
add('SCSI\\DISK&VEN_NVME&PROD_SAMSUNG_SSD_990\\5&2C7E1F&0&000000', nvme, 'Samsung SSD 990 PRO 2TB', 'Disk drives', 'disk', { mfr: '(Standard disk drives)', service: 'disk', inf: 'disk.inf', bus: 'SCSI', hw: ['SCSI\\DiskNVMe____Samsung_SSD_990_PRO', 'GenDisk'] });
const rp3 = add('PCI\\VEN_8086&DEV_7A3C&SUBSYS_7D981462&REV_11\\3&11583659&0&E4', pcie, 'Intel(R) PCI Express Root Port #13 - 7A3C', 'System devices', 'bridge', { mfr: 'Intel', service: 'pci', inf: 'machine.inf' });
add('PCI\\VEN_8086&DEV_15F3&SUBSYS_7D981462&REV_03\\5&2E9A1F3D&0&0000E4', rp3, 'Intel(R) Ethernet Controller (3) I225-V', 'Network adapters', 'net', { mfr: 'Intel', provider: 'Intel', version: '1.1.4.43', date: '2023-04-11', inf: 'oem18.inf', service: 'e2fexpress', ...pci('8086', '15F3', '7D981462', '03', '020000') });
const wifi = add('PCI\\VEN_8086&DEV_2725&SUBSYS_00248086&REV_1A\\5&1A2B3C&0&0000E8', rp3, 'Intel(R) Wi-Fi 6E AX210 160MHz', 'Network adapters', 'net', { mfr: 'Intel Corporation', provider: 'Intel', version: '23.60.0.10', date: '2024-05-29', inf: 'oem55.inf', service: 'Netwtw14', ...pci('8086', '2725', '00248086', '1A', '028000') });
void wifi;
const xhci = add('PCI\\VEN_8086&DEV_7A60&SUBSYS_7D981462&REV_11\\3&11583659&0&A0', pcie, 'Intel(R) USB 3.20 eXtensible Host Controller - 1.20 (Microsoft)', 'Universal Serial Bus controllers', 'usb', { mfr: 'Generic USB xHCI Host Controller', service: 'USBXHCI', inf: 'usbxhci.inf', location: 'PCI bus 0, device 20, function 0', ...pci('8086', '7A60', '7D981462', '11', '0C0330') });
const hub = add('USB\\ROOT_HUB30\\4&2E3A1F5&0&0', xhci, 'USB Root Hub (USB 3.0)', 'Universal Serial Bus controllers', 'usb', { mfr: '(Standard USB HUBs)', service: 'USBHUB3', inf: 'usbhub3.inf', bus: 'USB', hw: ['USB\\ROOT_HUB30&VID8086&PID7A60', 'USB\\ROOT_HUB30'] });
const mouse = add('USB\\VID_046D&PID_C547\\5&1C2B3A&0&3', hub, 'USB Composite Device', 'Universal Serial Bus controllers', 'usb', { mfr: '(Standard USB Host Controller)', service: 'usbccgp', inf: 'usb.inf', bus: 'USB', location: 'Port_#0003.Hub_#0001', ...usb('046D', 'C547') });
const hid1 = add('USB\\VID_046D&PID_C547&MI_00\\6&3A1F2C&0&0000', mouse, 'USB Input Device', 'Human Interface Devices', 'hid', { mfr: '(Standard system devices)', service: 'HidUsb', inf: 'input.inf', bus: 'USB', hw: ['USB\\VID_046D&PID_C547&MI_00'] });
add('HID\\VID_046D&PID_C547&MI_00\\7&1A2B&0&0000', hid1, 'HID-compliant mouse', 'Mice and other pointing devices', 'mouse', { mfr: 'Microsoft', service: 'mouhid', inf: 'msmouse.inf', bus: 'HID', hw: ['HID\\VID_046D&PID_C547&MI_00', 'HID_DEVICE_SYSTEM_MOUSE'] });
const hid2 = add('USB\\VID_046D&PID_C547&MI_01\\6&3A1F2C&0&0001', mouse, 'USB Input Device', 'Human Interface Devices', 'hid', { service: 'HidUsb', inf: 'input.inf', bus: 'USB' });
add('HID\\VID_046D&PID_C547&MI_01&COL01\\7&2B3C&0&0000', hid2, 'HID Keyboard Device', 'Keyboards', 'keyboard', { service: 'kbdhid', inf: 'keyboard.inf', bus: 'HID', hw: ['HID_DEVICE_SYSTEM_KEYBOARD'] });
add('HID\\VID_046D&PID_C547&MI_01&COL02\\7&2B3C&0&0001', hid2, 'HID-compliant consumer control device', 'Human Interface Devices', 'hid', { inf: 'hidserv.inf', bus: 'HID' });
add('HID\\VID_046D&PID_C547&MI_01&COL03\\7&2B3C&0&0002', hid2, 'HID-compliant vendor-defined device', 'Human Interface Devices', 'hid', { inf: 'input.inf', bus: 'HID' });
const bt = add('USB\\VID_8087&PID_0032\\5&1C2B3A&0&14', hub, 'Intel(R) Wireless Bluetooth(R)', 'Bluetooth', 'bluetooth', { mfr: 'Intel Corporation', provider: 'Intel', version: '23.60.5.1', date: '2024-05-20', inf: 'oem60.inf', service: 'BTHUSB', bus: 'USB', ...usb('8087', '0032') });
add('BTHENUM\\{0000110B-0000-1000-8000-00805F9B34FB}_VID&0001004C\\8&2F1A&0&BC0963D1E2A4_C00000000', bt, 'AirPods Pro Stereo', 'Audio inputs and outputs', 'audio', { mfr: 'Microsoft', service: 'BthA2dp', inf: 'btha2dp.inf', bus: 'BTHENUM', present: false, status: 'notPresent', code: 45, problem: 'Currently, this hardware device is not connected to the computer. (Code 45)' });
add('BTHENUM\\Dev_C8E2651A44F0\\8&2F1A&0&BluetoothDevice_C8E2651A44F0', bt, 'Xbox Wireless Controller', 'Bluetooth', 'bluetooth', { bus: 'BTHENUM', inf: 'bth.inf' });
add('USB\\VID_046D&PID_085E\\5&1C2B3A&0&5', hub, 'Logi 4K Pro Webcam', 'Cameras', 'camera', { mfr: 'Logitech', service: 'usbvideo', inf: 'usbvideo.inf', bus: 'USB', ...usb('046D', '085E') });
add('USB\\VID_0781&PID_5583\\4C530001150623108464', hub, 'USB Mass Storage Device', 'Universal Serial Bus controllers', 'usb', { service: 'USBSTOR', inf: 'usbstor.inf', bus: 'USB', ...usb('0781', '5583') });
add('USBSTOR\\DISK&VEN_SANDISK&PROD_ULTRA_FIT&REV_1.00\\4C530001150623108464&0', 'USB\\VID_0781&PID_5583\\4C530001150623108464', 'SanDisk Ultra Fit USB Device', 'Disk drives', 'disk', { service: 'disk', inf: 'disk.inf', bus: 'USBSTOR' });
add('USB\\VID_1A86&PID_7523\\5&1C2B3A&0&7', hub, 'USB-SERIAL CH340', 'Other devices', 'unknown', { driver: null, status: 'problem', code: 28, problem: 'The drivers for this device are not installed. (Code 28)', bus: 'USB', ...usb('1A86', '7523') });
add('USB\\VID_0BDA&PID_8153\\000001', hub, 'Realtek USB GbE Family Controller', 'Network adapters', 'net', { mfr: 'Realtek', provider: 'Realtek', version: '10.38.117.2020', date: '2020-11-17', inf: 'oem9.inf', service: 'rtux64w10', bus: 'USB', status: 'disabled', code: 22, problem: 'This device is disabled. (Code 22)', ...usb('0BDA', '8153') });
add('USB\\VID_04E8&PID_6860\\R58M43ABCDE', hub, 'Galaxy S21', 'Portable Devices', 'disk', { mfr: 'Samsung', inf: 'wpdmtp.inf', bus: 'USB', present: false, status: 'notPresent', code: 45, problem: 'Currently, this hardware device is not connected to the computer. (Code 45)' });
add('PCI\\VEN_8086&DEV_7A50&SUBSYS_7D981462&REV_11\\3&11583659&0&FB', pcie, 'High Definition Audio Controller', 'System devices', 'system', { service: 'HDAudBus', inf: 'hdaudbus.inf', ...pci('8086', '7A50', '7D981462', '11', '040300') });
add('HDAUDIO\\FUNC_01&VEN_10EC&DEV_0897\\5&2A1F&0&0001', 'PCI\\VEN_8086&DEV_7A50&SUBSYS_7D981462&REV_11\\3&11583659&0&FB', 'Realtek(R) Audio', 'Sound, video and game controllers', 'audio', { mfr: 'Realtek', provider: 'Realtek Semiconductor Corp.', version: '6.0.9549.1', date: '2023-08-08', inf: 'oem44.inf', service: 'IntcAzAudAddService', bus: 'HDAUDIO' });
add('PCI\\VEN_8086&DEV_7A27&SUBSYS_7D981462&REV_11\\3&11583659&0&F8', pcie, 'Intel(R) Management Engine Interface #1', 'System devices', 'system', { mfr: 'Intel', provider: 'Intel', version: '2406.5.5.0', date: '2024-02-07', inf: 'oem37.inf', service: 'MEIx64', ...pci('8086', '7A27', '7D981462', '11', '078000') });
add('PCI\\VEN_8086&DEV_7A23&SUBSYS_7D981462&REV_11\\3&11583659&0&FC', pcie, 'Intel(R) SMBus - 7A23', 'System devices', 'system', { mfr: 'Intel', inf: 'oem12.inf' });
add('PCI\\VEN_8086&DEV_7A24&SUBSYS_7D981462&REV_11\\3&11583659&0&FD', pcie, 'PCI Device', 'Other devices', 'unknown', { driver: null, status: 'problem', code: 28, problem: 'The drivers for this device are not installed. (Code 28)', ...pci('8086', '7A24', '7D981462', '11', '0C8000') });
add('PCI\\VEN_8086&DEV_7A04&SUBSYS_7D981462&REV_11\\3&11583659&0&F0', pcie, 'Intel(R) LPC Controller/eSPI Controller - 7A04', 'System devices', 'system', { mfr: 'Intel', inf: 'oem12.inf' });
add('ROOT\\BasicDisplay\\0000', ROOT, 'Microsoft Basic Display Driver', 'System devices', 'system', { service: 'BasicDisplay', inf: 'basicdisplay.inf', bus: 'ROOT', hidden: true });
add('ROOT\\BasicRender\\0000', ROOT, 'Microsoft Basic Render Driver', 'System devices', 'system', { service: 'BasicRender', inf: 'basicrender.inf', bus: 'ROOT', hidden: true });
add('ROOT\\VID\\0000', ROOT, 'Microsoft Hyper-V Virtualization Infrastructure Driver', 'System devices', 'system', { service: 'Vid', inf: 'wvid.inf', bus: 'ROOT' });
add('ROOT\\NET\\0000', ROOT, 'Hyper-V Virtual Ethernet Adapter', 'Network adapters', 'net', { service: 'VMSMP', inf: 'wnetvsc.inf', bus: 'ROOT' });
add('SWD\\MSRRAS\\MS_NDISWANIP', ROOT, 'WAN Miniport (IP)', 'Network adapters', 'net', { service: 'NdisWan', inf: 'netrasa.inf', bus: 'SWD', hidden: true });
add('SWD\\MSRRAS\\MS_SSTPMINIPORT', ROOT, 'WAN Miniport (SSTP)', 'Network adapters', 'net', { service: 'RasSstp', inf: 'netsstpa.inf', bus: 'SWD', hidden: true });
add('SWD\\PRINTENUM\\{6A2C5D1E-3B4F-4A1C-9E2D-7F8A9B0C1D2E}', ROOT, 'Microsoft Print to PDF', 'Print queues', 'printer', { inf: 'printqueue.inf', bus: 'SWD' });
add('SWD\\MMDEVAPI\\{0.0.0.00000000}.{8A1C2D3E}', ROOT, 'Speakers (Realtek(R) Audio)', 'Audio inputs and outputs', 'audio', { inf: 'audioendpoint.inf', bus: 'SWD' });
add('SWD\\MMDEVAPI\\{0.0.1.00000000}.{9B2D3E4F}', ROOT, 'Microphone (Logi 4K Pro Webcam)', 'Audio inputs and outputs', 'audio', { inf: 'audioendpoint.inf', bus: 'SWD' });
add('ROOT\\LEGACY_OLDVPN\\0000', ROOT, 'OldVPN Virtual Adapter', 'Network adapters', 'net', { provider: 'OldVPN Inc.', version: '2.1.0.4', date: '2017-03-02', inf: 'oem3.inf', bus: 'ROOT', status: 'problem', code: 52, problem: 'Windows cannot verify the digital signature for the drivers required for this device. (Code 52)' });
add('USB\\VID_0951&PID_1666\\60A44C413A2BF1A0', hub, 'Kingston DataTraveler 3.0', 'Universal Serial Bus controllers', 'usb', { service: 'USBSTOR', inf: 'usbstor.inf', bus: 'USB', present: false, status: 'notPresent', code: 45, problem: 'Currently, this hardware device is not connected to the computer. (Code 45)' });
add('UEFI\\RES_{A7B4E2C1-0F3D-4E5A-9B1C-2D3E4F5A6B7C}\\0', ROOT, 'System Firmware', 'Firmware', 'firmware', { mfr: 'Micro-Star International', version: '7D98.1A0', date: '2024-03-12', inf: 'oem66.inf', bus: 'UEFI' });

const remedies = {
  28: 'Install a driver: Windows Update, the vendor\'s site, or search by hardware ID.',
  22: 'Enable the device.',
  45: 'Reconnect the device. Phantom entries can be removed safely.',
  52: 'Install a signed driver from the vendor.',
};
for (const d of devices) if (d.problemCode) d.problemRemedy = remedies[d.problemCode] || '';

const audit = [
  { ts: Date.now() / 1000 - 3600 * 5, action: 'device.disable', target: 'USB\\VID_0BDA&PID_8153\\000001', ok: true, message: 'Device disabled', elevated: true, user: 'demo' },
  { ts: Date.now() / 1000 - 3600 * 30, action: 'devices.rescan', target: '', ok: true, message: 'Scan for hardware changes completed', elevated: true, user: 'demo' },
  { ts: Date.now() / 1000 - 3600 * 50, action: 'device.enable', target: 'ROOT\\LEGACY_OLDVPN\\0000', ok: false, message: 'ELEVATION_REQUIRED: administrator rights are needed to change device state', elevated: false, user: 'demo' },
];

export const demo = {
  async call(cmd, args) {
    await new Promise((r) => setTimeout(r, 120));
    switch (cmd) {
      case 'app_info': return { name: 'Bosun Device Manager', version: '0.1.0', platform: 'windows', elevated: false, canModify: true, dataDir: '(demo)' };
      case 'snapshot': return { platform: 'windows', source: 'DEMO DATA', host: 'HELM-WS01', os: 'Windows 11 Pro 24H2 (demo)', collectedAt: Math.floor(Date.now() / 1000), elapsedMs: 412, elevated: false, canModify: true, warnings: [], devices: structuredClone(devices) };
      case 'audit_log': return audit;
      case 'action': throw new Error('ELEVATION_REQUIRED: the browser preview never changes devices');
      case 'relaunch_elevated': throw new Error('Not available in the browser preview.');
      default: throw new Error(`demo: ${cmd} not available`);
    }
  },
};
