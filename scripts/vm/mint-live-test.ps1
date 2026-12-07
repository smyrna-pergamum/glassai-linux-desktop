<#
.SYNOPSIS
  Try GlassAI in a Linux Mint live VM — no installation to disk, no password.

.DESCRIPTION
  Creates (once) a VirtualBox VM that boots the Linux Mint XFCE live ISO,
  serves release\*.deb from this PC (http://10.0.2.2:8765 inside the VM),
  then types into the live session: download the deb, apt install it, and
  restart LightDM with autologin into the "GlassAI" session.
  The live system is thrown away when the VM powers off.

.EXAMPLE
  .\scripts\vm\mint-live-test.ps1 -Iso "$HOME\VirtualBox VMs\iso\linuxmint-22.3-xfce-64bit.iso"
#>
param(
  [Parameter(Mandatory = $true)][string]$Iso,
  [string]$Name = "GlassAI-Mint",
  [int]$MemoryMB = 4096,
  [int]$Cpus = 4,
  [int]$BootWaitSeconds = 120
)
$ErrorActionPreference = "Stop"
$vbox = Join-Path $env:ProgramFiles "Oracle\VirtualBox\VBoxManage.exe"
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$deb = Get-ChildItem (Join-Path $repo "release") -Filter "GlassAI-Desktop-*.deb" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $deb) { throw "release\ klasöründe .deb yok" }
if (-not (Test-Path $Iso)) { throw "ISO bulunamadı: $Iso" }

if (-not ((& $vbox list vms) -match "`"$Name`"")) {
  Write-Host "==> VM oluşturuluyor: $Name"
  & $vbox createvm --name $Name --ostype Ubuntu_64 --register | Out-Null
  & $vbox modifyvm $Name --memory $MemoryMB --cpus $Cpus --vram 128 --graphicscontroller vmsvga `
    --accelerate-3d on --nic1 nat --nat-localhostreachable1 on --mouse usbtablet --ioapic on --rtc-use-utc on | Out-Null
  & $vbox storagectl $Name --name "SATA" --add sata --controller IntelAhci --portcount 2 | Out-Null
}
& $vbox storageattach $Name --storagectl "SATA" --port 1 --device 0 --type dvddrive --medium $Iso | Out-Null

# local file server for the guest
$server = Start-Process node -ArgumentList "`"$repo\scripts\vm\serve-release.js`"" -PassThru -WindowStyle Hidden
Write-Host "==> deb sunucusu: http://10.0.2.2:8765/$($deb.Name) (VM içinden)"

& $vbox startvm $Name --type gui | Out-Null
Write-Host "==> Mint canlı oturumu açılıyor ($BootWaitSeconds sn bekleniyor)…"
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
Write-Host "==> Kurulum komutu gönderildi. Birkaç dakika içinde VM GlassAI oturumuyla yeniden açılır."
Write-Host "    Bitince sunucuyu kapatın: Stop-Process -Id $($server.Id)"
