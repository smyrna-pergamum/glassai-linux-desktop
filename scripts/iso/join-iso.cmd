@echo off
rem Joins GlassAI-Desktop-*.iso.part0, part1, ... (in this folder) into the ISO
rem and checks it against the .sha256 file. Double-click after downloading.
setlocal enabledelayedexpansion
cd /d "%~dp0"
set "list="
set "iso="
set "got="
for %%f in (GlassAI-Desktop-*.iso.part*) do (
  if defined list (set "list=!list! + "%%f"") else (set "list="%%f"")
  set "iso=%%~nf"
)
if not defined iso (
  echo No GlassAI-Desktop-*.iso.part* files next to this script.
  pause
  exit /b 1
)
echo Joining into !iso! ...
copy /b !list! "!iso!" >nul || (echo Join failed. & pause & exit /b 1)
for /f "tokens=1" %%h in (!iso!.sha256) do set "want=%%h"
for /f "skip=1 tokens=*" %%h in ('certutil -hashfile "!iso!" SHA256') do if not defined got set "got=%%h"
set "got=!got: =!"
if /i "!got!"=="!want!" (
  echo OK: !iso! is complete. The .part files can be deleted.
  echo Write it to a USB stick with Rufus, balenaEtcher or Ventoy, or boot it in a VM.
) else (
  echo Checksum mismatch: download the parts again.
)
pause
