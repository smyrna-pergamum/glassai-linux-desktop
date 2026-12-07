"""Command line entry point: ``glassai-agent <command>``.

    glassai-agent tools                 list the governed toolset
    glassai-agent call read_file --arg path=~/notes.txt
    glassai-agent run "Diski ne dolduruyor?"
    glassai-agent mcp                   start the governance MCP server
    glassai-agent audit -n 20           show the audit trail
    glassai-agent doctor                check drivers, session and engines

Exit codes: 0 success, 1 failure/denied, 2 usage error.
"""

from __future__ import annotations

import argparse
import json
import os
import sys

from .. import __version__
from ..config import agent_settings, load_settings
from . import build_governance
from .approval import AutoApprover, PromptApprover, build_approver
from .audit import AuditLog
from .governance import summarize
from .policy import Policy
from .runtime import OpenCodeRuntime, runtime_status
from .tools import TOOL_LIST

# Turkish characters are printed on purpose (the whole UI is Turkish); make sure
# stdout/stderr are UTF-8 even when the locale asks for something else.
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass


def _approver(allow: bool):
    if allow:
        return build_approver("allow")
    if sys.stdin.isatty():
        return PromptApprover()
    return AutoApprover(
        "deny",
        "etkileşimli terminal yok; onay için --allow kullanın (yalnızca güvendiğiniz görevlerde)",
    )


def _parse_pairs(pairs: list[str] | None) -> dict:
    arguments: dict = {}
    for pair in pairs or []:
        if "=" not in pair:
            raise SystemExit(f"--arg değeri anahtar=değer olmalı: {pair}")
        key, value = pair.split("=", 1)
        if value.lower() in ("true", "false"):
            arguments[key] = value.lower() == "true"
        else:
            try:
                arguments[key] = int(value)
            except ValueError:
                arguments[key] = value
    return arguments


# ---------------------------------------------------------------------------
# commands
# ---------------------------------------------------------------------------
def cmd_tools(args) -> int:
    if args.json:
        print(json.dumps([tool.schema()["function"] for tool in TOOL_LIST], ensure_ascii=False, indent=2))
        return 0
    print(f"GlassAI ajan araçları ({len(TOOL_LIST)})\n")
    current = None
    for tool in TOOL_LIST:
        if tool.category != current:
            current = tool.category
            print(f"[{current}]")
        argued = ", ".join(tool.properties) or "—"
        print(f"  {tool.name:<16} {tool.risk:<11} {tool.description}")
        print(f"  {'':<16} argümanlar: {argued}")
    return 0


def cmd_call(args) -> int:
    settings = load_settings()
    agent = agent_settings(settings)
    policy = Policy(
        mode=args.mode or agent.get("mode", "ask"),
        allowed_roots=agent.get("allowed_roots"),
        allow_network=bool(agent.get("allow_network", True)),
        dry_run=bool(agent.get("dry_run", False)) or args.dry_run,
        confirm_risks=agent.get("confirm_risks"),
    )
    governance = build_governance(
        settings, approver=_approver(args.allow), dry_run=args.dry_run
    )
    governance.policy = policy

    arguments = _parse_pairs(args.arg)
    if args.json:
        try:
            extra = json.loads(args.json)
        except ValueError as err:
            print(f"JSON hatası: {err}", file=sys.stderr)
            return 2
        if not isinstance(extra, dict):
            print("--json bir nesne olmalı", file=sys.stderr)
            return 2
        arguments.update(extra)

    tool = governance.tools.get(args.tool)
    if tool is None:
        print(f"Bilinmeyen araç: {args.tool}", file=sys.stderr)
        print("Araçlar için: glassai-agent tools", file=sys.stderr)
        return 2

    print(f"→ {summarize(args.tool, arguments)}", file=sys.stderr)
    result = governance.call(args.tool, arguments)
    print(result.output)
    if result.denied:
        return 1
    return 0 if result.ok else 1


def cmd_run(args) -> int:
    from .orchestrator import Orchestrator, build_planner
    from .runtime import build_runtime

    settings = load_settings()
    agent = agent_settings(settings)
    goal = " ".join(args.goal).strip()
    if not goal:
        print("Bir hedef yazın.", file=sys.stderr)
        return 2

    if args.runtime:
        runtime = build_runtime(settings)
        if runtime is None:
            runtime = OpenCodeRuntime(
                command=agent["runtime"].get("command", "opencode"),
                args=agent["runtime"].get("args", "run"),
            )
        if not runtime.available():
            print(runtime_status(settings), file=sys.stderr)
            return 1
        result = runtime.run(goal, on_event=lambda kind, text: print(f"[{kind}] {text}", file=sys.stderr))
        print(result.as_text())
        return 0 if result.ok else 1

    policy = Policy(
        mode=args.mode or agent.get("mode", "ask"),
        allowed_roots=agent.get("allowed_roots"),
        allow_network=bool(agent.get("allow_network", True)),
        dry_run=bool(agent.get("dry_run", False)) or args.dry_run,
        confirm_risks=agent.get("confirm_risks"),
    )
    governance = build_governance(
        settings, approver=_approver(args.allow), dry_run=args.dry_run
    )
    governance.policy = policy

    def on_event(kind: str, payload) -> None:
        if kind == "thought":
            print(f"· {payload}", file=sys.stderr)
        elif kind == "plan":
            print(f"→ {payload.get('summary')}", file=sys.stderr)
        elif kind == "observation":
            mark = "✓" if payload.get("ok") else "✗"
            print(f"{mark} {payload.get('tool')}: {str(payload.get('output', ''))[:200]}", file=sys.stderr)

    planner = build_planner(settings)
    orchestrator = Orchestrator(
        governance,
        planner,
        on_event=on_event,
        max_steps=int(args.max_steps or agent.get("max_steps", 12)),
        use_langgraph=not args.no_langgraph,
    )
    print(f"GlassAI ajan · {governance.describe()}", file=sys.stderr)
    result = orchestrator.run(goal)
    print(result.as_text())
    if result.error and not result.final:
        return 1
    return 0 if result.ok else 1


def cmd_audit(args) -> int:
    log = AuditLog()
    print(log.tail_text(args.lines))
    print(f"\n(kayıt: {log.path})", file=sys.stderr)
    return 0


def cmd_doctor(args) -> int:
    settings = load_settings()
    agent = agent_settings(settings)
    print(f"GlassAI Desktop {__version__} · ajan tanı\n")
    ok = True

    checks = [
        ("Python 3.10+", sys.version_info >= (3, 10), sys.version.split()[0]),
        ("GTK4 bağlamaları", _has_gi(), "gir1.2-gtk-4.0"),
        ("Libadwaita", _has_gi("Adw", "1"), "gir1.2-adw-1"),
        ("systemctl", _which("systemctl"), "servis yönetimi"),
        ("journalctl", _which("journalctl"), "günlük okuma"),
        ("dmesg", _which("dmesg"), "çekirdek günlüğü"),
        ("xdotool (X11)", _which("xdotool"), "klavye/fare"),
        ("ydotool (Wayland)", _which("ydotool"), "klavye/fare"),
        ("grim (Wayland)", _which("grim"), "ekran görüntüsü"),
        ("scrot (X11)", _which("scrot"), "ekran görüntüsü"),
        ("tesseract", _which("tesseract"), "ekran OCR"),
        ("wl-clipboard", _which("wl-copy"), "pano"),
        ("nmcli", _which("nmcli"), "ağ durumu"),
        ("cage", _which("cage"), "Wayland oturumu"),
        ("opencode", _which("opencode"), "kodlama runtime'ı"),
        ("claude", _which("claude"), "Claude Code CLI"),
        ("codex", _which("codex"), "Codex CLI"),
    ]
    for name, present, hint in checks:
        mark = "✓" if present else "·"
        print(f" {mark} {name:<20} {'hazır' if present else 'yok — ' + hint}")

    print(f"\nOturum: {os.environ.get('XDG_SESSION_TYPE') or ('wayland' if os.environ.get('WAYLAND_DISPLAY') else 'x11' if os.environ.get('DISPLAY') else 'headless')}")
    print(f"Politika: {Policy(mode=agent.get('mode','ask'), allowed_roots=agent.get('allowed_roots'), allow_network=bool(agent.get('allow_network', True))).describe()}")
    print(f"Runtime: {runtime_status(settings)}")
    print(f"Denetim: {AuditLog().path}")

    print("\nMotor:")
    print(f"  seçili: {settings['ai']['engine']}")
    magnitude_url = settings["ai"]["providers"]["magnitude"]["base_url"]
    reachable, detail = _probe(f"{magnitude_url.rstrip('/')}/models")
    print(f"  {'✓' if reachable else '·'} Magnitude {magnitude_url} — {detail}")

    if not os.access(os.path.expanduser("~"), os.W_OK):
        print(" ! Ev dizinine yazılamıyor")
        ok = False
    return 0 if ok else 1


def _which(binary: str) -> bool:
    import shutil

    return shutil.which(binary) is not None


def _has_gi(namespace: str | None = None, version: str | None = None) -> bool:
    try:
        import gi

        if namespace:
            gi.require_version(namespace, version or "1.0")
            __import__(f"gi.repository.{namespace}")
        else:
            gi.require_version("Gtk", "4.0")
            __import__("gi.repository.Gtk")
        return True
    except Exception:
        return False


def _probe(url: str) -> tuple[bool, str]:
    from ..ai import AIError, http_json

    try:
        data = http_json("GET", url, None, "", timeout=3)
    except AIError as err:
        return False, str(err)[:120]
    models = data.get("data") or data.get("models") or []
    return True, f"{len(models)} model"


def cmd_mcp(args) -> int:
    from .mcp_server import main as mcp_main

    return mcp_main([])


# ---------------------------------------------------------------------------
# parser
# ---------------------------------------------------------------------------
def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="glassai-agent",
        description="GlassAI OS-level ajanı: politika, onay ve denetim altında Linux araçları.",
    )
    parser.add_argument("--version", action="version", version=f"GlassAI agent {__version__}")
    sub = parser.add_subparsers(dest="command")

    tools_p = sub.add_parser("tools", help="araçları listele")
    tools_p.add_argument("--json", action="store_true", help="OpenAI araç şeması olarak yazdır")
    tools_p.set_defaults(func=cmd_tools)

    call_p = sub.add_parser("call", help="tek bir aracı çağır")
    call_p.add_argument("tool")
    call_p.add_argument("--json", help="JSON nesnesi olarak argümanlar")
    call_p.add_argument("--arg", action="append", metavar="KEY=VALUE", help="tek argüman (tekrarlanabilir)")
    call_p.add_argument("--mode", choices=["auto", "ask", "strict"])
    call_p.add_argument("--dry-run", action="store_true")
    call_p.add_argument("--allow", action="store_true", help="onay sormadan çalıştır (dikkat)")
    call_p.set_defaults(func=cmd_call)

    run_p = sub.add_parser("run", help="orchestrator ile bir hedef yürüt")
    run_p.add_argument("goal", nargs="+")
    run_p.add_argument("--mode", choices=["auto", "ask", "strict"])
    run_p.add_argument("--max-steps", type=int)
    run_p.add_argument("--dry-run", action="store_true")
    run_p.add_argument("--allow", action="store_true")
    run_p.add_argument("--runtime", action="store_true", help="OpenCode runtime'ına devret")
    run_p.add_argument("--no-langgraph", action="store_true", help="yerleşik grafik çalıştırıcısını kullan")
    run_p.set_defaults(func=cmd_run)

    mcp_p = sub.add_parser("mcp", help="MCP stdio sunucusunu başlat (governance)")
    mcp_p.set_defaults(func=cmd_mcp)

    audit_p = sub.add_parser("audit", help="denetim kaydını göster")
    audit_p.add_argument("-n", "--lines", type=int, default=25)
    audit_p.set_defaults(func=cmd_audit)

    doctor_p = sub.add_parser("doctor", help="ortamı denetle")
    doctor_p.set_defaults(func=cmd_doctor)
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if not getattr(args, "command", None):
        parser.print_help()
        return 0
    return int(args.func(args) or 0)


if __name__ == "__main__":
    sys.exit(main())
