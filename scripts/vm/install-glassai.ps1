<#
.SYNOPSIS
  Install the GlassAI .deb into the test VM created by create-vm.ps1.

.DESCRIPTION
  Copies release\GlassAI-Desktop-*.deb into the VM's shared folder, then uses
  VirtualBox guest control (needs Guest Additions, installed by create-vm.ps1)
  to run apt inside the guest and make "GlassAI" the default login session.
  Optionally installs Ollama in the guest (-WithOllama).

.EXAMPLE
  .\scripts\vm\install-glassai.ps1
  .\scripts\vm\install-glassai.ps1 -Deb .\release\GlassAI-Desktop-0.4.0-amd64.deb -WithOllama
#>
param(
  [string]$Name = "GlassAI-Test",
  [string]$Deb = "",
  [string]$User = "glassai",
  [switch]$WithOllama
)
$ErrorActionPreference = "Stop"
$vbox = Join-Path $env:ProgramFiles "Oracle\VirtualBox\VBoxManage.exe"
$vmDir = Join-Path (Join-Path $HOME "VirtualBox VMs") $Name
$share = Join-Path $vmDir "share"
$credFile = Join-Path $vmDir "test-login.txt"

if (-not $Deb) {
  $repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
  $found = Get-ChildItem (Join-Path $repo "release") -Filter "GlassAI-Desktop-*.deb" -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if (-not $found) { throw "release\ klasöründe .deb yok. Önce derleyin veya -Deb verin." }
  $Deb = $found.FullName
}
New-Item -ItemType Directory -Force $share | Out-Null
Copy-Item $Deb $share -Force
$debName = Split-Path $Deb -Leaf
Write-Host "==> $debName paylaşılan klasöre kopyalandı"

$password = ((Get-Content $credFile -Encoding UTF8) | Where-Object { $_ -match '^Parola: ' }) -replace '^Parola: ', ''
if (-not $password) { throw "Parola bulunamadı: $credFile" }
$pwdFile = Join-Path $env:TEMP "glassai-vm-pw.txt"
[IO.File]::WriteAllText($pwdFile, $password)

$script = @"
set -e
echo '$password' | sudo -S -p '' true
sudo mkdir -p /mnt/glassai
mountpoint -q /mnt/glassai || sudo mount -t vboxsf -o uid=`$(id -u),gid=`$(id -g) glassai /mnt/glassai
cp '/mnt/glassai/$debName' /tmp/
sudo DEBIAN_FRONTEND=noninteractive apt-get update -qq
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq '/tmp/$debName'
# make GlassAI (X11) the default session of this user
sudo mkdir -p /var/lib/AccountsService/users
printf '[User]\nSession=glassai\nXSession=glassai\nSystemAccount=false\n' | sudo tee /var/lib/AccountsService/users/$User >/dev/null
if [ '$($WithOllama.IsPresent)' = 'True' ] && ! command -v ollama >/dev/null; then
  curl -fsSL https://ollama.com/install.sh | sudo sh
fi
echo GLASSAI_INSTALLED
"@
try {
  & $vbox guestcontrol $Name run --username $User --passwordfile $pwdFile --wait-stdout --wait-stderr `
    --exe /bin/bash -- bash -c $script
} finally {
  Remove-Item $pwdFile -Force -ErrorAction SilentlyContinue
}
Write-Host ""
Write-Host "Kuruldu. VM'de oturumu kapatın; giriş ekranında sağ alttaki dişli simgesinden 'GlassAI' seçili olmalı."
Write-Host "Sanal makinede bulanıklık (blur) için VirtualBox 3D hızlandırma açık olmalı (create-vm.ps1 açar)."
