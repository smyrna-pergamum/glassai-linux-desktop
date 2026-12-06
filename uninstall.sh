#!/usr/bin/env bash
# GlassAI Desktop — uninstaller
# Removes the shell, the session entries and the launcher.
# User settings in ~/.config/glassai-desktop are kept.

set -euo pipefail

APP_NAME="glassai-desktop"

if [[ "${1:-}" == "--user" ]]; then
    BIN_DIR="$HOME/.local/bin"
    APP_DIR="$HOME/.local/share/applications"
    SESSION_DIR="$HOME/.local/share/xsessions"
    WAYLAND_DIR="$HOME/.local/share/wayland-sessions"
    AUTOSTART_DIR="$HOME/.config/autostart"
else
    BIN_DIR="/usr/local/bin"
    APP_DIR="/usr/share/applications"
    SESSION_DIR="/usr/share/xsessions"
    WAYLAND_DIR="/usr/share/wayland-sessions"
    AUTOSTART_DIR="/etc/xdg/autostart"
    if [[ "${EUID}" -ne 0 ]]; then
        exec sudo bash "${BASH_SOURCE[0]}" "$@"
    fi
fi

rm -f "$BIN_DIR/$APP_NAME"
rm -f "$APP_DIR/glassai.desktop"
rm -f "$SESSION_DIR/glassai.desktop"
rm -f "$WAYLAND_DIR/glassai.desktop"
rm -f "$AUTOSTART_DIR/glassai-desktop.desktop"

echo "==> GlassAI Desktop removed."
echo "    Settings left in ~/.config/glassai-desktop (delete manually if not needed)."
