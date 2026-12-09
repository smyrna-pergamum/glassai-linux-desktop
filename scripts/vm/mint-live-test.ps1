<#
.SYNOPSIS
  Try GlassAI in a Linux Mint live VM — no installation to disk, no password.

.DESCRIPTION
  1. Downloads the Linux Mint 22.3 XFCE ISO if it is not there yet (checksum checked).
  2. Creates (once) the VirtualBox VM "GlassAI-Mint" that boots the live ISO.
  3. Serves release\GlassAI-Desktop-*.deb from this PC (http://10.0.2.2:8765 in the VM).
  4. Types into the live session: download the deb, apt install it, restart
     LightDM with autologin into the "GlassAI" session.
  The live system is thrown away when the VM powers off; run the script again
  for a fresh test.  Double-click GlassAI-Mint-Test.cmd for the same thing.

.EXAMPLE
  .\scripts\vm\mint-live-test.ps1
  .\scripts\vm\mint-live-test.ps1 -Iso D:\iso\linuxmint-22.3-xfce-64bit.iso -MemoryMB 6144
#>
param(
  [string]$Iso = (Join-Path $HOME "VirtualBox VMs\iso\linuxmint-22.3-xfce-64bit.iso"),
  [string]$Name = "GlassAI-Mint",
  [int]$MemoryMB = 0,      # 0 = half of this PC's RAM, at most 8 GB (the live system runs in RAM)
  [int]$Cpus = 0,          # 0 = half of this PC's logical CPUs, 2 to 8
  [int]$BootWaitSeconds = 120,
  # 3D (picom blur). Default: on unless Hyper-V/WSL is active, where 3D plus a
  # VM window hangs the guest at boot.  -Accel3D on|off overrides.
  [ValidateSet("auto", "on", "off")][string]$Accel3D = "auto",
  # Wine (deb Recommends) pulls ~1.5 GB with its 32-bit part: more than a live
  # session (which runs in RAM) can hold.  Skipped unless -WithWine.
  [switch]$WithWine,
  # Virtual swap disk (GB) for PCs with little free RAM: the live system keeps
  # everything in RAM, swap lets it page out.  0 = none.
  [int]$SwapGB = 0
)
$ErrorActionPreference = "Stop"
if ($Cpus -le 0) { $Cpus = [math]::Max(2, [math]::Min(8, [int]([Environment]::ProcessorCount / 2))) }
if ($MemoryMB -le 0) {
  $hostMB = [int]((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1MB)
  $MemoryMB = [math]::Max(4096, [math]::Min(8192, [int]($hostMB / 2 / 512) * 512))
}
$IsoUrl = "https://mirrors.edge.kernel.org/linuxmint/stable/22.3/linuxmint-22.3-xfce-64bit.iso"
$IsoSha256 = "45a835b5dddaf40e84d776549e0b19b3fbd49673b6cc6434ebddbfcd217df776"

$vbox = Join-Path $env:ProgramFiles "Oracle\VirtualBox\VBoxManage.exe"
if (-not (Test-Path $vbox)) { throw "VirtualBox bulunamadı: $vbox" }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "Node.js gerekli (deb'i VM'ye sunmak için)" }
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$deb = Get-ChildItem (Join-Path $repo "release") -Filter "GlassAI-Desktop-*.deb" -ErrorAction SilentlyContinue |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $deb) { throw "release\ klasöründe GlassAI-Desktop-*.deb yok (npm run dist ile derleyin)" }

# 1. ISO ------------------------------------------------------------------
if (-not (Test-Path $Iso)) {
  Write-Host "==> Linux Mint ISO indiriliyor (2,9 GB): $IsoUrl"
  New-Item -ItemType Directory -Force (Split-Path $Iso) 2>$null | Out-Null
  & curl.exe -L -C - -o $Iso $IsoUrl
  if ($LASTEXITCODE -ne 0) { throw "ISO indirilemedi" }
  $hash = (Get-FileHash $Iso -Algorithm SHA256).Hash.ToLower()
  if ($hash -ne $IsoSha256) { Remove-Item $Iso; throw "ISO sağlama toplamı tutmadı, dosya silindi" }
}

# 2. VM -------------------------------------------------------------------
# VBoxManage prints progress on stderr; PowerShell 5.1 would treat that as an error.
$ErrorActionPreference = "Continue"
$state = (& $vbox showvminfo $Name --machinereadable 2>$null | Select-String '^VMState=') -replace '.*="?([^"]*)"?', '$1'
if ($state -eq "running" -or $state -eq "paused") {
  Write-Host "==> $Name çalışıyor; temiz bir deneme için kapatılıyor (canlı sistem, kaybolan bir şey yok)"
  & $vbox controlvm $Name poweroff 2>$null | Out-Null
  Start-Sleep -Seconds 3
}
if (-not $state) {
  Write-Host "==> VM oluşturuluyor: $Name"
  & $vbox createvm --name $Name --ostype Ubuntu_64 --register 2>$null | Out-Null
  & $vbox storagectl $Name --name "SATA" --add sata --controller IntelAhci --portcount 2 2>$null | Out-Null
}
# Hyper-V (WSL, Windows Sandbox, ...) makes VirtualBox run on the NEM engine.
# There 3D works only for a headless VM, so the test uses software rendering
# and GlassAI switches to its light mode (no blur, opaque glass).
$hyperv = $false
try { $hyperv = [bool](Get-CimInstance Win32_ComputerSystem).HypervisorPresent } catch { }
if ($Accel3D -eq "auto") { $Accel3D = $(if ($hyperv) { "off" } else { "on" }) }
if ($hyperv -and $Accel3D -eq "on") {
  Write-Host "==> UYARI: Hyper-V etkin; 3D açıkken VM açılışta donabilir. Donarsa -Accel3D off kullanın."
} elseif ($Accel3D -eq "off") {
  Write-Host "==> 3D kapalı. GlassAI hafif modda açılır: bulanıklık yok, cam opak."
  Write-Host "    Tam cam efekti için Hyper-V/WSL'i kapatıp betiği -Accel3D on ile çalıştırın."
}
# the guest reaches this PC's 127.0.0.1 as 10.0.2.2
& $vbox modifyvm $Name --memory $MemoryMB --cpus $Cpus --vram 128 --graphicscontroller vmsvga `
  --accelerate-3d $Accel3D --nic1 nat --nat-localhostreachable1 on --mouse usbtablet --ioapic on --rtc-use-utc on 2>$null | Out-Null
& $vbox storageattach $Name --storagectl "SATA" --port 1 --device 0 --type dvddrive --medium $Iso 2>$null | Out-Null
$swapCmd = ""
if ($SwapGB -gt 0) {
  $vmDir = Split-Path -Parent ((& $vbox showvminfo $Name --machinereadable 2>$null | Select-String '^CfgFile=') -replace '.*="(.*)"', '$1')
  $swapDisk = Join-Path $vmDir "swap.vdi"
  & $vbox storageattach $Name --storagectl "SATA" --port 0 --device 0 --medium none 2>$null | Out-Null
  if (Test-Path $swapDisk) { & $vbox closemedium disk $swapDisk --delete 2>$null | Out-Null }
  & $vbox createmedium disk --filename $swapDisk --size ($SwapGB * 1024) --format VDI 2>$null | Out-Null
  # attached after the live desktop is up (a disk present at boot starts the installer)
  # half the disk holds /opt (GlassAI and the deb: a live session caps its
  # writable space at half the RAM), the other half is swap
  $swapCmd = "printf ',$([int]($SwapGB/2))G,L\n,,S\n' | sudo sfdisk -q /dev/sda && sudo mkfs.ext4 -q -F /dev/sda1 && sudo mkswap /dev/sda2 >/dev/null && sudo swapon /dev/sda2 && sudo mount /dev/sda1 /opt && sudo chmod 1777 /opt && DEB=/opt/glassai.deb || DEB=/tmp/glassai.deb; "
}

# 3. deb server (exits by itself after the VM has downloaded the deb) ------
$busy = Get-NetTCPConnection -LocalPort 8765 -State Listen -ErrorAction SilentlyContinue
if (-not $busy) {
  $env:SERVE_ONCE = "1"
  Start-Process node -ArgumentList "`"$repo\scripts\vm\serve-release.js`"" -WindowStyle Hidden 2>$null | Out-Null
}
Write-Host "==> deb: $($deb.Name) → http://10.0.2.2:8765/ (VM içinden)"

# 4. boot the live session and type the install ---------------------------
# "separate": the VM runs as a headless process and the window is only a viewer.
# Under Hyper-V (WSL on) the plain GUI start can hang the guest during boot.
& $vbox startvm $Name --type separate 2>$null | Out-Null
Write-Host "==> Mint canlı oturumu açılıyor; $BootWaitSeconds sn bekleniyor. Bu sırada VM penceresine dokunmayın."
Start-Sleep -Seconds $BootWaitSeconds

function Send-Text([string]$text) { & $vbox controlvm $Name keyboardputstring $text 2>$null | Out-Null }
function Send-Enter { & $vbox controlvm $Name keyboardputscancode 1c 9c 2>$null | Out-Null }

# Ctrl+Alt+T opens a terminal in Mint
& $vbox controlvm $Name keyboardputscancode 1d 38 14 94 b8 9d 2>$null | Out-Null
Start-Sleep -Seconds 6
# the live ISO lists itself as a "cdrom:" apt source, which breaks apt-get update
if ($SwapGB -gt 0) {
  & $vbox storageattach $Name --storagectl "SATA" --port 0 --device 0 --type hdd --hotpluggable on --medium $swapDisk 2>$null | Out-Null
  Write-Host "==> $SwapGB GB takas diski eklendi"
  Start-Sleep -Seconds 5
}
$cmd = $swapCmd + "wget -q http://10.0.2.2:8765/$($deb.Name) -O `${DEB:-/tmp/glassai.deb} && sudo sed -i '/^deb cdrom:/d' /etc/apt/sources.list; sudo apt-get update -qq; " +
       "sudo DEBIAN_FRONTEND=noninteractive apt-get install -y `${DEB:-/tmp/glassai.deb}$(if (-not $WithWine) { ' wine- winetricks-' }) && rm -f `${DEB:-/tmp/glassai.deb} && " +
       "printf '[Seat:*]\nautologin-user=mint\nautologin-session=glassai\nuser-session=glassai\n' | sudo tee /etc/lightdm/lightdm.conf.d/90-glassai.conf && " +
       "sudo systemctl restart lightdm"
Send-Text $cmd
Send-Enter
Write-Host ""
Write-Host "==> Kurulum komutu gönderildi. 2-5 dakika içinde (deb ~1,3 GB, yerleşik Qwen3 dahil) VM, GlassAI oturumuyla yeniden açılır."
Write-Host "    Kısayollar: Super = Başlat menüsü, Super+A = AI Asistan, Super+E = Dosyalar, Super+S = Sistem Ajanı (OpenCode + Qwen3)."
Write-Host "    Sistem Araçları (Muster, NAVARCH, Bosun, …) Başlat menüsünde."
Write-Host "    Terminal açılmadıysa: VM'de Ctrl+Alt+T'ye basıp betiği -BootWaitSeconds 180 ile yeniden çalıştırın."
