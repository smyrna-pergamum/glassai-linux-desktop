# GlassAI Desktop

**A glassmorphism desktop shell for Linux with an OS-level AI agent — Python, GTK4 and Libadwaita.**

[English](README.md) · [Deutsch](README.de.md) · [Türkçe](README.tr.md)

![GlassAI Desktop shell running under Xvfb](docs/screenshots/gtk-shell-xvfb.png)

**GlassAI Desktop running under Xvfb — real GTK4 capture.**

GlassAI Desktop is a real GTK4 shell: a floating search bar, desktop shortcuts,
freely draggable and resizable windows on an in-shell canvas, a dock, a borderless
system widget — and an AI assistant that actually talks to a model.

On top of that it ships a governed **system agent** that can inspect and operate the
machine: run commands, read and write files, control keyboard and mouse, take and
OCR screenshots, inspect services, kernel logs, hardware and packages.

> **Status 0.3.0.** The AI engines and the agent toolset call real services and real
> system tools. The shell is exercised headlessly under Xvfb; the captures below are
> **real screenshots of the GTK4 application**. The web-prototype previews at the
> bottom of this file are design renders of the original HTML prototype.

---

## Screenshots

![GlassAI Desktop shell running under Xvfb](docs/screenshots/gtk-shell-xvfb.png)

*Real GTK4 render, captured by `scripts/gtk-smoke.sh` (Xvfb + cairo software
rendering): file browser, dock and system widget.*

![System agent panel](docs/screenshots/gtk-agent-xvfb.png)

*The governed system agent: policy badge, goal field, dry-run switch and step log.*

---

## Architecture

The agent is built as four explicit layers. Each layer can be used on its own.

```
┌──────────────────────────────────────────────────────────────────┐
│  Agent runtime        OpenCode (optional, for coding sessions)   │
│  glassai/agent/runtime.py                                        │
├──────────────────────────────────────────────────────────────────┤
│  Agent orchestrator    plan → act → observe (LangGraph-compatible)│
│  glassai/agent/orchestrator.py + graph.py                        │
├──────────────────────────────────────────────────────────────────┤
│  Governance engine     policy · approval · audit (MCP server)    │
│  glassai/agent/policy.py · governance.py · mcp_server.py         │
├──────────────────────────────────────────────────────────────────┤
│  System agent          the Linux toolset                         │
│  glassai/agent/tools.py                                          │
└──────────────────────────────────────────────────────────────────┘
                  model: Magnitude · Ollama · API · Claude · Codex
```

| Layer | What it does | Where |
| --- | --- | --- |
| **Agent runtime** | Hands larger coding tasks to `opencode run`. Optional and off by default. | `runtime.py` |
| **Agent orchestrator** | A state graph: the planner picks one tool call, the graph executes it, the observation goes back to the planner. Uses the real `langgraph` package when installed, otherwise a dependency-free runner with the same API. | `orchestrator.py`, `graph.py` |
| **Governance engine** | Every call is classified by risk, checked against the path sandbox, approved (auto / terminal / GUI dialog / denied), executed and audited. It is also an **MCP server**, so external clients get the same guarantees. | `policy.py`, `approval.py`, `governance.py`, `mcp_server.py` |
| **System agent** | ~30 Linux tools: shell, files, processes, systemd, journal, dmesg, hardware, network, screenshots, OCR, clipboard, keyboard, mouse, windows. | `tools.py` |

---

## Features

### Shell

| Feature | Description |
| --- | --- |
| **Top search bar** | Centered floating field. <kbd>Enter</kbd> sends the query to the assistant; the **AI** and **Ajan** buttons open the panels directly. |
| **Free-floating windows** | Every app opens in a real in-shell window: drag the title bar, resize from eight handles, double-click the title to maximize, click to raise. Geometry is remembered per app. |
| **Dock with pinning** | Click to open/minimize, right-click for open/minimize, pin/unpin and close. Pinned apps survive restarts. |
| **Desktop shortcuts** | Files, AI assistant, system agent, browser, notes and settings. |
| **System widget** | Battery from `/sys/class/power_supply`, Wi-Fi SSID via `nmcli`, TR/EN keyboard switch and a localized clock. |
| **Dark / light theme** | Glassmorphism in both directions, saved to settings. |
| **Real file browser** | Navigate directories and open files with the desktop's default application (`Gio.AppInfo`). |
| **Notes** | Autosaving notepad at `~/.config/glassai-desktop/notes.txt`. |
| **Browser** | WebKitGTK view when `gir1.2-webkit2-4.1` (or 6.0) is installed; otherwise a clear fallback that opens links in the system browser. |

### AI engines

| Engine | Default endpoint / command | Notes |
| --- | --- | --- |
| **Magnitude** (default) | `http://127.0.0.1:10100/inference/v1` | The local inference server exposed by the Magnitude desktop app (`/chat/completions`, `/models`). OpenAI-compatible. |
| **Local OpenAI-compatible** | `http://127.0.0.1:11434/v1` (Ollama) | LM Studio (`:1234/v1`), llama.cpp server (`:8080/v1`) and friends work too. |
| **Remote API** | `https://api.openai.com/v1` | Any OpenAI-compatible provider plus an API key. |
| **Claude Code** | `claude -p --output-format json` | Uses your logged-in Claude Code CLI. |
| **OpenAI Codex** | `codex exec --skip-git-repo-check` | Uses your logged-in Codex CLI. |

The three HTTP engines can call **MCP tool servers**. Presets:

| Preset | Command | Purpose |
| --- | --- | --- |
| Claude Code | `claude mcp serve` | Claude Code's own tools over MCP |
| Codex | `codex mcp-server` | Codex's MCP server (added by the user; not enabled by default) |
| **GlassAI governance** | `glassai-agent mcp` | The OS toolset, policy, approvals and audit — enabled by default |

### OS-level agent

| Capability | Tools |
| --- | --- |
| **Shell & coding** | `run_command`, `search_text`, `find_files`, `read_file`, `write_file`, `copy_path`, `move_path`, `delete_path` |
| **Terminal & processes** | `list_processes`, `systemd_status`, `service_control`, `journal_errors`, `kernel_errors` |
| **Hardware & kernel** | `hardware_info`, `kernel_errors`, `disk_usage`, `package_info` |
| **Desktop control** | `type_text`, `key_press`, `mouse_move`, `mouse_click`, `focus_window`, `open_path`, `list_windows`, `notify` |
| **Screen understanding** | `screenshot`, `ocr_image` (Tesseract), `screen_state` (windows + screenshot + OCR text) |
| **Network** | `network_status`, `ping_host` |
| **Agent introspection** | `audit_tail` |

---

## Safety model

The agent is powerful on purpose, so the safety rules are explicit and enforced in
code, not in the prompt.

1. **Risk classes** — every tool is `read`, `write`, `execute`, `system` or
   `destructive`. Shell commands are re-scanned: `sudo`, `shutdown`, `mkfs`,
   `dd of=/dev/…`, `curl | sh`, root `rm -rf` and fork bombs escalate immediately.
2. **Path sandbox** — writes, moves and deletes are limited to
   `~`, `/tmp` and `/var/tmp` by default (configurable in *Settings → System agent*).
   Sensitive files (`/etc/shadow`, SSH private keys, GPG keys, API-key settings)
   are never readable.
3. **Approvals** — three modes: `auto` (reads and sandboxed writes run, system
   actions ask), `ask` (only reads run, everything else asks), `strict` (everything
   asks). In the desktop the question is a modal dialog; on the CLI it is a terminal
   prompt; the MCP server asks on `/dev/tty` when started with
   `GLASSAI_AGENT_APPROVER=tty`, otherwise unattended calls are denied.
4. **Dry run** — *dry-run* answers what the agent *would* do without touching the
   system.
5. **Audit** — append-only JSONL at `~/.local/state/glassai/audit.jsonl` (mode
   `0600`), with secret-looking argument fields redacted.

Settings that may contain an API key are stored in
`~/.config/glassai-desktop/settings.json` with mode `0600`. The key is plain text,
protected by file permissions only.

---

## Requirements

* Python 3.10+
* GTK 4 and Libadwaita with GObject-Introspection bindings

### Ubuntu / Debian

```bash
sudo apt update
sudo apt install -y python3-gi python3-gi-cairo gir1.2-gtk-4.0 gir1.2-adw-1
# optional, strongly recommended:
sudo apt install -y cage webkit2gtk-4.1 \
  xdotool wmctrl grim scrot tesseract-ocr tesseract-ocr-tur wl-clipboard libnotify-bin
```

### Fedora

```bash
sudo dnf install python3-gobject gtk4 libadwaita
sudo dnf install cage webkitgtk6.0 xdotool wmctrl grim scrot tesseract tesseract-langpack-tur wl-clipboard libnotify
```

### Arch Linux

```bash
sudo pacman -S python-gobject gtk4 libadwaita
sudo pacman -S cage webkitgtk-6.0 xdotool wmctrl grim scrot tesseract tesseract-data-tur wl-clipboard libnotify
```

`scripts/install-deps.sh` does this automatically for apt, dnf, pacman and zypper.

**Wayland note:** X11 input tools do not work under Wayland. Install `ydotool`
(and enable `ydotoold`); screenshots need `grim` or `gnome-screenshot`.

---

## Quick start

```bash
git clone https://github.com/smyrna-pergamum/glassai-linux-desktop.git
cd glassai-linux-desktop
./glassai_desktop.py
```

The shell opens as a normal window, so you can try it inside your current session.
Use `GLASSAI_START_APP=agent ./glassai_desktop.py` to open a specific panel at start
(`files`, `ai`, `agent`, `browser`, `notes`, `settings`).

### Configure an AI engine

Open **Settings → AI engine**, pick the engine, and press **Test connection**.

* **Magnitude** — start the Magnitude desktop app, keep the default base URL.
* **Ollama** — `ollama serve`, then `http://127.0.0.1:11434/v1`.
* **API** — base URL plus key; press **Models** to pick a model.
* **Claude Code / Codex** — make sure the CLI is installed and logged in.

### Use the system agent

Open **Sistem Ajanı** (brain icon), type a goal and press **Run**:

* “Diski ne dolduruyor?”
* “/tmp içindeki 7 günden eski dosyaları listele”
* “SSH servisi neden başlamıyor? Günlükleri oku.”
* “Ekranda ne yazıyor? OCR ile özetle.”
* “Bu dizindeki testleri çalıştır ve hataları özetle.”

Every risky step asks for approval first. **Denetim kaydı** shows what ran.

---

## Command line

```bash
glassai-agent tools                     # list the toolset and risk levels
glassai-agent doctor                    # check session, drivers, engines, policy
glassai-agent call disk_usage           # run one governed tool
glassai-agent call run_command --arg command="df -h" --allow
glassai-agent run "Servis hatalarını incele"          # interactive approvals
glassai-agent run "Diski temizle" --dry-run           # show, do not touch
glassai-agent run "Refactor src/app.py" --runtime     # delegate to OpenCode
glassai-agent audit -n 30               # audit trail
glassai-agent mcp                       # governance MCP server on stdio
```

Exit codes: `0` success, `1` failure or denied, `2` usage error.

### Attach the governance server to an MCP client

```bash
# Claude Code
claude mcp add glassai-governance -- glassai-agent mcp

# Codex (if your CLI version supports mcp add)
codex mcp add glassai-governance -- glassai-agent mcp
```

Or in a JSON config:

```json
{
  "mcpServers": {
    "glassai-governance": {
      "command": "glassai-agent",
      "args": ["mcp"],
      "env": { "GLASSAI_AGENT_APPROVER": "tty" }
    }
  }
}
```

Environment switches for the MCP server:

| Variable | Values | Meaning |
| --- | --- | --- |
| `GLASSAI_AGENT_APPROVER` | `deny` (default), `tty`, `allow` | How to approve risky calls |
| `GLASSAI_AGENT_MODE` | `auto`, `ask`, `strict` | Override the policy mode |
| `GLASSAI_CONFIG_DIR` | path | Settings directory |
| `GLASSAI_STATE_DIR` | path | Audit log and screenshots |

> The OpenCode runtime runs as an external agent with its own permissions. Its
> internal tool calls are **not** intercepted by GlassAI's governance layer. Keep it
> disabled when every action must be governed.

---

## Install

```bash
sudo ./install.sh          # system-wide: /usr/local + /usr/share
./install.sh --user        # current user: ~/.local + ~/.config
sudo ./install.sh --deps   # also install distro packages
```

The installer:

1. copies the `glassai/` package and entry point to
   `/usr/local/lib/glassai-desktop/`,
2. installs `glassai-desktop` (GUI) and `glassai-agent` (CLI/MCP) launchers,
3. installs the session wrapper `glassai-session`,
4. adds an application launcher, an X11 session and a Wayland session entry,
5. adds an autostart entry.

Remove it with `sudo ./uninstall.sh` (or `--user`). Settings and audit logs are kept.

---

## Login session

Log out and choose **GlassAI Desktop** in GDM, LightDM or SDDM.

* **X11:** works directly — the X server plus this shell is a complete session.
* **Wayland:** a Wayland session needs a compositor. The `glassai-session` wrapper
  detects this and starts the shell inside `cage` (a kiosk compositor), falling back
  to `sway` when available:

  ```bash
  sudo apt install cage     # Debian/Ubuntu
  sudo dnf install cage     # Fedora
  sudo pacman -S cage       # Arch
  ```

  Without `cage` or `sway`, the Wayland session exits with an explanation. You can
  always run `glassai-desktop` inside your existing GNOME/KDE/Wayland session as a
  normal window or autostart app.

> A bare session has no window manager, so there is no system tray or Alt-Tab. Keep a
> second TTY (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>F3</kbd>) available until you are
> comfortable with it.

---

## Controls

| Action | Result |
| --- | --- |
| Drag a window title bar | Move the window inside the shell |
| Resize handles (edges/corners) | Resize from 8 directions; minimum 360×240 |
| Double-click a title bar | Maximize / restore |
| `—` / `▢` / `✕` | Minimize / maximize / close |
| Left click a dock icon | Open, or minimize when open |
| Right click a dock icon | Open/minimize · pin/unpin · close |
| <kbd>Enter</kbd> in the top search bar | Send the query to the assistant |
| Language button (bottom-right) | Toggle TR ↔ EN (`setxkbmap`, or GNOME input sources on Wayland) |

---

## Project structure

```
glassai-linux-desktop/
├── glassai_desktop.py            # thin entry point
├── glassai/
│   ├── app.py                    # application window, canvas, dock, system widget
│   ├── windows.py                # draggable/resizable in-shell windows
│   ├── panels.py                 # AI, agent, files, notes, browser, settings panels
│   ├── theme.py                  # glassmorphism stylesheet
│   ├── config.py                 # settings, engine ids, agent defaults
│   ├── ai.py                     # providers, MCP tool loop, worker thread
│   ├── mcp.py                    # MCP stdio client
│   ├── system.py                 # battery, Wi-Fi, keyboard, clock
│   └── agent/
│       ├── policy.py             # risk classes, sandbox, command scanner
│       ├── governance.py         # policy + approval + audit around every call
│       ├── approval.py           # auto / terminal / GUI approvers
│       ├── audit.py              # append-only JSONL audit
│       ├── tools.py              # the Linux toolset
│       ├── graph.py              # LangGraph-compatible state graph
│       ├── orchestrator.py       # plan → act → observe
│       ├── runtime.py            # OpenCode runtime
│       ├── mcp_server.py         # governance over MCP stdio
│       └── __main__.py           # `glassai-agent` CLI
├── scripts/
│   ├── glassai-session           # X11/Wayland session wrapper
│   ├── install-deps.sh           # distro packages
│   └── gtk-smoke.sh              # Xvfb headless screenshot/smoke test
├── data/                         # .desktop files
├── tests/                        # pytest suite (no GTK required)
├── web-prototype/                # original HTML/Tailwind design
└── docs/screenshots/             # design previews + GTK Xvfb captures
```

### Configuration and state

| Path | Purpose |
| --- | --- |
| `~/.config/glassai-desktop/settings.json` | theme, language, pinned apps, window geometry, AI engines, MCP servers, agent policy (mode `0600`) |
| `~/.config/glassai-desktop/notes.txt` | notes panel |
| `~/.local/state/glassai/audit.jsonl` | append-only audit trail (mode `0600`) |
| `~/.local/state/glassai/screenshots/` | screenshots taken by the agent |

---

## Tests

The test suite covers the non-GUI logic: settings merge/save, MCP framing, provider
output parsing, policy decisions, governance, the orchestrator graph, the MCP server
and the tool handlers (with a fake process runner).

```bash
python3 -m pytest -q
python3 -m compileall glassai glassai_desktop.py
```

### GTK smoke test

`scripts/gtk-smoke.sh` starts the shell under Xvfb with a throwaway `HOME`, settings
and state directory, waits a few seconds and captures a screenshot. It fails on
tracebacks or GTK/Adw criticals.

```bash
sudo apt install -y xvfb xauth imagemagick   # Debian/Ubuntu
./scripts/gtk-smoke.sh /tmp/glassai-shell.png
```

Keep the app log with `KEEP_LOG=1 ./scripts/gtk-smoke.sh …`; open a specific panel
instead with `GLASSAI_START_APP=agent ./scripts/gtk-smoke.sh …`.

---

## Limitations

* **GUI verification:** the GTK app is exercised headlessly under Xvfb
  (`scripts/gtk-smoke.sh` in Docker/CI) and byte-compiled, so it does not crash on
  startup on Linux. Real input testing on physical hardware still happens outside CI.
* **Wayland desktop control:** GNOME Wayland exposes no generic window list or global
  input API. Use `ydotool` + `grim` (or Sway with `swaymsg`).
* **Screen understanding** is screenshot + Tesseract OCR. A vision-capable model can
  be pointed at the saved screenshot path, but no bundled model does that
  automatically yet.
* **OpenCode runtime** is optional and outside the governance sandbox.
* **Magnitude** must be running and serving its local API; GlassAI does not bundle it.
* **Translations:** README is maintained in English, German and Turkish; application
  UI text is Turkish.

---

## Web prototype

`web-prototype/` still contains the original HTML/Tailwind design this shell started
from. The images below are renders of that prototype, not screenshots of the GTK app.

* `web-prototype/index.html` — files window, shortcuts, dock, system widget
* `web-prototype/index-v2.html` — same shell with the AI assistant panel

![Files window design preview](docs/screenshots/preview-files-glass.jpg)

![AI assistant design preview](docs/screenshots/preview-ai-assistant.jpg)

---

## Contributing

Issues and pull requests are welcome. Keep the GTK4/Libadwaita-only dependency set,
run `pytest`, and test at least once with `GLASSAI_SESSION=1 ./glassai_desktop.py`.

## License

[MIT](LICENSE)
