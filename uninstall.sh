#!/usr/bin/env bash
# GlassAI Desktop — uninstaller
#
#   sudo ./uninstall.sh          remove the system-wide install
#        ./uninstall.sh --user   remove the per-user install
#
# Settings in ~/.config/glassai-desktop and the audit log in
# ~/.local/state/glassai are kept.

set -euo pipefail

MODE="system"
for arg in "$@"; do
    case "$arg" in
        --user) MODE="user" ;;
        -h | --help)
            sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'
            exit 0
            ;;
        *)
            echo "Bilinmeyen seçenek: $arg" >&2
            exit 1
            ;;
    esac
done

if [[ "$MODE" == "user" ]]; then
    BIN_DIR="$HOME/.local/bin"
    LIB_DIR="$HOME/.local/lib/glassai-desktop"
    APP_DIR="$HOME/.local/share/applications"
    XSESS_DIR="$HOME/.local/share/xsessions"
    WSESS_DIR="$HOME/.local/share/wayland-sessions"
    AUTO_DIR="$HOME/.config/autostart"
else
    BIN_DIR="/usr/local/bin"
    LIB_DIR="/usr/local/lib/glassai-desktop"
    APP_DIR="/usr/share/applications"
    XSESS_DIR="/usr/share/xsessions"
    WSESS_DIR="/usr/share/wayland-sessions"
    AUTO_DIR="/etc/xdg/autostart"
    if [[ "${EUID}" -ne 0 ]]; then
        exec sudo bash "${BASH_SOURCE[0]}" "$@"
    fi
fi

rm -f "$BIN_DIR/glassai-desktop" "$BIN_DIR/glassai-agent" "$BIN_DIR/glassai-session"
rm -f "$APP_DIR/glassai.desktop"
rm -f "$XSESS_DIR/glassai.desktop"
rm -f "$WSESS_DIR/glassai.desktop"
rm -f "$AUTO_DIR/glassai-desktop.desktop"
rm -rf "$LIB_DIR"

echo "==> GlassAI Desktop kaldırıldı."
echo "    Ayarlar korundu: ~/.config/glassai-desktop"
echo "    Denetim kaydı korundu: ~/.local/state/glassai"
echo "    Tamamen silmek için: rm -rf ~/.config/glassai-desktop ~/.local/state/glassai"
