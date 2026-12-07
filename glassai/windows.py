"""Free-floating, draggable and resizable in-shell windows.

The shell draws its own window manager: every app window is a widget placed on
a ``Gtk.Fixed`` canvas, with a draggable title bar, eight resize handles,
click-to-raise, minimise/maximise and a close button.
"""

from __future__ import annotations

import gi

gi.require_version("Gtk", "4.0")
from gi.repository import Gdk, GLib, Gtk  # noqa: E402

MIN_WIDTH = 360
MIN_HEIGHT = 240
KEEP_VISIBLE_X = 140
KEEP_VISIBLE_Y = 48
HANDLE = 6
CORNER = 16


def _cursor(name: str):
    for factory in (
        lambda: Gdk.Cursor.new_from_name(name),
        lambda: Gdk.Cursor.new_from_name(Gdk.Display.get_default(), name),
    ):
        try:
            return factory()
        except Exception:
            continue
    return None


class FloatingWindow(Gtk.Box):
    """An in-shell window: title bar, content area, drag + resize."""

    def __init__(
        self,
        canvas: Gtk.Fixed,
        app_id: str,
        title: str,
        content: Gtk.Widget,
        x: int = 80,
        y: int = 60,
        width: int = 880,
        height: int = 560,
        on_close=None,
        on_minimize=None,
        on_focus=None,
        on_geometry=None,
    ) -> None:
        super().__init__(orientation=Gtk.Orientation.VERTICAL, spacing=0)
        self.canvas = canvas
        self.app_id = app_id
        self.title = title
        self.x = int(x)
        self.y = int(y)
        self.width = int(width)
        self.height = int(height)
        self.min_width = MIN_WIDTH
        self.min_height = MIN_HEIGHT
        self.on_close = on_close
        self.on_minimize = on_minimize
        self.on_focus = on_focus
        self.on_geometry = on_geometry
        self._restore: tuple[int, int, int, int] | None = None
        self._drag_origin: tuple[int, int] | None = None
        self._resize_origin: tuple[int, int, int, int] | None = None
        self._resize_edges: tuple[bool, bool, bool, bool] = (False, False, False, False)

        self.add_css_class("app-window")

        # -- title bar -----------------------------------------------------
        header = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
        header.add_css_class("app-titlebar")

        self.title_label = Gtk.Label(label=title)
        self.title_label.set_xalign(0)
        self.title_label.set_hexpand(True)
        self.title_label.set_ellipsize(3)  # Pango.EllipsizeMode.END
        self.title_label.add_css_class("app-title")
        header.append(self.title_label)

        self.min_button = Gtk.Button(label="—")
        self.min_button.add_css_class("titlebar-btn")
        self.min_button.set_tooltip_text("Simge durumuna küçült")
        self.min_button.connect("clicked", lambda *_: self.minimize())
        header.append(self.min_button)

        self.max_button = Gtk.Button(label="▢")
        self.max_button.add_css_class("titlebar-btn")
        self.max_button.set_tooltip_text("Tam ekran / geri al (başlığa çift tıkla)")
        self.max_button.connect("clicked", lambda *_: self.toggle_maximize())
        header.append(self.max_button)

        self.close_button = Gtk.Button(label="✕")
        self.close_button.add_css_class("titlebar-btn")
        self.close_button.set_tooltip_text("Kapat")
        self.close_button.connect("clicked", lambda *_: self.close_window())
        header.append(self.close_button)

        self.append(header)

        # -- content -------------------------------------------------------
        self.body = Gtk.Overlay()
        self.body.set_vexpand(True)
        self.body.set_hexpand(True)
        self.body.add_css_class("window-body")
        content.set_hexpand(True)
        content.set_vexpand(True)
        self.body.set_child(content)
        self.append(self.body)

        self._add_resize_handles()
        self._install_gestures(header)

        self.set_size_request(self.width, self.height)
        canvas.put(self, self.x, self.y)

    # -- geometry ----------------------------------------------------------
    def _canvas_size(self) -> tuple[int, int]:
        width = self.canvas.get_width() or self.canvas.get_allocated_width()
        height = self.canvas.get_height() or self.canvas.get_allocated_height()
        return width, height

    def _clamp(self, x: int, y: int, width: int | None = None, height: int | None = None):
        width = self.width if width is None else width
        height = self.height if height is None else height
        canvas_w, canvas_h = self._canvas_size()
        if canvas_w > 0:
            x = min(max(x, KEEP_VISIBLE_X - width), max(0, canvas_w - KEEP_VISIBLE_X))
        if canvas_h > 0:
            y = min(max(y, 0), max(0, canvas_h - KEEP_VISIBLE_Y))
        return int(x), int(y)

    def geometry(self) -> tuple[int, int, int, int]:
        return self.x, self.y, self.width, self.height

    def move_to(self, x: int, y: int, clamp: bool = True) -> None:
        if clamp:
            x, y = self._clamp(int(x), int(y))
        self.x, self.y = int(x), int(y)
        self.canvas.move(self, self.x, self.y)

    def resize_to(self, width: int, height: int, x: int | None = None, y: int | None = None) -> None:
        self.width = max(MIN_WIDTH, int(width))
        self.height = max(MIN_HEIGHT, int(height))
        if x is not None:
            self.x = max(0, int(x))
        if y is not None:
            self.y = max(0, int(y))
        self.set_size_request(self.width, self.height)
        self.canvas.move(self, self.x, self.y)

    def apply_geometry(self, x: int, y: int, width: int, height: int) -> None:
        self.resize_to(width, height)
        self.move_to(x, y)

    # -- gestures ----------------------------------------------------------
    def _install_gestures(self, header: Gtk.Widget) -> None:
        drag = Gtk.GestureDrag()
        drag.set_button(1)

        def on_begin(_gesture, _x, _y):
            self._drag_origin = (self.x, self.y)

        def on_update(_gesture, offset_x, offset_y):
            if not self._drag_origin:
                return
            if self._restore is not None:
                # A maximised window is not draggable; double-click restores it.
                return
            self.move_to(self._drag_origin[0] + int(offset_x), self._drag_origin[1] + int(offset_y))

        def on_end(_gesture, _offset_x, _offset_y):
            self._drag_origin = None
            self._notify_geometry()

        drag.connect("drag-begin", on_begin)
        drag.connect("drag-update", on_update)
        drag.connect("drag-end", on_end)
        header.add_controller(drag)

        double_click = Gtk.GestureClick()
        double_click.set_button(1)
        double_click.connect(
            "pressed", lambda _g, presses, _x, _y: self.toggle_maximize() if presses == 2 else None
        )
        header.add_controller(double_click)

        press = Gtk.GestureClick()
        press.set_button(0)
        press.connect("pressed", lambda *_: GLib.idle_add(self._raise_if_needed))
        self.add_controller(press)

    def _add_resize_handles(self) -> None:
        # (cursor, halign, valign, width, height, north, south, west, east)
        specs = [
            ("n-resize", Gtk.Align.FILL, Gtk.Align.START, -1, HANDLE, True, False, False, False),
            ("s-resize", Gtk.Align.FILL, Gtk.Align.END, -1, HANDLE, False, True, False, False),
            ("w-resize", Gtk.Align.START, Gtk.Align.FILL, HANDLE, -1, False, False, True, False),
            ("e-resize", Gtk.Align.END, Gtk.Align.FILL, HANDLE, -1, False, False, False, True),
            ("nw-resize", Gtk.Align.START, Gtk.Align.START, CORNER, CORNER, True, False, True, False),
            ("ne-resize", Gtk.Align.END, Gtk.Align.START, CORNER, CORNER, True, False, False, True),
            ("sw-resize", Gtk.Align.START, Gtk.Align.END, CORNER, CORNER, False, True, True, False),
            ("se-resize", Gtk.Align.END, Gtk.Align.END, CORNER, CORNER, False, True, False, True),
        ]
        for cursor_name, halign, valign, width, height, north, south, west, east in specs:
            handle = Gtk.DrawingArea()
            handle.add_css_class("resize-handle")
            handle.set_halign(halign)
            handle.set_valign(valign)
            if width > 0:
                handle.set_size_request(width, -1)
            if height > 0:
                handle.set_size_request(-1, height)
            cursor = _cursor(cursor_name)
            if cursor is not None:
                handle.set_cursor(cursor)

            drag = Gtk.GestureDrag()
            drag.set_button(1)

            def on_begin(_g, _x, _y, edges=(north, south, west, east)):
                self._resize_edges = edges
                self._resize_origin = (self.x, self.y, self.width, self.height)

            def on_update(_g, offset_x, offset_y):
                self._apply_resize(int(offset_x), int(offset_y))

            def on_end(_g, _x, _y):
                self._resize_origin = None
                self._notify_geometry()

            drag.connect("drag-begin", on_begin)
            drag.connect("drag-update", on_update)
            drag.connect("drag-end", on_end)
            handle.add_controller(drag)
            self.body.add_overlay(handle)

    def _apply_resize(self, offset_x: int, offset_y: int) -> None:
        if not self._resize_origin:
            return
        origin_x, origin_y, origin_w, origin_h = self._resize_origin
        north, south, west, east = self._resize_edges

        x, y, width, height = origin_x, origin_y, origin_w, origin_h
        if east:
            width = max(MIN_WIDTH, origin_w + offset_x)
        if south:
            height = max(MIN_HEIGHT, origin_h + offset_y)
        if west:
            width = max(MIN_WIDTH, origin_w - offset_x)
            x = origin_x + (origin_w - width)
        if north:
            height = max(MIN_HEIGHT, origin_h - offset_y)
            y = origin_y + (origin_h - height)

        self.x = max(0, x)
        self.y = max(0, y)
        self.width = int(width)
        self.height = int(height)
        self.set_size_request(self.width, self.height)
        self.canvas.move(self, self.x, self.y)

    def _notify_geometry(self) -> None:
        if self.on_geometry:
            self.on_geometry(self.app_id, *self.geometry())

    # -- window state ------------------------------------------------------
    def _raise_if_needed(self) -> bool:
        if self.on_focus:
            self.on_focus(self.app_id)
        return False

    def promote(self) -> None:
        """Bring this window to the front of the canvas."""
        self.canvas.remove(self)
        self.canvas.put(self, self.x, self.y)

    def focus(self) -> None:
        if not self.get_visible():
            self.set_visible(True)
        self.promote()

    def set_active(self, active: bool) -> None:
        if active:
            self.add_css_class("window-focused")
        else:
            self.remove_css_class("window-focused")

    def toggle_maximize(self) -> None:
        if self._restore is None:
            self._restore = self.geometry()
            canvas_w, canvas_h = self._canvas_size()
            if canvas_w <= 1 or canvas_h <= 1:
                canvas_w, canvas_h = 1200, 700
            self.resize_to(canvas_w, canvas_h, 0, 0)
            self.max_button.set_label("❐")
        else:
            x, y, width, height = self._restore
            self._restore = None
            self.apply_geometry(x, y, width, height)
            self.max_button.set_label("▢")
        self._notify_geometry()

    def minimize(self) -> None:
        self.set_visible(False)
        if self.on_minimize:
            self.on_minimize(self.app_id)

    def close_window(self) -> None:
        if self.on_close:
            self.on_close(self.app_id)

    def remove_from_canvas(self) -> None:
        self.canvas.remove(self)
