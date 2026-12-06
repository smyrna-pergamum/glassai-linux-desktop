# GlassAI Desktop

**Eine Glassmorphism-Desktop-Shell für Linux — geschrieben in Python mit GTK4 und Libadwaita.**

[English](README.md) · [Deutsch](README.de.md) · [Türkçe](README.tr.md)

![GlassAI Desktop Vorschau](docs/screenshots/preview-desktop.jpg)

GlassAI Desktop macht aus einem Design-Prototyp eine echte Linux-Fenster-Shell: eine
schwebende Suchleiste oben, Desktop-Verknüpfungen links, ein Dock mit AUTO-KI-Assistent
unten und ein rahmenloses System-Widget (WLAN, Sprache, Akku, Uhr) unten rechts — alles
mit GTK4 aufgebaut und über ein Glassmorphism-Stylesheet gezeichnet.

> **Status:** früher Prototyp (`0.1.0`). Es ist eine *Shell-Oberfläche*, kein Compositor.
> Der Assistenten-Chat ist ein lokaler Platzhalter und ruft noch keinen KI-Dienst auf.

---

## Funktionen

| Funktion | Beschreibung |
| --- | --- |
| **Obere Suchleiste** | Zentriertes, schwebendes Suchfeld. Text eingeben und <kbd>Enter</kbd> drücken, um die Anfrage an das KI-Panel zu übergeben. |
| **Desktop-Verknüpfungen** | Dateien, KI-Assistent, Browser, Notizen und Einstellungen am linken Rand. |
| **Mehrfenster-Fläche** | App-Fenster öffnen sich mit eigener Titelleiste (minimieren / schließen) auf der Desktop-Fläche. |
| **Dock mit Anheften** | Klick öffnet oder minimiert eine App; Rechtsklick für *öffnen / minimieren*, *anheften / lösen* und *schließen*. Angeheftete Apps bleiben nach einem Neustart erhalten. |
| **AUTO-KI-Assistent** | Ein eigener Gradient-Knopf im Dock sowie ein Chat-Fenster mit Nutzer- und KI-Sprechblasen. |
| **Adaptives System-Widget** | Rahmenloses Widget in der Ecke: WLAN, Tastatursprache (TR/EN), Akkustand und Uhr/Datum. Weiß auf dunklem, schwarz auf hellem Hintergrund. |
| **Dunkles / helles Theme** | Umschaltbar im Einstellungsfenster; die Auswahl wird gespeichert. |
| **Dauerhafter Zustand** | Theme, Sprache und angeheftete Apps liegen in `~/.config/glassai-desktop/state.json`. |
| **Live-Systemdaten** | Der Akkustand wird aus `/sys/class/power_supply` gelesen; der Sprachknopf steuert unter X11 `setxkbmap`. |

---

## Voraussetzungen

* Python 3.10 oder neuer
* GTK 4 und Libadwaita inklusive GObject-Introspection-Bindings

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

## Schnellstart

```bash
git clone https://github.com/smyrna-pergamum/glassai-linux-desktop.git
cd glassai-linux-desktop
chmod +x glassai_desktop.py
./glassai_desktop.py
```

Die Shell öffnet sich als normales, skalierbares Fenster — du kannst sie also in der
aktuellen Desktop-Sitzung testen, ohne dich abzumelden.

### Sitzungsmodus (Vollbild)

```bash
GLASSAI_SESSION=1 ./glassai_desktop.py
```

In diesem Modus geht das Fenster in den Vollbildmodus und bedeckt den Bildschirm — so
wird es über einen Sitzungseintrag im Anmeldebildschirm gestartet.

---

## Installation

```bash
sudo ./install.sh          # systemweit: /usr/local/bin + /usr/share
./install.sh --user        # nur für den aktuellen Benutzer: ~/.local/share
```

Der Installer:

1. kopiert die Shell nach `/usr/local/bin/glassai-desktop`,
2. legt einen Anwendungsstarter an (`glassai.desktop`),
3. legt einen **X11-Sitzungseintrag** in `/usr/share/xsessions/glassai.desktop` an,
4. legt einen **Wayland-Sitzungseintrag** in `/usr/share/wayland-sessions/glassai.desktop` an,
5. legt einen Autostart-Eintrag in `/etc/xdg/autostart/` an.

Alles wieder entfernen:

```bash
sudo ./uninstall.sh        # oder ./uninstall.sh --user
```

Deine Einstellungen in `~/.config/glassai-desktop` bleiben erhalten.

---

## Als Anmelde-Sitzung verwenden

Nach der Installation abmelden und im Anmeldebildschirm **GlassAI Desktop** wählen
(GDM, LightDM, SDDM — jeder Display-Manager, der `xsessions` liest).

### Sitzung manuell anlegen

Wenn du es lieber von Hand einrichtest, Skript kopieren und Sitzungsdatei erstellen:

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

Dieselbe Datei kann nach `/usr/share/wayland-sessions/` gelegt werden — lies aber
zuerst den Hinweis unten.

> **X11:** funktioniert sofort — der X-Server plus diese Shell ergibt eine vollständige Sitzung.
>
> **Wayland:** Eine Wayland-*Sitzung* braucht einen eigenen Compositor; eine
> GTK4-Anwendung kann das nicht leisten. Unter Wayland startest du GlassAI Desktop
> **innerhalb eines vorhandenen Compositors** (als Autostart-Anwendung oder mit
> `GLASSAI_SESSION=1 glassai-desktop` in einer verschachtelten Sitzung). Der
> Wayland-Sitzungseintrag wird nur zu Experimentierzwecken installiert.

> **Achtung:** Eine nackte Sitzung hat keinen Fenstermanager — also kein System-Tray,
> kein Alt-Tab und keinen Abmelde-Dialog. Halte ein zweites TTY bereit
> (z. B. <kbd>Strg</kbd>+<kbd>Alt</kbd>+<kbd>F3</kbd>), bis du dich damit wohlfühlst.

---

## Bedienung

| Aktion | Ergebnis |
| --- | --- |
| Linksklick auf ein Dock-Symbol | Fenster öffnen bzw. minimieren, wenn es schon offen ist |
| Rechtsklick auf ein Dock-Symbol | Kontextmenü: öffnen / minimieren · anheften / lösen · schließen |
| <kbd>Enter</kbd> in der oberen Suchleiste | Anfrage an das KI-Assistenten-Panel senden |
| `—` / `✕` in der Titelleiste | Dieses Fenster minimieren / schließen |
| Sprachknopf (unten rechts) | Tastaturlayout TR ↔ EN umschalten (`setxkbmap`) |
| Einstellungen → Theme-Knopf | Zwischen dunklem und hellem Glassmorphism wechseln |

---

## Projektstruktur

```
glassai-linux-desktop/
├── glassai_desktop.py              # die komplette Shell (GTK4 + Libadwaita)
├── install.sh / uninstall.sh       # installieren, Sitzungen registrieren, entfernen
├── data/
│   ├── glassai.desktop             # Anwendungsstarter
│   └── glassai-session.desktop     # Anmelde-Sitzungseintrag
├── web-prototype/
│   ├── index.html                  # ursprünglicher HTML/Tailwind-Prototyp
│   └── index-v2.html               # Variante mit KI-Assistenten-Panel
├── docs/screenshots/               # Vorschaubilder für dieses README
└── README.md · README.de.md · README.tr.md
```

### Konfiguration

| Pfad | Zweck |
| --- | --- |
| `~/.config/glassai-desktop/state.json` | Theme (`dark_theme`), Sprache (`lang`), angeheftete Apps |

Datei löschen, um die Shell auf die Standardwerte zurückzusetzen.

---

## Web-Prototyp

Der Ordner `web-prototype/` enthält den ursprünglichen HTML/Tailwind-Entwurf, auf dem
diese GTK4-Shell basiert. Öffne eine der Dateien im Browser, um das Design zu vergleichen:

* `web-prototype/index.html` – Dateien-Fenster, Verknüpfungen, Dock, System-Widget
* `web-prototype/index-v2.html` – dieselbe Shell mit KI-Assistenten-Panel

![Dateien-Fenster Vorschau](docs/screenshots/preview-files-glass.jpg)

![KI-Assistent Vorschau](docs/screenshots/preview-ai-assistant.jpg)

---

## Grenzen / Roadmap

* Der KI-Assistent ist ein **lokaler Platzhalter** — Antworten entstehen im Prozess,
  ohne API-Schlüssel und ohne Netzwerk. Ein echtes Backend (OpenAI, Ollama, lokales LLM)
  ist der nächste Schritt.
* Fenster lassen sich noch nicht frei ziehen oder skalieren; sie stapeln sich in einer
  zentrierten Fläche.
* Der Layout-Wechsel nutzt `setxkbmap` (X11). Unter Wayland ändert sich nur die Anzeige.
* Ein Wayland-Sitzungseintrag wird installiert, aber eine echte Wayland-Shell braucht
  einen Compositor.

Geplant: verschiebbare Fenster, ein echtes KI-Backend, Suchergebnisse in der oberen
Leiste und `wlr`-freundlicher Sprachwechsel.

---

## Mitmachen

Issues und Pull Requests sind willkommen. Bitte nur die GTK4/Libadwaita-Abhängigkeiten
verwenden und mindestens einmal mit `GLASSAI_SESSION=1 ./glassai_desktop.py` testen.

## Lizenz

[MIT](LICENSE)
