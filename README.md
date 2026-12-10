# GlassAI Desktop

**A glassmorphism desktop environment for Linux with a local AI assistant and a governed OS agent.**

[English](README.md) · [Deutsch](README.de.md) · [Türkçe](README.tr.md)

![GlassAI session: Openbox + picom + Electron shell](docs/screenshots/session.png)

*Desktop layer, top bar, panel, Files and AI Assistant. The image is put together from
real captures of each window; picom's blur behind the windows is not visible in it.*

GlassAI is a desktop environment you can choose on the login screen next to
GNOME, KDE or XFCE. It gives you a desktop, a dock panel, a top search bar, a start
menu, and its own apps (AI Assistant, Files, System Agent, Notes, Settings). It
also manages the windows of every other Linux application.

The UI matches the HTML prototypes in [`web-prototype/`](web-prototype/). It runs
on Electron, so CSS `backdrop-filter` and real glassmorphism work, and the
**picom** compositor blurs whatever sits behind a window.

> **Status 0.7.1.** Two downloads: a ready Linux Mint based ISO and the desktop-only deb (see Download). **0.7.0:** Several keyboard layouts at once, Windows programs through Wine, and tabs in the System Agent (each tab its own task, running side by side). **0.6.0:** The System Agent is now OpenCode with a built-in Qwen3 model (see below). **0.5.0:** Eight system tools were added. **0.4.0:** The shell was rewritten from GTK4 to Electron, because GTK CSS
> cannot do `backdrop-filter`. The Python agent (policy, approvals, audit, tools)
> stayed and is attached through a JSON-lines bridge. The window screenshots are real
> captures of the application (`GLASSAI_SNAPSHOT`).

---

## Download

GlassAI comes in two forms. Both are on the [Releases page](https://github.com/smyrna-pergamum/glassai-linux-desktop/releases/latest).

| | What you get | Files | For |
|---|---|---|---|
| **1. Ready system (ISO)** | Linux Mint 22.3 XFCE with GlassAI installed and set as the default session. It starts live from a USB stick, and Mint's installer puts it on the disk. | `GlassAI-Desktop-0.7.1-Mint-22.3-XFCE-amd64.iso.part0`, `.part1`, `.part2`, `.sha256`, `join-iso.cmd` / `join-iso.sh` (about 4 GB in total) | A new or spare PC, or a VM |
| **2. Desktop only (.deb)** | The GlassAI desktop session for the Linux you already use (Ubuntu 24.04, Mint 22, Debian 12/13). You pick "GlassAI" on the login screen. | `GlassAI-Desktop-0.7.1-amd64.deb` (1.3 GB, the Qwen3 model included) | Your current system |

**Ready system as one file.** The whole ISO in one download (4.15 GB):
[GlassAI-Desktop-0.7.1-Mint-22.3-XFCE-amd64.iso](https://huggingface.co/datasets/DavidSAkbulut/glassai-desktop/resolve/main/GlassAI-Desktop-0.7.1-Mint-22.3-XFCE-amd64.iso) on [Hugging Face](https://huggingface.co/datasets/DavidSAkbulut/glassai-desktop).
The SHA-256 is on that page and in the release's `.sha256` file.

**Ready system.** GitHub allows at most 2 GB per file, so the ISO is split into parts.
Put the parts, the `.sha256` file and the join script in one folder, then run
`join-iso.cmd` (Windows, double-click) or `sh join-iso.sh` (Linux, macOS). The script
joins the parts and checks the checksum. Write the ISO to a USB stick with Rufus,
balenaEtcher or Ventoy, and boot the PC from the stick. The live session opens GlassAI;
to install it, open the Start menu and run **Install GlassAI Desktop** (in Turkish: *GlassAI Desktop Kurulumu*). The live user is
`mint` and has no password. Wine is not on the ISO: the Windows Programs app installs
it when you need it.

**Desktop only.** See [Install](#install).

The ISO is built by [`.github/workflows/mint-iso.yml`](.github/workflows/mint-iso.yml)
from the official Mint ISO (checksum checked) and the release's deb. To build it yourself:
`sudo scripts/iso/build-mint-iso.sh linuxmint-22.3-xfce-64bit.iso GlassAI-Desktop-0.7.1-amd64.deb GlassAI.iso`
(needs `xorriso`, `squashfs-tools` and about 25 GB of free space).

---

## Screenshots

| | |
| --- | --- |
| ![AI Assistant](docs/screenshots/ai-assistant.png) | ![Models](docs/screenshots/ai-models.png) |
| *AI Assistant: robot avatar, prompts, engine, integrations and task cards* | *Models: recommended GGUF models, Ollama / llama.cpp, Hugging Face search* |
| ![Chat with the HUD avatar](docs/screenshots/ai-chat-hud.png) | ![Files](docs/screenshots/files.png) |
| *Streaming answer from a local model (qwen3.5:4b) with the HUD avatar* | *Files: quick access with real folder counts, favourites, recent files* |
| ![System agent](docs/screenshots/agent.png) | ![Settings](docs/screenshots/settings.png) |
| *System agent: goal, built-in planner or OpenCode, dry run, approvals* | *Settings: display name, theme, avatar, agent policy* |

---

## Architecture

```
login screen (GDM / LightDM / SDDM)  →  "GlassAI" X11 session
└─ glassai-session
   ├─ openbox        window manager: frames for other apps, panel margins, shortcuts
   ├─ picom          compositor: blur behind translucent windows, rounded corners, shadows
   └─ glassai-desktop --session   (Electron)
      ├─ desktop layer   _NET_WM_WINDOW_TYPE_DESKTOP  wallpaper, shortcuts, context menu
      ├─ panel           _NET_WM_WINDOW_TYPE_DOCK     start, AI orb, apps, open windows, tray
      ├─ top bar         _NET_WM_WINDOW_TYPE_DOCK     search pill
      ├─ popup           start menu, search, quick settings, context menus
      ├─ app windows     AI Assistant · Files · System Agent · Notes · Settings
      ├─ AI engine       OpenAI-compatible streaming + MCP tools / Claude Code / Codex CLI
      ├─ model manager   Hugging Face search & downloads, Ollama, llama.cpp server
      └─ agent bridge →  python3 -m glassai.agent.bridge  (policy · approval · audit · tools)
```

| Folder | Content |
| --- | --- |
| `electron/` | Main process: windows and layers, IPC, AI engine, MCP client, model manager, X11 window list |
| `ui/` | HTML/Tailwind UI: `desktop`, `panel`, `topbar`, `popup`, `app` (+ `js/apps/*`) |
| `glassai/` | Python: settings, AI providers, governed agent, MCP server, JSON bridge |
| `data/session/` | Openbox `rc.xml`/theme, `picom.conf` |
| `data/xsessions/` | Login session entry |
| `scripts/` | `glassai-session`, `glassai-agent`, deb hooks, VM scripts |
| `web-prototype/` | The original HTML design prototypes |

---

## Features

### Desktop environment
* Desktop layer with the prototype wallpaper (orbs + waves), shortcuts and a right-click menu
* Dock panel: start button, AI orb, pinned GlassAI apps, **windows of all other apps**
  (grouped by application, with icons, minimise/restore, close), Wi-Fi, volume,
  keyboard layout indicator (several layouts, see below), battery, clock
* Start menu: search, GlassAI apps, **all installed apps** (`.desktop` files with icons),
  user card, lock / sleep / log out / restart / shut down
* Top search bar: apps, files, "ask the AI"
* Dark and light glass themes
* Shortcuts: <kbd>Super</kbd> start menu · <kbd>Super</kbd>+<kbd>A</kbd> AI ·
  <kbd>Super</kbd>+<kbd>E</kbd> files · <kbd>Super</kbd>+<kbd>S</kbd> agent ·
  <kbd>Super</kbd>+<kbd>←/→/↑</kbd> tile/maximise · <kbd>Alt</kbd>+<kbd>Tab</kbd> ·
  <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>T</kbd> terminal · <kbd>Print</kbd> screenshot

### AI Assistant
* Three-column layout of the prototype: navigation, greeting + avatar + chat, cards
* **Avatar: Robot or HUD**, chosen at the bottom of the sidebar (there is no "Auto" mode)
* Streaming answers with Markdown, stop button, "thinking" folded away, response time
* **Engines:** local model (Ollama / llama.cpp / LM Studio), Magnitude, any
  OpenAI-compatible API, Claude Code CLI, Codex CLI. Each one is configured and tested
  **inside the assistant** (*Ayarlar*)
* **Thinking mode** switch: reasoning models (Qwen 3.5, Gemma 4) answer much faster
  with thinking off (the default)
* **Models page:** download **any GGUF model from Hugging Face** or one of the
  **recommended** models (Qwen 3.5 0.8B–9B, Llama 3.2 3B, Phi-4 mini, Gemma 4,
  Turkish Llama/Gemma). Downloads go through Ollama (`hf.co/<repo>:Q4_K_M`) or as GGUF
  files for llama.cpp (resumable), with progress, cancel and one-click **Use**
* Integrations: MCP servers (GlassAI governance, Claude Code, Codex, your own)
* Tasks with a progress ring, plus notes

### System agent
The **System Agent** window is OpenCode with the built-in Qwen3 model (see below);
the only setting is the model. The Python agent with policy (risk classes, path
sandbox), approvals, dry run, an append-only audit log and 30+ tools (shell, files,
processes, systemd, journal, hardware, packages, keyboard/mouse, screenshots + OCR,
network) remains as the `glassai-agent` CLI and the MCP server that gives the
AI Assistant its tools.

---

## System Agent and the built-in model

The **System Agent** is [OpenCode](https://opencode.ai) embedded in GlassAI.
GlassAI runs `opencode serve` in the background and shows the session in its
own glass window. Its only setting is the **model**, a menu in the window's title bar.

* **Qwen3 1.7B** (Q4_K_M, 1.1 GB) ships with GlassAI and runs on the bundled
  llama.cpp `llama-server` (CPU). It works offline. The AI Assistant's
  "local" engine uses it too.
* **More models:** GGUF files you download under **AI Assistant → Models**, and
  models you pull into Ollama, appear in the same menu. An API model from the
  assistant's settings shows up there once it has a key.
* Before it edits a file, runs a command or fetches a web page, the agent asks
  in the window: *Allow once*, *Always allow* or *Reject*.

The model needs about 2 GB of RAM. On a CPU, a 1.7B model is slow for long
coding sessions; for real work pick a bigger GGUF or an API model.
OpenCode, `llama-server` and the model are not in git. `npm run dist` downloads
them into `vendor/` (`scripts/fetch-vendor.js`, versions and SHA-256 pinned).

---

## Keyboard layouts and Windows programs

**Keyboard layouts.** Settings → Klavye holds up to four XKB layouts (any layout and
variant in `/usr/share/X11/xkb/rules/evdev.lst`, e.g. Turkish Q, Turkish F, English (US),
German) and the switch shortcut: Alt+Shift, Ctrl+Shift, Super+Space, Caps Lock or both
Shift keys. The panel shows the active layout; click it for the next one, right-click for
the list. Underneath this is plain XKB (`setxkbmap`); a small watcher
(`glassai/xkbgroup.py`, libX11 through ctypes, no extra packages) keeps the indicator and
the on-screen keyboard in step when you switch with the shortcut.

**Windows programs (Wine).** The deb recommends `wine` and `winetricks`, so
`apt install` brings them in (about 1.5 GB with the 32-bit part; skip with `apt install ./GlassAI-Desktop-0.7.1-amd64.deb wine- winetricks-`). The *Windows Uygulamaları* app runs `.exe`/`.msi` files,
lists the programs they installed (they also appear in the start menu), and opens Wine's
tools: winecfg, uninstaller, explorer, regedit, task manager, winetricks and "stop all".
Double-clicking an `.exe` in Files opens it in Wine. Without Wine, the app offers to
install it (a terminal runs `sudo apt install wine winetricks`). Not every Windows
program works in Wine; see appdb.winehq.org. 32-bit programs need the i386 part of Wine
(`sudo dpkg --add-architecture i386 && sudo apt update && sudo apt install wine32`).

## System tools

Eight tools from the same author ship with GlassAI. They are ports of the
smyrna-pergamum Windows/Tauri apps, with Linux backends. Each one opens in
GlassAI's glass frame and is listed under **System tools** in the start menu.

| Tool | What it does on Linux |
| --- | --- |
| **Muster** | Task manager: processes, performance, startup apps (XDG autostart), users, systemd services |
| **Binnacle** | Resource manager: CPU/memory/disk/network/GPU, local AI servers (Ollama, llama.cpp, LM Studio), process explorer, diagnostics |
| **NAVARCH** | System properties: hardware, software, security checks, disks, services, events, kernel parameters |
| **Bosun** | Device manager: sysfs device tree (PCI, USB, ACPI), drivers, driver unbind/bind, PCI rescan |
| **Bridge** | Computer management: services, journal, timers/cron, disks, users, network, firewall, software, power, storage analyzer |
| **Logbook** | Settings editor for dconf/GSettings and GlassAI's own settings, with backup, restore and an audit log |
| **SPINNAKER** | Theme studio: 68 themes and wallpaper generators; applying one sets the GlassAI wallpaper, accent colour and GTK dark/light mode |
| **Heliograph** | On-screen keyboard that never takes focus; labels follow the xkb layout (TR/US/DE…), typing through XTest |

Changes that need root (ending another user's process, stopping a service,
unbinding a driver) go through **polkit** (`pkexec`), are confirmed in the app
first and written to the tool's audit log. The sources are in [`tools/`](tools/)
(frontends) and [`electron/tools/`](electron/tools/) (Linux backends);
`npm run build:tools` builds them.

---

## Install

### Ubuntu / Debian (.deb, recommended for the desktop session)

```bash
sudo apt install ./GlassAI-Desktop-0.7.1-amd64.deb
```

The package pulls in `openbox`, `picom`, `wmctrl`, `xdotool` and `x11-utils`. It
registers the **GlassAI** login session, `/usr/bin/glassai-desktop`,
`glassai-session` and `glassai-agent`.

**Log out → click your name → gear icon (bottom right) → "GlassAI" → log in.**

> GlassAI is an X11 session. Ubuntu 24.04's GDM still offers X11 sessions; on
> distributions whose display manager is Wayland-only, use LightDM or SDDM.

### AppImage (try it without installing, inside your current desktop)

```bash
chmod +x GlassAI-Desktop-0.7.1-x86_64.AppImage
./GlassAI-Desktop-0.7.1-x86_64.AppImage          # app mode: opens as normal windows
```

### A local model

```bash
curl -fsSL https://ollama.com/install.sh | sh
```

Then open **AI Assistant → Modeller**, click **İndir** on a recommended model and
then **Kullan**. On 8 GB RAM, start with *Qwen3.5 2B* or *4B*.

---

## Try it in VirtualBox (Windows host)

The quickest test uses the **Linux Mint 22.3 XFCE live ISO** (2.9 GB). Nothing is installed to a virtual disk and no password is needed:

```powershell
# Linux Mint 22.3 XFCE: https://linuxmint.com/download.php
npm run dist   # or copy a released .deb into release\
.\scripts\vm\mint-live-test.ps1 -Iso "$HOME\Downloads\linuxmint-22.3-xfce-64bit.iso"
```

Or double-click **`scripts/vm/GlassAI-Mint-Test.cmd`**: it downloads the ISO on first use (SHA-256 checked) and does the rest.

The script creates the VM `GlassAI-Mint` (half of the PC's RAM up to 8 GB, half of its CPUs, 3D acceleration when Hyper-V is off, NAT with
`--nat-localhostreachable1 on`). It serves `release` at `http://10.0.2.2:8765` and types
the install commands into the live session. LightDM then restarts straight into the
**GlassAI** session. When the VM powers off, the live system is gone.

For a permanent Ubuntu 24.04 VM, `scripts/vm/create-vm.ps1` and
`scripts/vm/install-glassai.ps1` still exist. The Ubuntu installer can stop at the
last step behind an error-report dialog; in that case the Mint route is simpler.

picom's blur needs 3D acceleration. **If Hyper-V is on (WSL, Windows Sandbox…)**,
VirtualBox runs on Hyper-V, and a VM with 3D and a window hangs at boot. The script
detects this and turns 3D off. The session then sees software OpenGL (llvmpipe) and
switches to **light mode**: picom with `xrender`, no blur, nearly opaque glass, so the
VM stays responsive. For the full glass look, turn Hyper-V off and run
`mint-live-test.ps1 -Accel3D on` (`-Accel3D off` forces light mode). On real
hardware with a GPU, GlassAI always runs with blur.

---

## Build from source

```bash
git clone https://github.com/smyrna-pergamum/glassai-linux-desktop.git
cd glassai-linux-desktop
npm install          # Electron, Tailwind, Lucide, Inter (copied to ui/vendor)
npm start            # build CSS and run in app mode
npm test             # Node unit tests
python3 -m pytest    # Python agent tests
npm run dist   # or copy a released .deb into release\
.\scripts\vm\mint-live-test.ps1 -Iso "$HOME\Downloads\linuxmint-22.3-xfce-64bit.iso"

Useful variables:

| Variable | Meaning |
| --- | --- |
| `GLASSAI_SESSION=1` / `--session` | Run as the desktop environment (desktop + dock windows) |
| `GLASSAI_START_APP=ai\|files\|agent\|notes\|settings` | Open an app at start |
| `GLASSAI_SOFTWARE=1` | Disable GPU acceleration (VMs without 3D) |
| `GLASSAI_NO_PICOM=1`, `GLASSAI_PICOM_BACKEND=xrender` | Session compositor control |
| `GLASSAI_CONFIG_DIR` | Settings directory (default `~/.config/glassai-desktop`) |
| `GLASSAI_SNAPSHOT=<dir>` | Test aid: save a PNG of each window and the console errors, then quit |

Session log: `~/.local/state/glassai/session.log`.

---

## Safety model

1. **Risk classes:** each tool is `read`, `write`, `execute`, `system` or `destructive`.
   Shell commands are re-scanned (`sudo`, `mkfs`, `dd of=/dev/…`, `curl | sh`, root
   `rm -rf` escalate).
2. **Path sandbox:** writes are limited to `~`, `/tmp`, `/var/tmp` (configurable).
   Secrets (`/etc/shadow`, SSH/GPG keys, the settings file) are never readable.
3. **Approvals:** *Ask* (reads run, everything else asks) or *Strict* (everything asks).
4. **Dry run** and an **append-only audit log** (`~/.local/state/glassai/audit.jsonl`, `0600`).

Settings, including API keys and an optional Hugging Face token, live in
`~/.config/glassai-desktop/settings.json` (mode `0600`).

---

## Command line

```bash
glassai-agent tools | doctor | audit -n 30
glassai-agent run "Diski ne dolduruyor?"            # interactive approvals
glassai-agent run "Temizle" --dry-run
glassai-agent mcp                                    # governance MCP server (stdio)
claude mcp add glassai-governance -- glassai-agent mcp
```

---

## Roadmap

* Wayland session (a wlroots compositor with blur instead of Openbox + picom)
* Own distribution: the first step, a Linux Mint based ISO, is done
  ([`scripts/iso`](scripts/iso)); next is an image with its own installer and branding

## License

MIT, see [LICENSE](LICENSE).
