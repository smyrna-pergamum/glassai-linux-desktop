#!/usr/bin/env bash
# GTK smoke test for developers and CI.
#
#   ./scripts/gtk-smoke.sh [output.png]
#
# Starts the shell under Xvfb with a throwaway HOME, settings and state
# directory, waits a few seconds, takes a screenshot and fails if the log
# contains a traceback or a GTK critical.
#
# Requires: xvfb, xauth, imagemagick (for `import`), GTK4 bindings.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="${1:-$ROOT/docs/screenshots/gtk-shell.png}"
WORK="$(mktemp -d)"
LOG="$WORK/app.log"
DEMO_HOME="$WORK/home"

export GLASSAI_CONFIG_DIR="${GLASSAI_CONFIG_DIR:-$WORK/config}"
export GLASSAI_STATE_DIR="${GLASSAI_STATE_DIR:-$WORK/state}"
# Software rendering: Xvfb has no GPU, and GTK's GL renderer produces a blank
# window there.
export GSK_RENDERER="${GSK_RENDERER:-cairo}"
export GDK_BACKEND="${GDK_BACKEND:-x11}"

# A populated home directory makes the file browser show real rows instead of
# an empty /root.  Only the smoke run sees it.
mkdir -p "$DEMO_HOME"/{Projects,Documents,Downloads,"Masaüstü"}
printf 'merhaba\n' > "$DEMO_HOME/Documents/notlar.txt"
printf '# readme\n' > "$DEMO_HOME/Projects/README.md"
printf 'x' > "$DEMO_HOME/Downloads/arsiv.zip"
export HOME="$DEMO_HOME"

cleanup() {
    if [ "${KEEP_LOG:-0}" = "1" ]; then
        echo "log: $LOG"
    else
        rm -rf "$WORK"
    fi
}
trap cleanup EXIT

export OUT LOG
cd "$ROOT"

xvfb-run -a -s "-screen 0 1440x900x24" bash -c '
    python3 glassai_desktop.py > "$LOG" 2>&1 &
    APP=$!
    sleep "${GLASSAI_SMOKE_WAIT:-8}"
    if command -v import >/dev/null 2>&1; then
        import -window root "$OUT" || true
    fi
    kill "$APP" 2>/dev/null || true
    wait "$APP" 2>/dev/null || true
'

if grep -qE "Traceback|Gtk-CRITICAL|Adw-CRITICAL|CRITICAL \*\*" "$LOG"; then
    echo "GTK smoke test FAILED"
    echo "--- app log ---"
    cat "$LOG"
    exit 1
fi

if [ -f "$OUT" ]; then
    echo "OK — screenshot: $OUT"
else
    echo "OK — app started without errors (no screenshot tool)"
fi
