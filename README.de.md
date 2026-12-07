# GlassAI Desktop

**Eine Glassmorphism-Desktop-Shell für Linux mit einem KI-Agenten auf Betriebssystemebene — Python, GTK4 und Libadwaita.**

[English](README.md) · [Deutsch](README.de.md) · [Türkisch](README.tr.md)

![GlassAI Desktop Shell läuft unter Xvfb](docs/screenshots/gtk-shell-xvfb.png)

**GlassAI Desktop läuft unter Xvfb — echte GTK4-Screenshots.**

GlassAI Desktop ist eine echte GTK4-Shell: eine schwebende Suchleiste, Desktop-Verknüpfungen,
frei verschiebbare und in der Größe veränderbare Fenster auf einer Canvas innerhalb der Shell,
ein Dock, ein ohne Rahmen laufendes System-Widget — und ein KI-Assistent, der tatsächlich mit einem Modell spricht.

Dazu kommt ein kontrollierter **Systemagent**, der die Maschine inspizieren und bedienen kann:
Befehle ausführen, Dateien lesen und schreiben, Tastatur und Maus steuern, Screenshots aufnehmen
und per OCR auswerten, Dienste, Kernel-Logs, Hardware und Pakete inspizieren.

> **Status 0.3.0.** Die KI-Engines und das Toolset des Agenten rufen echte Dienste und echte
> Systemwerkzeuge auf. Die Shell wird unter Xvfb headless betrieben; die folgenden Aufnahmen sind
> **echte Screenshots der GTK4-Anwendung**. Die Vorschauen des Web-Prototyps am Ende dieser Datei
> sind Design-Darstellungen des ursprünglichen HTML-Prototyps.

---

## Screenshots

![GlassAI Desktop Shell läuft unter Xvfb](docs/screenshots/gtk-shell-xvfb.png)

*Echter GTK4-Render, aufgenommen durch `scripts/gtk-smoke.sh` (Xvfb + cairo-Software-Rendering): Dateibrowser, Dock und System-Widget.*

![System-Agent-Panel](docs/screenshots/gtk-agent-xvfb.png)

*Der kontrollierte System-Agent: Policy-Badge, Zielfeld, Dry-Run-Schalter und Schrittanleitung.*

---

## Architektur

Der Agent ist als vier explizite Schichten aufgebaut. Jede Schicht kann auf eigene Weise verwendet werden.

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

| Schicht | Aufgabe | Ort |
| --- | --- | --- |
| **Agentenlaufzeit** | Überlässt größere Coding-Aufgaben `opencode run`. Optional und standardmäßig deaktiviert. | `runtime.py` |
| **Agenten-Orchestrierung** | Ein Zustandsgraph: Der Planer wählt einen Tool-Aufruf, der Graph führt ihn aus, die Beobachtung geht zurück an den Planer. Verwendet das echte `langgraph`-Paket, wenn installiert, andernfalls einen abhängigkeitsfreien Runner mit derselben API. | `orchestrator.py`, `graph.py` |
| **Governance-Engine** | Jeder Aufruf wird nach Risiko klassifiziert, gegen die Pfadsandbox geprüft, genehmigt (auto / terminal / GUI-Dialog / verweigert), ausgeführt und protokolliert. Es ist außerdem ein **MCP-Server**, sodass externe Clients dieselben Garantien erhalten. | `policy.py`, `approval.py`, `governance.py`, `mcp_server.py` |
| **System-Agent** | ~30 Linux-Werkzeuge: Shell, Dateien, Prozesse, systemd, Journal, dmesg, Hardware, Netzwerk, Screenshots, OCR, Zwischenablage, Tastatur, Maus, Fenster. | `tools.py` |

---

## Funktionen

### Shell

| Funktion | Beschreibung |
| --- | --- |
| **Obere Suchleiste** | zentriertes schwebendes Feld. <kbd>Enter</kbd> sendet die Abfrage an den Assistenten; die Schaltflächen **AI** und **Ajan** öffnen die Panels direkt. |
| **Frei schwebende Fenster** | Jedes App öffnet sich in einem echten Fenster innerhalb der Shell: Titelleiste ziehen, über acht Griffe in der Größe ändern, Doppelklick auf den Titel zum Maximieren, Klick zum Vorrang bringen. Die Geometrie wird pro App gespeichert. |
| **Dock mit Anhefen** | Klick zum Öffnen/Minimieren, Rechtsklick zum Öffnen/Minimieren, Anheben/Lösen und Schließen. Angeheftete Apps überleben Neustarts. |
| **Desktop-Verknüpfungen** | Dateien, KI-Assistent, System-Agent, Browser, Notizen und Einstellungen. |
| **System-Widget** | Akku aus `/sys/class/power_supply`, WLAN-SSID über `nmcli`, TR/EN-Tastaturumschaltung und eine lokalisierte Uhr. |
| **Dunkles / helles Theme** | Glassmorphism in beide Richtungen, in den Einstellungen gespeichert. |
| **Echter Dateibrowser** | Verzeichnisse durchsuchen und Dateien mit der Standardanwendung des Desktops öffnen (`Gio.AppInfo`). |
| **Notizen** | Automatisch speichernder Notizblock unter `~/.config/glassai-desktop/notes.txt`. |
| **Browser** | WebKitGTK-Ansicht, wenn `gir1.2-webkit2-4.1` (oder 6.0) installiert ist; andernfalls ein klarer Fallback, der Links im Systembrowser öffnet. |

### KI-Engines

| Engine | Standard-Endpunkt / -Befehl | Hinweise |
| --- | --- | --- |
| **Magnitude** (Standard) | `http://127.0.0.1:10100/inference/v1` | Der lokale Inferenzserver der Magnitude-Desktop-App (`/chat/completions`, `/models`). OpenAI-kompatibel. |
| **Lokal, OpenAI-kompatibel** | `http://127.0.0.1:11434/v1` (Ollama) | LM Studio (`:1234/v1`), llama.cpp-Server (`:8080/v1`) und Ähnliches funktionieren ebenfalls. |
| **Remote-API** | `https://api.openai.com/v1` | Jeder OpenAI-kompatible Anbieter plus ein API-Schlüssel. |
| **Claude Code** | `claude -p --output-format json` | Verwendet deine angemeldete Claude Code CLI. |
| **OpenAI Codex** | `codex exec --skip-git-repo-check` | Verwendet deine angemeldete Codex CLI. |

Die drei HTTP-Engines können **MCP-Tool-Server** aufrufen. Voreinstellungen:

| Voreinstellung | Befehl | Zweck |
| --- | --- | --- |
| Claude Code | `claude mcp serve` | Die eigenen Tools von Claude Code über MCP |
| Codex | `codex mcp-server` | Der MCP-Server von Codex (vom Benutzer hinzugefügt; standardmäßig nicht aktiviert) |
| **GlassAI-Governance** | `glassai-agent mcp` | Das OS-Toolset, die Richtlinie, die Genehmigungen und das Audit — standardmäßig aktiviert |

### Agent auf Betriebssystemebene

| Fähigkeit | Werkzeuge |
| --- | --- |
| **Shell & Coding** | `run_command`, `search_text`, `find_files`, `read_file`, `write_file`, `copy_path`, `move_path`, `delete_path` |
| **Terminal & Prozesse** | `list_processes`, `systemd_status`, `service_control`, `journal_errors`, `kernel_errors` |
| **Hardware & Kernel** | `hardware_info`, `kernel_errors`, `disk_usage`, `package_info` |
| **Desktop-Steuerung** | `type_text`, `key_press`, `mouse_move`, `mouse_click`, `focus_window`, `open_path`, `list_windows`, `notify` |
| **Bildschirmverständnis** | `screenshot`, `ocr_image` (Tesseract), `screen_state` (Fenster + Screenshot + OCR-Text) |
| **Netzwerk** | `network_status`, `ping_host` |
| **Agent-Introspektion** | `audit_tail` |

---

## Sicherheitsmodell

Der Agent ist absichtlich mächtig, daher sind die Sicherheitsregeln explizit und im Code
durchgesetzt, nicht im Prompt.

1. **Risikoklassen** — jedes Werkzeug ist `read`, `write`, `execute`, `system` oder `destructive`. Shell-Befehle werden erneut gescannt: `sudo`, `shutdown`, `mkfs`, `dd of=/dev/…`, `curl | sh`, root `rm -rf` und Fork-Bomben eskalieren sofort.
2. **Pfadsandbox** — Schreib-, Verschiebe- und Löschvorgänge sind standardmäßig auf `~`, `/tmp` und `/var/tmp` beschränkt (konfigurierbar unter *Einstellungen → System-Agent*). Schwere Dateien (`/etc/shadow`, private SSH-Schlüssel, GPG-Schlüssel, Einstellungen mit API-Schlüsseln) sind niemals lesbar.
3. **Genehmigungen** — drei Modi: `auto` (Lesezugriffe und Sandbox-Schreibvorgänge laufen aus, Systemaktionen fragen nach), `ask` (nur Lesezugriffe laufen, alles andere fragt), `strict` (alles fragt). Im Desktop ist die Rückfrage ein modaler Dialog; auf der CLI eine Terminal-Eingabeaufforderung; der MCP-Server fragt auf `/dev/tty`, wenn er mit `GLASSAI_AGENT_APPROVER=tty` gestartet wurde, andernfalls werden unbeaufsichtigte Aufrufe verweigert.
4. **Dry-Run** — *Dry-Run* beantwortet, was der Agent *tun würde*, ohne das System zu berühren.
5. **Audit** — append-only JSONL unter `~/.local/state/glassai/audit.jsonl` (Modus `0600`), wobei Argumentfelder, die wie Geheimnisse aussehen, redigiert werden.

Einstellungen, die einen API-Schlüssel enthalten können, werden in
`~/.config/glassai-desktop/settings.json` mit dem Modus `0600` gespeichert. Der Schlüssel liegt
im Klartext vor und ist ausschließlich durch Dateiberechtigungen geschützt.

---

## Voraussetzungen

* Python 3.10+
* GTK 4 und Libadwaita mit GObject-Introspection-Bindings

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

`scripts/install-deps.sh` erledigt dies automatisch für apt, dnf, pacman und zypper.

**Wayland-Hinweis:** X11-Eingabewerkzeuge funktionieren unter Wayland nicht. Installiere `ydotool` (und aktiviere `ydotoold`); für Screenshots werden `grim` oder `gnome-screenshot` benötigt.

---

## Schnellstart

```bash
git clone https://github.com/smyrna-pergamum/glassai-linux-desktop.git
cd glassai-linux-desktop
./glassai_desktop.py
```

Die Shell öffnet sich als normales Fenster, sodass du sie in deiner aktuellen Sitzung ausprobieren kannst.
Verwende `GLASSAI_START_APP=agent ./glassai_desktop.py`, um zu Beginn ein bestimmtes Panel zu öffnen
(`files`, `ai`, `agent`, `browser`, `notes`, `settings`).

### Eine KI-Engine konfigurieren

Öffne **Einstellungen → KI-Engine**, wähle die Engine und drücke **Verbindung testen**.

* **Magnitude** — starte die Magnitude-Desktop-App und behalte die Standard-Basis-URL.
* **Ollama** — `ollama serve`, dann `http://127.0.0.1:11434/v1`.
* **API** — Basis-URL plus Schlüssel; drücke **Modelle**, um ein Modell auszuwählen.
* **Claude Code / Codex** — stelle sicher, dass die CLI installiert und angemeldet ist.

### Den System-Agenten verwenden

Öffne **Sistem Ajanı** (Gehirn-Symbol), gib ein Ziel ein und drücke **Run**:

* „Was füllt die Festplatte?“
* „Liste die Dateien in /tmp auf, die älter als 7 Tage sind“
* „Warum startet der SSH-Dienst nicht? Lies die Protokolle.“
* „Was steht auf dem Bildschirm? Fasse es mit OCR zusammen.“
* „Führe die Tests in diesem Verzeichnis aus und fasse die Fehler zusammen.“

Jeder riskante Schritt fragt zuerst um Genehmigung. **Denetim kaydı** zeigt, was ausgeführt wurde.

---

## Kommandozeile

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

Exit-Codes: `0` Erfolg, `1` Fehler oder verweigert, `2` Nutzungsfehler.

### Den Governance-Server an einen MCP-Client anbinden

```bash
# Claude Code
claude mcp add glassai-governance -- glassai-agent mcp

# Codex (if your CLI version supports mcp add)
codex mcp add glassai-governance -- glassai-agent mcp
```

Oder in einer JSON-Konfiguration:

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

Umgebungsvariablen für den MCP-Server:

| Variable | Werte | Bedeutung |
| --- | --- | --- |
| `GLASSAI_AGENT_APPROVER` | `deny` (Standard), `tty`, `allow` | Wie riskante Aufrufe genehmigt werden |
| `GLASSAI_AGENT_MODE` | `auto`, `ask`, `strict` | Überschreibt den Richtlinienmodus |
| `GLASSAI_CONFIG_DIR` | Pfad | Einstellungsverzeichnis |
| `GLASSAI_STATE_DIR` | Pfad | Audit-Log und Screenshots |

> Die OpenCode-Runtime läuft als externer Agent mit eigenen Berechtigungen. Ihre internen
> Tool-Aufrufe werden **nicht** von der Governance-Schicht von GlassAI abgefangen. Lass sie
> deaktiviert, wenn jede Aktion kontrolliert werden muss.

---

## Installation

```bash
sudo ./install.sh          # system-wide: /usr/local + /usr/share
./install.sh --user        # current user: ~/.local + ~/.config
sudo ./install.sh --deps   # also install distro packages
```

Der Installer:

1. kopiert das Paket `glassai/` und den Einstiegspunkt nach
   `/usr/local/lib/glassai-desktop/`,
2. installiert die Launcher `glassai-desktop` (GUI) und `glassai-agent` (CLI/MCP),
3. installiert den Sitzungs-Wrapper `glassai-session`,
4. fügt einen Anwendungsstarter, eine X11-Sitzung und einen Wayland-Sitzungseintrag hinzu,
5. fügt einen Autostart-Eintrag hinzu.

Entferne es mit `sudo ./uninstall.sh` (oder `--user`). Einstellungen und Audit-Logs bleiben erhalten.

---

## Anmeldesitzung

Melde dich ab und wähle **GlassAI Desktop** in GDM, LightDM oder SDDM.

* **X11:** funktioniert direkt — der X-Server plus diese Shell ist eine vollständige Sitzung.
* **Wayland:** Eine Wayland-Sitzung benötigt einen Compositor. Der Wrapper `glassai-session`
  erkennt dies und startet die Shell in `cage` (einem Kiosk-Compositor), mit `sway` als Fallback, falls verfügbar:

  ```bash
  sudo apt install cage     # Debian/Ubuntu
  sudo dnf install cage     # Fedora
  sudo pacman -S cage       # Arch
```

  Ohne `cage` oder `sway` beendet sich die Wayland-Sitzung mit einer Erklärung. Du kannst
  `glassai-desktop` jederzeit in deiner bestehenden GNOME/KDE/Wayland-Sitzung als normales
  Fenster oder Autostart-App ausführen.

> Eine nackte Sitzung hat keinen Fenstermanager, daher gibt es kein System-Tray und kein
> Alt-Tab. Halte eine zweite TTY (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>F3</kbd>) bereit, bis du
> dich damit wohlfühlst.

---

## Bedienung

| Aktion | Ergebnis |
| --- | --- |
| Fenster-Titelleiste ziehen | Bewegt das Fenster innerhalb der Shell |
| Größenänderungsgriffe (Kanten/Ecken) | Größe aus 8 Richtungen ändern; Minimum 360×240 |
| Doppelklick auf die Titelleiste | Maximieren / Wiederherstellen |
| `—` / `▢` / `✕` | Minimieren / Maximieren / Schließen |
| Linksklick auf ein Dock-Symbol | Öffnen oder minimieren, wenn geöffnet |
| Rechtsklick auf ein Dock-Symbol | Öffnen/Minimieren · Anheben/Lösen · Schließen |
| <kbd>Enter</kbd> in der oberen Suchleiste | Sendet die Abfrage an den Assistenten |
| Sprachschaltfläche (unten rechts) | Umschalten TR ↔ EN (`setxkbmap` oder GNOME-Eingabequellen unter Wayland) |

---

## Projektstruktur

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

### Konfiguration und Zustand

| Pfad | Zweck |
| --- | --- |
| `~/.config/glassai-desktop/settings.json` | Design, Sprache, angeheftete Apps, Fenstergeometrie, KI-Engines, MCP-Server, Agent-Richtlinie (Modus `0600`) |
| `~/.config/glassai-desktop/notes.txt` | Notizen-Panel |
| `~/.local/state/glassai/audit.jsonl` | append-only Audit-Trail (Modus `0600`) |
| `~/.local/state/glassai/screenshots/` | Screenshots, die der Agent aufgenommen hat |

---

## Tests

Die Test-Suite deckt die Nicht-GUI-Logik ab: Zusammenführen und Speichern von Einstellungen, MCP-Framing,
Parsen der Provider-Ausgabe, Richtlinienentscheidungen, Governance, den Orchestrator-Graphen, den
MCP-Server und die Tool-Handler (mit einem Fake-Prozess-Runner).

```bash
python3 -m pytest -q
python3 -m compileall glassai glassai_desktop.py
```

### GTK-Smoke-Test

`scripts/gtk-smoke.sh` startet die Shell unter Xvfb mit einem Wegwerf-`HOME`, einem
Einstellungs- und einem Zustandsverzeichnis, wartet ein paar Sekunden und macht einen
Screenshot. Es scheitert bei Tracebacks oder GTK/Adw-Criticals.

```bash
sudo apt install -y xvfb xauth imagemagick   # Debian/Ubuntu
./scripts/gtk-smoke.sh /tmp/glassai-shell.png
```

Behalte das App-Log bei `KEEP_LOG=1 ./scripts/gtk-smoke.sh …`; öffne stattdessen ein
bestimmtes Panel mit `GLASSAI_START_APP=agent ./scripts/gtk-smoke.sh …`.

---

## Einschränkungen

* **GUI-Verifikation:** Die GTK-App wird unter Xvfb headless betrieben (`scripts/gtk-smoke.sh` in Docker/CI)
  und byte-kompiliert, sodass sie beim Start unter Linux nicht abstürzt. Echte Eingaben auf physischer
  Hardware werden weiterhin außerhalb der CI getestet.
* **Wayland-Desktop-Steuerung:** GNOME Wayland bietet keine generische Fensterliste oder globale
  Eingabe-API. Verwende `ydotool` + `grim` (oder Sway mit `swaymsg`).
* **Bildschirmverständnis** besteht aus Screenshot und Tesseract-OCR. Ein Modell mit visueller
  Fähigkeit kann auf den gespeicherten Screenshot-Pfad verweisen, aber noch kein gebündeltes Modell
  tut das automatisch.
* **OpenCode-Runtime** ist optional und liegt außerhalb der Governance-Sandbox.
* **Magnitude** muss laufen und seine lokale API bereitstellen; GlassAI bündelt es nicht.
* **Übersetzungen:** Die README wird auf Englisch, Deutsch und Türkisch gepflegt; der Text der
  Anwendung ist Türkisch.

---

## Web-Prototyp

`web-prototype/` enthält weiterhin das ursprüngliche HTML/Tailwind-Design, von dem diese Shell
ihren Ursprung nahm. Die Bilder unten sind Darstellungen dieses Prototyps, keine Screenshots der
GTK-App.

* `web-prototype/index.html` — Dateien-Fenster, Verknüpfungen, Dock, System-Widget
* `web-prototype/index-v2.html` — dieselbe Shell mit dem KI-Assistenten-Panel

![Files window design preview](docs/screenshots/preview-files-glass.jpg)

![AI assistant design preview](docs/screenshots/preview-ai-assistant.jpg)

---

## Mitwirken

Issues und Pull Requests sind willkommen. Behalte die Abhängigkeitsmenge auf GTK4/Libadwaita,
führe `pytest` aus und teste mindestens einmal mit `GLASSAI_SESSION=1 ./glassai_desktop.py`.

## Lizenz

[MIT](LICENSE)
