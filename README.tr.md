# GlassAI Desktop

**Linux için glassmorphism masaüstü kabuğu — Python, GTK4 ve Libadwaita ile yazıldı.**

[English](README.md) · [Deutsch](README.de.md) · [Türkçe](README.tr.md)

![GlassAI Desktop önizleme](docs/screenshots/preview-desktop.jpg)

GlassAI Desktop, tasarım prototipini gerçek bir Linux pencere kabuğuna dönüştürür: üstte
yüzen arama çubuğu, solda masaüstü kısayolları, altta AUTO modlu AI asistanlı görev
çubuğu ve sağ altta arka plansız sistem widget'ı (Wi-Fi, dil, batarya, saat) — hepsi
GTK4 ile kurulmuş ve glassmorphism stil dosyasıyla çizilmiş.

> **Durum:** erken prototip (`0.1.0`). Bu bir *kabuk arayüzüdür*, compositor değildir.
> Asistan sohbeti yerel bir taklittir; henüz hiçbir AI servisine bağlanmaz.

---

## Özellikler

| Özellik | Açıklama |
| --- | --- |
| **Üst arama çubuğu** | Ortalanmış, yüzen arama alanı. Komutu yazıp <kbd>Enter</kbd>'a basınca AI paneline iletilir. |
| **Masaüstü kısayolları** | Sol kenarda Dosyalar, AI Asistan, Tarayıcı, Notlar ve Ayarlar. |
| **Çoklu pencere alanı** | Uygulama pencereleri kendi başlık çubuğuyla (küçült / kapat) masaüstü alanında açılır. |
| **Sabitlenebilir görev çubuğu** | Simgeye sol tık aç/küçült; sağ tık menüsünde *aç / küçült*, *sabitle / kaldır*, *kapat*. Sabitlenen uygulamalar yeniden başlatmada korunur. |
| **AUTO AI asistan** | Görev çubuğunda ayrı bir gradyan düğme ve kullanıcı/AI balonlu sohbet penceresi. |
| **Adaptif sistem widget'ı** | Köşede arka plansız widget: Wi-Fi, klavye dili (TR/EN), batarya yüzdesi, saat ve tarih. Koyu zeminde beyaz, açık zeminde siyah olur. |
| **Koyu / Açık tema** | Ayarlar penceresinden geçiş yapılır; seçim kaydedilir. |
| **Kalıcı durum** | Tema, dil ve sabitlenen uygulamalar `~/.config/glassai-desktop/state.json` içinde tutulur. |
| **Canlı sistem verisi** | Batarya `/sys/class/power_supply` üzerinden okunur; dil düğmesi X11'de `setxkbmap` çalıştırır. |

---

## Gereksinimler

* Python 3.10 veya üzeri
* GTK 4 ve Libadwaita, GObject-Introspection bağlamalarıyla birlikte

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

## Hızlı başlangıç

```bash
git clone https://github.com/smyrna-pergamum/glassai-linux-desktop.git
cd glassai-linux-desktop
chmod +x glassai_desktop.py
./glassai_desktop.py
```

Kabuk normal, boyutlandırılabilir bir pencere olarak açılır; yani oturumdan çıkmadan
mevcut masaüstünüzün içinde deneyebilirsiniz.

### Oturum (tam ekran) modu

```bash
GLASSAI_SESSION=1 ./glassai_desktop.py
```

Bu modda pencere tam ekran olur ve ekranı kaplar — giriş ekranındaki oturum kaydından
başlatıldığında kullanılan yöntem budur.

---

## Kurulum

```bash
sudo ./install.sh          # sistem geneli: /usr/local/bin + /usr/share
./install.sh --user        # yalnızca bu kullanıcı: ~/.local/share
```

Kurulum betiği:

1. kabuğu `/usr/local/bin/glassai-desktop` konumuna kopyalar,
2. uygulama başlatıcısı ekler (`glassai.desktop`),
3. `/usr/share/xsessions/glassai.desktop` içine **X11 oturum kaydı** ekler,
4. `/usr/share/wayland-sessions/glassai.desktop` içine **Wayland oturum kaydı** ekler,
5. `/etc/xdg/autostart/` içine otomatik başlatma kaydı ekler.

Hepsini kaldırmak için:

```bash
sudo ./uninstall.sh        # veya ./uninstall.sh --user
```

`~/.config/glassai-desktop` içindeki ayarlarınız korunur.

---

## Giriş oturumu olarak kullanma

Kurulumdan sonra oturumu kapatın ve giriş ekranında (GDM, LightDM, SDDM — `xsessions`
okuyan her görüntü yöneticisi) **GlassAI Desktop** seçin.

### Oturumu elle ekleme

Elle kurmak isterseniz betiği kopyalayıp oturum dosyasını oluşturun:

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

Aynı dosya `/usr/share/wayland-sessions/` içine de konabilir; ancak önce aşağıdaki nota
bakın.

> **X11:** doğrudan çalışır — X sunucusu ve bu kabuk birlikte eksiksiz bir oturum oluşturur.
>
> **Wayland:** Bir Wayland *oturumu* kendi compositor'ını gerektirir; GTK4 uygulaması
> bunu sağlayamaz. Wayland altında GlassAI Desktop'ı **mevcut bir compositor içinde**
> (otomatik başlatma uygulaması olarak veya iç içe oturumda `GLASSAI_SESSION=1 glassai-desktop`
> ile) başlatın. Wayland oturum dosyası yalnızca deneme amacıyla kurulur.

> **Dikkat:** Çıplak bir oturumda pencere yöneticisi yoktur; yani sistem tepsisi, Alt-Tab
> ve masaüstü oturum kapatma penceresi bulunmaz. Alışana kadar ikinci bir TTY'yi
> (ör. <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>F3</kbd>) açık tutun.

---

## Kullanım

| İşlem | Sonuç |
| --- | --- |
| Görev çubuğu simgesine sol tık | Pencereyi açar, açıksa simge durumuna küçültür |
| Görev çubuğu simgesine sağ tık | Menü: aç / küçült · sabitle / kaldır · kapat |
| Üst arama çubuğunda <kbd>Enter</kbd> | Komutu AI asistan paneline gönderir |
| Pencere başlığındaki `—` / `✕` | O pencereyi küçültür / kapatır |
| Dil düğmesi (sağ alt) | Klavye düzenini TR ↔ EN yapar (`setxkbmap`) |
| Ayarlar → tema düğmesi | Koyu / açık glassmorphism arasında geçiş |

---

## Proje yapısı

```
glassai-linux-desktop/
├── glassai_desktop.py              # kabuğun tamamı (GTK4 + Libadwaita)
├── install.sh / uninstall.sh       # kur, oturumları kaydet, kaldır
├── data/
│   ├── glassai.desktop             # uygulama başlatıcısı
│   └── glassai-session.desktop     # giriş oturumu kaydı
├── web-prototype/
│   ├── index.html                  # özgün HTML/Tailwind tasarım prototipi
│   └── index-v2.html               # AI asistan panelli varyant
├── docs/screenshots/               # README önizlemeleri
└── README.md · README.de.md · README.tr.md
```

### Yapılandırma

| Yol | Amaç |
| --- | --- |
| `~/.config/glassai-desktop/state.json` | tema (`dark_theme`), dil (`lang`), sabitlenen uygulamalar |

Kabuğu varsayılanlara döndürmek için dosyayı silin.

---

## Web prototipi

`web-prototype/` klasörü, bu GTK4 kabuğunun temel aldığı özgün HTML/Tailwind tasarımını
içerir. Tasarımı karşılaştırmak için dosyalardan birini tarayıcıda açın:

* `web-prototype/index.html` – dosyalar penceresi, kısayollar, görev çubuğu, sistem widget'ı
* `web-prototype/index-v2.html` – aynı kabuk, AI asistan paneliyle

![Dosyalar penceresi önizleme](docs/screenshots/preview-files-glass.jpg)

![AI asistan önizleme](docs/screenshots/preview-ai-assistant.jpg)

---

## Sınırlar / yol haritası

* AI asistan bir **yerel taklittir** — yanıtlar süreç içinde üretilir; API anahtarı ve ağ
  erişimi yoktur. Gerçek bir arka uç (OpenAI, Ollama, yerel LLM) sonraki adımdır.
* Pencereler henüz serbestçe taşınamıyor veya boyutlandırılamıyor; ortalanmış alanda
  üst üste duruyorlar.
* Klavye düzeni değişimi `setxkbmap` (X11) kullanır. Wayland'de yalnızca etiket güncellenir.
* Wayland oturum kaydı kurulur, ancak gerçek bir Wayland kabuğu compositor gerektirir.

Planlananlar: taşınabilir pencereler, gerçek AI arka ucu, üst çubukta dosya arama
sonuçları ve `wlr` uyumlu dil değişimi.

---

## Katkı

Issue ve pull request'ler memnuniyetle karşılanır. Lütfen yalnızca GTK4/Libadwaita
bağımlılıklarıyla kalın ve en az bir kez `GLASSAI_SESSION=1 ./glassai_desktop.py`
ile test edin.

## Lisans

[MIT](LICENSE)
