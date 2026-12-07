#!/bin/sh
# GlassAI Desktop — Debian post-install: register the desktop session.
set -e

APP_DIR="/opt/GlassAI Desktop"
RES="$APP_DIR/resources"

# command-line entry points
ln -sf "$APP_DIR/glassai-desktop" /usr/bin/glassai-desktop
install -m 0755 "$RES/bin/glassai-session" /usr/bin/glassai-session
install -m 0755 "$RES/bin/glassai-agent" /usr/bin/glassai-agent

# login session (GDM / LightDM / SDDM list it under the session chooser)
install -d /usr/share/xsessions
install -m 0644 "$RES/data/xsessions/glassai.desktop" /usr/share/xsessions/glassai.desktop

# session configuration: openbox + picom (users may override in ~/.config/glassai)
install -d /etc/xdg/glassai/openbox
install -m 0644 "$RES/data/session/openbox/rc.xml" /etc/xdg/glassai/openbox/rc.xml
install -m 0644 "$RES/data/session/openbox/menu.xml" /etc/xdg/glassai/openbox/menu.xml
install -m 0644 "$RES/data/session/picom.conf" /etc/xdg/glassai/picom.conf
install -d /usr/share/themes/GlassAI/openbox-3
install -m 0644 "$RES/data/session/openbox/themes/GlassAI/openbox-3/themerc" /usr/share/themes/GlassAI/openbox-3/themerc

# icon for the session chooser
if [ -f "$RES/data/icons/512x512.png" ]; then
    install -d /usr/share/icons/hicolor/512x512/apps
    install -m 0644 "$RES/data/icons/512x512.png" /usr/share/icons/hicolor/512x512/apps/glassai-desktop.png
    command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -q /usr/share/icons/hicolor || true
fi

# Electron's sandbox helper must be setuid root on kernels without user namespaces
if [ -f "$APP_DIR/chrome-sandbox" ]; then
    chown root:root "$APP_DIR/chrome-sandbox" || true
    chmod 4755 "$APP_DIR/chrome-sandbox" || true
fi

command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database -q || true
exit 0
