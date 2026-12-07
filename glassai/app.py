"""The GlassAI shell: application window, desktop canvas, dock, panels."""

from __future__ import annotations

import os
import sys

import gi

gi.require_version("Gtk", "4.0")
gi.require_version("Adw", "1")
from gi.repository import Adw, Gio, GLib, Gtk  # noqa: E402

from . import APP_ID, panels, system, theme, windows  # noqa: E402
from .ai import AIEngine  # noqa: E402
from .config import load_settings, save_settings  # noqa: E402

SHORTCUTS = [
    ("files", "Dosyalarım", "📁"),
    ("ai", "AI Asistan", "🤖"),
    ("agent", "Sistem Ajanı", "🧠"),
    ("browser", "Tarayıcı", "🌐"),
    ("notes", "Notlar", "📝"),
    ("settings", "Ayarlar", "⚙️"),
]

DEFAULT_GEOMETRY = {
    "files": (72, 44, 920, 560),
    "ai": (150, 70, 800, 620),
    "agent": (120, 56, 900, 660),
    "settings": (170, 56, 780, 680),
    "notes": (210, 96, 640, 520),
    "browser": (110, 50, 1000, 620),
}


class GlassAIApplication(Adw.Application):
    """The desktop shell itself."""

    def __init__(self) -> None:
        super().__init__(application_id=APP_ID, flags=Gio.ApplicationFlags.DEFAULT_FLAGS)
        self.settings = load_settings()
        self.engine = AIEngine(self.settings)
        self.main_window: Gtk.ApplicationWindow | None = None
        self.overlay: Gtk.Overlay | None = None
        self.canvas: Gtk.Fixed | None = None
        self.dock_apps_box: Gtk.Box | None = None
        self.start_popover: Gtk.Popover | None = None
        self.context_popover: Gtk.Popover | None = None
        self.clock_label: Gtk.Label | None = None
        self.date_label: Gtk.Label | None = None
        self.lang_button: Gtk.Button | None = None
        self.battery_label: Gtk.Label | None = None
        self.theme_button: Gtk.Button | None = None
        self.ai_panel: panels.AIPanel | None = None

        self.windows: dict[str, windows.FloatingWindow] = {}
        self.panels: dict[str, Gtk.Widget] = {}
        self.active_app: str | None = None
        self._geometry_source: int | None = None
        self._tick_count = 0

        self.apps_meta = {
            "files": {"title": "Dosyalar", "icon": "📁",
                      "pinned": self.settings.get("pinned", {}).get("files", True),
                      "status": "closed"},
            "browser": {"title": "Tarayıcı", "icon": "🌐",
                        "pinned": self.settings.get("pinned", {}).get("browser", True),
                        "status": "closed"},
            "notes": {"title": "Notlar", "icon": "📝",
                      "pinned": self.settings.get("pinned", {}).get("notes", False),
                      "status": "closed"},
            "settings": {"title": "Ayarlar", "icon": "⚙️",
                         "pinned": self.settings.get("pinned", {}).get("settings", False),
                         "status": "closed"},
            "ai": {"title": "AI Asistan", "icon": "🤖", "pinned": True,
                   "status": "closed", "is_ai": True},
            "agent": {"title": "Sistem Ajanı", "icon": "🧠",
                      "pinned": self.settings.get("pinned", {}).get("agent", True),
                      "status": "closed"},
        }

    # ------------------------------------------------------------------
    # startup
    # ------------------------------------------------------------------
    def do_activate(self) -> None:
        if self.main_window:
            self.main_window.present()
            return

        theme.install_css()

        session_mode = os.environ.get("GLASSAI_SESSION") == "1"
        win = Gtk.ApplicationWindow(application=self, title="GlassAI Masaüstü")
        win.set_default_size(1360, 820)
        win.add_css_class("desktop-shell")
        if not self.settings.get("dark_theme", True):
            win.add_css_class("light-theme")
        self.main_window = win

        self.overlay = Gtk.Overlay()
        win.set_child(self.overlay)

        desktop_canvas = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=12)
        desktop_canvas.set_margin_top(64)
        desktop_canvas.set_margin_bottom(84)
        desktop_canvas.set_margin_start(18)
        desktop_canvas.set_margin_end(18)
        desktop_canvas.append(self._build_desktop_shortcuts())

        self.canvas = Gtk.Fixed()
        self.canvas.set_hexpand(True)
        self.canvas.set_vexpand(True)
        desktop_canvas.append(self.canvas)
        self.overlay.set_child(desktop_canvas)

        top_search = self._build_top_search_bar()
        top_search.set_halign(Gtk.Align.CENTER)
        top_search.set_valign(Gtk.Align.START)
        top_search.set_margin_top(14)
        self.overlay.add_overlay(top_search)

        bottom_dock = self._build_bottom_dock()
        bottom_dock.set_halign(Gtk.Align.CENTER)
        bottom_dock.set_valign(Gtk.Align.END)
        bottom_dock.set_margin_bottom(14)
        self.overlay.add_overlay(bottom_dock)

        sys_widget = self._build_system_status_widget()
        sys_widget.set_halign(Gtk.Align.END)
        sys_widget.set_valign(Gtk.Align.END)
        sys_widget.set_margin_bottom(18)
        sys_widget.set_margin_end(24)
        self.overlay.add_overlay(sys_widget)

        start_app = os.environ.get("GLASSAI_START_APP", "files")
        self.open_app(start_app if start_app in self.apps_meta else "files")
        self.render_dock()

        self._tick()
        GLib.timeout_add_seconds(5, self._tick)

        if session_mode:
            win.set_decorated(False)
            win.fullscreen()

        win.present()

    def do_shutdown(self) -> None:
        try:
            self.engine.shutdown()
        finally:
            Adw.Application.do_shutdown(self)

    # ------------------------------------------------------------------
    # top search bar
    # ------------------------------------------------------------------
    def _build_top_search_bar(self) -> Gtk.Box:
        box = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        box.add_css_class("top-search-box")

        box.append(Gtk.Image.new_from_icon_name("system-search-symbolic"))
        entry = Gtk.Entry()
        entry.set_placeholder_text("Uygulama, dosya veya AI komutu ara…")
        entry.set_hexpand(True)
        entry.connect("activate", self._on_top_search_activate)
        box.append(entry)

        ai_quick = Gtk.Button(label="AI")
        ai_quick.add_css_class("ai-badge")
        ai_quick.connect("clicked", lambda *_: self.open_app("ai"))
        box.append(ai_quick)

        agent_quick = Gtk.Button(label="Ajan")
        agent_quick.add_css_class("ai-badge")
        agent_quick.set_tooltip_text("Sistem ajanını aç: OS seviyesinde görev yürütme")
        agent_quick.connect("clicked", lambda *_: self.open_app("agent"))
        box.append(agent_quick)
        return box

    def _on_top_search_activate(self, entry: Gtk.Entry) -> None:
        query = entry.get_text().strip()
        if not query:
            return
        entry.set_text("")
        self.open_app("ai")
        if self.ai_panel:
            self.ai_panel.send(query)

    # ------------------------------------------------------------------
    # desktop shortcuts
    # ------------------------------------------------------------------
    def _build_desktop_shortcuts(self) -> Gtk.Box:
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=12)
        box.set_valign(Gtk.Align.START)
        for app_id, label_text, icon in SHORTCUTS:
            button = Gtk.Button()
            button.add_css_class("desktop-shortcut")
            button.set_tooltip_text(f"{label_text} aç")
            button.connect("clicked", lambda _b, aid=app_id: self.open_app(aid))

            inner = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2)
            glyph = Gtk.Label(label=icon)
            glyph.add_css_class("shortcut-icon")
            title = Gtk.Label(label=label_text)
            title.add_css_class("shortcut-title")
            inner.append(glyph)
            inner.append(title)
            button.set_child(inner)
            box.append(button)
        return box

    # ------------------------------------------------------------------
    # dock + start menu
    # ------------------------------------------------------------------
    def _build_bottom_dock(self) -> Gtk.Box:
        dock = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        dock.add_css_class("bottom-dock")

        start_button = Gtk.Button(label="⊞ Başlat")
        start_button.add_css_class("dock-app-btn")
        start_button.connect("clicked", self._toggle_start_popover)
        dock.append(start_button)
        self.start_popover = self._build_start_popover(start_button)
        dock.append(Gtk.Separator(orientation=Gtk.Orientation.VERTICAL))

        ai_button = Gtk.Button()
        ai_button.add_css_class("ai-auto-btn")
        ai_button.set_tooltip_text("AI Asistanı aç / küçült (sağ tık: seçenekler)")
        ai_button.connect("clicked", lambda *_: self.toggle_app_from_taskbar("ai"))
        right_click = Gtk.GestureClick(button=3)
        right_click.connect(
            "pressed", lambda _g, _n, _x, _y: self._open_taskbar_context(ai_button, "ai")
        )
        ai_button.add_controller(right_click)

        ai_inner = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
        ai_inner.append(Gtk.Label(label="🤖"))
        ai_inner.append(Gtk.Label(label="AI Asistan"))
        badge = Gtk.Label(label="AUTO")
        badge.add_css_class("ai-badge")
        ai_inner.append(badge)
        ai_button.set_child(ai_inner)
        dock.append(ai_button)

        dock.append(Gtk.Separator(orientation=Gtk.Orientation.VERTICAL))
        self.dock_apps_box = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
        dock.append(self.dock_apps_box)
        return dock

    def _build_start_popover(self, parent: Gtk.Widget) -> Gtk.Popover:
        popover = Gtk.Popover()
        popover.set_parent(parent)
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4)
        box.set_margin_top(10)
        box.set_margin_bottom(10)
        box.set_margin_start(10)
        box.set_margin_end(10)
        box.add_css_class("glass-surface")
        box.append(panels.make_label("Uygulamalar", "section-title"))
        for app_id, meta in self.apps_meta.items():
            button = Gtk.Button(label=f"{meta['icon']}  {meta['title']}")
            button.set_halign(Gtk.Align.FILL)
            button.connect(
                "clicked",
                lambda _b, aid=app_id: (popover.popdown(), self.open_app(aid)),
            )
            box.append(button)
        popover.set_child(box)
        return popover

    def _toggle_start_popover(self, _button) -> None:
        if not self.start_popover:
            return
        if self.start_popover.get_visible():
            self.start_popover.popdown()
        else:
            self.start_popover.popup()

    def render_dock(self) -> None:
        if not self.dock_apps_box:
            return
        child = self.dock_apps_box.get_first_child()
        while child is not None:
            nxt = child.get_next_sibling()
            self.dock_apps_box.remove(child)
            child = nxt

        for app_id, meta in self.apps_meta.items():
            if meta.get("is_ai"):
                continue
            if not meta["pinned"] and meta["status"] == "closed":
                continue
            button = Gtk.Button()
            button.add_css_class("dock-app-btn")
            if meta["status"] == "open":
                button.add_css_class("app-open")
            elif meta["status"] == "minimized":
                button.add_css_class("app-minimized")
            pin = "📌 " if meta["pinned"] else ""
            button.set_label(f"{pin}{meta['icon']} {meta['title']}")
            button.set_tooltip_text(
                f"{meta['title']} — sol tık: aç/küçült · sağ tık: sabitle/kapat"
            )
            button.connect("clicked", lambda _b, aid=app_id: self.toggle_app_from_taskbar(aid))
            right_click = Gtk.GestureClick(button=3)
            right_click.connect(
                "pressed",
                lambda _g, _n, _x, _y, aid=app_id, b=button: self._open_taskbar_context(b, aid),
            )
            button.add_controller(right_click)
            self.dock_apps_box.append(button)

    def _open_taskbar_context(self, anchor: Gtk.Widget, app_id: str) -> None:
        meta = self.apps_meta[app_id]
        if self.context_popover:
            self.context_popover.unparent()

        popover = Gtk.Popover()
        popover.set_parent(anchor)
        self.context_popover = popover

        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4)
        box.set_margin_top(8)
        box.set_margin_bottom(8)
        box.set_margin_start(8)
        box.set_margin_end(8)
        box.append(panels.make_label(f"{meta['icon']} {meta['title']}", "section-title"))

        if meta["status"] == "open":
            action = panels.make_button(
                "Simge durumuna küçült",
                on_click=lambda *_: (popover.popdown(), self.minimize_app(app_id)),
            )
        else:
            action = panels.make_button(
                "Pencereyi aç",
                on_click=lambda *_: (popover.popdown(), self.open_app(app_id)),
            )
        box.append(action)

        if not meta.get("is_ai"):
            pin_label = "Sabitlemeyi kaldır" if meta["pinned"] else "Görev çubuğuna sabitle"
            box.append(
                panels.make_button(
                    pin_label,
                    on_click=lambda *_: (popover.popdown(), self.toggle_pin(app_id)),
                )
            )

        if meta["status"] != "closed":
            box.append(
                panels.make_button(
                    "Pencereyi kapat",
                    on_click=lambda *_: (popover.popdown(), self.close_app(app_id)),
                )
            )
        popover.set_child(box)
        popover.popup()

    def toggle_pin(self, app_id: str) -> None:
        meta = self.apps_meta[app_id]
        meta["pinned"] = not meta["pinned"]
        self._persist_pins()
        self.render_dock()

    def _persist_pins(self) -> None:
        self.settings["pinned"] = {
            key: value["pinned"] for key, value in self.apps_meta.items() if not value.get("is_ai")
        }
        self.save_settings()

    # ------------------------------------------------------------------
    # windows
    # ------------------------------------------------------------------
    def _content_for(self, app_id: str) -> Gtk.Widget:
        if app_id in self.panels:
            return self.panels[app_id]
        widget = panels.build_panel(self, app_id)
        self.panels[app_id] = widget
        if app_id == "ai":
            self.ai_panel = widget
        return widget

    def _geometry_for(self, app_id: str) -> tuple[int, int, int, int]:
        stored = self.settings.get("window_geometry", {}).get(app_id)
        if stored and len(stored) == 4:
            try:
                return tuple(int(value) for value in stored)
            except (TypeError, ValueError):
                pass
        return DEFAULT_GEOMETRY.get(app_id, (100, 60, 860, 540))

    def open_app(self, app_id: str) -> None:
        meta = self.apps_meta[app_id]
        window = self.windows.get(app_id)

        if window is None:
            x, y, width, height = self._geometry_for(app_id)
            window = windows.FloatingWindow(
                self.canvas,
                app_id,
                meta["title"],
                self._content_for(app_id),
                x=x,
                y=y,
                width=width,
                height=height,
                on_close=self.close_app,
                on_minimize=self.minimize_app,
                on_focus=self._on_window_focus,
                on_geometry=self._store_geometry,
            )
            self.windows[app_id] = window
        else:
            if window.get_parent() is None:
                self.canvas.put(window, window.x, window.y)
            window.set_visible(True)

        meta["status"] = "open"
        self._focus_window(app_id)
        self.render_dock()

    def minimize_app(self, app_id: str) -> None:
        meta = self.apps_meta[app_id]
        meta["status"] = "minimized"
        window = self.windows.get(app_id)
        if window:
            window.set_visible(False)
        self.render_dock()

    def close_app(self, app_id: str) -> None:
        meta = self.apps_meta[app_id]
        meta["status"] = "closed"
        window = self.windows.get(app_id)
        if window:
            window.set_visible(False)
            window.remove_from_canvas()
        if self.active_app == app_id:
            self.active_app = None
        self.render_dock()

    def toggle_app_from_taskbar(self, app_id: str) -> None:
        if self.apps_meta[app_id]["status"] == "open":
            self.minimize_app(app_id)
        else:
            self.open_app(app_id)

    def _focus_window(self, app_id: str) -> None:
        window = self.windows.get(app_id)
        if not window:
            return
        window.focus()
        self.active_app = app_id
        for other_id, other in self.windows.items():
            other.set_active(other_id == app_id)

    def _on_window_focus(self, app_id: str) -> None:
        self.active_app = app_id
        for other_id, other in self.windows.items():
            other.set_active(other_id == app_id)
        self.apps_meta[app_id]["status"] = "open"
        self.render_dock()

    def _store_geometry(self, app_id: str, x: int, y: int, width: int, height: int) -> None:
        self.settings.setdefault("window_geometry", {})[app_id] = [
            int(x), int(y), int(width), int(height)
        ]
        if self._geometry_source:
            GLib.source_remove(self._geometry_source)
        self._geometry_source = GLib.timeout_add(1200, self._flush_settings)

    def _flush_settings(self) -> bool:
        self._geometry_source = None
        self.save_settings()
        return False

    # ------------------------------------------------------------------
    # system widget
    # ------------------------------------------------------------------
    def _build_system_status_widget(self) -> Gtk.Box:
        box = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=12)
        box.add_css_class("system-status-widget")

        self.wifi_button = Gtk.Button(label="📶")
        self.wifi_button.set_tooltip_text("Wi-Fi durumu")
        self.wifi_button.connect("clicked", lambda *_: self.open_app("browser"))

        self.lang_button = Gtk.Button(label=self.settings.get("lang", "TR"))
        self.lang_button.set_tooltip_text("Klavye dili (TR / EN)")
        self.lang_button.connect("clicked", self._toggle_language)

        self.battery_label = Gtk.Label(label="🔋 —")

        dt_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
        self.clock_label = Gtk.Label(label="--:--")
        self.clock_label.set_xalign(1)
        self.clock_label.add_css_class("clock-time")
        self.date_label = Gtk.Label(label="")
        self.date_label.set_xalign(1)
        self.date_label.add_css_class("clock-date")
        dt_box.append(self.clock_label)
        dt_box.append(self.date_label)

        box.append(self.wifi_button)
        box.append(self.lang_button)
        box.append(self.battery_label)
        box.append(dt_box)
        return box

    def _toggle_language(self, _button) -> None:
        lang = "EN" if self.settings.get("lang", "TR") == "TR" else "TR"
        self.settings["lang"] = lang
        self.save_settings()
        if self.lang_button:
            self.lang_button.set_label(lang)
        system.set_keyboard_layout(lang)

    def _tick(self) -> bool:
        time_text, date_text = system.clock_strings(self.settings.get("lang", "TR"))
        if self.clock_label:
            self.clock_label.set_text(time_text)
        if self.date_label:
            self.date_label.set_text(date_text)
        if self.battery_label:
            percent = system.battery_percent()
            self.battery_label.set_text("🔋 —" if percent is None else f"🔋 {percent}%")
        if self._tick_count % 6 == 0:
            label = system.wifi_label()
            if self.wifi_button:
                self.wifi_button.set_label(label)
                self.wifi_button.set_tooltip_text(label)
        self._tick_count += 1
        return True

    # ------------------------------------------------------------------
    # settings
    # ------------------------------------------------------------------
    def save_settings(self) -> None:
        try:
            save_settings(self.settings)
        except OSError as err:
            print(f"[GlassAI] Ayarlar kaydedilemedi: {err}", file=sys.stderr)

    def apply_ai_settings(self, ai_settings: dict) -> None:
        self.settings["ai"] = ai_settings
        self.save_settings()
        self.engine.update_settings(self.settings)
        if self.ai_panel:
            self.ai_panel.refresh_badge()
        self.render_dock()

    def apply_agent_settings(self, agent_settings: dict) -> None:
        self.settings["agent"] = agent_settings
        self.save_settings()
        panel = self.panels.get("agent")
        if panel is not None and hasattr(panel, "refresh_info"):
            panel.refresh_info()

    def toggle_theme(self) -> None:
        self.set_theme(not self.settings.get("dark_theme", True))

    def set_theme(self, dark: bool) -> None:
        self.settings["dark_theme"] = dark
        self.save_settings()
        if self.main_window:
            if dark:
                self.main_window.remove_css_class("light-theme")
            else:
                self.main_window.add_css_class("light-theme")
        settings_panel = self.panels.get("settings")
        if settings_panel is not None and hasattr(settings_panel, "refresh_theme"):
            settings_panel.refresh_theme()


def main(argv: list[str] | None = None) -> int:
    GLib.set_prgname("glassai-desktop")
    GLib.set_application_name("GlassAI Desktop")
    app = GlassAIApplication()
    return app.run(argv if argv is not None else sys.argv)
