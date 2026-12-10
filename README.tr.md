# GlassAI Desktop

**Linux için cam efektli (glassmorphism), yerel yapay zekâ asistanlı ve denetimli sistem ajanlı masaüstü ortamı.**

[English](README.md) · [Deutsch](README.de.md) · [Türkçe](README.tr.md)

![GlassAI oturumu: Openbox + picom + Electron kabuğu](docs/screenshots/session.png)

*Masaüstü katmanı, üst çubuk, panel, Dosyalar ve AI Asistan. Görüntü her pencerenin
gerçek ekran görüntüsünden birleştirildi; picom'un pencere arkası bulanıklığı burada görünmez.*

GlassAI, giriş ekranında GNOME, KDE veya XFCE'nin yanında seçilebilen bir masaüstü
ortamıdır. Masaüstü, dock paneli, üst arama çubuğu, başlat menüsü ve kendi
uygulamaları vardır: AI Asistan, Dosyalar, Sistem Ajanı, Notlar, Ayarlar. Diğer tüm
Linux uygulamalarının pencerelerini de yönetir.

Arayüz [`web-prototype/`](web-prototype/) içindeki HTML prototiplerle aynıdır.
Electron üzerinde çalıştığı için CSS `backdrop-filter` ve gerçek cam efekti çalışır.
Pencerenin arkasındaki her şey **picom** compositor'ı ile bulanıklaştırılır.

> **Durum 0.7.1.** İki indirme: Linux Mint tabanlı hazır ISO ve yalnızca masaüstü deb (bkz. İndir). **0.7.0:** Aynı anda birden çok klavye düzeni, Wine ile Windows programları ve Sistem Ajanı'nda sekmeler (her sekme ayrı görev, yan yana çalışır). **0.6.0:** Sistem Ajanı artık yerleşik Qwen3 modeliyle çalışan OpenCode (aşağıda). **0.5.0:** Sekiz sistem aracı eklendi. **0.4.0:** Kabuk GTK4'ten Electron'a yeniden yazıldı, çünkü GTK CSS
> `backdrop-filter` desteklemiyor. Python ajanı (politika, onay, denetim, araçlar)
> korundu ve JSON-lines köprüsüyle bağlandı. Pencere görüntüleri uygulamanın gerçek
> ekran görüntüleridir (`GLASSAI_SNAPSHOT`).

---

## İndir

GlassAI iki biçimde gelir. İkisi de [Sürümler sayfasında](https://github.com/smyrna-pergamum/glassai-linux-desktop/releases/latest).

| | Ne alırsınız | Dosyalar | Kimin için |
|---|---|---|---|
| **1. Hazır sistem (ISO)** | GlassAI kurulu ve varsayılan oturum olarak ayarlı Linux Mint 22.3 XFCE. USB bellekten canlı açılır; Mint'in kurulum programıyla diske kurulur. | `GlassAI-Desktop-0.7.1-Mint-22.3-XFCE-amd64.iso.part0`, `.part1`, `.part2`, `.sha256`, `join-iso.cmd` / `join-iso.sh` (toplam yaklaşık 4 GB) | Yeni ya da boştaki bir bilgisayar, veya sanal makine |
| **2. Yalnızca masaüstü (.deb)** | Zaten kullandığınız Linux için GlassAI masaüstü oturumu (Ubuntu 24.04, Mint 22, Debian 12/13). Giriş ekranında "GlassAI"yi seçersiniz. | `GlassAI-Desktop-0.7.1-amd64.deb` (1,3 GB, Qwen3 modeli dahil) | Mevcut sisteminiz |

**Hazır sistem tek dosya.** ISO'nun tamamı tek indirmede (4,15 GB):
[Hugging Face](https://huggingface.co/datasets/DavidSAkbulut/glassai-desktop) üzerinde [GlassAI-Desktop-0.7.1-Mint-22.3-XFCE-amd64.iso](https://huggingface.co/datasets/DavidSAkbulut/glassai-desktop/resolve/main/GlassAI-Desktop-0.7.1-Mint-22.3-XFCE-amd64.iso).
SHA-256 değeri o sayfada ve sürümdeki `.sha256` dosyasında.

**Hazır sistem.** GitHub dosya başına en fazla 2 GB'a izin verdiği için ISO parçalara
bölünmüştür. Parçaları, `.sha256` dosyasını ve birleştirme betiğini aynı klasöre koyun,
sonra `join-iso.cmd` (Windows, çift tıklayın) ya da `sh join-iso.sh` (Linux, macOS)
çalıştırın. Betik parçaları birleştirir ve sağlama toplamını denetler. ISO'yu Rufus,
balenaEtcher ya da Ventoy ile bir USB belleğe yazın ve bilgisayarı bellekten başlatın.
Canlı oturum GlassAI ile açılır; diske kurmak için Başlat menüsünden **GlassAI Desktop
Kurulumu** uygulamasını çalıştırın. Canlı oturumun kullanıcısı `mint`, parolası yoktur. Wine ISO'da
yoktur: Windows Uygulamaları ihtiyaç duyduğunuzda kurar.

**Yalnızca masaüstü.** Bkz. [Kurulum](#kurulum).

ISO, resmî Mint ISO'sundan (sağlama toplamı denetlenir) ve sürümdeki deb'den
[`.github/workflows/mint-iso.yml`](.github/workflows/mint-iso.yml) ile üretilir. Kendiniz
üretmek için:
`sudo scripts/iso/build-mint-iso.sh linuxmint-22.3-xfce-64bit.iso GlassAI-Desktop-0.7.1-amd64.deb GlassAI.iso`
(`xorriso`, `squashfs-tools` ve yaklaşık 25 GB boş alan gerekir).

---

## Ekran görüntüleri

| | |
| --- | --- |
| ![AI Asistan](docs/screenshots/ai-assistant.png) | ![Modeller](docs/screenshots/ai-models.png) |
| *AI Asistan: robot avatar, hazır sorular, motor, entegrasyon ve görev kartları* | *Modeller: önerilen GGUF modeller, Ollama / llama.cpp, Hugging Face araması* |
| ![HUD avatar ile sohbet](docs/screenshots/ai-chat-hud.png) | ![Dosyalar](docs/screenshots/files.png) |
| *Yerel modelden (qwen3.5:4b) akan yanıt, HUD avatar* | *Dosyalar: gerçek klasör sayılarıyla hızlı erişim, favoriler, son kullanılanlar* |
| ![Sistem ajanı](docs/screenshots/agent.png) | ![Ayarlar](docs/screenshots/settings.png) |
| *Sistem ajanı: hedef, yerleşik planlayıcı veya OpenCode, deneme modu, onaylar* | *Ayarlar: görünen ad, tema, avatar, ajan politikası* |

---

## Mimari

```
giriş ekranı (GDM / LightDM / SDDM)  →  "GlassAI" X11 oturumu
└─ glassai-session
   ├─ openbox        pencere yöneticisi: diğer uygulamaların çerçeveleri, panel boşlukları, kısayollar
   ├─ picom          compositor: yarı saydam pencerelerin arkasında blur, yuvarlak köşe, gölge
   └─ glassai-desktop --session   (Electron)
      ├─ masaüstü katmanı   duvar kâğıdı, kısayollar, sağ tık menüsü
      ├─ panel (dock)       başlat, AI küresi, uygulamalar, açık pencereler, sistem alanı
      ├─ üst çubuk          arama
      ├─ açılır pencere     başlat menüsü, arama, hızlı ayarlar, bağlam menüleri
      ├─ uygulamalar        AI Asistan · Dosyalar · Sistem Ajanı · Notlar · Ayarlar
      ├─ AI motoru          OpenAI uyumlu akış + MCP araçları / Claude Code / Codex CLI
      ├─ model yöneticisi   Hugging Face arama ve indirme, Ollama, llama.cpp sunucusu
      └─ ajan köprüsü →     python3 -m glassai.agent.bridge (politika · onay · denetim · araçlar)
```

---

## Özellikler

### Masaüstü ortamı
* Prototipteki duvar kâğıdı (küreler + dalgalar), masaüstü kısayolları, sağ tık menüsü
* Dock paneli: başlat düğmesi, AI küresi, sabitlenmiş GlassAI uygulamaları ve
  **diğer tüm uygulamaların pencereleri**. Pencereler uygulamaya göre gruplanır,
  simgeleriyle gösterilir; küçültülebilir, geri getirilebilir, kapatılabilir.
  Ayrıca Wi-Fi, ses, klavye düzeni göstergesi (birden çok düzen, aşağıda), pil ve saat.
* Başlat menüsü: arama, GlassAI uygulamaları, simgeleriyle **kurulu tüm uygulamalar**,
  kullanıcı kartı, kilitle / uyku / oturumu kapat / yeniden başlat / kapat
* Üst arama çubuğu: uygulamalar, dosyalar, "AI'ya sor"
* Koyu ve açık cam tema
* Kısayollar: <kbd>Super</kbd> başlat menüsü · <kbd>Super</kbd>+<kbd>A</kbd> AI ·
  <kbd>Super</kbd>+<kbd>E</kbd> dosyalar · <kbd>Super</kbd>+<kbd>S</kbd> ajan ·
  <kbd>Super</kbd>+<kbd>←/→/↑</kbd> yarım ekran / ekranı kapla · <kbd>Alt</kbd>+<kbd>Tab</kbd> ·
  <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>T</kbd> terminal · <kbd>Print</kbd> ekran görüntüsü

### AI Asistan
* Prototipteki üç sütunlu düzen: menü; karşılama, avatar ve sohbet; bilgi kartları
* **Avatar: Robot veya HUD.** Sol menünün altından seçilir. "Otomatik mod" yoktur.
* Akan yanıt, Markdown, durdurma düğmesi, katlanmış "düşünme adımları", yanıt süresi
* **Motorlar:** yerel model (Ollama / llama.cpp / LM Studio), Magnitude, OpenAI uyumlu
  her API, Claude Code CLI, Codex CLI. Hepsi **asistanın içinden** (*Ayarlar*)
  yapılandırılır ve test edilir.
* **Düşünme modu** anahtarı: Qwen 3.5 ve Gemma 4 gibi modeller düşünme kapalıyken
  (varsayılan) çok daha hızlı yanıt verir.
* **Modeller sayfası:** Hugging Face'ten **istediğiniz GGUF modelini** veya
  **önerilen modellerden** birini indirin: Qwen 3.5 0.8B–9B, Llama 3.2 3B, Phi-4 mini,
  Gemma 4, Türkçe Llama/Gemma. İndirme Ollama ile (`hf.co/<repo>:Q4_K_M`) ya da
  llama.cpp için GGUF dosyası olarak yapılır; kalınan yerden devam eder. İlerleme
  çubuğu ve iptal düğmesi vardır; tek tıkla **Kullan**.
* Entegrasyonlar: MCP sunucuları (GlassAI denetim, Claude Code, Codex, kendi sunucunuz)
* İlerleme halkalı görevler, notlar

### Sistem ajanı
* **Sistem Ajanı** penceresi, yerleşik Qwen3 modeliyle çalışan OpenCode'dur (aşağıda).
  Tek ayarı modeldir.
* Python ile yazılmış denetimli ajan `glassai-agent` CLI'si ve AI Asistan'a araç
  veren MCP sunucusu olarak duruyor. Politika (risk sınıfları, klasör sınırı), onay,
  deneme modu, yalnızca eklenen denetim kaydı ve 30'dan fazla aracı vardır: kabuk,
  dosyalar, süreçler, systemd, günlükler, donanım, paketler, klavye/fare, ekran
  görüntüsü + OCR, ağ.

---

## Sistem Ajanı ve yerleşik model

**Sistem Ajanı**, GlassAI'ye gömülü [OpenCode](https://opencode.ai)'dur.
GlassAI arka planda `opencode serve` çalıştırır ve oturumu kendi cam
penceresinde gösterir. Tek ayarı **modeldir**; pencerenin başlık çubuğundaki
menüden seçilir.

* **Qwen3 1.7B** (Q4_K_M, 1,1 GB) GlassAI ile birlikte gelir ve paketteki
  llama.cpp `llama-server` ile (CPU) çalışır. İnternet gerekmez. AI Asistan'ın
  "yerel" motoru da bunu kullanır.
* **Başka modeller:** **AI Asistan → Modeller** altından indirdiğiniz GGUF
  dosyaları ve Ollama'ya çektiğiniz modeller aynı menüde görünür. Asistan
  ayarlarındaki API modeli, anahtarı girilince orada listelenir.
* Ajan dosya değiştirmeden, komut çalıştırmadan veya web sayfası okumadan önce
  pencerede sorar: *Bir kez izin ver*, *Hep izin ver* ya da *Reddet*.

Model yaklaşık 2 GB RAM ister. CPU'da 1.7B'lik bir model uzun kodlama işlerinde
yavaştır; ciddi işler için daha büyük bir GGUF ya da API modeli seçin.
OpenCode, `llama-server` ve model git'te değildir. `npm run dist` bunları
`vendor/` klasörüne indirir (`scripts/fetch-vendor.js`; sürümler ve SHA-256 sabit).

---

## Klavye düzenleri ve Windows programları

**Klavye düzenleri.** Ayarlar → Klavye'de en fazla dört XKB düzeni seçilir
(`/usr/share/X11/xkb/rules/evdev.lst`'teki her düzen ve varyant: Türkçe Q, Türkçe F,
İngilizce (ABD), Almanca…) ve geçiş kısayolu belirlenir: Alt+Shift, Ctrl+Shift,
Super+Boşluk, Caps Lock ya da iki Shift. Panel etkin düzeni gösterir; tıklayınca
sıradakine geçer, sağ tık listeyi açar. Altta düz XKB (`setxkbmap`) çalışır; küçük bir
izleyici (`glassai/xkbgroup.py`, ctypes ile libX11, ek paket yok) kısayolla geçişte
göstergeyi ve ekran klavyesini günceller.

**Windows programları (Wine).** deb `wine` ve `winetricks` paketlerini önerir, bu yüzden
`apt install` onları da kurar (32-bit parçasıyla yaklaşık 1,5 GB; istemezseniz `apt install ./GlassAI-Desktop-0.7.1-amd64.deb wine- winetricks-`). *Windows Uygulamaları* uygulaması `.exe`/`.msi` dosyalarını
çalıştırır, kurulan programları listeler (Başlat menüsünde de görünürler) ve Wine
araçlarını açar: winecfg, program kaldırma, gezgin, regedit, görev yöneticisi, winetricks
ve "hepsini durdur". Dosyalar'da bir `.exe`'ye çift tıklamak onu Wine ile açar. Wine
yoksa uygulama kurmayı önerir (terminalde `sudo apt install wine winetricks` çalışır).
Her Windows programı Wine'da çalışmaz; appdb.winehq.org'a bakın. 32-bit programlar için
Wine'ın i386 parçası gerekir
(`sudo dpkg --add-architecture i386 && sudo apt update && sudo apt install wine32`).

## Sistem araçları

Aynı yazarın sekiz aracı GlassAI ile birlikte gelir. smyrna-pergamum'daki
Windows/Tauri uygulamalarının Linux'a taşınmış hâlleridir. Her biri GlassAI'nin
cam çerçevesinde açılır ve Başlat menüsünde **Sistem Araçları** altında listelenir.

| Araç | Linux'ta ne yapar |
| --- | --- |
| **Muster** | Görev yöneticisi: süreçler, performans, başlangıç uygulamaları (XDG autostart), kullanıcılar, systemd servisleri |
| **Binnacle** | Kaynak yöneticisi: CPU/bellek/disk/ağ/GPU, yerel AI sunucuları (Ollama, llama.cpp, LM Studio), süreç gezgini, tanılama |
| **NAVARCH** | Sistem özellikleri: donanım, yazılım, güvenlik denetimleri, diskler, servisler, olaylar, çekirdek parametreleri |
| **Bosun** | Aygıt yöneticisi: sysfs aygıt ağacı (PCI, USB, ACPI), sürücüler, sürücü ayırma/bağlama, PCI yeniden tarama |
| **Bridge** | Bilgisayar yönetimi: servisler, günlük (journal), zamanlayıcılar/cron, diskler, kullanıcılar, ağ, güvenlik duvarı, yazılım, güç, depolama analizi |
| **Logbook** | dconf/GSettings ve GlassAI ayarları için ayar düzenleyici; yedekleme, geri yükleme ve denetim kaydı |
| **SPINNAKER** | Tema stüdyosu: 68 tema ve duvar kâğıdı üreticileri; bir tema uygulanınca GlassAI duvar kâğıdı, vurgu rengi ve GTK koyu/açık modu değişir |
| **Heliograph** | Odağı hiç almayan ekran klavyesi; tuş etiketleri xkb düzenini izler (TR/US/DE…), yazma XTest ile |

Yönetici yetkisi isteyen değişiklikler (başka kullanıcının sürecini sonlandırma,
servis durdurma, sürücü ayırma) **polkit** (`pkexec`) üzerinden yapılır. Uygulama
önce onay ister ve işlemi aracın denetim kaydına yazar. Kaynaklar [`tools/`](tools/)
(arayüzler) ve [`electron/tools/`](electron/tools/) (Linux arka uçları) altında;
`npm run build:tools` ile derlenir.

---

## Kurulum

### Ubuntu / Debian (.deb, masaüstü oturumu için önerilir)

```bash
sudo apt install ./GlassAI-Desktop-0.7.1-amd64.deb
```

Paket `openbox`, `picom`, `wmctrl`, `xdotool` ve `x11-utils` bağımlılıklarını da
kurar. **GlassAI** giriş oturumunu ve `glassai-desktop`, `glassai-session`,
`glassai-agent` komutlarını ekler.

**Oturumu kapatın → adınıza tıklayın → sağ alttaki dişli simgesi → "GlassAI" → giriş yapın.**

> GlassAI bir X11 oturumudur. Ubuntu 24.04'ün GDM'i X11 oturumlarını hâlâ sunar.
> Giriş yöneticisi yalnızca Wayland destekleyen dağıtımlarda LightDM veya SDDM kullanın.

### AppImage (kurmadan, mevcut masaüstünüzde deneyin)

```bash
chmod +x GlassAI-Desktop-0.7.1-x86_64.AppImage
./GlassAI-Desktop-0.7.1-x86_64.AppImage          # uygulama modu: normal pencereler olarak açılır
```

### Yerel model

```bash
curl -fsSL https://ollama.com/install.sh | sh
```

Sonra **AI Asistan → Modeller** sayfasını açın. Önerilen bir modelde önce **İndir**,
sonra **Kullan** düğmesine tıklayın. 8 GB RAM'de *Qwen3.5 2B* veya *4B* ile başlayın.

---

## VirtualBox'ta deneme (Windows)

En hızlı deneme **Linux Mint 22.3 XFCE canlı ISO** ile yapılır (2,9 GB). Sanal diske
hiçbir şey kurulmaz, parola da gerekmez:

```powershell
# Linux Mint 22.3 XFCE: https://linuxmint.com/download.php
npm run dist   # ya da yayımlanmış .deb dosyasını release\ içine koyun
.\scripts\vm\mint-live-test.ps1 -Iso "$HOME\Downloads\linuxmint-22.3-xfce-64bit.iso"
```

Ya da **`scripts/vm/GlassAI-Mint-Test.cmd`** dosyasına çift tıklayın: ISO ilk seferde indirilir (SHA-256 denetlenir), gerisini betik yapar.

Betik `GlassAI-Mint` adlı bir sanal makine oluşturur (bilgisayarın RAM'inin yarısı, en çok 8 GB; işlemcilerin yarısı; Hyper-V kapalıysa 3D hızlandırma;
`--nat-localhostreachable1 on` ile NAT). `release` klasörünü `http://10.0.2.2:8765`
adresinden sunar ve kurulum komutlarını canlı oturuma yazar. Ardından LightDM doğrudan
**GlassAI** oturumuyla yeniden açılır. Makine kapanınca canlı sistem silinir.

Kalıcı bir Ubuntu 24.04 makinesi için `scripts/vm/create-vm.ps1` ve
`scripts/vm/install-glassai.ps1` hâlâ duruyor. Ubuntu kurulumu son adımda bir hata
raporu penceresinin arkasında takılabilir; o durumda Mint yolu daha kolay.

picom'un bulanıklığı için 3D hızlandırma gerekir. **Hyper-V açıksa (WSL, Windows
Sandbox…)** VirtualBox Hyper-V üzerinde çalışır ve 3D'li, pencereli bir makine açılışta
donar. Betik bunu algılayıp 3D'yi kapatır. Oturum yazılım OpenGL'i (llvmpipe) görünce
**hafif moda** geçer: picom `xrender` ile, bulanıklık yok, cam neredeyse opak; makine
akıcı kalır. Tam cam görünümü için Hyper-V'yi kapatıp `mint-live-test.ps1 -Accel3D on`
çalıştırın (`-Accel3D off` hafif modu zorlar). GPU'lu gerçek donanımda GlassAI her
zaman bulanıklıkla çalışır.

---

## Kaynaktan derleme

```bash
git clone https://github.com/smyrna-pergamum/glassai-linux-desktop.git
cd glassai-linux-desktop
npm install          # Electron, Tailwind, Lucide, Inter (ui/vendor'a kopyalanır)
npm start            # CSS'i derle, uygulama modunda çalıştır
npm test             # Node birim testleri
python3 -m pytest    # Python ajan testleri
npm run dist   # ya da yayımlanmış .deb dosyasını release\ içine koyun
.\scripts\vm\mint-live-test.ps1 -Iso "$HOME\Downloads\linuxmint-22.3-xfce-64bit.iso"

| Değişken | Anlamı |
| --- | --- |
| `GLASSAI_SESSION=1` / `--session` | Masaüstü ortamı olarak çalıştır |
| `GLASSAI_START_APP=ai\|files\|agent\|notes\|settings` | Açılışta bir uygulama aç |
| `GLASSAI_SOFTWARE=1` | GPU hızlandırmayı kapat (3D'siz sanal makineler) |
| `GLASSAI_NO_PICOM=1`, `GLASSAI_PICOM_BACKEND=xrender` | Oturum compositor ayarı |
| `GLASSAI_CONFIG_DIR` | Ayar klasörü (varsayılan `~/.config/glassai-desktop`) |
| `GLASSAI_SNAPSHOT=<klasör>` | Test: her pencerenin PNG'sini ve konsol hatalarını kaydet, çık |

Oturum günlüğü: `~/.local/state/glassai/session.log`.

---

## Güvenlik modeli

Bu bölüm `glassai-agent` (CLI ve AI Asistan'ın MCP araçları) için geçerlidir.
Sistem Ajanı penceresinde (OpenCode) dosya değiştirme, komut ve web erişimi
her seferinde sizin onayınızı bekler.

1. **Risk sınıfları:** her araç `read`, `write`, `execute`, `system` veya
   `destructive` sınıfındadır. Kabuk komutları ayrıca taranır: `sudo`, `mkfs`,
   `dd of=/dev/…`, `curl | sh` ve kökte `rm -rf` riski yükseltir.
2. **Klasör sınırı:** yazma yalnızca `~`, `/tmp` ve `/var/tmp` içinde yapılabilir
   (değiştirilebilir). Gizli dosyalar (`/etc/shadow`, SSH/GPG anahtarları, ayar
   dosyası) hiçbir zaman okunmaz.
3. **Onay:** *Onay iste* modunda okuma serbesttir, gerisi onay ister. *Katı* modda her
   çağrı onay ister.
4. **Deneme modu** ve **yalnızca eklenen denetim kaydı**
   (`~/.local/state/glassai/audit.jsonl`, izin `0600`).

API anahtarları ve isteğe bağlı Hugging Face token'ı dahil tüm ayarlar
`~/.config/glassai-desktop/settings.json` dosyasında `0600` izniyle tutulur.

---

## Yol haritası

* Wayland oturumu (Openbox + picom yerine blur destekli bir wlroots compositor'ı)
* Kendi dağıtım: ilk adım olan Linux Mint tabanlı ISO hazır
  ([`scripts/iso`](scripts/iso)); sıradaki adım kendi kurulum programı ve markasıyla bir imaj

## Lisans

MIT, bkz. [LICENSE](LICENSE).
