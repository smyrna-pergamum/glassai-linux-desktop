# GlassAI Desktop

**Eine Glassmorphism-Desktopumgebung für Linux mit lokalem KI-Assistenten und kontrolliertem Systemagenten.**

[English](README.md) · [Deutsch](README.de.md) · [Türkçe](README.tr.md)

![GlassAI-Sitzung: Openbox + picom + Electron-Shell](docs/screenshots/session.png)

*Aus echten Aufnahmen der einzelnen Fenster zusammengesetzt; die Unschärfe von picom ist darin nicht zu sehen.*

GlassAI ist eine Desktopumgebung, die man im Anmeldebildschirm neben GNOME, KDE oder
XFCE auswählt. Sie bringt Desktop, Dock-Panel, obere Suchleiste, Startmenü und
eigene Apps mit: KI-Assistent, Dateien, Systemagent, Notizen, Einstellungen. Die
Fenster aller anderen Linux-Programme verwaltet sie ebenfalls.

Die Oberfläche entspricht den HTML-Prototypen in [`web-prototype/`](web-prototype/).
Sie läuft auf Electron, daher funktionieren CSS-`backdrop-filter` und echter
Glaseffekt. Der Compositor **picom** macht alles hinter einem Fenster unscharf.

> **Stand 0.5.0.** Acht Systemwerkzeuge sind dazugekommen (siehe unten). **0.4.0:** Die Shell wurde von GTK4 auf Electron umgeschrieben, weil GTK-CSS
> kein `backdrop-filter` kann. Der Python-Agent (Richtlinie, Freigaben, Audit,
> Werkzeuge) bleibt erhalten und ist über eine JSON-Lines-Brücke angebunden.

---

## Screenshots

| | |
| --- | --- |
| ![KI-Assistent](docs/screenshots/ai-assistant.png) | ![Modelle](docs/screenshots/ai-models.png) |
| *KI-Assistent mit Roboter-Avatar* | *Modelle: Empfehlungen, Ollama / llama.cpp, Hugging-Face-Suche* |
| ![Chat mit HUD-Avatar](docs/screenshots/ai-chat-hud.png) | ![Dateien](docs/screenshots/files.png) |
| *Antwort eines lokalen Modells (qwen3.5:4b), HUD-Avatar* | *Dateien: Schnellzugriff, Favoriten, zuletzt verwendet* |

---

## Architektur

```
Anmeldebildschirm (GDM / LightDM / SDDM)  →  X11-Sitzung „GlassAI“
└─ glassai-session
   ├─ openbox        Fenstermanager: Rahmen fremder Apps, Panel-Ränder, Tastenkürzel
   ├─ picom          Compositor: Unschärfe hinter transparenten Fenstern, runde Ecken, Schatten
   └─ glassai-desktop --session   (Electron)
      ├─ Desktop-Ebene, Dock-Panel, obere Leiste, Popups (Startmenü, Suche, Schnelleinstellungen)
      ├─ Apps: KI-Assistent · Dateien · Systemagent · Notizen · Einstellungen
      ├─ KI-Engine (OpenAI-kompatibles Streaming + MCP / Claude Code / Codex CLI)
      ├─ Modellverwaltung (Hugging Face, Ollama, llama.cpp-Server)
      └─ Agent-Brücke → python3 -m glassai.agent.bridge
```

---

## Funktionen

* **Desktop:** Hintergrund des Prototyps, Verknüpfungen, Kontextmenü. Dock mit
  Start, KI-Kugel, GlassAI-Apps und **Fenstern aller anderen Programme**, dazu WLAN,
  Lautstärke, Tastatur (TR/EN), Akku und Uhr. Startmenü mit **allen installierten
  Programmen**, Sperren, Ruhezustand, Abmelden, Neustart und Ausschalten. Dunkles und
  helles Glas-Theme.
* **KI-Assistent:**
  * Dreispaltiges Layout des Prototyps, **Avatar Roboter oder HUD** (kein „Auto“-Modus)
  * Streaming-Antworten
  * Engines: lokal (Ollama / llama.cpp / LM Studio), Magnitude, OpenAI-kompatible
    APIs, Claude Code, Codex, alle **im Assistenten** einzustellen und zu testen
  * Schalter **Denkmodus**
* **Modelle:** **beliebiges GGUF-Modell von Hugging Face** oder **empfohlene Modelle**
  (Qwen 3.5, Llama 3.2, Phi-4 mini, Gemma 4, türkische Modelle) herunterladen, über
  Ollama oder als GGUF für llama.cpp (fortsetzbar), dann mit einem Klick verwenden.
* **Systemagent:**
  * Richtlinie, Freigabedialog, Probelauf und Audit-Log
  * 30+ Werkzeuge
  * auch als `glassai-agent` CLI und MCP-Server

---

## Systemwerkzeuge

Acht Werkzeuge desselben Autors gehören zu GlassAI. Es sind Portierungen der
Windows/Tauri-Apps von smyrna-pergamum mit Linux-Backends. Jedes öffnet sich im
Glasrahmen von GlassAI und steht im Startmenü unter **Sistem Araçları**.

| Werkzeug | Was es unter Linux tut |
| --- | --- |
| **Muster** | Task-Manager: Prozesse, Leistung, Autostart (XDG), Benutzer, systemd-Dienste |
| **Binnacle** | Ressourcenmanager: CPU/Speicher/Datenträger/Netz/GPU, lokale KI-Server (Ollama, llama.cpp, LM Studio), Prozess-Explorer, Diagnose |
| **NAVARCH** | Systemeigenschaften: Hardware, Software, Sicherheitsprüfungen, Datenträger, Dienste, Ereignisse, Kernelparameter |
| **Bosun** | Geräte-Manager: sysfs-Gerätebaum (PCI, USB, ACPI), Treiber, Treiber lösen/binden, PCI-Neuscan |
| **Bridge** | Computerverwaltung: Dienste, Journal, Timer/Cron, Datenträger, Benutzer, Netzwerk, Firewall, Software, Energie, Speicheranalyse |
| **Logbook** | Einstellungseditor für dconf/GSettings und die GlassAI-Einstellungen, mit Sicherung, Wiederherstellung und Audit-Log |
| **SPINNAKER** | Themen-Studio: 68 Themen und Hintergrundgeneratoren; ein Thema setzt GlassAI-Hintergrund, Akzentfarbe und den GTK-Hell/Dunkel-Modus |
| **Heliograph** | Bildschirmtastatur, die nie den Fokus nimmt; die Beschriftung folgt dem xkb-Layout (TR/US/DE…), Eingabe über XTest |

Änderungen, die Root brauchen (fremden Prozess beenden, Dienst stoppen, Treiber
lösen), laufen über **polkit** (`pkexec`), werden in der App vorher bestätigt und
im Audit-Log des Werkzeugs festgehalten. Die Quellen liegen in [`tools/`](tools/)
(Oberflächen) und [`electron/tools/`](electron/tools/) (Linux-Backends);
`npm run build:tools` baut sie.

---

## Installation

```bash
sudo apt install ./GlassAI-Desktop-0.5.0-amd64.deb
```

**Abmelden → Benutzer anklicken → Zahnrad unten rechts → „GlassAI“ → anmelden.**

Ohne Installation (App-Modus in der aktuellen Sitzung):
`./GlassAI-Desktop-0.5.0-x86_64.AppImage`

Lokales Modell: `curl -fsSL https://ollama.com/install.sh | sh`, dann
**KI-Assistent → Modeller → İndir → Kullan**.

---

## In VirtualBox testen (Windows)

Am schnellsten geht es mit dem **Live-ISO von Linux Mint 22.3 XFCE** (2,9 GB). Auf
eine virtuelle Platte wird nichts installiert, ein Passwort ist nicht nötig:

```powershell
# Linux Mint 22.3 XFCE: https://linuxmint.com/download.php
npm run dist   # oder ein veröffentlichtes .deb nach release\ kopieren
.\scripts\vm\mint-live-test.ps1 -Iso "$HOME\Downloads\linuxmint-22.3-xfce-64bit.iso"
```

Oder **`scripts/vm/GlassAI-Mint-Test.cmd`** doppelklicken: Beim ersten Mal wird das ISO geladen (SHA-256 geprüft), den Rest erledigt das Skript.

Das Skript legt die VM `GlassAI-Mint` an (4 GB RAM, 4 CPUs, 3D-Beschleunigung, NAT mit
`--nat-localhostreachable1 on`). Es stellt `release` unter `http://10.0.2.2:8765`
bereit und tippt die Installationsbefehle in die Live-Sitzung. Danach startet LightDM
direkt in die Sitzung **GlassAI**. Nach dem Ausschalten ist das Live-System weg.

Für eine dauerhafte Ubuntu-24.04-VM gibt es weiterhin `scripts/vm/create-vm.ps1` und
`scripts/vm/install-glassai.ps1`. Der Ubuntu-Installer kann im letzten Schritt hinter
einem Fehlerbericht-Dialog hängen bleiben; dann ist der Mint-Weg einfacher.

Die Unschärfe von picom braucht 3D-Beschleunigung. Ohne sie wechselt die Sitzung zu
`xrender`: weiter durchscheinend, aber ohne Unschärfe. Ruckelt die Grafik, in
`~/.profile` die Zeile `export GLASSAI_SOFTWARE=1` ergänzen.

---

## Aus dem Quellcode bauen

```bash
npm install && npm start      # App-Modus
npm test && python3 -m pytest # Tests
npm run dist                  # AppImage + deb (unter Linux)
```

## Lizenz

MIT, siehe [LICENSE](LICENSE).
