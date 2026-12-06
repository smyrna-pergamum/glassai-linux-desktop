#!/usr/bin/env python3
"""
GlassAI Linux Desktop Environment Shell (GTK4 + Libadwaita)
------------------------------------------------------------
A glassmorphism desktop shell written in Python + GTK4 / Libadwaita.

What it provides / Was es bietet / Neler sunar:
- A centered top search bar (AI / app / file search)
- Desktop shortcuts on the left plus multi-window management
  (minimize, pin to dock / unpin, close)
- A centered bottom dock with an AUTO-mode AI Assistant button and chat window
- A borderless adaptive system widget in the bottom-right corner
  (Wi-Fi, keyboard language TR/EN, battery, clock & date)
- Dark / Light background switching from the Settings window

Bu betik, tasarlanan Glassmorphism masaüstü ortamını gerçek bir Linux
pencere/kabuk uygulaması olarak çalıştırır.

Session mode / Oturum modu:
  GLASSAI_SESSION=1 ./glassai_desktop.py   -> starts fullscreen (used by the
  /usr/share/xsessions/glassai.desktop session entry).

Gereksinimler (Ubuntu/Debian/Fedora/Arch):
  sudo apt install python3-gi python3-gi-cairo gir1.2-gtk-4.0 gir1.2-adw-1 libgtk-4-media-gstreamer
"""

__version__ = "0.1.0"

import datetime
import json
import os
import subprocess
import sys
import gi

gi.require_version("Gtk", "4.0")
gi.require_version("Adw", "1")
from gi.repository import Adw, Gdk, Gio, GLib, Gtk


CONFIG_DIR = os.path.expanduser("~/.config/glassai-desktop")
STATE_FILE = os.path.join(CONFIG_DIR, "state.json")


GLASS_CSS = """
/* =========================================================================
   GLASSMORPHISM MASAÜSTÜ ORTAMI TEMA KURALLARI (GTK4)
   ========================================================================= */

window.desktop-shell {
    background-color: #061329;
    background-image:
        radial-gradient(circle at 20% 50%, rgba(37, 99, 235, 0.42), transparent 55%),
        radial-gradient(circle at 78% 35%, rgba(56, 189, 248, 0.25), transparent 50%),
        linear-gradient(135deg, #071631 0%, #030b1a 100%);
    color: #ffffff;
}

window.desktop-shell.light-theme {
    background-color: #e2e8f0;
    background-image:
        radial-gradient(circle at 25% 50%, rgba(147, 197, 253, 0.65), transparent 55%),
        radial-gradient(circle at 80% 35%, rgba(196, 181, 253, 0.50), transparent 50%),
        linear-gradient(135deg, #f8fafc 0%, #cbd5e1 100%);
    color: #0f172a;
}

/* Buzlu Cam Yüzeyler */
.glass-surface {
    background-color: rgba(15, 23, 42, 0.58);
    border: 1px solid rgba(255, 255, 255, 0.20);
    border-radius: 18px;
    box-shadow: 0 18px 40px rgba(0, 0, 0, 0.45);
    color: #f8fafc;
}

window.light-theme .glass-surface {
    background-color: rgba(255, 255, 255, 0.68);
    border: 1px solid rgba(255, 255, 255, 0.85);
    box-shadow: 0 14px 32px rgba(15, 23, 42, 0.12);
    color: #0f172a;
}

.glass-panel {
    background-color: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 14px;
}

window.light-theme .glass-panel {
    background-color: rgba(255, 255, 255, 0.52);
    border: 1px solid rgba(15, 23, 42, 0.10);
}

/* Üst Yüzen Arama Çubuğu */
.top-search-box {
    background-color: rgba(15, 23, 42, 0.52);
    border: 1px solid rgba(255, 255, 255, 0.24);
    border-radius: 999px;
    padding: 4px 14px;
    min-width: 360px;
}

window.light-theme .top-search-box {
    background-color: rgba(255, 255, 255, 0.72);
    border: 1px solid rgba(255, 255, 255, 0.90);
}

.top-search-box entry {
    background: transparent;
    border: none;
    box-shadow: none;
    color: #ffffff;
    font-size: 13px;
}

window.light-theme .top-search-box entry {
    color: #0f172a;
}

/* Alt Görev Çubuğu (Dock) */
.bottom-dock {
    background-color: rgba(15, 23, 42, 0.55);
    border: 1px solid rgba(255, 255, 255, 0.24);
    border-radius: 20px;
    padding: 6px 12px;
    box-shadow: 0 14px 32px rgba(0, 0, 0, 0.42);
}

window.light-theme .bottom-dock {
    background-color: rgba(255, 255, 255, 0.72);
    border: 1px solid rgba(255, 255, 255, 0.92);
    box-shadow: 0 12px 28px rgba(15, 23, 42, 0.14);
}

/* Alt Ortadaki Otomatik AI Asistan Tuşu */
button.ai-auto-btn {
    background-image: linear-gradient(90deg, #2563eb, #4f46e5, #06b6d4);
    color: #ffffff;
    border-radius: 14px;
    padding: 6px 14px;
    border: 1px solid rgba(255, 255, 255, 0.30);
    font-weight: 600;
}

button.ai-auto-btn:hover {
    filter: brightness(1.08);
}

.ai-badge {
    background-color: rgba(255, 255, 255, 0.22);
    color: #ffffff;
    border-radius: 6px;
    padding: 1px 6px;
    font-size: 10px;
    font-weight: 700;
}

/* Görev Çubuğu İkon Durum Göstergeleri */
button.dock-app-btn {
    border-radius: 12px;
    padding: 6px 10px;
    background: transparent;
    border: 1px solid transparent;
}

button.dock-app-btn.app-open {
    background-color: rgba(255, 255, 255, 0.14);
    border-bottom: 3px solid #38bdf8;
}

button.dock-app-btn.app-minimized {
    background-color: rgba(255, 255, 255, 0.06);
    border-bottom: 3px solid #94a3b8;
}

/* Sağ Alt Sistem Widget'ı: ARKA PLANSIZ, Koyu Zeminde Beyaz / Açık Zeminde Siyah */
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
}

window.light-theme .system-status-widget,
window.light-theme .system-status-widget label,
window.light-theme .system-status-widget button {
    color: #000000;
    background: transparent;
    border: none;
    box-shadow: none;
}

/* Masaüstü Kısayol Butonları */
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
    color: #ffffff;
    font-size: 11px;
    font-weight: 500;
}

window.light-theme .shortcut-title {
    color: #0f172a;
}

.clock-time {
    font-size: 13px;
    font-weight: 700;
}

.clock-date {
    font-size: 10px;
    opacity: 0.85;
}

.chat-bubble-user {
    background-color: #2563eb;
    color: #ffffff;
    border-radius: 14px;
    padding: 8px 12px;
}

.chat-bubble-ai {
    background-color: rgba(56, 189, 248, 0.16);
    border: 1px solid rgba(56, 189, 248, 0.30);
    border-radius: 14px;
    padding: 8px 12px;
}
"""


class GlassAIDesktopApp(Adw.Application):
    """Ana Linux Masaüstü Ortamı Uygulaması."""

    def __init__(self):
        super().__init__(application_id="org.glassai.DesktopShell", flags=Gio.ApplicationFlags.DEFAULT_FLAGS)
        self.state = self._load_state()
        self.main_window: Gtk.ApplicationWindow | None = None
        self.overlay: Gtk.Overlay | None = None
        self.dock_apps_box: Gtk.Box | None = None
        self.start_popover: Gtk.Popover | None = None
        self.context_popover: Gtk.Popover | None = None
        self.clock_label: Gtk.Label | None = None
        self.date_label: Gtk.Label | None = None
        self.lang_button: Gtk.Button | None = None
        self.battery_label: Gtk.Label | None = None
        self.chat_list_box: Gtk.Box | None = None
        self.theme_toggle_btn: Gtk.Button | None = None

        # Açık veya simge durumunda bulunan pencere referansları
        self.window_widgets: dict[str, Gtk.Widget] = {}

        # Uygulama tanımları (Görev çubuğu sabitleme & pencere durumları)
        self.apps_meta = {
            "files": {
                "title": "Dosyalar",
                "icon": "folder-symbolic",
                "pinned": self.state.get("pinned", {}).get("files", True),
                "status": "open",  # 'open' | 'minimized' | 'closed'
            },
            "browser": {
                "title": "Tarayıcı",
                "icon": "web-browser-symbolic",
                "pinned": self.state.get("pinned", {}).get("browser", True),
                "status": "closed",
            },
            "notes": {
                "title": "Notlar",
                "icon": "document-edit-symbolic",
                "pinned": self.state.get("pinned", {}).get("notes", False),
                "status": "closed",
            },
            "settings": {
                "title": "Ayarlar",
                "icon": "emblem-system-symbolic",
                "pinned": self.state.get("pinned", {}).get("settings", False),
                "status": "closed",
            },
            "ai": {
                "title": "AI Asistan",
                "icon": "dialog-information-symbolic",
                "pinned": True,
                "status": "closed",
                "is_ai": True,
            },
        }

    def _load_state(self) -> dict:
        """Kullanıcı tema, dil ve sabitlenen uygulama durumlarını yükler."""
        default_state = {
            "dark_theme": True,
            "lang": "TR",
            "pinned": {"files": True, "browser": True, "notes": False, "settings": False},
        }
        try:
            if os.path.exists(STATE_FILE):
                with open(STATE_FILE, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    default_state.update(data)
        except Exception as err:
            print(f"[GlassAI] Durum dosyası okunamadı: {err}", file=sys.stderr)
        return default_state

    def _save_state(self):
        """Güncel ayarları disk üzerine kaydeder."""
        try:
            os.makedirs(CONFIG_DIR, exist_ok=True)
            self.state["pinned"] = {k: v["pinned"] for k, v in self.apps_meta.items() if not v.get("is_ai")}
            with open(STATE_FILE, "w", encoding="utf-8") as f:
                json.dump(self.state, f, ensure_ascii=False, indent=2)
        except Exception as err:
            print(f"[GlassAI] Durum kaydedilemedi: {err}", file=sys.stderr)

    def do_activate(self):
        """Masaüstü kabuğunu başlatır ve ekrana yerleştirir."""
        self._apply_css()

        win = Gtk.ApplicationWindow(application=self, title="GlassAI Masaüstü Ortamı")
        win.set_default_size(1280, 760)
        win.add_css_class("desktop-shell")
        if not self.state.get("dark_theme", True):
            win.add_css_class("light-theme")
        self.main_window = win

        self.overlay = Gtk.Overlay()
        win.set_child(self.overlay)

        # Ana masaüstü katmanı (Sol kısayollar + Orta pencere alanı)
        desktop_canvas = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=12)
        desktop_canvas.set_margin_top(64)
        desktop_canvas.set_margin_bottom(84)
        desktop_canvas.set_margin_start(18)
        desktop_canvas.set_margin_end(18)
        desktop_canvas.set_hexpand(True)
        desktop_canvas.set_vexpand(True)

        desktop_canvas.append(self._build_desktop_shortcuts())

        # Uygulama pencerelerinin tutulduğu orta katman
        self.windows_container = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
        self.windows_container.set_hexpand(True)
        self.windows_container.set_vexpand(True)
        self.windows_container.set_halign(Gtk.Align.CENTER)
        self.windows_container.set_valign(Gtk.Align.CENTER)
        desktop_canvas.append(self.windows_container)

        self.overlay.set_child(desktop_canvas)

        # 1. Üstte Ortalanmış Arama Çubuğu
        top_search = self._build_top_search_bar()
        top_search.set_halign(Gtk.Align.CENTER)
        top_search.set_valign(Gtk.Align.START)
        top_search.set_margin_top(14)
        self.overlay.add_overlay(top_search)

        # 2. Altta Ortalanmış Başlat + AUTO AI Asistan + Görev Çubuğu
        bottom_dock = self._build_bottom_dock()
        bottom_dock.set_halign(Gtk.Align.CENTER)
        bottom_dock.set_valign(Gtk.Align.END)
        bottom_dock.set_margin_bottom(14)
        self.overlay.add_overlay(bottom_dock)

        # 3. Sağ Altta Arka Plansız Adaptif Sistem Widget'ı
        sys_widget = self._build_system_status_widget()
        sys_widget.set_halign(Gtk.Align.END)
        sys_widget.set_valign(Gtk.Align.END)
        sys_widget.set_margin_bottom(18)
        sys_widget.set_margin_end(24)
        self.overlay.add_overlay(sys_widget)

        # Başlangıç penceresi olarak Dosyalar penceresini aç
        self.open_app("files")
        self.render_taskbar_apps()

        # Saat ve batarya zamanlayıcısı
        self._update_clock_and_battery()
        GLib.timeout_add_seconds(5, self._update_clock_and_battery)

        # Oturum modunda (GLASSAI_SESSION=1) kabuk tüm ekranı kaplar.
        if os.environ.get("GLASSAI_SESSION") == "1":
            win.fullscreen()

        win.present()

    def _apply_css(self):
        """Glassmorphism CSS stillerini GTK ekranına yükler."""
        provider = Gtk.CssProvider()
        provider.load_from_string(GLASS_CSS)
        display = Gdk.Display.get_default()
        if display:
            Gtk.StyleContext.add_provider_for_display(display, provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)

    # -------------------------------------------------------------------------
    # 1. ÜST ARAMA ÇUBUĞU
    # -------------------------------------------------------------------------
    def _build_top_search_bar(self) -> Gtk.Box:
        box = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        box.add_css_class("top-search-box")

        search_icon = Gtk.Image.new_from_icon_name("system-search-symbolic")
        entry = Gtk.Entry()
        entry.set_placeholder_text("Uygulama, dosya veya AI komutu ara...")
        entry.set_hexpand(True)
        entry.connect("activate", self._on_top_search_activate)

        ai_quick_btn = Gtk.Button(label="AI")
        ai_quick_btn.add_css_class("ai-badge")
        ai_quick_btn.connect("clicked", lambda _: self.open_app("ai"))

        box.append(search_icon)
        box.append(entry)
        box.append(ai_quick_btn)
        return box

    def _on_top_search_activate(self, entry: Gtk.Entry):
        query = entry.get_text().strip()
        if not query:
            return
        entry.set_text("")
        self.open_app("ai")
        self._append_ai_message(query)

    # -------------------------------------------------------------------------
    # 2. MASAÜSTÜ KISAYOLLARI
    # -------------------------------------------------------------------------
    def _build_desktop_shortcuts(self) -> Gtk.Box:
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=12)
        box.set_valign(Gtk.Align.START)

        shortcuts = [
            ("files", "Dosyalarım", "folder-symbolic"),
            ("ai", "AI Asistan", "dialog-information-symbolic"),
            ("browser", "Tarayıcı", "web-browser-symbolic"),
            ("notes", "Notlar", "document-edit-symbolic"),
            ("settings", "Ayarlar", "emblem-system-symbolic"),
        ]

        for app_id, label_text, icon_name in shortcuts:
            btn = Gtk.Button()
            btn.add_css_class("desktop-shortcut")
            btn.connect("clicked", lambda _, aid=app_id: self.open_app(aid))

            inner = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4)
            img = Gtk.Image.new_from_icon_name(icon_name)
            img.set_pixel_size(28)
            lbl = Gtk.Label(label=label_text)
            lbl.add_css_class("shortcut-title")

            inner.append(img)
            inner.append(lbl)
            btn.set_child(inner)
            box.append(btn)

        return box

    # -------------------------------------------------------------------------
    # 3. ALT GÖREV ÇUBUĞU (BAŞLAT + AUTO AI ASİSTAN + SABİTLENEBİLİR İKONLAR)
    # -------------------------------------------------------------------------
    def _build_bottom_dock(self) -> Gtk.Box:
        dock = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        dock.add_css_class("bottom-dock")

        # Başlat Menüsü Tuşu
        start_btn = Gtk.Button(label="⊞ Başlat")
        start_btn.add_css_class("dock-app-btn")
        start_btn.connect("clicked", self._toggle_start_popover)
        dock.append(start_btn)

        self.start_popover = self._build_start_popover(start_btn)

        # Ayırıcı
        dock.append(Gtk.Separator(orientation=Gtk.Orientation.VERTICAL))

        # Alt Ortadaki Otomatik AI Asistan Tuşu
        ai_btn = Gtk.Button()
        ai_btn.add_css_class("ai-auto-btn")
        ai_btn.set_tooltip_text("AI Asistanı Aç / Küçült (Sağ tık: Seçenekler)")
        ai_btn.connect("clicked", lambda _: self.toggle_app_from_taskbar("ai"))

        ai_right_click = Gtk.GestureClick(button=3)
        ai_right_click.connect("pressed", lambda g, n, x, y: self._open_taskbar_context(ai_btn, "ai"))
        ai_btn.add_controller(ai_right_click)

        ai_inner = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
        ai_icon = Gtk.Image.new_from_icon_name("dialog-information-symbolic")
        ai_lbl = Gtk.Label(label="AI Asistan")
        ai_badge = Gtk.Label(label="AUTO")
        ai_badge.add_css_class("ai-badge")

        ai_inner.append(ai_icon)
        ai_inner.append(ai_lbl)
        ai_inner.append(ai_badge)
        ai_btn.set_child(ai_inner)
        dock.append(ai_btn)

        # Ayırıcı
        dock.append(Gtk.Separator(orientation=Gtk.Orientation.VERTICAL))

        # Dinamik Sabitlenmiş / Açık / Simge Durumundaki Uygulamalar
        self.dock_apps_box = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
        dock.append(self.dock_apps_box)

        return dock

    def _build_start_popover(self, parent_widget: Gtk.Widget) -> Gtk.Popover:
        pop = Gtk.Popover()
        pop.set_parent(parent_widget)

        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)
        box.set_margin_top(10)
        box.set_margin_bottom(10)
        box.set_margin_start(10)
        box.set_margin_end(10)
        box.add_css_class("glass-surface")

        title = Gtk.Label(label="Uygulamalar")
        title.set_xalign(0)
        box.append(title)

        for app_id, meta in self.apps_meta.items():
            row_btn = Gtk.Button(label=f"{meta['title']}")
            row_btn.connect("clicked", lambda _, aid=app_id: (pop.popdown(), self.open_app(aid)))
            box.append(row_btn)

        pop.set_child(box)
        return pop

    def _toggle_start_popover(self, _btn):
        if self.start_popover:
            if self.start_popover.get_visible():
                self.start_popover.popdown()
            else:
                self.start_popover.popup()

    def render_taskbar_apps(self):
        """Görev çubuğundaki sabitlenen ve açık/küçültülmüş uygulama tuşlarını çizer."""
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
            if meta["pinned"] or meta["status"] != "closed":
                btn = Gtk.Button()
                btn.add_css_class("dock-app-btn")
                if meta["status"] == "open":
                    btn.add_css_class("app-open")
                elif meta["status"] == "minimized":
                    btn.add_css_class("app-minimized")

                pin_tag = "📌 " if meta["pinned"] else ""
                btn.set_label(f"{pin_tag}{meta['title']}")
                btn.set_tooltip_text(f"{meta['title']} — Sol tık: Aç/Küçült • Sağ tık: Sabitle/Kapat")
                btn.connect("clicked", lambda _, aid=app_id: self.toggle_app_from_taskbar(aid))

                r_click = Gtk.GestureClick(button=3)
                r_click.connect("pressed", lambda g, n, x, y, aid=app_id, b=btn: self._open_taskbar_context(b, aid))
                btn.add_controller(r_click)

                self.dock_apps_box.append(btn)

    def _open_taskbar_context(self, anchor_widget: Gtk.Widget, app_id: str):
        """Windows tarzı sağ tık bağlam menüsü: Aç/Küçült, Sabitle/Kaldır, Kapat."""
        meta = self.apps_meta[app_id]
        if self.context_popover:
            self.context_popover.unparent()

        pop = Gtk.Popover()
        pop.set_parent(anchor_widget)
        self.context_popover = pop

        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
        box.set_margin_top(8)
        box.set_margin_bottom(8)
        box.set_margin_start(8)
        box.set_margin_end(8)

        header = Gtk.Label(label=meta["title"])
        header.set_xalign(0)
        box.append(header)

        if meta["status"] == "open":
            win_btn = Gtk.Button(label="Simge durumuna küçült")
            win_btn.connect("clicked", lambda _: (pop.popdown(), self.minimize_app(app_id)))
        else:
            win_btn = Gtk.Button(label="Pencereyi aç")
            win_btn.connect("clicked", lambda _: (pop.popdown(), self.open_app(app_id)))
        box.append(win_btn)

        if not meta.get("is_ai"):
            pin_label = "Sabitlemeyi kaldır" if meta["pinned"] else "Görev çubuğuna sabitle"
            pin_btn = Gtk.Button(label=pin_label)
            pin_btn.connect("clicked", lambda _: (pop.popdown(), self._toggle_pin(app_id)))
            box.append(pin_btn)

        if meta["status"] != "closed":
            close_btn = Gtk.Button(label="Pencereyi kapat")
            close_btn.connect("clicked", lambda _: (pop.popdown(), self.close_app(app_id)))
            box.append(close_btn)

        pop.set_child(box)
        pop.popup()

    def _toggle_pin(self, app_id: str):
        meta = self.apps_meta[app_id]
        meta["pinned"] = not meta["pinned"]
        self._save_state()
        self.render_taskbar_apps()

    # -------------------------------------------------------------------------
    # 4. PENCERE YÖNETİMİ (AÇ, SİMGE DURUMUNA KÜÇÜLT, KAPAT)
    # -------------------------------------------------------------------------
    def open_app(self, app_id: str):
        meta = self.apps_meta[app_id]
        meta["status"] = "open"

        if app_id not in self.window_widgets:
            widget = self._create_app_window(app_id)
            self.window_widgets[app_id] = widget
            self.windows_container.append(widget)

        self.window_widgets[app_id].set_visible(True)
        self.render_taskbar_apps()

    def minimize_app(self, app_id: str):
        """Pencereyi gizler (simge durumuna küçültür) ve görev çubuğunda tutar."""
        meta = self.apps_meta[app_id]
        meta["status"] = "minimized"
        if app_id in self.window_widgets:
            self.window_widgets[app_id].set_visible(False)
        self.render_taskbar_apps()

    def close_app(self, app_id: str):
        """Pencereyi tamamen kapatır."""
        meta = self.apps_meta[app_id]
        meta["status"] = "closed"
        if app_id in self.window_widgets:
            self.window_widgets[app_id].set_visible(False)
        self.render_taskbar_apps()

    def toggle_app_from_taskbar(self, app_id: str):
        meta = self.apps_meta[app_id]
        if meta["status"] == "open":
            self.minimize_app(app_id)
        else:
            self.open_app(app_id)

    def _create_app_window(self, app_id: str) -> Gtk.Widget:
        meta = self.apps_meta[app_id]
        card = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=10)
        card.add_css_class("glass-surface")
        card.set_size_request(820, 440)
        card.set_margin_top(8)
        card.set_margin_bottom(8)
        card.set_margin_start(8)
        card.set_margin_end(8)

        # Pencere Başlık Çubuğu (- ve X tuşları)
        title_bar = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        title_bar.set_margin_top(12)
        title_bar.set_margin_start(16)
        title_bar.set_margin_end(16)

        title_lbl = Gtk.Label(label=meta["title"])
        title_lbl.set_hexpand(True)
        title_lbl.set_xalign(0)

        min_btn = Gtk.Button(label="—")
        min_btn.set_tooltip_text("Simge Durumuna Küçült")
        min_btn.connect("clicked", lambda _, aid=app_id: self.minimize_app(aid))

        close_btn = Gtk.Button(label="✕")
        close_btn.set_tooltip_text("Kapat")
        close_btn.connect("clicked", lambda _, aid=app_id: self.close_app(aid))

        title_bar.append(title_lbl)
        title_bar.append(min_btn)
        title_bar.append(close_btn)
        card.append(title_bar)
        card.append(Gtk.Separator(orientation=Gtk.Orientation.HORIZONTAL))

        # Pencere Gövdesi
        body = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=10)
        body.set_margin_top(8)
        body.set_margin_bottom(16)
        body.set_margin_start(16)
        body.set_margin_end(16)
        body.set_vexpand(True)

        if app_id == "files":
            self._populate_files_body(body)
        elif app_id == "ai":
            self._populate_ai_body(body)
        elif app_id == "settings":
            self._populate_settings_body(body)
        elif app_id == "notes":
            tv = Gtk.TextView()
            tv.set_wrap_mode(Gtk.WrapMode.WORD_CHAR)
            tv.get_buffer().set_text("GlassAI Linux Masaüstü Ortamı Notları:\n• Sağ alt widget arka plansız ve temaya duyarlıdır.\n• Görev çubuğuna sağ tıklayarak sabitleme yapabilirsiniz.")
            body.append(tv)
        else:
            lbl = Gtk.Label(label="GlassAI Tarayıcı Modülü Hazır")
            body.append(lbl)

        card.append(body)
        return card

    def _populate_files_body(self, container: Gtk.Box):
        home_dir = os.path.expanduser("~")
        info_lbl = Gtk.Label(label=f"Dizin: {home_dir}")
        info_lbl.set_xalign(0)
        container.append(info_lbl)

        grid = Gtk.FlowBox()
        grid.set_max_children_per_line(4)
        grid.set_selection_mode(Gtk.SelectionMode.NONE)

        try:
            entries = sorted(os.listdir(home_dir))[:12]
        except Exception:
            entries = ["Masaüstü", "Belgeler", "İndirilenler", "Resimler"]

        for name in entries:
            panel = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4)
            panel.add_css_class("glass-panel")
            panel.set_size_request(160, 72)
            lbl = Gtk.Label(label=name)
            lbl.set_ellipsize(True)
            panel.append(lbl)
            grid.append(panel)

        container.append(grid)

    def _populate_ai_body(self, container: Gtk.Box):
        hero = Gtk.Label(label="🤖 Merhaba! AI Asistan (AUTO Mod) aktif. Nasıl yardımcı olabilirim?")
        hero.set_xalign(0)
        container.append(hero)

        scroll = Gtk.ScrolledWindow()
        scroll.set_vexpand(True)
        self.chat_list_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)
        scroll.set_child(self.chat_list_box)
        container.append(scroll)

        input_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        prompt_entry = Gtk.Entry()
        prompt_entry.set_placeholder_text("AI Asistan'a bir komut yazın...")
        prompt_entry.set_hexpand(True)

        send_btn = Gtk.Button(label="Gönder")
        send_btn.add_css_class("ai-auto-btn")

        def on_send(*_):
            txt = prompt_entry.get_text().strip()
            if txt:
                prompt_entry.set_text("")
                self._append_ai_message(txt)

        prompt_entry.connect("activate", on_send)
        send_btn.connect("clicked", on_send)

        input_row.append(prompt_entry)
        input_row.append(send_btn)
        container.append(input_row)

    def _append_ai_message(self, user_msg: str):
        if not self.chat_list_box:
            return
        u_lbl = Gtk.Label(label=f"Siz: {user_msg}")
        u_lbl.set_xalign(1)
        u_lbl.add_css_class("chat-bubble-user")
        self.chat_list_box.append(u_lbl)

        a_lbl = Gtk.Label(label=f"AI (AUTO): '{user_msg}' talebiniz işlendi ve masaüstü sistem araçları hazırlandı.")
        a_lbl.set_xalign(0)
        a_lbl.set_wrap(True)
        a_lbl.add_css_class("chat-bubble-ai")
        self.chat_list_box.append(a_lbl)

    def _populate_settings_body(self, container: Gtk.Box):
        row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=12)
        row.add_css_class("glass-panel")
        row.set_margin_top(6)
        row.set_margin_bottom(6)
        row.set_margin_start(6)
        row.set_margin_end(6)

        desc = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2)
        desc.set_hexpand(True)
        t_lbl = Gtk.Label(label="Zemin Teması (Koyu / Açık)")
        t_lbl.set_xalign(0)
        s_lbl = Gtk.Label(label="Sağ alt sistem widget'ı koyu zeminde beyaz, açık zeminde siyah olur.")
        s_lbl.set_xalign(0)
        desc.append(t_lbl)
        desc.append(s_lbl)

        is_dark = self.state.get("dark_theme", True)
        self.theme_toggle_btn = Gtk.Button(label="Açık Zemine Geç" if is_dark else "Koyu Zemine Geç")
        self.theme_toggle_btn.connect("clicked", self._toggle_theme)

        row.append(desc)
        row.append(self.theme_toggle_btn)
        container.append(row)

    def _toggle_theme(self, _btn=None):
        is_dark = not self.state.get("dark_theme", True)
        self.state["dark_theme"] = is_dark
        self._save_state()

        if self.main_window:
            if is_dark:
                self.main_window.remove_css_class("light-theme")
            else:
                self.main_window.add_css_class("light-theme")

        if self.theme_toggle_btn:
            self.theme_toggle_btn.set_label("Açık Zemine Geç" if is_dark else "Koyu Zemine Geç")

    # -------------------------------------------------------------------------
    # 5. SAĞ ALT ARKA PLANSIZ ADAPTİF SİSTEM WİDGET'I
    # -------------------------------------------------------------------------
    def _build_system_status_widget(self) -> Gtk.Box:
        box = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=12)
        box.add_css_class("system-status-widget")

        wifi_btn = Gtk.Button(label="📶")
        wifi_btn.set_tooltip_text("Wi-Fi Bağlı")

        self.lang_button = Gtk.Button(label=self.state.get("lang", "TR"))
        self.lang_button.set_tooltip_text("Klavye Dili (TR / EN)")
        self.lang_button.connect("clicked", self._toggle_language)

        self.battery_label = Gtk.Label(label="🔋 94%")

        dt_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
        self.clock_label = Gtk.Label(label="12:00")
        self.clock_label.set_xalign(1)
        self.clock_label.add_css_class("clock-time")

        self.date_label = Gtk.Label(label="1 Ocak 2026")
        self.date_label.set_xalign(1)
        self.date_label.add_css_class("clock-date")

        dt_box.append(self.clock_label)
        dt_box.append(self.date_label)

        box.append(wifi_btn)
        box.append(self.lang_button)
        box.append(self.battery_label)
        box.append(dt_box)
        return box

    def _toggle_language(self, _btn):
        new_lang = "EN" if self.state.get("lang", "TR") == "TR" else "TR"
        self.state["lang"] = new_lang
        self._save_state()
        if self.lang_button:
            self.lang_button.set_label(new_lang)
        # İsteğe bağlı olarak Linux X11/Wayland klavye düzeni değişimi
        try:
            layout = "us" if new_lang == "EN" else "tr"
            subprocess.run(["setxkbmap", layout], check=False, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except Exception:
            pass

    def _update_clock_and_battery(self) -> bool:
        now = datetime.datetime.now()
        months = [
            "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
            "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
        ]
        if self.clock_label:
            self.clock_label.set_text(now.strftime("%H:%M"))
        if self.date_label:
            self.date_label.set_text(f"{now.day} {months[now.month - 1]} {now.year}")

        if self.battery_label:
            cap = self._read_linux_battery()
            if cap is not None:
                self.battery_label.set_text(f"🔋 {cap}%")
        return True

    @staticmethod
    def _read_linux_battery() -> int | None:
        power_supply = "/sys/class/power_supply"
        if not os.path.isdir(power_supply):
            return None
        try:
            for item in os.listdir(power_supply):
                cap_path = os.path.join(power_supply, item, "capacity")
                if os.path.isfile(cap_path):
                    with open(cap_path, "r", encoding="utf-8") as f:
                        return int(f.read().strip())
        except Exception:
            return None
        return None


def main():
    app = GlassAIDesktopApp()
    return app.run(sys.argv)


if __name__ == "__main__":
    sys.exit(main())