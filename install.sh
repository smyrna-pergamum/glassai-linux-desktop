#!/usr/bin/env bash
# GlassAI Desktop — installer
# Installs the shell to /usr/local/bin and registers an X11 session entry,
# a Wayland session entry and an application launcher.
#
# Usage:  sudo ./install.sh
#         sudo ./install.sh --user     (install only for the current user)

set -euo pipefail

APP_NAME="glassai-desktop"
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PY_SRC="$SRC_DIR/glassai_desktop.py"

if [[ ! -f "$PY_SRC" ]]; then
    echo "error: glassai_desktop.py not found next to install.sh" >&2
    exit 1
fi

if [[ "${1:-}" == "--user" ]]; then
    BIN_DIR="$HOME/.local/bin"
    APP_DIR="$HOME/.local/share/applications"
    SESSION_DIR="$HOME/.local/share/xsessions"
    WAYLAND_DIR="$HOME/.local/share/wayland-sessions"
    AUTOSTART_DIR="$HOME/.config/autostart"
    SUDO=""
else
    BIN_DIR="/usr/local/bin"
    APP_DIR="/usr/share/applications"
    SESSION_DIR="/usr/share/xsessions"
    WAYLAND_DIR="/usr/share/wayland-sessions"
    AUTOSTART_DIR="/etc/xdg/autostart"
    SUDO="sudo"
    if [[ "${EUID}" -ne 0 ]]; then
        echo "==> Re-running with sudo (or use: ./install.sh --user)"
        exec sudo bash "${BASH_SOURCE[0]}" "$@"
    fi
fi

echo "==> Installing $APP_NAME to $BIN_DIR"
install -d "$BIN_DIR"
install -m 0755 "$PY_SRC" "$BIN_DIR/$APP_NAME"

echo "==> Registering desktop entries"
install -d "$APP_DIR" "$SESSION_DIR" "$WAYLAND_DIR" "$AUTOSTART_DIR"

# Application launcher (normal window / tests)
sed "s|@BIN@|$BIN_DIR/$APP_NAME|g" "$SRC_DIR/data/glassai.desktop" \
    > "$APP_DIR/glassai.desktop"

# X11 session entry — the shell becomes the login session
sed "s|@BIN@|$BIN_DIR/$APP_NAME|g" "$SRC_DIR/data/glassai-session.desktop" \
    > "$SESSION_DIR/glassai.desktop"

# Wayland session entry (only meaningful with a compositor — see README)
sed "s|@BIN@|$BIN_DIR/$APP_NAME|g" "$SRC_DIR/data/glassai-session.desktop" \
    > "$WAYLAND_DIR/glassai.desktop"

# Optional autostart inside an existing desktop session
sed "s|@BIN@|$BIN_DIR/$APP_NAME|g" "$SRC_DIR/data/glassai.desktop" \
    > "$AUTOSTART_DIR/glassai-desktop.desktop"

echo "==> Done."
echo
echo "Run it now:            $BIN_DIR/$APP_NAME"
echo "Session mode:          GLASSAI_SESSION=1 $BIN_DIR/$APP_NAME"
echo "Log out and pick 'GlassAI Desktop' on the login screen to use it as a session."
