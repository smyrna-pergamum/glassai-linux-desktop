<#
.SYNOPSIS
  Create an Ubuntu 24.04 VirtualBox VM for testing the GlassAI desktop session.

.DESCRIPTION
  Downloads nothing by itself: pass the Ubuntu 24.04 desktop ISO with -Iso
  (https://releases.ubuntu.com/24.04/).  The VM is installed unattended with
  Guest Additions, gets a shared folder "glassai" (mounted in the guest at
  /media/sf_glassai) for the .deb, and 3D acceleration for picom's blur.

  After the install finishes, put GlassAI-Desktop-*.deb into the shared folder
  and run scripts\vm\install-glassai.ps1 — or inside the VM:
      sudo apt install /media/sf_glassai/GlassAI-Desktop-*.deb
  Log out, click the gear icon on the login screen and choose "GlassAI".

.EXAMPLE
  .\scripts\vm\create-vm.ps1 -Iso "$HOME\Downloads\ubuntu-24.04.5.1-desktop-amd64.iso"
#>
param(
  [Parameter(Mandatory = $true)][string]$Iso,
  [string]$Name = "GlassAI-Test",
  [int]$MemoryMB = 6144,
  [int]$Cpus = 4,
  [int]$DiskGB = 40,
  [string]$User = "glassai",
  [string]$Locale = "tr_TR",
  [string]$Country = "TR",
  [string]$TimeZone = "Europe/Istanbul",
  [switch]$Headless
)
$ErrorActionPreference = "Stop"

$vbox = Join-Path $env:ProgramFiles "Oracle\VirtualBox\VBoxManage.exe"
if (-not (Test-Path $vbox)) { throw "VBoxManage bulunamadı: $vbox (VirtualBox kurulu mu?)" }
if (-not (Test-Path $Iso)) { throw "ISO bulunamadı: $Iso" }

$vmRoot = Join-Path $HOME "VirtualBox VMs"
$vmDir = Join-Path $vmRoot $Name
$share = Join-Path $vmDir "share"
New-Item -ItemType Directory -Force $share | Out-Null

$existing = & $vbox list vms
if ($existing -match "`"$Name`"") { throw "'$Name' adlı VM zaten var. Önce silin veya -Name ile başka ad verin." }

# OS type: Ubuntu 24.04 if this VirtualBox knows it
$ostypes = & $vbox list ostypes
$ostype = if ($ostypes -match "Ubuntu24_LTS_64") { "Ubuntu24_LTS_64" } else { "Ubuntu_64" }

# Test-only login password: random, saved next to the VM (change it in the guest)
$credFile = Join-Path $vmDir "test-login.txt"
$pwdFile = Join-Path $vmDir "password.tmp"
$chars = (48..57) + (65..90) + (97..122)
$password = -join ($chars | Get-Random -Count 14 | ForEach-Object { [char]$_ })
Set-Content -Path $credFile -Value "VM: $Name`r`nKullanıcı: $User`r`nParola: $password`r`n(Yalnızca bu test VM'i için. Değiştirmek için VM içinde: passwd)" -Encoding UTF8
[IO.File]::WriteAllText($pwdFile, $password)

Write-Host "==> VM oluşturuluyor: $Name ($ostype, $MemoryMB MB, $Cpus CPU, $DiskGB GB)"
& $vbox createvm --name $Name --ostype $ostype --basefolder $vmRoot --register | Out-Null
& $vbox modifyvm $Name --memory $MemoryMB --cpus $Cpus --vram 128 `
  --graphicscontroller vmsvga --accelerate-3d on `
  --nic1 nat --clipboard-mode bidirectional --drag-and-drop bidirectional `
  --mouse usbtablet --usb-ohci on --rtc-use-utc on --ioapic on | Out-Null

$disk = Join-Path $vmDir "$Name.vdi"
& $vbox createmedium disk --filename $disk --size ($DiskGB * 1024) --format VDI | Out-Null
& $vbox storagectl $Name --name "SATA" --add sata --controller IntelAhci --portcount 2 | Out-Null
& $vbox storageattach $Name --storagectl "SATA" --port 0 --device 0 --type hdd --medium $disk | Out-Null

& $vbox sharedfolder add $Name --name glassai --hostpath $share --automount | Out-Null

Write-Host "==> Gözetimsiz kurulum hazırlanıyor"
& $vbox unattended install $Name --iso="$Iso" --user=$User --password-file="$pwdFile" `
  --full-user-name="GlassAI Test" --locale=$Locale --country=$Country --time-zone=$TimeZone `
  --hostname="glassai-vm.local" --install-additions `
  --post-install-command="usermod -aG vboxsf $User || true" | Out-Null
Remove-Item $pwdFile -Force

$mode = if ($Headless) { "headless" } else { "gui" }
& $vbox startvm $Name --type $mode | Out-Null

Write-Host ""
Write-Host "Kurulum başladı (20-40 dk sürer, VM kendi kendine yeniden başlar)."
Write-Host "Giriş bilgileri: $credFile"
Write-Host "Paylaşılan klasör (deb'i buraya koyun): $share"
Write-Host "Kurulum bitince: .\scripts\vm\install-glassai.ps1 -Name $Name"
