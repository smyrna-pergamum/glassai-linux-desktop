#!/bin/sh
# GlassAI Desktop — Debian post-remove: unregister the desktop session.
set -e

case "$1" in
    remove|purge)
        rm -f /usr/bin/glassai-desktop /usr/bin/glassai-session /usr/bin/glassai-agent
        rm -f /usr/share/xsessions/glassai.desktop
        rm -f /usr/share/icons/hicolor/512x512/apps/glassai-desktop.png
        rm -rf /usr/share/themes/GlassAI
        if [ "$1" = "purge" ]; then
            rm -rf /etc/xdg/glassai
        fi
        ;;
esac
exit 0
