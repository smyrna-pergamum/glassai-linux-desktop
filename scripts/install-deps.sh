#!/usr/bin/env bash
# GlassAI Desktop — install the runtime dependencies for your distribution.
#
#   ./scripts/install-deps.sh
#
# Installs GTK4 + Libadwaita bindings for Python, and — where available — the
# "cage" kiosk compositor (for a real Wayland login session) and WebKitGTK
# (for the in-shell browser).  The optional parts are best-effort.

set -euo pipefail

SUDO="sudo"
if [ "$(id -u)" -eq 0 ]; then
    SUDO=""
fi

if [ -r /etc/os-release ]; then
    # shellcheck disable=SC1091
    . /etc/os-release
fi
DISTRO="${ID:-unknown} ${ID_LIKE:-}"

echo "==> Dağıtım: ${PRETTY_NAME:-$DISTRO}"

install_optional() {
    # $1 = human readable name, rest = package names to try in order
    local name="$1"
    shift
    for package in "$@"; do
        if $SUDO "$PKG_INSTALL" "$package" >/dev/null 2>&1; then
            echo "    ✓ $name ($package)"
            return 0
        fi
    done
    echo "    ⚠ $name kurulamadı (opsiyonel) — şu paketlerden birini deneyin: $*"
    return 0
}

case "$DISTRO" in
    *debian* | *ubuntu* | *linuxmint* | *pop*)
        PKG_INSTALL="apt-get install -y"
        $SUDO apt-get update
        $SUDO apt-get install -y python3-gi python3-gi-cairo gir1.2-gtk-4.0 gir1.2-adw-1
        install_optional "Wayland kiosk kabuğu (cage)" cage
        install_optional "WebKitGTK tarayıcı" gir1.2-webkit-6.0 gir1.2-webkit2-4.1
        for pkg in xdotool wmctrl grim scrot wl-clipboard libnotify-bin; do
            install_optional "ajan aracı: $pkg" "$pkg"
        done
        install_optional "Tesseract OCR" tesseract-ocr
        install_optional "Türkçe OCR verisi" tesseract-ocr-tur
        ;;
    *fedora* | *rhel* | *centos* | *rocky* | *almalinux*)
        PKG_INSTALL="dnf install -y"
        $SUDO dnf install -y python3-gobject gtk4 libadwaita
        install_optional "Wayland kiosk kabuğu (cage)" cage
        install_optional "WebKitGTK tarayıcı" webkitgtk6.0 webkit2gtk4.1
        for pkg in xdotool wmctrl grim scrot wl-clipboard libnotify; do
            install_optional "ajan aracı: $pkg" "$pkg"
        done
        install_optional "Tesseract OCR" tesseract
        install_optional "Türkçe OCR verisi" tesseract-langpack-tur
        ;;
    *arch* | *manjaro* | *endeavouros*)
        PKG_INSTALL="pacman -S --needed --noconfirm"
        $SUDO pacman -S --needed --noconfirm python-gobject gtk4 libadwaita
        install_optional "Wayland kiosk kabuğu (cage)" cage
        install_optional "WebKitGTK tarayıcı" webkitgtk-6.0 webkit2gtk-4.1
        for pkg in xdotool wmctrl grim scrot wl-clipboard libnotify; do
            install_optional "ajan aracı: $pkg" "$pkg"
        done
        install_optional "Tesseract OCR" tesseract
        install_optional "Türkçe OCR verisi" tesseract-data-tur
        ;;
    *suse* | *opensuse*)
        PKG_INSTALL="zypper --non-interactive install"
        $SUDO zypper --non-interactive install \
            python3-gobject python3-gobject-Gdk typelib-1_0-Gtk-4_0 typelib-1_0-Adw-1
        install_optional "Wayland kiosk kabuğu (cage)" cage
        install_optional "WebKitGTK tarayıcı" typelib-1_0-WebKit-6_0 webkit2gtk4.1
        for pkg in xdotool wmctrl grim scrot wl-clipboard libnotify-tools; do
            install_optional "ajan aracı: $pkg" "$pkg"
        done
        install_optional "Tesseract OCR" tesseract-ocr
        install_optional "Türkçe OCR verisi" tesseract-ocr-traineddata-turkish
        ;;
    *)
        echo "!! Desteklenmeyen dağıtım: $DISTRO" >&2
        echo "   Gerekli paketler: PyGObject, GTK4, Libadwaita (typelib)." >&2
        exit 1
        ;;
esac

echo "==> Doğrulanıyor"
python3 - <<'PY'
import gi
gi.require_version("Gtk", "4.0")
gi.require_version("Adw", "1")
from gi.repository import Adw, Gtk  # noqa: F401

print("    ✓ GTK4 + Libadwaita Python bağlamaları hazır")
PY

echo "==> Tamam."
if ! command -v opencode >/dev/null 2>&1; then
    echo "  ℹ İsteğe bağlı kodlama runtime'ı OpenCode kurulu değil: https://opencode.ai"
fi
if ! command -v ydotool >/dev/null 2>&1; then
    echo "  ℹ Wayland'de klavye/fare için ydotool gerekir (X11'de xdotool yeterli)."
fi
