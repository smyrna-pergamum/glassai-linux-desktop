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
  [int]$MemoryMB = 4096,
  [int]$Cpus = 4,
  [int]$BootWaitSeconds = 120
)
$ErrorActionPreference = "Stop"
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
  New-Item -ItemType Directory -Force (Split-Path $Iso) | Out-Null
  & curl.exe -L -C - -o $Iso $IsoUrl
  if ($LASTEXITCODE -ne 0) { throw "ISO indirilemedi" }
  $hash = (Get-FileHash $Iso -Algorithm SHA256).Hash.ToLower()
  if ($hash -ne $IsoSha256) { Remove-Item $Iso; throw "ISO sağlama toplamı tutmadı, dosya silindi" }
}

# 2. VM -------------------------------------------------------------------
$state = (& $vbox showvminfo $Name --machinereadable 2>$null | Select-String '^VMState=') -replace '.*="?([^"]*)"?', '$1'
if ($state -eq "running" -or $state -eq "paused") {
  Write-Host "==> $Name çalışıyor; temiz bir deneme için kapatılıyor (canlı sistem, kaybolan bir şey yok)"
  & $vbox controlvm $Name poweroff | Out-Null
  Start-Sleep -Seconds 3
}
if (-not $state) {
  Write-Host "==> VM oluşturuluyor: $Name"
  & $vbox createvm --name $Name --ostype Ubuntu_64 --register | Out-Null
  & $vbox storagectl $Name --name "SATA" --add sata --controller IntelAhci --portcount 2 | Out-Null
}
# 3D for picom's blur; the guest reaches this PC's 127.0.0.1 as 10.0.2.2
& $vbox modifyvm $Name --memory $MemoryMB --cpus $Cpus --vram 128 --graphicscontroller vmsvga `
  --accelerate-3d on --nic1 nat --nat-localhostreachable1 on --mouse usbtablet --ioapic on --rtc-use-utc on | Out-Null
& $vbox storageattach $Name --storagectl "SATA" --port 1 --device 0 --type dvddrive --medium $Iso | Out-Null

# 3. deb server (exits by itself after the VM has downloaded the deb) ------
$busy = Get-NetTCPConnection -LocalPort 8765 -State Listen -ErrorAction SilentlyContinue
if (-not $busy) {
  $env:SERVE_ONCE = "1"
  Start-Process node -ArgumentList "`"$repo\scripts\vm\serve-release.js`"" -WindowStyle Hidden | Out-Null
}
Write-Host "==> deb: $($deb.Name) → http://10.0.2.2:8765/ (VM içinden)"

# 4. boot the live session and type the install ---------------------------
& $vbox startvm $Name --type gui | Out-Null
Write-Host "==> Mint canlı oturumu açılıyor; $BootWaitSeconds sn bekleniyor. Bu sırada VM penceresine dokunmayın."
Start-Sleep -Seconds $BootWaitSeconds

function Send-Text([string]$text) { & $vbox controlvm $Name keyboardputstring $text | Out-Null }
function Send-Enter { & $vbox controlvm $Name keyboardputscancode 1c 9c | Out-Null }

# Ctrl+Alt+T opens a terminal in Mint
& $vbox controlvm $Name keyboardputscancode 1d 38 14 94 b8 9d | Out-Null
Start-Sleep -Seconds 6
# the live ISO lists itself as a "cdrom:" apt source, which breaks apt-get update
$cmd = "wget -q http://10.0.2.2:8765/$($deb.Name) -O /tmp/glassai.deb && sudo sed -i '/^deb cdrom:/d' /etc/apt/sources.list; sudo apt-get update -qq; " +
       "sudo DEBIAN_FRONTEND=noninteractive apt-get install -y /tmp/glassai.deb && " +
       "printf '[Seat:*]\nautologin-user=mint\nautologin-session=glassai\nuser-session=glassai\n' | sudo tee /etc/lightdm/lightdm.conf.d/90-glassai.conf && " +
       "sudo systemctl restart lightdm"
Send-Text $cmd
Send-Enter
Write-Host ""
Write-Host "==> Kurulum komutu gönderildi. 1-3 dakika içinde VM, GlassAI oturumuyla yeniden açılır."
Write-Host "    Kısayollar: Super = Başlat menüsü, Super+A = AI Asistan, Super+E = Dosyalar."
Write-Host "    Sistem Araçları (Muster, NAVARCH, Bosun, …) Başlat menüsünde."
Write-Host "    Terminal açılmadıysa: VM'de Ctrl+Alt+T'ye basıp betiği -BootWaitSeconds 180 ile yeniden çalıştırın."
