"""Live system data for the corner widget: battery, Wi-Fi, language, clock."""

from __future__ import annotations

import datetime
import os
import shutil
import subprocess

MONTHS = {
    "TR": [
        "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
        "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
    ],
    "EN": [
        "January", "February", "March", "April", "May", "June",
        "July", "August", "September", "October", "November", "December",
    ],
}

WEEKDAYS = {
    "TR": ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"],
    "EN": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
}


def battery_percent() -> int | None:
    """Battery charge from sysfs, or ``None`` on machines without one."""
    base = "/sys/class/power_supply"
    if not os.path.isdir(base):
        return None
    candidates = []
    try:
        for entry in os.listdir(base):
            path = os.path.join(base, entry)
            if not os.path.isdir(path):
                continue
            kind = _read_text(os.path.join(path, "type")).strip().lower()
            capacity = _read_text(os.path.join(path, "capacity")).strip()
            if kind == "battery" and capacity.isdigit():
                candidates.append((entry, int(capacity)))
    except OSError:
        return None
    if not candidates:
        return None
    candidates.sort(key=lambda item: item[0])
    return candidates[0][1]


def _read_text(path: str) -> str:
    try:
        with open(path, "r", encoding="utf-8") as handle:
            return handle.read()
    except OSError:
        return ""


def wifi_label(timeout: float = 2.0) -> str:
    """Wi-Fi SSID via nmcli, falling back to a generic connected icon."""
    if not shutil.which("nmcli"):
        return "📶"
    try:
        result = subprocess.run(
            ["nmcli", "-t", "-f", "ACTIVE,SSID", "dev", "wifi"],
            capture_output=True,
            text=True,
            timeout=timeout,
        )
    except (OSError, subprocess.TimeoutExpired):
        return "📶"
    for line in (result.stdout or "").splitlines():
        parts = line.split(":")
        if len(parts) >= 2 and parts[0] == "yes" and parts[1]:
            return f"📶 {parts[1][:18]}"
    return "📶"


def set_keyboard_layout(lang: str) -> bool:
    """Switch the XKB layout on X11, or the GNOME input sources under Wayland."""
    layout = "us" if lang.upper() == "EN" else "tr"
    other = "tr" if layout == "us" else "us"

    if os.environ.get("WAYLAND_DISPLAY") or os.environ.get("XDG_SESSION_TYPE") == "wayland":
        if not shutil.which("gsettings"):
            return False
        sources = "[('xkb', '%s'), ('xkb', '%s')]" % (layout, other)
        try:
            subprocess.run(
                [
                    "gsettings",
                    "set",
                    "org.gnome.desktop.input-sources",
                    "sources",
                    sources,
                ],
                check=False,
                capture_output=True,
                timeout=3,
            )
            return True
        except (OSError, subprocess.TimeoutExpired):
            return False

    if not shutil.which("setxkbmap"):
        return False
    try:
        subprocess.run(
            ["setxkbmap", layout],
            check=False,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=3,
        )
        return True
    except (OSError, subprocess.TimeoutExpired):
        return False


def clock_strings(lang: str = "TR") -> tuple[str, str]:
    now = datetime.datetime.now()
    months = MONTHS.get(lang.upper(), MONTHS["TR"])
    time_text = now.strftime("%H:%M")
    date_text = f"{now.day} {months[now.month - 1]} {now.year}"
    return time_text, date_text
