# GlassAI Desktop

**A glassmorphism desktop shell for Linux — written in Python with GTK4 and Libadwaita.**

[English](README.md) · [Deutsch](README.de.md) · [Türkçe](README.tr.md)

![GlassAI Desktop preview](docs/screenshots/preview-desktop.jpg)

GlassAI Desktop turns a design prototype into a real Linux window shell: a floating
search bar on top, desktop shortcuts on the left, a dock with an AUTO-mode AI assistant
at the bottom and a borderless system widget (Wi-Fi, language, battery, clock) in the
bottom-right corner — all built with GTK4 and drawn with a glassmorphism stylesheet.

> **Status:** early prototype (`0.1.0`). It is a *shell UI*, not a compositor.
> The assistant chat is a local mock-up and does not call any AI service yet.

---

## Features

| Feature | Description |
| --- | --- |
| **Top search bar** | Centered floating search field. Type a query and press <kbd>Enter</kbd> to hand it to the AI panel. |
| **Desktop shortcuts** | Files, AI Assistant, Browser, Notes and Settings on the left edge. |
| **Multi-window canvas** | App windows open inside the desktop canvas with their own title bar (minimize / close). |
| **Dock with pinning** | Click an app to open or minimize it; right-click for *open / minimize*, *pin / unpin* and *close*. Pinned apps survive a restart. |
| **AUTO AI assistant** | A dedicated gradient button in the dock plus a chat window with user/AI bubbles. |
| **Adaptive system widget** | Borderless corner widget: Wi-Fi, keyboard language (TR/EN), battery percentage and clock/date. Turns white on dark backgrounds and black on light backgrounds. |
| **Dark / Light theme** | Switch from the Settings window; the choice is saved. |
| **Persistent state** | Theme, language and pinned apps are stored in `~/.config/glassai-desktop/state.json`. |
| **Live system data** | Battery level is read from `/sys/class/power_supply`; the language button drives `setxkbmap` on X11. |

---

## Requirements

* Python 3.10 or newer
* GTK 4 and Libadwaita with their GObject-Introspection bindings

### Ubuntu / Debian

```bash
sudo apt update
sudo apt install -y python3-gi python3-gi-cairo gir1.2-gtk-4.0 gir1.2-adw-1 libgtk-4-media-gstreamer
```

### Fedora

```bash
sudo dnf install python3-gobject gtk4 libadwaita gtk4-devel
```

### Arch Linux

```bash
sudo pacman -S python-gobject gtk4 libadwaita
```

---

## Quick start

```bash
git clone https://github.com/smyrna-pergamum/glassai-linux-desktop.git
cd glassai-linux-desktop
chmod +x glassai_desktop.py
./glassai_desktop.py
```

The shell opens as a normal resizable window, so you can try it inside your current
desktop session without logging out.

### Session (fullscreen) mode

```bash
GLASSAI_SESSION=1 ./glassai_desktop.py
```

In this mode the window goes fullscreen and covers the screen — the way it is started
from a login-screen session entry.

---

## Install

```bash
sudo ./install.sh          # system-wide: /usr/local/bin + /usr/share
./install.sh --user        # current user only: ~/.local/share
```

The installer:

1. copies the shell to `/usr/local/bin/glassai-desktop`,
2. adds an application launcher (`glassai.desktop`),
3. adds an **X11 session entry** in `/usr/share/xsessions/glassai.desktop`,
4. adds a **Wayland session entry** in `/usr/share/wayland-sessions/glassai.desktop`,
5. adds an autostart entry in `/etc/xdg/autostart/`.

Remove everything again with:

```bash
sudo ./uninstall.sh        # or ./uninstall.sh --user
```

Your settings in `~/.config/glassai-desktop` are kept.

---

## Using it as a login session

After installation, log out and choose **GlassAI Desktop** on the login screen
(GDM, LightDM, SDDM; any display manager that reads `xsessions`).

### Adding the session manually

If you prefer to set it up by hand, copy the script and create a session file:

```bash
sudo install -m 0755 glassai_desktop.py /usr/local/bin/glassai-desktop
sudo tee /usr/share/xsessions/glassai.desktop > /dev/null <<'EOF'
[Desktop Entry]
Type=Application
Name=GlassAI Desktop
Comment=Start GlassAI Desktop as the login session
Exec=env GLASSAI_SESSION=1 /usr/local/bin/glassai-desktop
TryExec=/usr/local/bin/glassai-desktop
Icon=preferences-desktop-theme
DesktopNames=GlassAI
EOF
```

The same file can be placed in `/usr/share/wayland-sessions/`, but read the note below first.

> **X11:** works out of the box — the X server plus this shell is a complete session.
>
> **Wayland:** a Wayland *session* needs its own compositor; a GTK4 application cannot
> provide one. Under Wayland, start GlassAI Desktop **inside an existing compositor**
> (as an autostart application, or with `GLASSAI_SESSION=1 glassai-desktop` from a
> nested session). The Wayland session file is installed for experimentation only.

> **Caution:** a bare session has no window manager, so there is no system tray, no
> Alt-Tab and no desktop logout dialog. Keep a second TTY (e.g. <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>F3</kbd>)
> available until you are comfortable with it.

---

## Controls

| Action | Result |
| --- | --- |
| Left click a dock icon | Open the window, or minimize it when it is already open |
| Right click a dock icon | Context menu: open / minimize · pin / unpin · close |
| <kbd>Enter</kbd> in the top search bar | Send the query to the AI assistant panel |
| `—` / `✕` in an app title bar | Minimize / close that window |
| Language button (bottom-right) | Toggle keyboard layout TR ↔ EN (`setxkbmap`) |
| Settings → theme button | Switch dark / light glassmorphism |

---

## Project structure

```
glassai-linux-desktop/
├── glassai_desktop.py              # the whole shell (GTK4 + Libadwaita)
├── install.sh / uninstall.sh       # install, register sessions, remove
├── data/
│   ├── glassai.desktop             # application launcher
│   └── glassai-session.desktop     # login session entry
├── web-prototype/
│   ├── index.html                  # original HTML/Tailwind design prototype
│   └── index-v2.html               # AI-assistant variant of the prototype
├── docs/screenshots/               # previews used in this README
└── README.md · README.de.md · README.tr.md
```

### Configuration

| Path | Purpose |
| --- | --- |
| `~/.config/glassai-desktop/state.json` | theme (`dark_theme`), language (`lang`), pinned apps |

Delete the file to reset the shell to its defaults.

---

## Web prototype

The `web-prototype/` folder holds the original HTML/Tailwind mock-up that this GTK4
shell is based on. Open either file in a browser to compare the design:

* `web-prototype/index.html` – files window, shortcuts, dock, system widget
* `web-prototype/index-v2.html` – same shell with the AI assistant panel

![Files window preview](docs/screenshots/preview-files-glass.jpg)

![AI assistant preview](docs/screenshots/preview-ai-assistant.jpg)

---

## Limitations / roadmap

* The AI assistant is a **local mock-up** — replies are generated in-process, no API key,
  no network calls. Wiring a real backend (OpenAI, Ollama, local LLM) is the next step.
* Windows cannot be dragged or resized freely yet; they are stacked in a centered canvas.
* Keyboard layout switching relies on `setxkbmap` (X11). On Wayland it only updates the label.
* A Wayland session entry is installed, but a real Wayland shell needs a compositor.

Planned: draggable windows, a real AI backend, file search results in the top bar,
and `wlr`-friendly language switching.

---

## Contributing

Issues and pull requests are welcome. Please keep the GTK4/Libadwaita-only dependency
set and test at least once with `GLASSAI_SESSION=1 ./glassai_desktop.py`.

## License

[MIT](LICENSE)
