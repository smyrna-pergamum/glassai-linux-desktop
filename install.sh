#!/usr/bin/env bash
# GlassAI Desktop — installer
#
#   sudo ./install.sh                 system-wide (/usr/local + /usr/share)
#        ./install.sh --user          current user (~/.local + ~/.config)
#   sudo ./install.sh --deps          also install GTK4/Libadwaita/cage packages
#
# Installs the Python package, the launcher, an X11 and a Wayland session entry,
# an application launcher and an autostart entry.

set -euo pipefail

APP_NAME="glassai-desktop"
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

MODE="system"
INSTALL_DEPS=0

usage() {
    sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'
}

for arg in "$@"; do
    case "$arg" in
        --user) MODE="user" ;;
        --deps) INSTALL_DEPS=1 ;;
        -h | --help) usage; exit 0 ;;
        *)
            echo "Bilinmeyen seçenek: $arg" >&2
            usage
            exit 1
            ;;
    esac
done

if [[ ! -f "$SRC_DIR/glassai_desktop.py" || ! -d "$SRC_DIR/glassai" ]]; then
    echo "Hata: glassai_desktop.py ve glassai/ klasörü install.sh ile aynı dizinde olmalı." >&2
    exit 1
fi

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
        echo "==> sudo ile yeniden çalıştırılıyor (ya da: ./install.sh --user)"
        exec sudo bash "${BASH_SOURCE[0]}" "$@"
    fi
fi

if [[ "$INSTALL_DEPS" -eq 1 ]]; then
    "$SRC_DIR/scripts/install-deps.sh"
fi

echo "==> Uygulama kopyalanıyor: $LIB_DIR"
install -d "$LIB_DIR" "$BIN_DIR" "$APP_DIR" "$XSESS_DIR" "$WSESS_DIR" "$AUTO_DIR"
rm -rf "$LIB_DIR/glassai"
cp -R "$SRC_DIR/glassai" "$LIB_DIR/glassai"
find "$LIB_DIR/glassai" -name '__pycache__' -type d -prune -exec rm -rf {} +
install -m 0644 "$SRC_DIR/glassai_desktop.py" "$LIB_DIR/glassai_desktop.py"

echo "==> Başlatıcılar: $BIN_DIR"
cat > "$BIN_DIR/$APP_NAME" <<EOF
#!/bin/sh
# GlassAI Desktop launcher (installed by install.sh)
exec "\${GLASSAI_PYTHON:-python3}" "$LIB_DIR/glassai_desktop.py" "\$@"
EOF
chmod 0755 "$BIN_DIR/$APP_NAME"

cat > "$BIN_DIR/glassai-agent" <<EOF
#!/bin/sh
# GlassAI OS-level agent CLI / governance MCP server
export PYTHONPATH="$LIB_DIR\${PYTHONPATH:+:\$PYTHONPATH}"
exec "\${GLASSAI_PYTHON:-python3}" -m glassai.agent "\$@"
EOF
chmod 0755 "$BIN_DIR/glassai-agent"
install -m 0755 "$SRC_DIR/scripts/glassai-session" "$BIN_DIR/glassai-session"

echo "==> Masaüstü ve oturum kayıtları"
sed "s|@BIN@|$BIN_DIR/$APP_NAME|g" "$SRC_DIR/data/glassai.desktop" > "$APP_DIR/glassai.desktop"
sed "s|@SESSION@|$BIN_DIR/glassai-session|g" "$SRC_DIR/data/glassai-session.desktop" > "$XSESS_DIR/glassai.desktop"
sed "s|@SESSION@|$BIN_DIR/glassai-session|g" "$SRC_DIR/data/glassai-session.desktop" > "$WSESS_DIR/glassai.desktop"
sed "s|@BIN@|$BIN_DIR/$APP_NAME|g" "$SRC_DIR/data/glassai.desktop" > "$AUTO_DIR/glassai-desktop.desktop"

command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$APP_DIR" || true

echo
echo "==> Kurulum tamam."
echo
echo "Şimdi çalıştır:              $APP_NAME"
echo "Oturum modu (tam ekran):     GLASSAI_SESSION=1 $APP_NAME"
if [[ "$MODE" == "user" ]]; then
    echo
    echo "Not: $BIN_DIR PATH içinde değilse kabuğunuza ekleyin:"
    echo "     export PATH=\"\$HOME/.local/bin:\$PATH\""
fi
echo "Oturum kapatıp giriş ekranında 'GlassAI Desktop' seçebilirsiniz."
echo "Wayland oturumu için 'cage' kurulu olmalı (scripts/install-deps.sh)."
