# GlassAI Desktop

**Linux için, işletim sistemi düzeyinde bir yapay zekâ ajanına sahip glassmorphism masaüstü kabuğu — Python, GTK4 ve Libadwaita.**

[English](README.md) · [Deutsch](README.de.md) · [Türkçe](README.tr.md)

![GlassAI Desktop kabuğu Xvfb altında çalıştırılıyor](docs/screenshots/gtk-shell-xvfb.png)

**GlassAI Desktop Xvfb altında çalışır — gerçek GTK4 yakalama.**

GlassAI Desktop gerçek bir GTK4 kabuğudur: yüzen bir arama çubuğu, masaüstü kısayolları,
kabuk içi bir tuval üzerinde serbestçe sürüklenip boyutlandırılabilen pencereler, bir dock,
çerçevesiz bir sistem bileşeni — ve gerçekten bir modele konuşan bir yapay zekâ asistanı.

Bunun üzerine, makineyi inceleyip yönetebilen ve yönetişim altında çalışan bir **sistem ajanı**
gelir: komut çalıştırma, dosya okuma ve yazma, klavye ve fare denetimi, ekran görüntüsü alma ve
OCR, servisleri, çekirdek günlüklerini, donanımı ve paketleri inceleme.

> **Durum 0.3.0.** Yapay zekâ motorları ve ajan arac seti gerçek servisleri ve gerçek sistem
> araçlarını çağırır. Kabuk Xvfb ortamında başı çekmeden çalışılır; aşağıdaki ekran
> görüntüleri **GTK4 uygulamasının gerçek ekran görüntüleridir**. Bu dosyanın altındaki
> web prototip önizlemeleri orijinal HTML prototipinin tasarım renderleridir.

---

## Ekran görüntüleri

![GlassAI Desktop kabuğu Xvfb altında çalıştırılıyor](docs/screenshots/gtk-shell-xvfb.png)

*Gerçek GTK4 renderi, `scripts/gtk-smoke.sh` tarafından (Xvfb + cairo yazılım renderlemesi)
ile yakalanıyor: dosya tarayıcısı, dock ve sistem bileşeni.*

![Sistem ajanı paneli](docs/screenshots/gtk-agent-xvfb.png)

*Yönetişim altındaki sistem ajanı: politika rozeti, hedef alanı, dry-run anahtarı ve adım
günlüğü.*

---

## Mimari

Ajan, dört açık katman olarak inşa edilmiştir. Her katman tek başına kullanılabilir.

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

| Katman | Ne yapar | Nerede |
| --- | --- | --- |
| **Ajan çalışma zamanı** | Daha büyük kodlama görevlerini `opencode run`'a devreder. İsteğe bağlıdır ve varsayılan olarak kapalıdır. | `runtime.py` |
| **Ajan orkestratörü** | Bir durum grafiği: planlayıcı tek bir araç çağrısı seçer, grafik onu yürütür, gözlem planlayıcıya geri döner. Kuruluysa gerçek `langgraph` paketini, aksi halde aynı API'ye sahip bağımlılıksız bir çalıştırıcıyı kullanır. | `orchestrator.py`, `graph.py` |
| **Yönetişim motoru** | Her çağrı risk derecesine göre sınıflandırılır, yol korumalı alanıyla karşılaştırılır, onaylanır (otomatik / terminal / GUI iletişim kutusu / reddedilir), yürütülür ve denetim kaydına yazılır. Aynı zamanda bir **MCP sunucudur**, böylece harici istemciler de aynı garantileri alır. | `policy.py`, `approval.py`, `governance.py`, `mcp_server.py` |
| **Sistem ajanı** | Yaklaşık 30 Linux aracı: shell, dosyalar, süreçler, systemd, journal, dmesg, donanım, ağ, ekran görüntüleri, OCR, pano, klavye, fare, pencereler. | `tools.py` |

---

## Özellikler

### Kabuk

| Özellik | Açıklama |
| --- | --- |
| **Üst arama çubuğu** | Ortalanmış yüzen alan. <kbd>Enter</kbd> sorguyu asistana gönderir; **AI** ve **Ajan** düğmeleri panelleri doğrudan açar. |
| **Serbest yüzen pencereler** | Her uygulama gerçek bir kabuk içi pencerede açılır: başlık çubuğunu sürükleyin, sekiz tutamaçla boyutlandırın, büyütmek için başlığa çift tıklayın, öne almak için tıklayın. Geometri uygulama başına hatırlanır. |
| **Sabitlemeli dock** | Açmak/küçültmek için tıklayın; açma/küçültme, sabitleme/sabitlemeyi kaldırma ve kapatma için sağ tıklayın. Sabitlenen uygulamalar yeniden başlatmalardan sonra korunur. |
| **Masaüstü kısayolları** | Dosyalar, yapay zekâ asistanı, sistem ajanı, tarayıcı, notlar ve ayarlar. |
| **Sistem bileşeni** | `/sys/class/power_supply` üzerinden pil, `nmcli` ile Wi-Fi SSID'si, TR/EN klavye geçişi ve yerelleştirilmiş bir saat. |
| **Koyu / açık tema** | Her iki yönde de glassmorphism, ayarlara kaydedilir. |
| **Gerçek dosya tarayıcısı** | Dizinlerde gezinin ve dosyaları masaüstünün varsayılan uygulamasıyla (`Gio.AppInfo`) açın. |
| **Notlar** | `~/.config/glassai-desktop/notes.txt` konumunda otomatik kaydeden not defteri. |
| **Tarayıcı** | `gir1.2-webkit2-4.1` (veya 6.0) kuruluysa WebKitGTK görünümü; aksi halde bağlantılar sistem tarayıcısında açan açık bir yedek çözüm. |

### Yapay zekâ motorları

| Motor | Varsayılan uç nokta / komut | Notlar |
| --- | --- | --- |
| **Magnitude** (varsayılan) | `http://127.0.0.1:10100/inference/v1` | Magnitude masaüstü uygulamasının sunduğu yerel çıkarım sunucusu (`/chat/completions`, `/models`). OpenAI uyumlu. |
| **Yerel OpenAI uyumlu** | `http://127.0.0.1:11434/v1` (Ollama) | LM Studio (`:1234/v1`), llama.cpp sunucusu (`:8080/v1`) ve benzerleri de çalışır. |
| **Uzak API** | `https://api.openai.com/v1` | Bir API anahtarıyla birlikte herhangi bir OpenAI uyumlu sağlayıcı. |
| **Claude Code** | `claude -p --output-format json` | Oturum açmış olduğunuz Claude Code CLI'sini kullanır. |
| **OpenAI Codex** | `codex exec --skip-git-repo-check` | Oturum açmış olduğunuz Codex CLI'sini kullanır. |

Üç HTTP motoru **MCP araç sunucularını** çağırabilir. Hazır ayarlar:

| Hazır ayar | Komut | Amaç |
| --- | --- | --- |
| Claude Code | `claude mcp serve` | Claude Code'un kendi araçları, MCP üzerinden |
| Codex | `codex mcp-server` | Codex'in MCP sunucusu (kullanıcı tarafından eklenir; varsayılan olarak etkin değildir) |
| **GlassAI yönetişimi** | `glassai-agent mcp` | İşletim sistemi arac seti, ilke, onaylar ve denetim — varsayılan olarak etkin |

### İşletim sistemi düzeyinde ajan

| Yetenek | Araçlar |
| --- | --- |
| **Kabuk ve kodlama** | `run_command`, `search_text`, `find_files`, `read_file`, `write_file`, `copy_path`, `move_path`, `delete_path` |
| **Terminal ve süreçler** | `list_processes`, `systemd_status`, `service_control`, `journal_errors`, `kernel_errors` |
| **Donanım ve çekirdek** | `hardware_info`, `kernel_errors`, `disk_usage`, `package_info` |
| **Masaüstü denetimi** | `type_text`, `key_press`, `mouse_move`, `mouse_click`, `focus_window`, `open_path`, `list_windows`, `notify` |
| **Ekranı anlama** | `screenshot`, `ocr_image` (Tesseract), `screen_state` (pencereler + ekran görüntüsü + OCR metni) |
| **Ağ** | `network_status`, `ping_host` |
| **Ajan içgözlemi** | `audit_tail` |

---

## Güvenlik modeli

Ajan bilinçli olarak güçlüdür; bu nedenle güvenlik kuralları açıktır ve istemde değil koda
uygulanır.

1. **Risk sınıfları** — her araç `read`, `write`, `execute`, `system` veya `destructive`
   olarak sınıflandırılır. Kabuk komutları yeniden taranır: `sudo`, `shutdown`, `mkfs`,
   `dd of=/dev/…`, `curl | sh`, root `rm -rf` ve fork bomb'ları hemen yükseltilir.
2. **Yol korumalı alanı** — yazma, taşıma ve silme işlemleri varsayılan olarak `~`, `/tmp`
   ve `/var/tmp` ile sınırlıdır (*Ayarlar → Sistem ajanı* bölümünde yapılandırılabilir).
   Hassas dosyalar (`/etc/shadow`, SSH özel anahtarları, GPG anahtarları, API anahtarı
   ayarları) hiçbir zaman okunamaz.
3. **Onaylar** — üç mod: `auto` (okumalar ve korumalı alandaki yazmalar çalışır, sistem
   eylemleri sorar), `ask` (yalnızca okumalar çalışır, diğer her şey sorar), `strict` (her şey
   sorar). Masaüstünde soru bir kalıcı iletişim kutusudur; CLI'de terminal istemidir; MCP
   sunucusu `GLASSAI_AGENT_APPROVER=tty` ile başlatıldığında `/dev/tty` üzerinden sorar,
   aksi halde gözetimsiz çağrılar reddedilir.
4. **Kuru çalıştırma** — *dry-run*, ajanın sisteme dokunmadan *yapacağını* yanıtlar.
5. **Denetim** — `~/.local/state/glassai/audit.jsonl` konumunda yalnızca ekleme yapılabilen
   JSONL (mod `0600`); gizli görünen argüman alanları maskelenir.

API anahtarı içerebilecek ayarlar `~/.config/glassai-desktop/settings.json` dosyasında `0600`
moduyla saklanır. Anahtar düz metindir ve yalnızca dosya izinleriyle korunur.

---

## Gereksinimler

* Python 3.10+
* GObject-Introspection bağlantılarıyla GTK 4 ve Libadwaita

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

`scripts/install-deps.sh` bunu apt, dnf, pacman ve zypper için otomatik olarak yapar.

**Wayland notu:** X11 giriş araçları Wayland altında çalışmaz. `ydotool` kurun
(ve `ydotoold`'u etkinleştirin); ekran görüntüleri için `grim` veya `gnome-screenshot` gerekir.

---

## Hızlı başlangıç

```bash
git clone https://github.com/smyrna-pergamum/glassai-linux-desktop.git
cd glassai-linux-desktop
./glassai_desktop.py
```

Kabuk normal bir pencere olarak açılır, böylece mevcut oturumunuzun içinde deneyebilirsiniz.
`GLASSAI_START_APP=agent ./glassai_desktop.py` ile başlangıçta belirli bir paneeli açabilirsiniz
(`files`, `ai`, `agent`, `browser`, `notes`, `settings`).

### Bir yapay zekâ motoru yapılandırma

**Ayarlar → Yapay zekâ motoru** bölümünü açın, motoru seçin ve **Bağlantıyı test et**
düğmesine basın.

* **Magnitude** — Magnitude masaüstü uygulamasını başlatın, varsayılan temel URL'yi koruyun.
* **Ollama** — `ollama serve` çalıştırın, ardından `http://127.0.0.1:11434/v1`.
* **API** — temel URL ve anahtar; model seçmek için **Modeller** düğmesine basın.
* **Claude Code / Codex** — CLI'nin kurulu ve oturum açmış olduğundan emin olun.

### Sistem ajanını kullanma

**Sistem Ajanı**'nı (beyin simgesi) açın, bir hedef yazın ve **Çalıştır** düğmesine basın:

* "Diski ne dolduruyor?"
* "/tmp içindeki 7 günden eski dosyaları listele"
* "SSH servisi neden başlamıyor? Günlükleri oku."
* "Ekranda ne yazıyor? OCR ile özetle."
* "Bu dizindeki testleri çalıştır ve hataları özetle."

Riskli her adım önce onay ister. **Denetim kaydı** nelerin çalıştığını gösterir.

---

## Komut satırı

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

Çıkış kodları: `0` başarı, `1` hata veya reddedildi, `2` kullanım hatası.

### Yönetişim sunucusunu bir MCP istemcisine bağlama

```bash
# Claude Code
claude mcp add glassai-governance -- glassai-agent mcp

# Codex (if your CLI version supports mcp add)
codex mcp add glassai-governance -- glassai-agent mcp
```

Veya bir JSON yapılandırmasında:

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

MCP sunucusu için ortam değişkenleri:

| Değişken | Değerler | Anlamı |
| --- | --- | --- |
| `GLASSAI_AGENT_APPROVER` | `deny` (varsayılan), `tty`, `allow` | Riskli çağrıların nasıl onaylanacağı |
| `GLASSAI_AGENT_MODE` | `auto`, `ask`, `strict` | İlke modunu geçersiz kılar |
| `GLASSAI_CONFIG_DIR` | yol | Ayarlar dizini |
| `GLASSAI_STATE_DIR` | yol | Denetim günlüğü ve ekran görüntüleri |

> OpenCode çalışma zamanı, kendi izinlerine sahip harici bir ajan olarak çalışır. Dahili araç
> çağrıları GlassAI'nin yönetişim katmanı tarafından **yakalanmaz**. Her eylemin yönetişim
> altında olması gerektiğinde onu devre dışı tutun.

---

## Kurulum

```bash
sudo ./install.sh          # system-wide: /usr/local + /usr/share
./install.sh --user        # current user: ~/.local + ~/.config
sudo ./install.sh --deps   # also install distro packages
```

Kurulum betiği:

1. `glassai/` paketini ve giriş noktasını
   `/usr/local/lib/glassai-desktop/` konumuna kopyalar,
2. `glassai-desktop` (GUI) ve `glassai-agent` (CLI/MCP) başlatıcılarını kurar,
3. `glassai-session` oturum sarmalayıcısını kurar,
4. bir uygulama başlatıcısı, bir X11 oturumu ve bir Wayland oturumu girdisi ekler,
5. bir otomatik başlatma girdisi ekler.

`sudo ./uninstall.sh` (veya `--user`) ile kaldırın. Ayarlar ve denetim günlükleri korunur.

---

## Oturum açma

Oturumu kapatın ve GDM, LightDM veya SDDM'de **GlassAI Desktop**'ı seçin.

* **X11:** doğrudan çalışır — X sunucusu artı bu kabuk eksiksiz bir oturumdur.
* **Wayland:** bir Wayland oturumu bir bileşenleyici gerektirir. `glassai-session` sarmalayıcısı
  bunu algılar ve kabuğu `cage` (bir kiosk bileşenleyicisi) içinde başlatır; mevcutsa
  `sway`'e geri döner:

  ```bash
  sudo apt install cage     # Debian/Ubuntu
  sudo dnf install cage     # Fedora
  sudo pacman -S cage       # Arch
  ```

  `cage` veya `sway` yoksa Wayland oturumu bir açıklamayla sonlanır. `glassai-desktop`'u
  mevcut GNOME/KDE/Wayland oturumunuzun içinde her zaman normal bir pencere veya otomatik
  başlatılan uygulama olarak çalıştırabilirsiniz.

> Çıplak bir oturumda pencere yöneticisi yoktur, bu nedenle sistem tepsisi veya Alt-Tab yoktur.
> İkinci bir TTY'yi (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>F3</kbd>) açın.
> Alışana kadar açık tutun.

---

## Denetimler

| Eylem | Sonuç |
| --- | --- |
| Pencere başlık çubuğunu sürükleyin | Pencereyi kabuk içinde taşır |
| Boyutlandırma tutamaçları (kenarlar/köşeler) | 8 yönden boyutlandırma; en az 360×240 |
| Başlık çubuğuna çift tıklayın | Büyüt / geri yükle |
| `—` / `▢` / `✕` | Küçült / büyüt / kapat |
| Dock simgesine sol tıklayın | Açar veya açıksa küçültür |
| Dock simgesine sağ tıklayın | Aç/küçült · sabitle/sabitlemeyi kaldır · kapat |
| Üst arama çubuğunda <kbd>Enter</kbd> | Sorguyu asistana gönderir |
| Dil düğmesi (sağ alt) | TR ↔ EN geçişi (`setxkbmap` veya Wayland'de GNOME giriş kaynakları) |

---

## Proje yapısı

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

### Yapılandırma ve durum

| Yol | Amaç |
| --- | --- |
| `~/.config/glassai-desktop/settings.json` | tema, dil, sabitlenen uygulamalar, pencere geometrisi, yapay zekâ motorları, MCP sunucuları, ajan ilkesi (mod `0600`) |
| `~/.config/glassai-desktop/notes.txt` | notlar paneli |
| `~/.local/state/glassai/audit.jsonl` | yalnızca ekleme yapılabilen denetim izi (mod `0600`) |
| `~/.local/state/glassai/screenshots/` | ajan tarafından alınan ekran görüntüleri |

---

## Testler

Test paketi GUI dışı mantığı kapsar: ayarların birleştirilmesi ve kaydedilmesi, MCP çerçeveleme,
sağlayıcı çıktısının ayrıştırılması, ilke kararları, yönetişim, orkestratör grafiği, MCP sunucusu
ve araç işleyicileri (sahte bir süreç çalıştırıcısıyla).

```bash
python3 -m pytest -q
python3 -m compileall glassai glassai_desktop.py
```

### GTK smoke test

`scripts/gtk-smoke.sh` shell'i Xvfb altında bir atık `HOME`, ayar ve durum diziniyle başlatır, birkaç
saniye bekler ve ekran görüntüsü yakalar. Traceback veya GTK/Adw kritikleri durumunda hata verir.

```bash
sudo apt install -y xvfb xauth imagemagick   # Debian/Ubuntu
./scripts/gtk-smoke.sh /tmp/glassai-shell.png
```

`KEEP_LOG=1 ./scripts/gtk-smoke.sh …` ile uygulama günlüğünü saklayın; bunun yerine
`GLASSAI_START_APP=agent ./scripts/gtk-smoke.sh …` ile belirli bir panel açabilirsiniz.

---

## Sınırlamalar

* **GUI doğrulaması:** GTK uygulaması Docker/CI ortamında Xvfb altında başı çekmeden çalışır
  (`scripts/gtk-smoke.sh`) ve bayt derlenir, bu yüzden Linux'ta başlangıçta çökmeye karşı
  korunur. Gerçek donanım testleri hâlâ CI dışında yapılır.
* **Wayland masaüstü denetimi:** GNOME Wayland genel bir pencere listesi veya global giriş
  API'si sunmaz. `ydotool` + `grim` (veya `swaymsg` ile Sway) kullanın.
* **Ekranı anlama** ekran görüntüsü + Tesseract OCR'dır. Görüntü yeteneği olan bir model
  kaydedilen ekran görüntüsü yoluna yönlendirilebilir, ancak paketler halinde gelen hiçbir
  model bunu henüz otomatik olarak yapmaz.
* **OpenCode çalışma zamanı** isteğe bağlıdır ve yönetişim korumalı alanının dışındadır.
* **Magnitude** çalışıyor ve yerel API'sini sunuyor olmalıdır; GlassAI onu paketlemez.
* **Çeviriler:** README İngilizce, Almanca ve Türkçe olarak sürdürülür; uygulama arayüzü
  metinleri Türkçedir.

---

## Web prototipi

`web-prototype/` hâlâ bu kabuğun başladığı özgün HTML/Tailwind tasarımını içerir. Aşağıdaki
görseler o prototipin render'larıdır, GTK uygulamasının ekran görüntüleri değildir.

* `web-prototype/index.html` — dosyalar penceresi, kısayollar, dock, sistem bileşeni
* `web-prototype/index-v2.html` — yapay zekâ asistanı paneliyle aynı kabuk

![Dosyalar penceresi tasarım önizlemesi](docs/screenshots/preview-files-glass.jpg)

![Yapay zekâ asistanı tasarım önizlemesi](docs/screenshots/preview-ai-assistant.jpg)

---

## Katkıda bulunma

Hata bildirimleri ve pull request'ler memnuniyetle karşılanır. Yalnızca GTK4/Libadwaita bağımlılık
setini koruyun, `pytest` çalıştırın ve en az bir kez `GLASSAI_SESSION=1 ./glassai_desktop.py`
ile test edin.

## Lisans

[MIT](LICENSE)
