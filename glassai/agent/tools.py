"""The system toolset the agent can actually execute.

Every tool is a small Linux command wrapped in a typed function with a declared
risk level, a JSON schema for the model, and a string result.  Nothing here
imports PyGObject, so the whole toolset is testable (and usable from the CLI)
without a display server.

Tool handlers take ``(arguments, context)`` and return a string.  Shell access
goes through :func:`run_process`, which the tests monkeypatch.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import time
from dataclasses import dataclass, field

from .audit import AUDIT_FILE, SCREENSHOT_DIR, AuditLog
from .policy import (
    DESTRUCTIVE,
    EXECUTE,
    READ,
    SYSTEM,
    WRITE,
)

MAX_OUTPUT = 12000
MAX_READ_BYTES = 400_000


# ---------------------------------------------------------------------------
# tool metadata
# ---------------------------------------------------------------------------
@dataclass
class Tool:
    name: str
    description: str
    risk: str
    properties: dict = field(default_factory=dict)
    required: list[str] = field(default_factory=list)
    handler: object = None
    network: bool = False
    path_args: tuple[str, ...] = ()
    checks_paths: bool = False
    category: str = "system"

    def schema(self) -> dict:
        return {
            "type": "function",
            "function": {
                "name": self.name,
                "description": self.description,
                "parameters": {
                    "type": "object",
                    "properties": self.properties,
                    "required": list(self.required),
                    "additionalProperties": False,
                },
            },
        }


@dataclass
class ToolContext:
    timeout: float = 120
    dry_run: bool = False
    cwd: str | None = None
    audit: AuditLog | None = None

    def limit(self, value) -> float:
        try:
            number = float(value)
        except (TypeError, ValueError):
            return self.timeout
        if number <= 0:
            return self.timeout
        return min(number, 3600.0)


# ---------------------------------------------------------------------------
# process helpers
# ---------------------------------------------------------------------------
def run_process(
    argv: list[str],
    timeout: float = 60,
    cwd: str | None = None,
    shell: bool = False,
    env: dict | None = None,
) -> tuple[int, str, str]:
    """Run a command and return ``(returncode, stdout, stderr)``.

    ``returncode`` is ``-1`` when the binary is missing and ``-2`` on timeout,
    so handlers can produce a helpful message instead of raising.
    """
    try:
        proc = subprocess.run(
            argv if not shell else " ".join(argv),
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout,
            cwd=cwd or None,
            shell=shell,
            stdin=subprocess.DEVNULL,
            env={**os.environ, **(env or {})} if env else None,
        )
        return proc.returncode, proc.stdout or "", proc.stderr or ""
    except FileNotFoundError:
        return -1, "", f"komut bulunamadı: {argv[0] if argv else '?'}"
    except subprocess.TimeoutExpired:
        return -2, "", f"{int(timeout)} saniye içinde bitmedi"
    except OSError as err:
        return -1, "", str(err)


def run_process_input(
    argv: list[str], data: str, timeout: float = 30
) -> tuple[int, str, str]:
    """Like :func:`run_process` but feeds ``data`` to the process' stdin."""
    try:
        proc = subprocess.run(
            argv,
            input=data,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout,
            stdin=None,
        )
        return proc.returncode, proc.stdout or "", proc.stderr or ""
    except FileNotFoundError:
        return -1, "", f"komut bulunamadı: {argv[0] if argv else '?'}"
    except subprocess.TimeoutExpired:
        return -2, "", f"{int(timeout)} saniye içinde bitmedi"
    except OSError as err:
        return -1, "", str(err)


def _trim(text: str, limit: int = MAX_OUTPUT) -> str:
    text = (text or "").strip()
    if len(text) <= limit:
        return text
    return text[:limit] + f"\n… ({len(text) - limit} karakter kırpıldı)"


def _missing(binary: str, package_hint: str = "") -> str:
    message = f"'{binary}' kurulu değil."
    if package_hint:
        message += f" Kurulum: {package_hint}"
    return message


def _have(binary: str) -> bool:
    return shutil.which(binary) is not None


def _session() -> str:
    if os.environ.get("WAYLAND_DISPLAY") or os.environ.get("XDG_SESSION_TYPE") == "wayland":
        return "wayland"
    if os.environ.get("DISPLAY") or os.environ.get("XDG_SESSION_TYPE") == "x11":
        return "x11"
    return "headless"


def _home() -> str:
    return os.path.expanduser("~")


# ---------------------------------------------------------------------------
# read-only tools
# ---------------------------------------------------------------------------
def system_info(args: dict, ctx: ToolContext) -> str:
    parts: list[str] = []
    os_release = "/etc/os-release"
    if os.path.isfile(os_release):
        with open(os_release, "r", encoding="utf-8", errors="replace") as handle:
            for line in handle:
                if line.startswith(("PRETTY_NAME=", "NAME=", "VERSION=")):
                    parts.append(line.strip().replace("=", ": ", 1).strip('"'))
    code, out, _ = run_process(["uname", "-srmo"], timeout=10)
    if code == 0:
        parts.append(out.strip())
    code, out, _ = run_process(["uptime", "-p"], timeout=10)
    if code == 0:
        parts.append("çalışma süresi: " + out.strip())
    code, out, _ = run_process(["free", "-h"], timeout=10)
    if code == 0:
        parts.append(out.strip())
    code, out, _ = run_process(["nproc"], timeout=10)
    if code == 0:
        parts.append(f"CPU çekirdeği: {out.strip()}")
    parts.append(f"oturum: {_session()} · kullanıcı: {os.environ.get('USER', '?')}")
    return _trim("\n".join(part for part in parts if part))


def list_directory(args: dict, ctx: ToolContext) -> str:
    path = os.path.abspath(os.path.expanduser(args.get("path") or "~"))
    if not os.path.isdir(path):
        return f"Dizin yok: {path}"
    rows = []
    try:
        for entry in sorted(os.scandir(path), key=lambda item: (not item.is_dir(), item.name.lower())):
            try:
                stat = entry.stat()
                size = "" if entry.is_dir() else _human(stat.st_size)
            except OSError:
                size = "?"
            kind = "d" if entry.is_dir() else "-"
            rows.append(f"{kind} {size:>9}  {entry.name}")
    except OSError as err:
        return f"Okunamadı: {err}"
    header = f"{path} ({len(rows)} öğe)"
    return _trim(header + "\n" + "\n".join(rows))


def read_file(args: dict, ctx: ToolContext) -> str:
    path = os.path.abspath(os.path.expanduser(args.get("path") or ""))
    max_bytes = min(int(args.get("max_bytes") or 200_000), MAX_READ_BYTES)
    if not os.path.isfile(path):
        return f"Dosya yok: {path}"
    try:
        size = os.path.getsize(path)
        with open(path, "rb") as handle:
            raw = handle.read(max_bytes)
    except OSError as err:
        return f"Okunamadı: {err}"
    text = raw.decode("utf-8", "replace")
    note = ""
    if size > max_bytes:
        note = f"\n… (dosya {_human(size)}, ilk {_human(max_bytes)} okundu)"
    return _trim(text + note, limit=MAX_OUTPUT)


def find_files(args: dict, ctx: ToolContext) -> str:
    root = os.path.abspath(os.path.expanduser(args.get("path") or "~"))
    pattern = args.get("pattern") or "*"
    limit = min(int(args.get("max_results") or 100), 500)
    if _have("fd"):
        argv = ["fd", "--hidden", "--glob", "--max-results", str(limit), pattern, root]
    else:
        argv = ["find", root, "-maxdepth", "6", "-iname", pattern]
    code, out, err = run_process(argv, timeout=ctx.limit(60))
    if code != 0:
        return f"Arama başarısız: {_trim(err or out, 500)}"
    return _trim(out or "(eşleşme yok)")


def search_text(args: dict, ctx: ToolContext) -> str:
    root = os.path.abspath(os.path.expanduser(args.get("path") or "."))
    query = args.get("query") or ""
    if not query:
        return "Aranacak metin boş."
    limit = min(int(args.get("max_results") or 60), 300)
    if _have("rg"):
        argv = [
            "rg", "--line-number", "--no-heading", "--color", "never",
            "--max-count", "5", "--max-filesize", "2M", "-e", query, root,
        ]
    else:
        argv = ["grep", "-rIn", "--exclude-dir=.git", "-m", "5", query, root]
    code, out, err = run_process(argv, timeout=ctx.limit(60))
    if code not in (0, 1):
        return f"Arama başarısız: {_trim(err or out, 500)}"
    lines = (out or "").splitlines()[:limit]
    return _trim("\n".join(lines) or "(eşleşme yok)")


def list_processes(args: dict, ctx: ToolContext) -> str:
    sort = args.get("sort") or "cpu"
    argv = ["ps", "-eo", "pid,ppid,user,%cpu,%mem,comm,args", "--sort=-%cpu" if sort == "cpu" else "-%mem"]
    code, out, err = run_process(argv, timeout=15)
    if code != 0:
        return f"Süreçler okunamadı: {err}"
    lines = out.splitlines()
    return _trim("\n".join(lines[: min(int(args.get("limit") or 40), 200) + 1]))


def systemd_status(args: dict, ctx: ToolContext) -> str:
    unit = args.get("unit")
    if not _have("systemctl"):
        return _missing("systemctl", "systemd tabanlı dağıtım gerekir")
    if unit:
        code, out, err = run_process(
            ["systemctl", "status", "--no-pager", "--lines=15", str(unit)], timeout=20
        )
    else:
        code, out, err = run_process(
            ["systemctl", "list-units", "--type=service", "--state=failed", "--no-pager"],
            timeout=20,
        )
    return _trim(out or err)


def journal_errors(args: dict, ctx: ToolContext) -> str:
    if not _have("journalctl"):
        return _missing("journalctl")
    lines = min(int(args.get("lines") or 60), 400)
    argv = ["journalctl", "-p", "err", "-n", str(lines), "--no-pager", "--output=short"]
    if args.get("unit"):
        argv.insert(1, "-u")
        argv.insert(2, str(args["unit"]))
    if args.get("since"):
        argv += ["--since", str(args["since"])]
    code, out, err = run_process(argv, timeout=30)
    return _trim(out or err)


def kernel_errors(args: dict, ctx: ToolContext) -> str:
    lines = min(int(args.get("lines") or 80), 500)
    code, out, err = run_process(["dmesg", "--level=err,warn", "--ctime"], timeout=20)
    if code != 0:
        if _have("journalctl"):
            code, out, err = run_process(
                ["journalctl", "-k", "-p", "warning", "-n", str(lines), "--no-pager"],
                timeout=30,
            )
        else:
            return f"Çekirdek günlüğü okunamadı: {err}"
    return _trim("\n".join(out.splitlines()[-lines:]))


def hardware_info(args: dict, ctx: ToolContext) -> str:
    parts: list[str] = []
    for argv, label in (
        (["lscpu"], "CPU"),
        (["lsblk", "-o", "NAME,SIZE,TYPE,MOUNTPOINT,MODEL"], "Diskler"),
        (["lspci", "-nn"], "PCI"),
        (["lsusb"], "USB"),
    ):
        if not _have(argv[0]):
            continue
        code, out, _ = run_process(argv, timeout=20)
        if code == 0 and out.strip():
            parts.append(f"== {label} ==\n{_trim(out, 3000)}")
    return _trim("\n\n".join(parts) or "Donanım bilgisi için lscpu/lsblk/lspci kurulu değil.")


def package_info(args: dict, ctx: ToolContext) -> str:
    name = str(args.get("package") or "").strip()
    if not name:
        return "Paket adı gerekli."
    if _have("dpkg"):
        code, out, err = run_process(["dpkg", "-s", name], timeout=20)
    elif _have("rpm"):
        code, out, err = run_process(["rpm", "-qi", name], timeout=20)
    elif _have("pacman"):
        code, out, err = run_process(["pacman", "-Qi", name], timeout=20)
    else:
        return "Paket yöneticisi bulunamadı (dpkg/rpm/pacman)."
    return _trim(out or err)


def disk_usage(args: dict, ctx: ToolContext) -> str:
    if not _have("df"):
        return _missing("df")
    code, out, err = run_process(["df", "-h"], timeout=15)
    return _trim(out or err)


def network_status(args: dict, ctx: ToolContext) -> str:
    parts = []
    if _have("nmcli"):
        code, out, _ = run_process(["nmcli", "-t", "dev", "status"], timeout=15)
        if code == 0:
            parts.append(_trim(out, 2000))
        code, out, _ = run_process(["nmcli", "-t", "-f", "ACTIVE,SSID,SIGNAL", "dev", "wifi"], timeout=15)
        if code == 0 and out.strip():
            parts.append("Wi-Fi:\n" + _trim(out, 2000))
    if _have("ip"):
        code, out, _ = run_process(["ip", "-brief", "addr"], timeout=10)
        if code == 0:
            parts.append("Arayüzler:\n" + _trim(out, 2000))
        code, out, _ = run_process(["ip", "route", "show", "default"], timeout=10)
        if code == 0 and out.strip():
            parts.append("Varsayılan yol:\n" + _trim(out, 400))
    return _trim("\n\n".join(parts) or "Ağ bilgisi okunamadı.")


def ping_host(args: dict, ctx: ToolContext) -> str:
    host = str(args.get("host") or "").strip()
    if not host:
        return "Hedef host gerekli."
    count = min(int(args.get("count") or 4), 10)
    code, out, err = run_process(["ping", "-c", str(count), "-W", "2", host], timeout=30)
    return _trim(out or err)


def list_windows(args: dict, ctx: ToolContext) -> str:
    if _session() == "wayland" and _have("swaymsg"):
        code, out, _ = run_process(["swaymsg", "-t", "get_tree", "-r"], timeout=10)
        if code == 0:
            try:
                tree = json.loads(out)
            except ValueError:
                return _trim(out)
            rows = []

            def walk(node):
                name = node.get("name")
                if node.get("type") in ("con", "floating_con") and name:
                    rows.append(f"{node.get('app_id') or node.get('window_properties', {}).get('class', '?')}: {name}")
                for child in node.get("nodes", []) + node.get("floating_nodes", []):
                    walk(child)

            walk(tree)
            return _trim("\n".join(rows) or "(pencere yok)")
    if _have("wmctrl"):
        code, out, _ = run_process(["wmctrl", "-l"], timeout=10)
        if code == 0:
            return _trim(out or "(pencere yok)")
    if _have("xdotool"):
        code, out, _ = run_process(["xdotool", "search", "--onlyvisible", "--name", "."], timeout=10)
        if code == 0:
            rows = []
            for window_id in out.split():
                _c, name, _ = run_process(["xdotool", "getwindowname", window_id], timeout=5)
                rows.append(f"{window_id} {name.strip()}")
            return _trim("\n".join(rows) or "(pencere yok)")
    return (
        "Pencere listesi alınamadı. X11 için 'wmctrl' veya 'xdotool', "
        "Sway/Wayland için 'swaymsg' gerekir. GNOME Wayland genel pencere listesi sunmaz."
    )


def screenshot(args: dict, ctx: ToolContext) -> str:
    os.makedirs(SCREENSHOT_DIR, exist_ok=True)
    target = args.get("path") or os.path.join(
        SCREENSHOT_DIR, time.strftime("screen-%Y%m%d-%H%M%S.png")
    )
    target = os.path.abspath(os.path.expanduser(str(target)))
    os.makedirs(os.path.dirname(target) or ".", exist_ok=True)
    session = _session()

    attempts = []
    if _have("grim"):
        attempts.append(["grim", target])
    if _have("gnome-screenshot"):
        attempts.append(["gnome-screenshot", "-f", target])
    if _have("spectacle"):
        attempts.append(["spectacle", "-b", "-n", "-o", target])
    if _have("scrot"):
        attempts.append(["scrot", "-o", target])
    if _have("import") and session == "x11":
        attempts.append(["import", "-window", "root", target])
    if _have("xwd") and session == "x11":
        attempts.append(["xwd", "-root", "-silent", "-out", target])

    errors = []
    for argv in attempts:
        code, _out, err = run_process(argv, timeout=30)
        if code == 0 and os.path.isfile(target) and os.path.getsize(target) > 0:
            return f"Ekran görüntüsü: {target} ({_human(os.path.getsize(target))})"
        errors.append(f"{argv[0]}: {_trim(err, 200)}")
    hint = (
        "Wayland: 'grim' (veya GNOME'da gnome-screenshot), X11: 'scrot' veya 'import' kurun."
    )
    return f"Ekran görüntüsü alınamadı. {hint}\n" + "\n".join(errors)


def ocr_image(args: dict, ctx: ToolContext) -> str:
    path = str(args.get("path") or "")
    if not path or not os.path.isfile(path):
        return f"Görüntü yok: {path}"
    if not _have("tesseract"):
        return _missing("tesseract", "sudo apt install tesseract-ocr tesseract-ocr-tur")
    languages = args.get("languages") or "tur+eng"
    code, out, err = run_process(
        ["tesseract", path, "stdout", "-l", str(languages)], timeout=ctx.limit(90)
    )
    if code != 0:
        return f"OCR başarısız: {_trim(err, 400)}"
    return _trim(out or "(metin bulunamadı)")


def clipboard_get(args: dict, ctx: ToolContext) -> str:
    for argv in (["wl-paste", "--no-newline"], ["xclip", "-selection", "clipboard", "-o"]):
        if not _have(argv[0]):
            continue
        code, out, err = run_process(argv, timeout=10)
        if code == 0:
            return _trim(out or "(pano boş)")
    return "Pano okunamadı (wl-clipboard veya xclip gerekir)."


def audit_tail(args: dict, ctx: ToolContext) -> str:
    log = ctx.audit or AuditLog(AUDIT_FILE)
    return _trim(log.tail_text(int(args.get("lines") or 25)))


def screen_state(args: dict, ctx: ToolContext) -> str:
    """Active window + screenshot + optional OCR: a cheap 'read the screen'."""
    parts = ["== Pencereler ==", list_windows({}, ctx)]
    shot = screenshot({}, ctx)
    parts += ["", "== Ekran görüntüsü ==", shot]
    image_path = ""
    if shot.startswith("Ekran görüntüsü:"):
        image_path = shot.split("Ekran görüntüsü:", 1)[1].split("(", 1)[0].strip()
    if image_path and args.get("ocr", True):
        parts += ["", "== Ekrandaki metin (OCR) ==", ocr_image({"path": image_path}, ctx)]
    return _trim("\n".join(parts))


# ---------------------------------------------------------------------------
# write tools
# ---------------------------------------------------------------------------
def write_file(args: dict, ctx: ToolContext) -> str:
    path = os.path.abspath(os.path.expanduser(str(args.get("path") or "")))
    content = str(args.get("content") or "")
    append = bool(args.get("append", False))
    if not path:
        return "Yol gerekli."
    try:
        os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
        mode = "a" if append else "w"
        with open(path, mode, encoding="utf-8") as handle:
            handle.write(content)
    except OSError as err:
        return f"Yazılamadı: {err}"
    return f"{'Eklendi' if append else 'Yazıldı'}: {path} ({len(content)} karakter)"


def make_directory(args: dict, ctx: ToolContext) -> str:
    path = os.path.abspath(os.path.expanduser(str(args.get("path") or "")))
    try:
        os.makedirs(path, exist_ok=True)
    except OSError as err:
        return f"Oluşturulamadı: {err}"
    return f"Dizin hazır: {path}"


def copy_path(args: dict, ctx: ToolContext) -> str:
    source = os.path.abspath(os.path.expanduser(str(args.get("source") or "")))
    destination = os.path.abspath(os.path.expanduser(str(args.get("destination") or "")))
    if not os.path.exists(source):
        return f"Kaynak yok: {source}"
    try:
        if os.path.isdir(source):
            shutil.copytree(source, destination, dirs_exist_ok=True)
        else:
            os.makedirs(os.path.dirname(destination) or ".", exist_ok=True)
            shutil.copy2(source, destination)
    except OSError as err:
        return f"Kopyalanamadı: {err}"
    return f"Kopyalandı: {source} → {destination}"


def move_path(args: dict, ctx: ToolContext) -> str:
    source = os.path.abspath(os.path.expanduser(str(args.get("source") or "")))
    destination = os.path.abspath(os.path.expanduser(str(args.get("destination") or "")))
    if not os.path.exists(source):
        return f"Kaynak yok: {source}"
    try:
        os.makedirs(os.path.dirname(destination) or ".", exist_ok=True)
        shutil.move(source, destination)
    except OSError as err:
        return f"Taşınamadı: {err}"
    return f"Taşındı: {source} → {destination}"


def delete_path(args: dict, ctx: ToolContext) -> str:
    raw = str(args.get("path") or "").strip()
    path = os.path.abspath(os.path.expanduser(raw))
    home = os.path.expanduser("~")
    if raw in ("/", "~") or path in ("/", home, os.path.abspath(os.sep)):
        return "Güvenlik: kök veya ev dizini silinemez."
    if not os.path.exists(path):
        return f"Yol yok: {path}"
    try:
        if os.path.isdir(path):
            if not args.get("recursive"):
                return "Dizin silmek için recursive=true gerekli."
            shutil.rmtree(path)
        else:
            os.unlink(path)
    except OSError as err:
        return f"Silinemedi: {err}"
    return f"Silindi: {path}"


def set_clipboard(args: dict, ctx: ToolContext) -> str:
    text = str(args.get("text") or "")
    if _have("wl-copy"):
        code, _out, err = run_process_input(["wl-copy"], text, timeout=10)
    elif _have("xclip"):
        code, _out, err = run_process_input(
            ["xclip", "-selection", "clipboard"], text, timeout=10
        )
    else:
        return "Pano yazılamadı (wl-clipboard veya xclip gerekir)."
    if code != 0:
        return f"Pano hatası: {_trim(err, 300)}"
    return f"Panoya kopyalandı ({len(text)} karakter)"


# ---------------------------------------------------------------------------
# execute tools
# ---------------------------------------------------------------------------
def run_command(args: dict, ctx: ToolContext) -> str:
    command = str(args.get("command") or "").strip()
    if not command:
        return "Komut boş."
    cwd = os.path.expanduser(str(args.get("cwd") or ctx.cwd or "")) or None
    if cwd and not os.path.isdir(cwd):
        return f"Çalışma dizini yok: {cwd}"
    code, out, err = run_process(
        ["/bin/sh", "-c", command], timeout=ctx.limit(args.get("timeout")), cwd=cwd
    )
    body = out.strip()
    if err.strip():
        body += ("\n" if body else "") + "[stderr]\n" + err.strip()
    if code == -1:
        return f"Komut çalıştırılamadı: {err}"
    if code == -2:
        return f"Zaman aşımı: {command}\n{body}"
    return _trim(f"[çıkış kodu {code}]\n{body or '(çıktı yok)'}")


def _input_backend() -> tuple[str, str] | None:
    if _have("ydotool") and _session() == "wayland":
        return "ydotool", "sudo apt install ydotool && sudo systemctl enable --now ydotool"
    if _have("xdotool"):
        return "xdotool", ""
    if _have("ydotool"):
        return "ydotool", ""
    return None


def type_text(args: dict, ctx: ToolContext) -> str:
    text = str(args.get("text") or "")
    if not text:
        return "Metin boş."
    backend = _input_backend()
    if not backend:
        return "Sanal klavye yok. X11: xdotool, Wayland: ydotool (+ ydotoold) kurun."
    if backend[0] == "xdotool":
        code, out, err = run_process(
            ["xdotool", "type", "--clearmodifiers", "--delay", "12", text],
            timeout=ctx.limit(60),
        )
    else:
        code, out, err = run_process(["ydotool", "type", "--", text], timeout=ctx.limit(60))
    if code != 0:
        return f"Yazılamadı: {_trim(err or out, 400)} {backend[1]}"
    return f"{len(text)} karakter yazıldı ({backend[0]})"


def key_press(args: dict, ctx: ToolContext) -> str:
    keys = str(args.get("keys") or "").strip()
    if not keys:
        return "Tuş kombinasyonu boş (örn. ctrl+alt+t, Return, super)."
    backend = _input_backend()
    if not backend:
        return "Sanal klavye yok (xdotool / ydotool gerekir)."
    if backend[0] == "xdotool":
        code, out, err = run_process(["xdotool", "key", keys], timeout=20)
    else:
        code, out, err = run_process(["ydotool", "key", keys], timeout=20)
    if code != 0:
        return f"Tuş gönderilemedi: {_trim(err or out, 400)}"
    return f"Tuş gönderildi: {keys}"


def mouse_move(args: dict, ctx: ToolContext) -> str:
    x = int(args.get("x") or 0)
    y = int(args.get("y") or 0)
    backend = _input_backend()
    if not backend:
        return "Fare kontrolü yok (xdotool / ydotool gerekir)."
    if backend[0] == "xdotool":
        code, out, err = run_process(["xdotool", "mousemove", str(x), str(y)], timeout=20)
    else:
        code, out, err = run_process(["ydotool", "mousemove", "--absolute", "-x", str(x), "-y", str(y)], timeout=20)
    return f"Fare taşındı: {x},{y}" if code == 0 else f"Hareket ettirilemedi: {_trim(err or out, 300)}"


def mouse_click(args: dict, ctx: ToolContext) -> str:
    button = str(int(args.get("button") or 1))
    backend = _input_backend()
    if not backend:
        return "Fare kontrolü yok (xdotool / ydotool gerekir)."
    if backend[0] == "xdotool":
        code, out, err = run_process(["xdotool", "click", button], timeout=20)
    else:
        code, out, err = run_process(["ydotool", "click", button], timeout=20)
    return f"Tıklandı (düğme {button})" if code == 0 else f"Tıklanamadı: {_trim(err or out, 300)}"


def open_path(args: dict, ctx: ToolContext) -> str:
    path = str(args.get("path") or "").strip()
    if not path:
        return "Yol boş."
    if "://" in path:
        code, out, err = run_process(["xdg-open", path], timeout=20)
    else:
        full = os.path.abspath(os.path.expanduser(path))
        if not os.path.exists(full):
            return f"Yol yok: {full}"
        code, out, err = run_process(["xdg-open", full], timeout=20)
    if code != 0:
        return f"Açılamadı: {_trim(err or out, 400)}"
    return f"Açıldı: {path}"


def notify(args: dict, ctx: ToolContext) -> str:
    if not _have("notify-send"):
        return "notify-send yok (libnotify-bin)."
    title = str(args.get("title") or "GlassAI")
    message = str(args.get("message") or "")
    code, out, err = run_process(["notify-send", title, message], timeout=10)
    return "Bildirim gönderildi" if code == 0 else f"Bildirim hatası: {_trim(err or out, 300)}"


def focus_window(args: dict, ctx: ToolContext) -> str:
    target = str(args.get("window") or "").strip()
    if not target:
        return "Pencere adı gerekli."
    if _have("wmctrl"):
        code, out, err = run_process(["wmctrl", "-a", target], timeout=15)
        if code == 0:
            return f"Odaklandı: {target}"
    if _have("xdotool"):
        code, out, err = run_process(["xdotool", "search", "--name", target], timeout=15)
        if code == 0 and out.split():
            window_id = out.split()[0]
            code, out, err = run_process(["xdotool", "windowactivate", window_id], timeout=15)
            if code == 0:
                return f"Odaklandı: {target}"
    if _have("swaymsg"):
        escaped = target.replace("'", "")
        code, out, err = run_process(["swaymsg", f'[title="{escaped}"] focus'], timeout=15)
        if code == 0:
            return f"Odaklandı: {target}"
    return "Pencere odaklanamadı (wmctrl / xdotool / swaymsg gerekir)."


# ---------------------------------------------------------------------------
# system tools
# ---------------------------------------------------------------------------
def service_control(args: dict, ctx: ToolContext) -> str:
    unit = str(args.get("unit") or "").strip()
    action = str(args.get("action") or "status").strip()
    if action not in ("start", "stop", "restart", "status", "enable", "disable", "reload"):
        return f"Geçersiz eylem: {action}"
    if not unit:
        return "Birim adı gerekli (örn. ssh.service)."
    if not _have("systemctl"):
        return _missing("systemctl")
    code, out, err = run_process(["systemctl", action, unit], timeout=45)
    return _trim(f"[çıkış kodu {code}]\n{out or err}")


def package_install(args: dict, ctx: ToolContext) -> str:
    name = str(args.get("package") or "").strip()
    if not name:
        return "Paket adı gerekli."
    if _have("apt-get"):
        argv = ["sudo", "apt-get", "install", "-y", name]
    elif _have("dnf"):
        argv = ["sudo", "dnf", "install", "-y", name]
    elif _have("pacman"):
        argv = ["sudo", "pacman", "-S", "--needed", "--noconfirm", name]
    else:
        return "Desteklenen paket yöneticisi yok."
    code, out, err = run_process(argv, timeout=ctx.limit(300))
    return _trim(f"[çıkış kodu {code}]\n{out or err}")


def power_action(args: dict, ctx: ToolContext) -> str:
    action = str(args.get("action") or "").strip()
    mapping = {
        "shutdown": ["systemctl", "poweroff"],
        "reboot": ["systemctl", "reboot"],
        "suspend": ["systemctl", "suspend"],
        "lock": ["loginctl", "lock-session"],
    }
    if action not in mapping:
        return "Eylem: shutdown, reboot, suspend veya lock."
    code, out, err = run_process(mapping[action], timeout=20)
    return f"{action} gönderildi" if code == 0 else f"Başarısız: {_trim(err or out, 300)}"


# ---------------------------------------------------------------------------
# registry
# ---------------------------------------------------------------------------
def _string(description: str, **extra) -> dict:
    return {"type": "string", "description": description, **extra}


def _integer(description: str, **extra) -> dict:
    return {"type": "integer", "description": description, **extra}


def _boolean(description: str) -> dict:
    return {"type": "boolean", "description": description}


TOOL_LIST: list[Tool] = [
    # read ---------------------------------------------------------------
    Tool("system_info", "Dağıtım, çekirdek, CPU, RAM ve oturum türünü özetler.", READ,
         handler=system_info, category="system"),
    Tool("list_directory", "Bir dizinin içeriğini listeler.", READ,
         properties={"path": _string("Dizin yolu (varsayılan ~)")},
         handler=list_directory, path_args=("path",), checks_paths=True, category="files"),
    Tool("read_file", "Bir metin dosyasını okur.", READ,
         properties={"path": _string("Dosya yolu"),
                     "max_bytes": _integer("En fazla okunacak bayt (varsayılan 200000)")},
         required=["path"], handler=read_file, path_args=("path",), checks_paths=True,
         category="files"),
    Tool("find_files", "Ad desenine göre dosya arar (fd/find).", READ,
         properties={"path": _string("Arama kökü"), "pattern": _string("Glob deseni, örn. *.py"),
                     "max_results": _integer("En fazla sonuç")},
         required=["pattern"], handler=find_files, path_args=("path",), checks_paths=True,
         category="files"),
    Tool("search_text", "Dosyaların içinde metin arar (rg/grep).", READ,
         properties={"query": _string("Aranacak metin veya regex"),
                     "path": _string("Arama kökü (varsayılan .)"),
                     "max_results": _integer("En fazla satır")},
         required=["query"], handler=search_text, path_args=("path",), checks_paths=True,
         category="files"),
    Tool("list_processes", "Çalışan süreçleri CPU/bellek sırasıyla listeler.", READ,
         properties={"sort": _string("cpu veya mem"), "limit": _integer("Satır sayısı")},
         handler=list_processes, category="system"),
    Tool("systemd_status", "Başarısız servisleri veya tek bir servisin durumunu gösterir.", READ,
         properties={"unit": _string("Servis adı (opsiyonel)")},
         handler=systemd_status, category="system"),
    Tool("journal_errors", "systemd günlüğündeki hataları okur.", READ,
         properties={"unit": _string("Servis adı (opsiyonel)"),
                     "lines": _integer("Satır sayısı"), "since": _string("Zaman aralığı, örn. '1 hour ago'")},
         handler=journal_errors, category="system"),
    Tool("kernel_errors", "Çekirdek günlüğündeki hata/uyarıları okur (dmesg/journalctl -k).", READ,
         properties={"lines": _integer("Satır sayısı")},
         handler=kernel_errors, category="system"),
    Tool("hardware_info", "CPU, disk, PCI ve USB donanımını listeler.", READ,
         handler=hardware_info, category="hardware"),
    Tool("package_info", "Kurulu bir paketin sürüm ve açıklamasını gösterir.", READ,
         properties={"package": _string("Paket adı")}, required=["package"],
         handler=package_info, category="system"),
    Tool("disk_usage", "Disk doluluk oranlarını gösterir.", READ,
         handler=disk_usage, category="system"),
    Tool("network_status", "Ağ arayüzleri, Wi-Fi ve varsayılan yolu gösterir.", READ,
         handler=network_status, network=True, category="network"),
    Tool("ping_host", "Bir host'a ping atar.", READ,
         properties={"host": _string("Hedef host"), "count": _integer("Paket sayısı")},
         required=["host"], handler=ping_host, network=True, category="network"),
    Tool("list_windows", "Açık pencereleri listeler (wmctrl/xdotool/swaymsg).", READ,
         handler=list_windows, category="desktop"),
    Tool("screenshot", "Ekran görüntüsü alır ve dosya yolunu döndürür.", WRITE,
         properties={"path": _string("Kaydedilecek yol (opsiyonel)")},
         handler=screenshot, path_args=("path",), checks_paths=True, category="desktop"),
    Tool("ocr_image", "Bir görüntüdeki metni OCR ile okur (tesseract).", READ,
         properties={"path": _string("Görüntü yolu"), "languages": _string("OCR dilleri, örn. tur+eng")},
         required=["path"], handler=ocr_image, path_args=("path",), checks_paths=True,
         category="desktop"),
    Tool("screen_state", "Pencereleri, ekran görüntüsünü ve OCR metnini birlikte verir.", READ,
         properties={"ocr": _boolean("OCR çalıştırılsın mı (varsayılan evet)")},
         handler=screen_state, category="desktop"),
    Tool("clipboard_get", "Panodaki metni okur.", READ, handler=clipboard_get, category="desktop"),
    Tool("audit_tail", "Ajanın son eylemlerini denetim kaydından okur.", READ,
         properties={"lines": _integer("Satır sayısı")}, handler=audit_tail, category="agent"),
    # write --------------------------------------------------------------
    Tool("write_file", "Bir dosyaya metin yazar veya ekler.", WRITE,
         properties={"path": _string("Dosya yolu"), "content": _string("İçerik"),
                     "append": _boolean("Sonuna ekle")},
         required=["path", "content"], handler=write_file, path_args=("path",),
         checks_paths=True, category="files"),
    Tool("make_directory", "Dizin oluşturur (üst dizinlerle birlikte).", WRITE,
         properties={"path": _string("Dizin yolu")}, required=["path"],
         handler=make_directory, path_args=("path",), checks_paths=True, category="files"),
    Tool("copy_path", "Dosya veya dizin kopyalar.", WRITE,
         properties={"source": _string("Kaynak"), "destination": _string("Hedef")},
         required=["source", "destination"], handler=copy_path,
         path_args=("source", "destination"), checks_paths=True, category="files"),
    Tool("move_path", "Dosya veya dizini taşır/yeniden adlandırır.", WRITE,
         properties={"source": _string("Kaynak"), "destination": _string("Hedef")},
         required=["source", "destination"], handler=move_path,
         path_args=("source", "destination"), checks_paths=True, category="files"),
    Tool("delete_path", "Dosya veya dizini siler (dizin için recursive gerekir).", DESTRUCTIVE,
         properties={"path": _string("Silinecek yol"), "recursive": _boolean("Dizini içeriğiyle sil")},
         required=["path"], handler=delete_path, path_args=("path",), checks_paths=True,
         category="files"),
    Tool("set_clipboard", "Panoya metin yazar.", WRITE,
         properties={"text": _string("Metin")}, required=["text"],
         handler=set_clipboard, category="desktop"),
    # execute ------------------------------------------------------------
    Tool("run_command", "Bir kabuk komutu çalıştırır ve çıktısını döndürür.", EXECUTE,
         properties={"command": _string("Çalıştırılacak komut"),
                     "cwd": _string("Çalışma dizini (opsiyonel)"),
                     "timeout": _integer("Saniye cinsinden zaman aşımı")},
         required=["command"], handler=run_command, path_args=("cwd",), checks_paths=True,
         category="system"),
    Tool("type_text", "Etkin pencereye metin yazar (xdotool/ydotool).", EXECUTE,
         properties={"text": _string("Yazılacak metin")}, required=["text"],
         handler=type_text, category="desktop"),
    Tool("key_press", "Tuş veya kombinasyon gönderir, örn. ctrl+alt+t.", EXECUTE,
         properties={"keys": _string("Tuş kombinasyonu")}, required=["keys"],
         handler=key_press, category="desktop"),
    Tool("mouse_move", "Fareyi mutlak koordinata taşır.", EXECUTE,
         properties={"x": _integer("X"), "y": _integer("Y")}, required=["x", "y"],
         handler=mouse_move, category="desktop"),
    Tool("mouse_click", "Fare düğmesine tıklar.", EXECUTE,
         properties={"button": _integer("1=sol, 2=orta, 3=sağ")},
         handler=mouse_click, category="desktop"),
    Tool("open_path", "Dosya, dizin veya URL'yi varsayılan uygulamayla açar.", EXECUTE,
         properties={"path": _string("Yol veya URL")}, required=["path"],
         handler=open_path, path_args=("path",), checks_paths=True, category="desktop"),
    Tool("notify", "Masaüstü bildirimi gönderir.", EXECUTE,
         properties={"title": _string("Başlık"), "message": _string("Mesaj")},
         required=["message"], handler=notify, category="desktop"),
    Tool("focus_window", "Başlığına göre bir pencereye odaklanır.", EXECUTE,
         properties={"window": _string("Pencere başlığı")}, required=["window"],
         handler=focus_window, category="desktop"),
    # system -------------------------------------------------------------
    Tool("service_control", "systemd servisini başlatır/durdurur/yeniden başlatır.", SYSTEM,
         properties={"unit": _string("Servis adı, örn. ssh.service"),
                     "action": _string("start|stop|restart|status|enable|disable|reload")},
         required=["unit", "action"], handler=service_control, category="system"),
    Tool("package_install", "Paket kurar (sudo gerekir).", SYSTEM,
         properties={"package": _string("Paket adı")}, required=["package"],
         handler=package_install, network=True, category="system"),
    Tool("power_action", "Makineyi kapatır, yeniden başlatır, askıya alır veya oturumu kilitler.", DESTRUCTIVE,
         properties={"action": _string("shutdown|reboot|suspend|lock")}, required=["action"],
         handler=power_action, category="system"),
]

TOOLS: dict[str, Tool] = {tool.name: tool for tool in TOOL_LIST}


def registry() -> dict[str, Tool]:
    return dict(TOOLS)


def tool_definitions(names: list[str] | None = None) -> list[dict]:
    """OpenAI ``tools`` payload for the model."""
    chosen = TOOLS if names is None else {name: TOOLS[name] for name in names if name in TOOLS}
    return [tool.schema() for tool in chosen.values()]


def catalog_text() -> str:
    """Compact tool list used by the planner prompt."""
    lines = []
    for tool in TOOL_LIST:
        args = ", ".join(tool.properties) or "-"
        lines.append(f"- {tool.name}({args}) [{tool.risk}]: {tool.description}")
    return "\n".join(lines)


def _human(size: float) -> str:
    value = float(size)
    for unit in ("B", "KB", "MB", "GB", "TB"):
        if value < 1024 or unit == "TB":
            return f"{value:.0f} {unit}" if unit == "B" else f"{value:.1f} {unit}"
        value /= 1024
    return f"{int(size)} B"
