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

> **Stand 0.7.1.** Zwei Downloads: eine fertige ISO auf Linux-Mint-Basis und das Desktop-deb (siehe Download). **0.7.0:** Mehrere Tastaturbelegungen gleichzeitig, Windows-Programme über Wine und Tabs im Systemagenten (jeder Tab eine eigene Aufgabe). **0.6.0:** Der Systemagent ist jetzt OpenCode mit eingebautem Qwen3-Modell (siehe unten). **0.5.0:** Acht Systemwerkzeuge sind dazugekommen. **0.4.0:** Die Shell wurde von GTK4 auf Electron umgeschrieben, weil GTK-CSS
> kein `backdrop-filter` kann. Der Python-Agent (Richtlinie, Freigaben, Audit,
> Werkzeuge) bleibt erhalten und ist über eine JSON-Lines-Brücke angebunden.

---

## Download

GlassAI gibt es in zwei Formen. Beide liegen auf der [Release-Seite](https://github.com/smyrna-pergamum/glassai-linux-desktop/releases/latest).

| | Was Sie bekommen | Dateien | Für |
|---|---|---|---|
| **1. Fertiges System (ISO)** | Linux Mint 22.3 XFCE mit installiertem GlassAI als Standardsitzung. Startet live vom USB-Stick; der Mint-Installer bringt es auf die Festplatte. | `GlassAI-Desktop-0.7.1-Mint-22.3-XFCE-amd64.iso.part0`, `.part1`, `.part2`, `.sha256`, `join-iso.cmd` / `join-iso.sh` (zusammen etwa 4 GB) | Ein neuer oder freier PC, oder eine VM |
| **2. Nur der Desktop (.deb)** | Die GlassAI-Sitzung für das Linux, das Sie schon nutzen (Ubuntu 24.04, Mint 22, Debian 12/13). Auf dem Anmeldebildschirm „GlassAI“ wählen. | `GlassAI-Desktop-0.7.1-amd64.deb` (1,3 GB, mit Qwen3-Modell) | Ihr jetziges System |

**Fertiges System als eine Datei.** Die ganze ISO in einem Download (4,15 GB):
[GlassAI-Desktop-0.7.1-Mint-22.3-XFCE-amd64.iso](https://huggingface.co/datasets/DavidSAkbulut/glassai-desktop/resolve/main/GlassAI-Desktop-0.7.1-Mint-22.3-XFCE-amd64.iso) auf [Hugging Face](https://huggingface.co/datasets/DavidSAkbulut/glassai-desktop).
Die SHA-256 steht dort und in der `.sha256`-Datei des Releases.

**Fertiges System.** GitHub erlaubt höchstens 2 GB pro Datei, deshalb ist die ISO in
Teile geteilt. Teile, `.sha256`-Datei und Zusammenfüge-Skript in einen Ordner legen,
dann `join-iso.cmd` (Windows, Doppelklick) oder `sh join-iso.sh` (Linux, macOS)
ausführen. Das Skript fügt die Teile zusammen und prüft die Prüfsumme. Die ISO mit
Rufus, balenaEtcher oder Ventoy auf einen USB-Stick schreiben und den PC davon starten.
Die Live-Sitzung öffnet GlassAI; zum Installieren im Startmenü **Install GlassAI Desktop**
ausführen. Der Live-Benutzer heißt `mint` und hat kein Passwort. Wine ist nicht auf
der ISO: Die App „Windows-Programme“ installiert es bei Bedarf.

**Nur der Desktop.** Siehe [Installation](#installation).

Die ISO baut [`.github/workflows/mint-iso.yml`](.github/workflows/mint-iso.yml) aus der
offiziellen Mint-ISO (Prüfsumme geprüft) und dem deb des Releases. Selbst bauen:
`sudo scripts/iso/build-mint-iso.sh linuxmint-22.3-xfce-64bit.iso GlassAI-Desktop-0.7.1-amd64.deb GlassAI.iso`
(braucht `xorriso`, `squashfs-tools` und etwa 25 GB freien Platz).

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
  Lautstärke, Tastaturbelegung (mehrere, siehe unten), Akku und Uhr. Startmenü mit **allen installierten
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

## Systemagent und eingebautes Modell

Der **Systemagent** ist [OpenCode](https://opencode.ai), eingebettet in GlassAI.
GlassAI startet `opencode serve` im Hintergrund und zeigt die Sitzung im
eigenen Glasfenster. Einzige Einstellung ist das **Modell**, ein Menü in der
Titelleiste des Fensters.

* **Qwen3 1.7B** (Q4_K_M, 1,1 GB) wird mit GlassAI ausgeliefert und läuft auf
  dem mitgelieferten llama.cpp-`llama-server` (CPU), ohne Internet. Auch die
  „lokale" Engine des KI-Assistenten nutzt es.
* **Weitere Modelle:** GGUF-Dateien aus **KI-Assistent → Modelle** und Modelle
  in Ollama erscheinen im selben Menü, ein API-Modell aus den
  Assistenteneinstellungen, sobald es einen Schlüssel hat.
* Bevor der Agent eine Datei ändert, einen Befehl ausführt oder eine Webseite
  abruft, fragt er im Fenster: *Einmal erlauben*, *Immer erlauben* oder *Ablehnen*.

Das Modell braucht etwa 2 GB RAM. Auf der CPU ist ein 1.7B-Modell für lange
Programmieraufgaben langsam; für echte Arbeit ein größeres GGUF oder ein
API-Modell wählen. OpenCode, `llama-server` und das Modell liegen nicht in git;
`npm run dist` lädt sie nach `vendor/` (`scripts/fetch-vendor.js`, Versionen und
SHA-256 festgelegt).

---

## Tastaturbelegungen und Windows-Programme

**Tastaturbelegungen.** Unter Einstellungen → Klavye lassen sich bis zu vier XKB-Belegungen
(jede Belegung und Variante aus `/usr/share/X11/xkb/rules/evdev.lst`) und das
Umschaltkürzel wählen: Alt+Shift, Strg+Shift, Super+Leertaste, Feststelltaste oder beide
Shift-Tasten. Das Panel zeigt die aktive Belegung; Klick wechselt zur nächsten,
Rechtsklick öffnet die Liste. Darunter arbeitet XKB (`setxkbmap`); ein kleiner Beobachter
(`glassai/xkbgroup.py`, libX11 über ctypes) hält Anzeige und Bildschirmtastatur aktuell.

**Windows-Programme (Wine).** Das deb empfiehlt `wine` und `winetricks`, `apt install`
installiert sie mit (mit 32-Bit-Teil etwa 1,5 GB; ohne: `apt install ./GlassAI-Desktop-0.7.1-amd64.deb wine- winetricks-`). Die App *Windows Uygulamaları* startet `.exe`/`.msi`-Dateien, listet
die installierten Programme (auch im Startmenü) und öffnet die Wine-Werkzeuge (winecfg,
Deinstallation, Explorer, regedit, Taskmanager, winetricks, „alle beenden“). Ein
Doppelklick auf eine `.exe` in Dateien öffnet sie in Wine. Nicht jedes Programm läuft
unter Wine (appdb.winehq.org); 32-Bit-Programme brauchen `wine32` (i386).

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
sudo apt install ./GlassAI-Desktop-0.7.1-amd64.deb
```

**Abmelden → Benutzer anklicken → Zahnrad unten rechts → „GlassAI“ → anmelden.**

Ohne Installation (App-Modus in der aktuellen Sitzung):
`./GlassAI-Desktop-0.7.1-x86_64.AppImage`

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

Das Skript legt die VM `GlassAI-Mint` an (halber Arbeitsspeicher des PCs, höchstens 8 GB, halbe CPU-Zahl, 3D-Beschleunigung, wenn Hyper-V aus ist, NAT mit
`--nat-localhostreachable1 on`). Es stellt `release` unter `http://10.0.2.2:8765`
bereit und tippt die Installationsbefehle in die Live-Sitzung. Danach startet LightDM
direkt in die Sitzung **GlassAI**. Nach dem Ausschalten ist das Live-System weg.

Für eine dauerhafte Ubuntu-24.04-VM gibt es weiterhin `scripts/vm/create-vm.ps1` und
`scripts/vm/install-glassai.ps1`. Der Ubuntu-Installer kann im letzten Schritt hinter
einem Fehlerbericht-Dialog hängen bleiben; dann ist der Mint-Weg einfacher.

Die Unschärfe von picom braucht 3D-Beschleunigung. **Ist Hyper-V aktiv (WSL, Windows
Sandbox…)**, läuft VirtualBox auf Hyper-V, und eine VM mit 3D und Fenster hängt beim
Start. Das Skript erkennt das und schaltet 3D ab. Die Sitzung sieht dann Software-OpenGL
(llvmpipe) und wechselt in den **leichten Modus**: picom mit `xrender`, keine Unschärfe,
fast deckendes Glas, die VM bleibt flüssig. Für den vollen Glaslook Hyper-V abschalten
und `mint-live-test.ps1 -Accel3D on` starten (`-Accel3D off` erzwingt den leichten
Modus). Auf echter Hardware mit GPU läuft GlassAI immer mit Unschärfe.

---

## Aus dem Quellcode bauen

```bash
npm install && npm start      # App-Modus
npm test && python3 -m pytest # Tests
npm run dist                  # AppImage + deb (unter Linux)
```

## Lizenz

MIT, siehe [LICENSE](LICENSE).
