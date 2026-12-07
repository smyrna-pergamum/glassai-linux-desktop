@echo off
rem Double-click: test GlassAI in a Linux Mint live VM (VirtualBox).
rem Downloads the Mint ISO on first use, creates the VM "GlassAI-Mint",
rem installs release\GlassAI-Desktop-*.deb and starts the GlassAI session.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0mint-live-test.ps1" %*
echo.
pause
