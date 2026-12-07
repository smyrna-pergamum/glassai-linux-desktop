"""App panels shown inside the in-shell windows.

* ``AIPanel``        chat with the configured engine
* ``SettingsPanel``  theme, engine, API key, MCP servers, prompt
* ``FilesPanel``     real file browser (navigate + open with the desktop)
* ``NotesPanel``     autosaving notepad
* ``BrowserPanel``   WebKitGTK view when available, otherwise a launcher
"""

from __future__ import annotations

import copy
import os
import threading

import gi

gi.require_version("Gtk", "4.0")
gi.require_version("Adw", "1")
from gi.repository import Adw, Gio, GLib, Gtk  # noqa: E402

from . import ai as ai_module
from . import config
from .agent import (
    ALLOW_ONCE,
    ALLOW_SESSION,
    ApprovalResult,
    AuditLog,
    CallbackApprover,
    DENY,
    OpenCodeRuntime,
    build_governance,
    build_orchestrator,
    build_runtime,
    runtime_status,
)
from .config import ENGINE_CHOICES, ENGINE_IDS, NOTES_FILE

ENGINE_NOTES = {
    "magnitude": (
        "Magnitude masaüstü uygulaması çalışırken OpenAI uyumlu API'yi "
        "http://127.0.0.1:10100/inference/v1 adresinde sunar. Model alanını boş "
        "bırakırsanız ilk bulunan model kullanılır."
    ),
    "local": (
        "Ollama varsayılanı: http://127.0.0.1:11434/v1 · "
        "LM Studio: http://127.0.0.1:1234/v1 · llama.cpp server: http://127.0.0.1:8080/v1"
    ),
    "api": (
        "OpenAI, OpenRouter, Groq, Mistral gibi /v1 ile biten bir taban adres girin. "
        "Anahtar yalnızca bu bilgisayarda, 0600 izinli settings.json içinde tutulur."
    ),
    "claude": (
        "Claude Code kurulu ve oturum açmış olmalı. Varsayılan komut: "
        "claude -p --output-format json"
    ),
    "codex": (
        "OpenAI Codex CLI kurulu ve oturum açmış olmalı. Varsayılan komut: "
        "codex exec --skip-git-repo-check"
    ),
}


# ---------------------------------------------------------------------------
# small widget helpers
# ---------------------------------------------------------------------------
def make_label(text="", css=None, xalign=0.0, wrap=False, selectable=False) -> Gtk.Label:
    label = Gtk.Label(label=text)
    label.set_xalign(xalign)
    if css:
        label.add_css_class(css)
    if wrap:
        label.set_wrap(True)
        label.set_wrap_mode(2)  # Pango.WrapMode.WORD_CHAR
    if selectable:
        label.set_selectable(True)
    return label


def make_entry(placeholder="", text="", password=False) -> Gtk.Entry:
    entry = Gtk.Entry()
    entry.add_css_class("glass-entry")
    entry.set_placeholder_text(placeholder)
    entry.set_text(text or "")
    entry.set_hexpand(True)
    if password:
        entry.set_visibility(False)
        entry.set_input_purpose(Gtk.InputPurpose.PASSWORD)
    return entry


def make_button(text, css="glass-button", tooltip=None, on_click=None) -> Gtk.Button:
    button = Gtk.Button(label=text)
    if css:
        button.add_css_class(css)
    if tooltip:
        button.set_tooltip_text(tooltip)
    if on_click:
        button.connect("clicked", on_click)
    return button


def make_switch(active=False) -> Gtk.Switch:
    switch = Gtk.Switch()
    switch.set_active(bool(active))
    switch.set_valign(Gtk.Align.CENTER)
    return switch


def clear_box(box: Gtk.Box) -> None:
    child = box.get_first_child()
    while child is not None:
        nxt = child.get_next_sibling()
        box.remove(child)
        child = nxt


def field(label_text: str, widget: Gtk.Widget, hint: str | None = None) -> Gtk.Box:
    box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=3)
    box.append(make_label(label_text, "field-label"))
    box.append(widget)
    if hint:
        box.append(make_label(hint, "hint", wrap=True))
    return box


def section(title: str, subtitle: str | None = None) -> Gtk.Box:
    box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4)
    box.append(make_label(title, "section-title"))
    if subtitle:
        box.append(make_label(subtitle, "hint", wrap=True))
    return box


# ---------------------------------------------------------------------------
# AI chat
# ---------------------------------------------------------------------------
class AIPanel(Gtk.Box):
    def __init__(self, app) -> None:
        super().__init__(orientation=Gtk.Orientation.VERTICAL, spacing=10)
        self.set_margin_top(10)
        self.set_margin_bottom(12)
        self.set_margin_start(12)
        self.set_margin_end(12)
        self.app = app
        self.history: list[dict] = []
        self.busy = False

        header = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        self.badge = make_label("", "badge-pill")
        header.append(self.badge)
        header.append(Gtk.Box(hexpand=True))
        header.append(
            make_button("Yeni sohbet", on_click=lambda *_: self.new_chat())
        )
        header.append(
            make_button("Ayarlar", on_click=lambda *_: self.app.open_app("settings"))
        )
        self.append(header)

        self.scroll = Gtk.ScrolledWindow()
        self.scroll.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
        self.scroll.set_vexpand(True)
        self.messages = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=9)
        self.messages.set_margin_top(4)
        self.messages.set_margin_end(6)
        self.messages.set_margin_start(2)
        self.scroll.set_child(self.messages)
        self.append(self.scroll)

        self.status_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        self.spinner = Gtk.Spinner()
        self.status_label = make_label("", "hint")
        self.status_row.append(self.spinner)
        self.status_row.append(self.status_label)
        self.status_row.set_visible(False)
        self.append(self.status_row)

        input_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        self.entry = make_entry("AI Asistan'a bir şey yazın…")
        self.entry.connect("activate", lambda *_: self._submit())
        self.send_button = make_button(
            "Gönder", css="primary-button", on_click=lambda *_: self._submit()
        )
        input_row.append(self.entry)
        input_row.append(self.send_button)
        self.append(input_row)

        self.refresh_badge()
        self._welcome()

    # -- state -------------------------------------------------------------
    def refresh_badge(self) -> None:
        engine = self.app.settings["ai"]["engine"]
        provider = self.app.settings["ai"]["providers"].get(engine, {})
        detail = provider.get("model") or provider.get("command") or ""
        text = config.engine_label(self.app.settings)
        if detail:
            text = f"{text} · {detail}"
        self.badge.set_text(text)

    def _welcome(self) -> None:
        if self.history:
            return
        self._bubble(
            "Merhaba! Ben GlassAI asistanı. Motoru ve API anahtarını Ayarlar "
            "penceresinden seçebilirsiniz; MCP araçlarıyla Claude Code veya "
            "Codex'e de bağlanabilirim.",
            "ai",
            "AI",
        )

    def new_chat(self) -> None:
        self.history.clear()
        clear_box(self.messages)
        self._welcome()

    # -- chat --------------------------------------------------------------
    def send(self, text: str) -> None:
        text = (text or "").strip()
        if not text or self.busy:
            return
        self.busy = True
        self.send_button.set_sensitive(False)
        self._bubble(text, "user", "Siz")
        self.history.append({"role": "user", "content": text})
        self._set_status("Yanıt hazırlanıyor…", spinning=True)

        engine = self.app.engine
        engine.ask(list(self.history), self._emit_event)

    def _emit_event(self, event) -> None:
        # Called from the AI worker thread; hop to the GTK main loop.
        GLib.idle_add(self._handle_event, event)

    def _handle_event(self, event) -> bool:
        kind, payload = event
        if kind == "status":
            self._set_status(payload, spinning=True)
        elif kind == "tool":
            self._bubble(payload, "tool")
        elif kind == "done":
            self.history.append({"role": "assistant", "content": payload})
            self._bubble(payload, "ai", "AI")
            self._finish()
        elif kind == "error":
            self._bubble(f"Hata: {payload}", "error")
            self._finish()
        return False

    def _finish(self) -> None:
        self.busy = False
        self.send_button.set_sensitive(True)
        self._set_status("", spinning=False)

    def _set_status(self, text: str, spinning: bool = False) -> None:
        self.status_row.set_visible(bool(text))
        self.status_label.set_text(text)
        if spinning and text:
            self.spinner.start()
        else:
            self.spinner.stop()

    def _submit(self) -> None:
        text = self.entry.get_text()
        self.entry.set_text("")
        self.send(text)

    def _bubble(self, text: str, kind: str, name: str | None = None) -> None:
        row = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2)
        row.set_halign(Gtk.Align.END if kind == "user" else Gtk.Align.START)
        if name:
            row.append(make_label(name, "bubble-name"))
        label = make_label(text, selectable=True, wrap=True)
        label.set_max_width_chars(56)
        if kind == "user":
            label.add_css_class("bubble-user")
        elif kind == "error":
            label.add_css_class("bubble-error")
        elif kind == "tool":
            label.add_css_class("bubble-tool")
            label.set_text(f"🔧 {text}")
            label.add_css_class("hint")
        else:
            label.add_css_class("bubble-ai")
        row.append(label)
        self.messages.append(row)
        GLib.idle_add(self._scroll_to_bottom)

    def _scroll_to_bottom(self) -> bool:
        adjustment = self.scroll.get_vadjustment()
        adjustment.set_value(adjustment.get_upper())
        return False


# ---------------------------------------------------------------------------
# Settings
# ---------------------------------------------------------------------------
class MCPServerRow(Gtk.Box):
    def __init__(self, data: dict, on_remove) -> None:
        super().__init__(orientation=Gtk.Orientation.VERTICAL, spacing=4)
        self.set_margin_top(4)
        self.set_margin_bottom(4)
        self.add_css_class("glass-panel")
        self.set_margin_start(4)
        self.set_margin_end(4)

        top = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        top.set_margin_top(6)
        top.set_margin_start(8)
        top.set_margin_end(8)
        self.enable_switch = make_switch(data.get("enabled", True))
        self.name_entry = make_entry("sunucu adı", data.get("name", ""))
        self.name_entry.set_hexpand(True)
        remove = make_button(
            "Sil",
            css="danger-button",
            tooltip="Bu MCP sunucusunu listeden kaldır",
            on_click=lambda *_: on_remove(self),
        )
        top.append(self.enable_switch)
        top.append(self.name_entry)
        top.append(remove)

        bottom = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        bottom.set_margin_bottom(6)
        bottom.set_margin_start(8)
        bottom.set_margin_end(8)
        self.command_entry = make_entry("komut (örn. claude)", data.get("command", ""))
        self.args_entry = make_entry("argümanlar (örn. mcp serve)", data.get("args", ""))
        bottom.append(self.command_entry)
        bottom.append(self.args_entry)

        self.append(top)
        self.append(bottom)

    def to_dict(self) -> dict:
        return {
            "name": self.name_entry.get_text().strip() or "mcp",
            "command": self.command_entry.get_text().strip(),
            "args": self.args_entry.get_text().strip(),
            "enabled": self.enable_switch.get_active(),
        }


class SettingsPanel(Gtk.Box):
    def __init__(self, app) -> None:
        super().__init__(orientation=Gtk.Orientation.VERTICAL, spacing=0)
        self.app = app
        self.ai = copy.deepcopy(app.settings["ai"])
        self.engine = self.ai.get("engine", "magnitude")
        self.server_rows: list[MCPServerRow] = []
        self._ready = False
        self._provider_widgets: dict[str, Gtk.Widget] = {}

        scroll = Gtk.ScrolledWindow()
        scroll.set_vexpand(True)
        scroll.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)

        content = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=16)
        content.set_margin_top(12)
        content.set_margin_bottom(16)
        content.set_margin_start(14)
        content.set_margin_end(14)

        content.append(self._build_appearance())
        content.append(Gtk.Separator())
        content.append(self._build_engine())
        content.append(Gtk.Separator())
        content.append(self._build_mcp())
        content.append(Gtk.Separator())
        content.append(self._build_prompt())
        content.append(Gtk.Separator())
        content.append(self._build_agent())
        content.append(Gtk.Separator())
        content.append(self._build_footer())

        scroll.set_child(content)
        self.append(scroll)

        self._rebuild_provider()
        self._rebuild_mcp_rows()
        self._ready = True

    # -- appearance --------------------------------------------------------
    def _build_appearance(self) -> Gtk.Box:
        box = section("Görünüm", "Koyu / açık glassmorphism zemini.")
        row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=10)
        self.theme_button = make_button("", on_click=lambda *_: self.app.toggle_theme())
        row.append(make_label("Zemini değiştir", wrap=False))
        row.append(Gtk.Box(hexpand=True))
        row.append(self.theme_button)
        box.append(row)
        self._refresh_theme_button()
        return box

    def _refresh_theme_button(self) -> None:
        dark = self.app.settings.get("dark_theme", True)
        self.theme_button.set_label("Açık zemine geç" if dark else "Koyu zemine geç")

    def refresh_theme(self) -> None:
        if hasattr(self, "theme_button"):
            self._refresh_theme_button()

    # -- engine ------------------------------------------------------------
    def _build_engine(self) -> Gtk.Box:
        box = section("AI motoru", "Asistanın yanıt ürettiği motor ve bağlantı ayarları.")
        self.engine_dropdown = Gtk.DropDown.new_from_strings(
            [label for _engine_id, label in ENGINE_CHOICES]
        )
        try:
            self.engine_dropdown.set_selected(ENGINE_IDS.index(self.engine))
        except ValueError:
            self.engine_dropdown.set_selected(0)
        self.engine_dropdown.connect("notify::selected", self._on_engine_changed)
        box.append(self.engine_dropdown)

        self.engine_note = make_label(ENGINE_NOTES.get(self.engine, ""), "hint", wrap=True)
        box.append(self.engine_note)

        self.provider_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=10)
        box.append(self.provider_box)
        return box

    def _on_engine_changed(self, dropdown, _pspec) -> None:
        if not self._ready:
            return
        index = dropdown.get_selected()
        if index < 0 or index >= len(ENGINE_IDS):
            return
        engine = ENGINE_IDS[index]
        if engine == self.engine:
            return
        self._read_provider_widgets()
        self.engine = engine
        self.ai["engine"] = engine
        self.engine_note.set_text(ENGINE_NOTES.get(engine, ""))
        self._rebuild_provider()

    def _rebuild_provider(self) -> None:
        clear_box(self.provider_box)
        self._provider_widgets = {}
        provider = self.ai["providers"].setdefault(self.engine, {})

        if self.engine in ("claude", "codex"):
            command = make_entry("komut", provider.get("command", ""))
            args = make_entry("argümanlar", provider.get("args", ""))
            model = make_entry("model (opsiyonel)", provider.get("model", ""))
            self._provider_widgets = {"command": command, "args": args, "model": model}
            self.provider_box.append(field("Komut", command))
            self.provider_box.append(field("Argümanlar", args, "Tırnaklı değerler desteklenir."))
            self.provider_box.append(field("Model", model, "Boş bırakılırsa CLI'nin varsayılanı."))
        else:
            base = make_entry("http://127.0.0.1:10100/inference/v1", provider.get("base_url", ""))
            model = make_entry("model adı", provider.get("model", ""))
            key = make_entry("API anahtarı (gerekmiyorsa boş)", provider.get("api_key", ""), password=True)

            model_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
            model_row.append(model)
            self.models_button = make_button(
                "Modeller", tooltip="Sunucudaki model listesini getir", on_click=lambda *_: self._fetch_models()
            )
            model_row.append(self.models_button)

            self._provider_widgets = {"base_url": base, "model": model, "api_key": key}
            self.provider_box.append(field("Sunucu adresi (base URL)", base))
            self.provider_box.append(field("Model", model_row))
            self.provider_box.append(field("API anahtarı", key))

        test_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        self.test_button = make_button("Bağlantıyı test et", on_click=lambda *_: self._test())
        self.test_label = make_label("", "hint", wrap=True)
        self.test_label.set_hexpand(True)
        test_row.append(self.test_button)
        test_row.append(self.test_label)
        self.provider_box.append(test_row)

    def _read_provider_widgets(self) -> None:
        if not self._provider_widgets:
            return
        provider = self.ai["providers"].setdefault(self.engine, {})
        for key, widget in self._provider_widgets.items():
            if isinstance(widget, Gtk.Entry):
                provider[key] = widget.get_text()

    def _snapshot_settings(self) -> dict:
        snapshot = copy.deepcopy(self.app.settings)
        snapshot["ai"] = copy.deepcopy(self.ai)
        self._read_provider_widgets()
        snapshot["ai"]["providers"] = copy.deepcopy(self.ai["providers"])
        snapshot["ai"]["mcp"]["servers"] = [row.to_dict() for row in self.server_rows]
        snapshot["ai"]["mcp"]["enabled"] = self.mcp_switch.get_active()
        return snapshot

    # -- models / connection ----------------------------------------------
    def _fetch_models(self) -> None:
        self.test_label.set_text("Modeller getiriliyor…")
        snapshot = self._snapshot_settings()

        def worker():
            try:
                models = ai_module.fetch_models(snapshot)
                GLib.idle_add(self._show_models, models)
            except Exception as err:  # AIError or anything unexpected
                GLib.idle_add(self.test_label.set_text, f"Hata: {err}")

        threading.Thread(target=worker, daemon=True).start()

    def _show_models(self, models: list[str]) -> bool:
        if not models:
            self.test_label.set_text("Model bulunamadı.")
            return False
        popover = Gtk.Popover()
        popover.set_parent(self.models_button)
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2)
        box.set_margin_top(6)
        box.set_margin_bottom(6)
        box.set_margin_start(6)
        box.set_margin_end(6)
        box.append(make_label(f"{len(models)} model", "hint"))
        scroll = Gtk.ScrolledWindow()
        scroll.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
        scroll.set_max_content_height(260)
        scroll.set_propagate_natural_height(True)
        inner = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=1)
        for model in models:
            button = Gtk.Button(label=model)
            button.add_css_class("flat")
            button.set_halign(Gtk.Align.FILL)

            def choose(_button, value=model):
                entry = self._provider_widgets.get("model")
                if isinstance(entry, Gtk.Entry):
                    entry.set_text(value)
                popover.popdown()

            button.connect("clicked", choose)
            inner.append(button)
        scroll.set_child(inner)
        box.append(scroll)
        popover.set_child(box)
        popover.popup()
        self.test_label.set_text(f"{len(models)} model bulundu.")
        return False

    def _test(self) -> None:
        snapshot = self._snapshot_settings()
        self.test_label.set_text("Test ediliyor…")

        def worker():
            ok = True
            try:
                message = ai_module.test_connection(snapshot)
            except Exception as err:
                ok = False
                message = f"Hata: {err}"
            GLib.idle_add(self._test_done, message, ok)

        threading.Thread(target=worker, daemon=True).start()

    def _test_done(self, message: str, ok: bool) -> bool:
        self.test_label.set_text(("✓ " if ok else "⚠ ") + message)
        return False

    # -- MCP ---------------------------------------------------------------
    def _build_mcp(self) -> Gtk.Box:
        box = section(
            "MCP araçları",
            "OpenAI uyumlu motorlara araç sağlar: Claude Code (claude mcp serve), "
            "Codex (codex mcp-server) veya kendi stdio sunucunuz.",
        )
        row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=10)
        row.append(make_label("MCP araçlarını kullan"))
        row.append(Gtk.Box(hexpand=True))
        self.mcp_switch = make_switch(self.ai["mcp"].get("enabled", True))
        row.append(self.mcp_switch)
        box.append(row)

        self.mcp_list = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2)
        box.append(self.mcp_list)

        buttons = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        buttons.append(
            make_button("Claude Code ekle", on_click=lambda *_: self._add_server_preset("claude"))
        )
        buttons.append(
            make_button("Codex ekle", on_click=lambda *_: self._add_server_preset("codex"))
        )
        buttons.append(make_button("Özel sunucu", on_click=lambda *_: self._add_server_preset("custom")))
        box.append(buttons)
        return box

    def _rebuild_mcp_rows(self) -> None:
        clear_box(self.mcp_list)
        self.server_rows.clear()
        for server in self.ai["mcp"].get("servers", []):
            row = MCPServerRow(server, self._remove_server_row)
            self.server_rows.append(row)
            self.mcp_list.append(row)

    def _add_server_preset(self, kind: str) -> None:
        presets = {
            "claude": {"name": "claude-code", "command": "claude", "args": "mcp serve", "enabled": True},
            "codex": {"name": "codex", "command": "codex", "args": "mcp-server", "enabled": True},
            "custom": {"name": "yeni-sunucu", "command": "", "args": "", "enabled": True},
        }
        self._read_provider_widgets()
        self.ai["mcp"]["servers"].append(dict(presets[kind]))
        self._rebuild_mcp_rows()

    def _remove_server_row(self, row: MCPServerRow) -> None:
        if row in self.server_rows:
            index = self.server_rows.index(row)
            del self.ai["mcp"]["servers"][index]
        self._rebuild_mcp_rows()

    # -- prompt ------------------------------------------------------------
    def _build_prompt(self) -> Gtk.Box:
        box = section("Sistem komutu", "Asistanın kişiliği ve dil kuralları.")
        self.prompt_view = Gtk.TextView()
        self.prompt_view.set_wrap_mode(2)
        self.prompt_view.set_size_request(-1, 96)
        buffer = self.prompt_view.get_buffer()
        buffer.set_text(self.ai.get("system_prompt", ""))
        frame = Gtk.Frame()
        frame.add_css_class("glass-panel")
        frame.set_child(self.prompt_view)
        box.append(frame)

        row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=10)
        row.append(make_label("Yaratıcılık (temperature)"))
        row.append(Gtk.Box(hexpand=True))
        self.temp_spin = Gtk.SpinButton.new_with_range(0.0, 2.0, 0.1)
        self.temp_spin.set_digits(1)
        self.temp_spin.set_value(float(self.ai.get("temperature", 0.7)))
        row.append(self.temp_spin)
        box.append(row)
        return box

    # -- system agent ------------------------------------------------------
    def _build_agent(self) -> Gtk.Box:
        agent = copy.deepcopy(config.agent_settings(self.app.settings))
        self.agent = agent
        box = section(
            "Sistem ajanı",
            "Ajan gerçek Linux araçlarını kullanır: komut, dosya, klavye/fare, ekran, "
            "servis, günlük ve donanım. Her çağrı politika + onay + denetimden geçer.",
        )

        mode_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=10)
        mode_row.append(make_label("Onay modu"))
        mode_row.append(Gtk.Box(hexpand=True))
        self.agent_mode = Gtk.DropDown.new_from_strings(
            ["Otomatik (auto)", "Sor (ask)", "Katı (strict)"]
        )
        modes = ["auto", "ask", "strict"]
        try:
            self.agent_mode.set_selected(modes.index(agent.get("mode", "ask")))
        except ValueError:
            self.agent_mode.set_selected(1)
        mode_row.append(self.agent_mode)
        box.append(mode_row)

        steps_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=10)
        steps_row.append(make_label("En fazla adım"))
        steps_row.append(Gtk.Box(hexpand=True))
        self.agent_steps = Gtk.SpinButton.new_with_range(1, 50, 1)
        self.agent_steps.set_value(int(agent.get("max_steps", 12) or 12))
        steps_row.append(self.agent_steps)
        box.append(steps_row)

        self.agent_roots = make_entry(
            "~, /tmp, /var/tmp", ", ".join(agent.get("allowed_roots", []))
        )
        box.append(field("Yazma izni olan dizinler", self.agent_roots, "Virgülle ayırın."))

        switches = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
        self.agent_network = make_switch(bool(agent.get("allow_network", True)))
        switches.append(self._switch_row("Ağ araçlarına izin ver", self.agent_network))
        self.agent_audit = make_switch(bool(agent.get("audit", True)))
        switches.append(self._switch_row("Denetim kaydı tut", self.agent_audit))
        self.agent_dry = make_switch(bool(agent.get("dry_run", False)))
        switches.append(self._switch_row("Varsayılan dry-run", self.agent_dry))
        box.append(switches)

        box.append(make_label("OpenCode runtime (kodlama görevleri)", "section-title"))
        runtime = agent.get("runtime") or {}
        self.runtime_enabled = make_switch(bool(runtime.get("enabled", False)))
        box.append(self._switch_row("Runtime'ı kullan", self.runtime_enabled))
        self.runtime_command = make_entry("opencode", runtime.get("command", "opencode"))
        box.append(field("Komut", self.runtime_command))
        self.runtime_args = make_entry("run", runtime.get("args", "run"))
        box.append(field("Argümanlar", self.runtime_args))
        box.append(
            make_label(
                "Runtime kendi izinleriyle çalışır; tüm eylemlerin GlassAI politikasından "
                "geçmesini istiyorsanız kapalı bırakın.",
                "hint",
                wrap=True,
            )
        )
        return box

    @staticmethod
    def _switch_row(text: str, switch: Gtk.Switch) -> Gtk.Box:
        row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=10)
        row.append(make_label(text, wrap=True))
        row.append(Gtk.Box(hexpand=True))
        row.append(switch)
        return row

    def _read_agent_settings(self) -> dict:
        agent = copy.deepcopy(getattr(self, "agent", {}) or {})
        modes = ["auto", "ask", "strict"]
        agent["mode"] = modes[self.agent_mode.get_selected()]
        agent["max_steps"] = int(self.agent_steps.get_value())
        agent["allowed_roots"] = [
            part.strip()
            for part in self.agent_roots.get_text().split(",")
            if part.strip()
        ]
        agent["allow_network"] = self.agent_network.get_active()
        agent["audit"] = self.agent_audit.get_active()
        agent["dry_run"] = self.agent_dry.get_active()
        agent.setdefault("runtime", {})
        agent["runtime"]["enabled"] = self.runtime_enabled.get_active()
        agent["runtime"]["command"] = self.runtime_command.get_text().strip() or "opencode"
        agent["runtime"]["args"] = self.runtime_args.get_text().strip() or "run"
        return agent

    # -- footer ------------------------------------------------------------
    def _build_footer(self) -> Gtk.Box:
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)
        row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=10)
        row.append(
            make_button("Kaydet", css="primary-button", on_click=lambda *_: self.save())
        )
        row.append(
            make_label(
                "Anahtarlar ~/.config/glassai-desktop/settings.json (0600) içinde saklanır.",
                "hint",
                wrap=True,
            )
        )
        box.append(row)
        return box

    # -- save --------------------------------------------------------------
    def save(self) -> None:
        self._read_provider_widgets()
        self.ai["engine"] = self.engine
        self.ai["mcp"]["enabled"] = self.mcp_switch.get_active()
        self.ai["mcp"]["servers"] = [row.to_dict() for row in self.server_rows]
        buffer = self.prompt_view.get_buffer()
        self.ai["system_prompt"] = buffer.get_text(
            buffer.get_start_iter(), buffer.get_end_iter(), False
        )
        self.ai["temperature"] = round(self.temp_spin.get_value(), 2)
        self.app.apply_ai_settings(self.ai)
        if hasattr(self, "agent_mode"):
            self.app.apply_agent_settings(self._read_agent_settings())
        self.test_label.set_text("✓ Ayarlar kaydedildi.")


# ---------------------------------------------------------------------------
# Files
# ---------------------------------------------------------------------------
class FilesPanel(Gtk.Box):
    def __init__(self, app) -> None:
        super().__init__(orientation=Gtk.Orientation.VERTICAL, spacing=8)
        self.set_margin_top(8)
        self.set_margin_bottom(10)
        self.set_margin_start(10)
        self.set_margin_end(10)
        self.app = app
        self.cwd = os.path.expanduser("~")
        self._row_paths: dict[Gtk.ListBoxRow, tuple[str, bool]] = {}

        toolbar = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
        toolbar.append(make_button("↑", tooltip="Üst dizin", on_click=lambda *_: self.go_up()))
        toolbar.append(make_button("🏠", tooltip="Ev dizini", on_click=lambda *_: self.navigate(os.path.expanduser("~"))))
        self.path_label = make_label("", "path-label")
        self.path_label.set_hexpand(True)
        self.path_label.set_ellipsize(3)
        toolbar.append(self.path_label)
        toolbar.append(make_button("⟳", tooltip="Yenile", on_click=lambda *_: self.refresh()))
        self.append(toolbar)

        self.scroll = Gtk.ScrolledWindow()
        self.scroll.add_css_class("file-list-scroll")
        self.scroll.set_vexpand(True)
        self.scroll.set_policy(Gtk.PolicyType.AUTOMATIC, Gtk.PolicyType.AUTOMATIC)
        self.listbox = Gtk.ListBox()
        self.listbox.add_css_class("file-list")
        self.listbox.set_activate_on_single_click(False)
        self.listbox.set_selection_mode(Gtk.SelectionMode.SINGLE)
        self.listbox.connect("row-activated", self._on_row_activated)
        self.scroll.set_child(self.listbox)
        self.append(self.scroll)

        self.status = make_label("", "hint")
        self.append(self.status)
        self.refresh()

    def navigate(self, path: str) -> None:
        path = os.path.abspath(os.path.expanduser(path))
        if not os.path.isdir(path):
            self.status.set_text(f"Dizin değil: {path}")
            return
        self.cwd = path
        self.refresh()

    def go_up(self) -> None:
        parent = os.path.dirname(self.cwd)
        if parent and parent != self.cwd:
            self.navigate(parent)

    def refresh(self) -> None:
        clear_box(self.listbox)
        self._row_paths.clear()
        self.path_label.set_text(self.cwd)
        self.path_label.set_tooltip_text(self.cwd)

        try:
            entries = list(os.scandir(self.cwd))
        except OSError as err:
            self.status.set_text(f"Okunamadı: {err}")
            return

        rows = []
        for entry in entries:
            if entry.name.startswith("."):
                continue
            try:
                is_dir = entry.is_dir(follow_symlinks=True)
                size = entry.stat().st_size if not is_dir else 0
            except OSError:
                is_dir, size = False, 0
            rows.append((is_dir, entry.name, entry.path, size))
        rows.sort(key=lambda item: (not item[0], item[1].lower()))

        for is_dir, name, path, size in rows:
            self.listbox.append(self._make_row(is_dir, name, path, size))
        self.status.set_text(f"{len(rows)} öğe · çift tıkla: aç / dizine gir")

    def _make_row(self, is_dir: bool, name: str, path: str, size: int) -> Gtk.ListBoxRow:
        row = Gtk.ListBoxRow()
        inner = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        inner.add_css_class("file-row")
        icon = "📁" if is_dir else "📄"
        inner.append(make_label(icon))
        inner.append(make_label(name))
        inner.append(Gtk.Box(hexpand=True))
        inner.append(make_label("klasör" if is_dir else _human_size(size), "file-meta"))
        row.set_child(inner)
        row.set_tooltip_text(path)
        self._row_paths[row] = (path, is_dir)
        return row

    def _on_row_activated(self, _listbox, row) -> None:
        target = self._row_paths.get(row)
        if not target:
            return
        path, is_dir = target
        if is_dir:
            self.navigate(path)
            return
        try:
            Gio.AppInfo.launch_default_for_uri(GLib.filename_to_uri(path, None), None)
            self.status.set_text(f"Açıldı: {os.path.basename(path)}")
        except Exception as err:
            self.status.set_text(f"Açılamadı: {err}")


def _human_size(size: int) -> str:
    value = float(size)
    for unit in ("B", "KB", "MB", "GB", "TB"):
        if value < 1024 or unit == "TB":
            return f"{value:.0f} {unit}" if unit == "B" else f"{value:.1f} {unit}"
        value /= 1024
    return f"{size} B"


# ---------------------------------------------------------------------------
# Notes
# ---------------------------------------------------------------------------
class NotesPanel(Gtk.Box):
    def __init__(self, app) -> None:
        super().__init__(orientation=Gtk.Orientation.VERTICAL, spacing=6)
        self.set_margin_top(8)
        self.set_margin_bottom(10)
        self.set_margin_start(10)
        self.set_margin_end(10)
        self.app = app
        self._save_source = None

        toolbar = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        toolbar.append(make_label("Notlar otomatik kaydedilir", "hint"))
        toolbar.append(Gtk.Box(hexpand=True))
        self.status = make_label("", "hint")
        toolbar.append(self.status)
        self.append(toolbar)

        self.view = Gtk.TextView()
        self.view.set_wrap_mode(2)
        self.view.set_vexpand(True)
        self.view.set_left_margin(8)
        self.view.set_right_margin(8)
        self.view.set_top_margin(8)
        self.view.add_css_class("notes-view")
        frame = Gtk.Frame()
        frame.add_css_class("glass-panel")
        frame.set_child(self.view)
        self.append(frame)

        buffer = self.view.get_buffer()
        buffer.set_text(_read_text_file(NOTES_FILE))
        buffer.connect("changed", self._on_changed)

    def _on_changed(self, _buffer) -> None:
        self.status.set_text("yazıyor…")
        if self._save_source:
            GLib.source_remove(self._save_source)
        self._save_source = GLib.timeout_add(800, self._save_now)

    def _save_now(self) -> bool:
        buffer = self.view.get_buffer()
        text = buffer.get_text(buffer.get_start_iter(), buffer.get_end_iter(), False)
        try:
            os.makedirs(os.path.dirname(NOTES_FILE), exist_ok=True)
            with open(NOTES_FILE, "w", encoding="utf-8") as handle:
                handle.write(text)
            self.status.set_text("kaydedildi ✓")
        except OSError as err:
            self.status.set_text(f"kaydedilemedi: {err}")
        self._save_source = None
        return False


def _read_text_file(path: str) -> str:
    try:
        with open(path, "r", encoding="utf-8") as handle:
            return handle.read()
    except OSError:
        return ""


# ---------------------------------------------------------------------------
# Browser
# ---------------------------------------------------------------------------
def _load_webkit():
    for version in ("6.0", "4.1"):
        try:
            gi.require_version("WebKit", version)
            from gi.repository import WebKit  # noqa: F401

            return WebKit
        except Exception:
            continue
    return None


class BrowserPanel(Gtk.Box):
    def __init__(self, app) -> None:
        super().__init__(orientation=Gtk.Orientation.VERTICAL, spacing=8)
        self.set_margin_top(8)
        self.set_margin_bottom(10)
        self.set_margin_start(10)
        self.set_margin_end(10)
        self.app = app
        self.webkit = _load_webkit()

        toolbar = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
        self.url_entry = make_entry("https://…")
        self.url_entry.connect("activate", lambda *_: self.load(self.url_entry.get_text()))
        toolbar.append(make_button("←", tooltip="Geri", on_click=lambda *_: self._nav("back")))
        toolbar.append(make_button("→", tooltip="İleri", on_click=lambda *_: self._nav("forward")))
        toolbar.append(make_button("⟳", tooltip="Yenile", on_click=lambda *_: self._nav("reload")))
        toolbar.append(self.url_entry)
        toolbar.append(make_button("Git", css="primary-button", on_click=lambda *_: self.load(self.url_entry.get_text())))
        self.append(toolbar)

        if self.webkit is not None:
            self.webview = self.webkit.WebView()
            self.webview.set_vexpand(True)
            self.webview.connect("notify::uri", self._on_uri)
            self.webview.connect("load-failed", self._on_failed)
            frame = Gtk.Frame()
            frame.add_css_class("glass-panel")
            frame.set_child(self.webview)
            self.append(frame)
            self.load("https://duckduckgo.com")
        else:
            self.webview = None
            body = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=10)
            body.set_valign(Gtk.Align.CENTER)
            body.append(
                make_label("WebKitGTK bulunamadı", "section-title", xalign=0.5)
            )
            body.append(
                make_label(
                    "Gerçek tarayıcı görünümü için gir1.2-webkit2-4.1 (Debian/Ubuntu) "
                    "veya webkitgtk6.0 (Fedora/Arch) paketini kurun.\n"
                    "Şimdilik bağlantıları sistem tarayıcınızda açabilirsiniz.",
                    "hint",
                    wrap=True,
                    xalign=0.5,
                )
            )
            body.append(
                make_button(
                    "Varsayılan tarayıcıda aç",
                    css="primary-button",
                    on_click=lambda *_: self._open_external("https://duckduckgo.com"),
                )
            )
            self.append(body)

    def load(self, url: str) -> None:
        url = (url or "").strip()
        if not url:
            return
        if "://" not in url:
            url = f"https://{url}"
        if self.webview is not None:
            self.webview.load_uri(url)
        else:
            self._open_external(url)

    def _nav(self, action: str) -> None:
        if self.webview is None:
            return
        if action == "back":
            self.webview.go_back()
        elif action == "forward":
            self.webview.go_forward()
        else:
            self.webview.reload()

    def _on_uri(self, webview, _pspec) -> None:
        uri = webview.get_uri()
        if uri and not self.url_entry.has_focus():
            self.url_entry.set_text(uri)

    def _on_failed(self, _webview, _event, uri, error) -> bool:
        self.url_entry.set_text(uri)
        return False

    def _open_external(self, url: str) -> None:
        try:
            Gio.AppInfo.launch_default_for_uri(url, None)
        except Exception:
            pass


# ---------------------------------------------------------------------------
# OS-level agent
# ---------------------------------------------------------------------------
AGENT_MODES = [
    ("planner", "Ajan (araçlarla görev yürüt)"),
    ("runtime", "Kodlama (OpenCode runtime)"),
]


class AgentPanel(Gtk.Box):
    """Goal input, live step log and approval dialogs for the agent stack."""

    def __init__(self, app) -> None:
        super().__init__(orientation=Gtk.Orientation.VERTICAL, spacing=10)
        self.set_margin_top(10)
        self.set_margin_bottom(12)
        self.set_margin_start(12)
        self.set_margin_end(12)
        self.app = app
        self.busy = False
        self.orchestrator = None
        self._dialogs: list[Gtk.Widget] = []

        header = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        header.append(make_label("🧠 Sistem Ajanı", "section-title"))
        self.policy_badge = make_label("", "badge-pill")
        header.append(self.policy_badge)
        header.append(Gtk.Box(hexpand=True))
        header.append(make_button("Denetim kaydı", on_click=lambda *_: self.show_audit()))
        header.append(make_button("Temizle", on_click=lambda *_: self._clear_log()))
        header.append(make_button("Ayarlar", on_click=lambda *_: self.app.open_app("settings")))
        self.append(header)

        self.info_label = make_label("", "hint", wrap=True)
        self.append(self.info_label)

        goal_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        self.goal_entry = make_entry(
            "Hedef yazın: örn. “Diski ne dolduruyor?”, “/tmp temizle”, “SSH servisi neden durdu?”"
        )
        self.goal_entry.connect("activate", lambda *_: self.start())
        goal_row.append(self.goal_entry)
        self.run_button = make_button(
            "Çalıştır", css="primary-button", on_click=lambda *_: self.start()
        )
        goal_row.append(self.run_button)
        self.stop_button = make_button("Durdur", on_click=lambda *_: self.stop())
        self.stop_button.set_sensitive(False)
        goal_row.append(self.stop_button)
        self.append(goal_row)

        options = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=10)
        self.mode_dropdown = Gtk.DropDown.new_from_strings([label for _id, label in AGENT_MODES])
        self.mode_dropdown.set_selected(0)
        options.append(self.mode_dropdown)
        self.dry_check = Gtk.CheckButton(label="Deneme (dry-run): sisteme dokunma")
        options.append(self.dry_check)
        options.append(Gtk.Box(hexpand=True))
        self.spinner = Gtk.Spinner()
        options.append(self.spinner)
        self.status_label = make_label("Hazır", "hint")
        options.append(self.status_label)
        self.append(options)

        self.log_view = Gtk.TextView()
        self.log_view.set_editable(False)
        self.log_view.set_cursor_visible(False)
        self.log_view.set_wrap_mode(2)
        self.log_view.set_monospace(True)
        self.log_view.set_left_margin(10)
        self.log_view.set_right_margin(10)
        self.log_view.set_top_margin(8)
        self.log_view.add_css_class("agent-log")
        scroll = Gtk.ScrolledWindow()
        scroll.set_vexpand(True)
        scroll.set_policy(Gtk.PolicyType.AUTOMATIC, Gtk.PolicyType.AUTOMATIC)
        frame = Gtk.Frame()
        frame.add_css_class("glass-panel")
        frame.set_child(self.log_view)
        scroll.set_child(frame)
        self.append(scroll)

        self.refresh_info()
        self._log(
            "Sistem ajanı hazır. Her araç çağrısı politikadan geçer, onay isteyebilir "
            "ve ~/.local/state/glassai/audit.jsonl dosyasına yazılır."
        )

    # -- info --------------------------------------------------------------
    def refresh_info(self) -> None:
        agent = config.agent_settings(self.app.settings)
        try:
            from .agent import Policy

            policy = Policy(
                mode=agent.get("mode", "ask"),
                allowed_roots=agent.get("allowed_roots"),
                allow_network=bool(agent.get("allow_network", True)),
                dry_run=bool(agent.get("dry_run", False)),
                confirm_risks=agent.get("confirm_risks"),
            )
            self.policy_badge.set_text(f"politika: {policy.mode}")
            self.info_label.set_text(
                f"{policy.describe()}\nRuntime: {runtime_status(self.app.settings)}"
            )
        except Exception as err:
            self.info_label.set_text(f"Politika okunamadı: {err}")

    # -- log ---------------------------------------------------------------
    def _log(self, text: str) -> None:
        buffer = self.log_view.get_buffer()
        buffer.insert(buffer.get_end_iter(), (text or "") + "\n")
        buffer.place_cursor(buffer.get_end_iter())
        mark = buffer.create_mark(None, buffer.get_end_iter(), False)
        self.log_view.scroll_mark_onscreen(mark)

    def _clear_log(self) -> None:
        self.log_view.get_buffer().set_text("")

    def show_audit(self) -> None:
        agent = config.agent_settings(self.app.settings)
        log = AuditLog(enabled=bool(agent.get("audit", True)))
        self._log("— Son denetim kayıtları —")
        self._log(log.tail_text(20))
        self._log(f"(dosya: {log.path})")

    # -- run ---------------------------------------------------------------
    def start(self) -> None:
        if self.busy:
            return
        goal = self.goal_entry.get_text().strip()
        if not goal:
            self._log("Önce bir hedef yazın.")
            return
        self.goal_entry.set_text("")
        mode = AGENT_MODES[self.mode_dropdown.get_selected() or 0][0]
        dry_run = self.dry_check.get_active()
        self.busy = True
        self.run_button.set_sensitive(False)
        self.stop_button.set_sensitive(mode == "planner")
        self.spinner.start()
        self.status_label.set_text("çalışıyor…")
        self._log("")
        self._log(f"═══ {goal} ═══")
        if dry_run:
            self._log("(dry-run: değişiklik yapılmayacak)")
        thread = threading.Thread(
            target=self._worker, args=(goal, mode, dry_run), daemon=True, name="glassai-agent-panel"
        )
        thread.start()

    def stop(self) -> None:
        if self.orchestrator is not None:
            self.orchestrator.cancel()
            self.status_label.set_text("durduruluyor…")

    def _worker(self, goal: str, mode: str, dry_run: bool) -> None:
        settings = copy.deepcopy(self.app.settings)
        try:
            if mode == "runtime":
                runtime = build_runtime(settings)
                if runtime is None:
                    agent = config.agent_settings(settings)
                    runtime = OpenCodeRuntime(
                        command=agent["runtime"].get("command", "opencode"),
                        args=agent["runtime"].get("args", "run"),
                    )
                if not runtime.available():
                    self._emit("warning", "OpenCode bulunamadı; runtime için Ayarlar > Ajan bölümünü kontrol edin.")
                    GLib.idle_add(self._finish, "Runtime kullanılamıyor.", False)
                    return
                result = runtime.run(goal, on_event=lambda kind, text: self._emit(kind, text))
                GLib.idle_add(self._finish, result.as_text(), result.ok)
                return

            governance = build_governance(
                settings,
                approver=CallbackApprover(self._approval_callback),
                dry_run=dry_run,
            )
            orchestrator = build_orchestrator(
                settings, governance, on_event=self._emit
            )
            self.orchestrator = orchestrator
            result = orchestrator.run(goal)
            GLib.idle_add(self._finish, result.as_text(), result.ok)
        except Exception as err:
            GLib.idle_add(self._finish, f"Ajan hatası: {err}", False)
        finally:
            self.orchestrator = None

    def _emit(self, kind: str, payload) -> None:
        GLib.idle_add(self._on_event, kind, payload)

    def _on_event(self, kind: str, payload) -> bool:
        if kind == "thought":
            self._log(f"💭 {payload}")
        elif kind == "plan":
            self._log(f"→ {payload.get('summary') or payload.get('tool')}")
            self.status_label.set_text(str(payload.get("tool") or ""))
        elif kind == "tool_approval":
            self._log(f"🔐 onay bekleniyor: {payload.get('summary')}")
        elif kind == "tool_denied":
            self._log(f"✖ {payload.get('tool')}: {payload.get('reason')}")
        elif kind == "tool_dry_run":
            self._log(f"◇ {payload.get('summary')}")
        elif kind == "observation":
            mark = "✓" if payload.get("ok") else "✗"
            output = str(payload.get("output") or "").replace("\n", " ")
            self._log(f"{mark} {payload.get('tool')}: {output[:500]}")
        elif kind == "final":
            self._log(f"✅ {payload}")
        elif kind == "warning":
            self._log(f"⚠ {payload}")
        elif kind == "error":
            self._log(f"⛔ {payload}")
        elif kind == "status":
            self.status_label.set_text(str(payload))
        elif kind == "output":
            self._log(str(payload))
        return False

    def _finish(self, text: str, ok: bool) -> bool:
        self.busy = False
        self.spinner.stop()
        self.run_button.set_sensitive(True)
        self.stop_button.set_sensitive(False)
        self.status_label.set_text("tamam" if ok else "bitti (hata)")
        self._log("")
        self._log(text or "(sonuç yok)")
        self._log("─" * 48)
        return False

    # -- approval ----------------------------------------------------------
    def _approval_callback(self, request) -> ApprovalResult:
        """Called from the agent worker thread; answers on the GTK main loop."""
        outcome: dict = {}
        done = threading.Event()

        def show() -> bool:
            body = request.summary
            if request.details:
                body += f"\n\nNeden: {request.details}"
            dialog = Adw.MessageDialog(
                transient_for=self.app.main_window,
                modal=True,
                heading=f"Onay gerekiyor · {request.risk}",
                body=body,
            )
            dialog.add_response("deny", "Reddet")
            dialog.add_response("session", "Oturum boyunca")
            dialog.add_response("allow", "Onayla")
            dialog.set_response_appearance("allow", Adw.ResponseAppearance.SUGGESTED)
            dialog.set_default_response("allow")
            dialog.set_close_response("deny")

            def on_response(_dialog, response):
                outcome["decision"] = {
                    "allow": ALLOW_ONCE,
                    "session": ALLOW_SESSION,
                    "deny": DENY,
                }.get(response, DENY)
                if dialog in self._dialogs:
                    self._dialogs.remove(dialog)
                done.set()

            dialog.connect("response", on_response)
            self._dialogs.append(dialog)
            dialog.present()
            return False

        GLib.idle_add(show)
        if not done.wait(300):
            return ApprovalResult(DENY, "onay zaman aşımı (5 dakika)")
        return ApprovalResult(outcome.get("decision", DENY))


# ---------------------------------------------------------------------------
# Factory
# ---------------------------------------------------------------------------
def build_panel(app, app_id: str) -> Gtk.Widget:
    if app_id == "files":
        return FilesPanel(app)
    if app_id == "ai":
        return AIPanel(app)
    if app_id == "agent":
        return AgentPanel(app)
    if app_id == "settings":
        return SettingsPanel(app)
    if app_id == "notes":
        return NotesPanel(app)
    if app_id == "browser":
        return BrowserPanel(app)
    return make_label(f"Bilinmeyen uygulama: {app_id}")
