"""GTK4 stylesheet for the GlassAI shell."""

from __future__ import annotations

import gi

gi.require_version("Gtk", "4.0")
from gi.repository import Gdk, Gtk  # noqa: E402

GLASS_CSS = """
/* =========================================================================
   GlassAI Desktop — glassmorphism theme (GTK4)
   ========================================================================= */

window.desktop-shell {
    background-color: #061329;
    background-image:
        linear-gradient(150deg, rgba(37, 99, 235, 0.42), rgba(6, 19, 41, 0.0) 55%),
        linear-gradient(30deg, rgba(56, 189, 248, 0.22), rgba(6, 19, 41, 0.0) 50%),
        linear-gradient(135deg, #071631 0%, #030b1a 100%);
    color: #ffffff;
}

window.desktop-shell.light-theme {
    background-color: #e2e8f0;
    background-image:
        linear-gradient(150deg, rgba(147, 197, 253, 0.70), rgba(248, 250, 252, 0.0) 55%),
        linear-gradient(30deg, rgba(196, 181, 253, 0.50), rgba(248, 250, 252, 0.0) 50%),
        linear-gradient(135deg, #f8fafc 0%, #cbd5e1 100%);
    color: #0f172a;
}

/* --- floating surfaces -------------------------------------------------- */
.glass-surface {
    background-color: rgba(13, 21, 40, 0.62);
    border: 1px solid rgba(255, 255, 255, 0.18);
    border-radius: 18px;
    box-shadow: 0 18px 44px rgba(0, 0, 0, 0.42);
    color: #f8fafc;
}

window.light-theme .glass-surface {
    background-color: rgba(255, 255, 255, 0.78);
    border: 1px solid rgba(255, 255, 255, 0.90);
    box-shadow: 0 16px 36px rgba(15, 23, 42, 0.16);
    color: #0f172a;
}

.glass-panel {
    background-color: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.12);
    border-radius: 14px;
}

window.light-theme .glass-panel {
    background-color: rgba(255, 255, 255, 0.55);
    border: 1px solid rgba(15, 23, 42, 0.08);
}

/* --- app windows -------------------------------------------------------- */
.app-window {
    background-color: rgba(10, 18, 34, 0.88);
    border: 1px solid rgba(255, 255, 255, 0.16);
    border-radius: 16px;
    box-shadow: 0 28px 64px rgba(0, 0, 0, 0.55);
    color: #f1f5f9;
}

window.light-theme .app-window {
    background-color: rgba(252, 253, 255, 0.94);
    border: 1px solid rgba(15, 23, 42, 0.10);
    box-shadow: 0 24px 56px rgba(15, 23, 42, 0.22);
    color: #0f172a;
}

.app-window.window-focused {
    border: 1px solid rgba(56, 189, 248, 0.55);
}

window.light-theme .app-window.window-focused {
    border: 1px solid rgba(37, 99, 235, 0.45);
}

.app-titlebar {
    padding: 8px 12px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}

window.light-theme .app-titlebar {
    border-bottom: 1px solid rgba(15, 23, 42, 0.08);
}

.app-title {
    font-weight: 600;
    font-size: 13px;
}

.titlebar-btn {
    min-width: 26px;
    min-height: 22px;
    padding: 0 7px;
    border-radius: 8px;
    background-color: rgba(255, 255, 255, 0.08);
    border: none;
    box-shadow: none;
    color: inherit;
    font-size: 11px;
}

.titlebar-btn:hover {
    background-color: rgba(255, 255, 255, 0.18);
}

window.light-theme .titlebar-btn {
    background-color: rgba(15, 23, 42, 0.06);
}

window.light-theme .titlebar-btn:hover {
    background-color: rgba(15, 23, 42, 0.14);
}

window.light-theme .window-body {
    border-bottom-left-radius: 16px;
    border-bottom-right-radius: 16px;
}

.resize-handle {
    background-color: transparent;
}

.window-body {
    padding: 0;
}

/* --- top search bar ----------------------------------------------------- */
.top-search-box {
    background-color: rgba(15, 23, 42, 0.55);
    border: 1px solid rgba(255, 255, 255, 0.24);
    border-radius: 999px;
    padding: 2px 12px;
    min-width: 380px;
}

window.light-theme .top-search-box {
    background-color: rgba(255, 255, 255, 0.80);
    border: 1px solid rgba(255, 255, 255, 0.95);
}

.top-search-box entry {
    background: transparent;
    border: none;
    box-shadow: none;
    color: inherit;
    font-size: 13px;
    min-height: 30px;
}

/* --- bottom dock -------------------------------------------------------- */
.bottom-dock {
    background-color: rgba(15, 23, 42, 0.58);
    border: 1px solid rgba(255, 255, 255, 0.24);
    border-radius: 20px;
    padding: 6px 12px;
    box-shadow: 0 16px 34px rgba(0, 0, 0, 0.42);
}

window.light-theme .bottom-dock {
    background-color: rgba(255, 255, 255, 0.82);
    border: 1px solid rgba(255, 255, 255, 0.95);
    box-shadow: 0 14px 30px rgba(15, 23, 42, 0.16);
}

button.ai-auto-btn {
    background-image: linear-gradient(90deg, #2563eb, #4f46e5, #06b6d4);
    color: #ffffff;
    border-radius: 14px;
    padding: 6px 14px;
    border: 1px solid rgba(255, 255, 255, 0.30);
    font-weight: 600;
}

.ai-badge {
    background-color: rgba(255, 255, 255, 0.22);
    color: #ffffff;
    border-radius: 6px;
    padding: 1px 6px;
    font-size: 10px;
    font-weight: 700;
}

button.dock-app-btn {
    border-radius: 12px;
    padding: 6px 10px;
    background: transparent;
    border: 1px solid transparent;
    color: inherit;
}

button.dock-app-btn:hover {
    background-color: rgba(255, 255, 255, 0.12);
}

button.dock-app-btn.app-open {
    background-color: rgba(255, 255, 255, 0.14);
    border-bottom: 3px solid #38bdf8;
}

button.dock-app-btn.app-minimized {
    background-color: rgba(255, 255, 255, 0.06);
    border-bottom: 3px solid #94a3b8;
}

/* --- desktop shortcuts -------------------------------------------------- */
button.desktop-shortcut {
    background: transparent;
    border: none;
    border-radius: 14px;
    padding: 8px;
}

button.desktop-shortcut:hover {
    background-color: rgba(255, 255, 255, 0.12);
}

.shortcut-title {
    font-size: 11px;
    font-weight: 500;
}

/* --- system widget ------------------------------------------------------ */
.system-status-widget {
    background: transparent;
    border: none;
    box-shadow: none;
    color: #ffffff;
}

.system-status-widget label,
.system-status-widget button {
    color: #ffffff;
    background: transparent;
    border: none;
    box-shadow: none;
    padding: 0 4px;
}

window.light-theme .system-status-widget,
window.light-theme .system-status-widget label,
window.light-theme .system-status-widget button {
    color: #000000;
}

.clock-time {
    font-size: 13px;
    font-weight: 700;
}

.clock-date {
    font-size: 10px;
    opacity: 0.85;
}

/* --- chat --------------------------------------------------------------- */
.bubble-user {
    background-color: #2563eb;
    color: #ffffff;
    border-radius: 14px;
    padding: 8px 12px;
}

window.light-theme .bubble-user {
    color: #ffffff;
}

.bubble-ai {
    background-color: rgba(56, 189, 248, 0.16);
    border: 1px solid rgba(56, 189, 248, 0.30);
    border-radius: 14px;
    padding: 8px 12px;
}

window.light-theme .bubble-ai {
    background-color: rgba(37, 99, 235, 0.10);
    border: 1px solid rgba(37, 99, 235, 0.22);
}

.bubble-tool {
    background-color: rgba(148, 163, 184, 0.14);
    border-radius: 10px;
    padding: 4px 10px;
    font-size: 11px;
    opacity: 0.9;
}

.bubble-error {
    background-color: rgba(239, 68, 68, 0.18);
    border: 1px solid rgba(239, 68, 68, 0.40);
    border-radius: 14px;
    padding: 8px 12px;
}

.bubble-name {
    font-size: 10px;
    font-weight: 700;
    opacity: 0.65;
}

/* --- text & controls ---------------------------------------------------- */
.hint {
    font-size: 11px;
    opacity: 0.72;
}

.section-title {
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.03em;
    opacity: 0.85;
}

.field-label {
    font-size: 11px;
    font-weight: 600;
    opacity: 0.75;
}

.badge-pill {
    border-radius: 999px;
    padding: 2px 10px;
    font-size: 10px;
    font-weight: 700;
    background-color: rgba(56, 189, 248, 0.18);
    border: 1px solid rgba(56, 189, 248, 0.35);
}

entry.glass-entry {
    background-color: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.16);
    border-radius: 10px;
    padding: 4px 8px;
    color: inherit;
    min-height: 30px;
}

window.light-theme entry.glass-entry {
    background-color: rgba(255, 255, 255, 0.85);
    border: 1px solid rgba(15, 23, 42, 0.12);
}

entry.glass-entry:focus {
    border: 1px solid #38bdf8;
}

button.glass-button {
    background-color: rgba(255, 255, 255, 0.08);
    border: 1px solid rgba(255, 255, 255, 0.16);
    border-radius: 10px;
    padding: 5px 12px;
    color: inherit;
    font-size: 12px;
}

button.glass-button:hover {
    background-color: rgba(255, 255, 255, 0.16);
}

window.light-theme button.glass-button {
    background-color: rgba(15, 23, 42, 0.05);
    border: 1px solid rgba(15, 23, 42, 0.12);
}

button.primary-button {
    background-image: linear-gradient(90deg, #2563eb, #4f46e5);
    color: #ffffff;
    border-radius: 10px;
    border: 1px solid rgba(255, 255, 255, 0.24);
    padding: 5px 14px;
    font-weight: 600;
    font-size: 12px;
}

button.danger-button {
    background-color: rgba(239, 68, 68, 0.16);
    border: 1px solid rgba(239, 68, 68, 0.35);
    border-radius: 10px;
    padding: 4px 10px;
    color: inherit;
    font-size: 11px;
}

/* --- file browser ------------------------------------------------------- */
.file-list,
.file-list > row,
.file-list-scroll,
.file-list-scroll viewport {
    background-color: transparent;
}

.file-list > row:selected {
    background-color: rgba(96, 165, 250, 0.22);
}

.file-row label {
    color: #e8eef8;
}

window.light-theme .file-row label {
    color: #0f172a;
}

window.light-theme .file-list > row:selected {
    background-color: rgba(37, 99, 235, 0.14);
}

.file-row {
    padding: 4px 8px;
    border-radius: 8px;
}

.file-row:hover {
    background-color: rgba(255, 255, 255, 0.08);
}

window.light-theme .file-row:hover {
    background-color: rgba(15, 23, 42, 0.06);
}

.file-meta {
    font-size: 11px;
    opacity: 0.65;
}

.path-label {
    font-size: 11px;
    opacity: 0.85;
}

.path-label:selected {
    background-color: transparent;
}

/* --- agent -------------------------------------------------------------- */
.agent-log,
.agent-log text {
    background-color: rgba(2, 6, 23, 0.55);
    color: #d7e3f4;
    font-family: monospace;
    font-size: 11px;
}

window.light-theme .agent-log,
window.light-theme .agent-log text {
    background-color: rgba(248, 250, 252, 0.90);
    color: #0f172a;
}

/* --- misc --------------------------------------------------------------- */
.separator-line {
    background-color: rgba(255, 255, 255, 0.10);
    min-height: 1px;
}

.status-dot {
    min-width: 8px;
    min-height: 8px;
    border-radius: 999px;
    background-color: #22c55e;
}
"""


def install_css() -> None:
    """Load the stylesheet for the default display.

    ``Gtk.CssProvider.load_from_string`` only exists from GTK 4.12 on, so the
    older ``load_from_data`` entry point is used when needed (Debian 12 ships
    GTK 4.8, for example).
    """
    provider = Gtk.CssProvider()
    if hasattr(provider, "load_from_string"):
        provider.load_from_string(GLASS_CSS)
    else:  # GTK < 4.12
        try:
            provider.load_from_data(GLASS_CSS.encode("utf-8"))
        except TypeError:
            provider.load_from_data(GLASS_CSS.encode("utf-8"), -1)
    display = Gdk.Display.get_default()
    if display:
        Gtk.StyleContext.add_provider_for_display(
            display, provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION
        )
