#!/usr/bin/env python3
"""
GlassAI Desktop — glassmorphism desktop shell for Linux (GTK4 + Libadwaita)
===========================================================================

A glassmorphism desktop shell written in Python:

- a centered top search bar (apps / files / AI commands)
- desktop shortcuts plus free-floating windows you can drag, resize,
  maximise and minimise inside the shell
- a bottom dock with an AUTO-mode AI assistant
- a borderless adaptive system widget (Wi-Fi, language, battery, clock)

AI engines
----------
Magnitude (local, OpenAI-compatible), any local OpenAI-compatible server
(Ollama, LM Studio), a remote API key, Claude Code CLI, or OpenAI Codex CLI.
MCP tool servers (``claude mcp serve``, ``codex mcp-server``, custom) can be
attached to the OpenAI-compatible engines.

Running
-------
    ./glassai_desktop.py                 # windowed, inside your session
    GLASSAI_SESSION=1 ./glassai_desktop.py   # fullscreen session shell

Session mode is what the login-screen entry uses (see README).

Requirements (Ubuntu/Debian):
    sudo apt install python3-gi python3-gi-cairo gir1.2-gtk-4.0 gir1.2-adw-1
    # optional: the Wayland kiosk compositor for a real Wayland session
    sudo apt install cage
"""

import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

from glassai import __version__  # noqa: E402
from glassai.app import main  # noqa: E402


def _handle_version(argv: list[str]) -> bool:
    if "--version" not in argv and "-V" not in argv:
        return False
    print(f"GlassAI Desktop {__version__}")
    print(f"GTK4 + Libadwaita shell · Python {sys.version.split()[0]}")
    return True


if __name__ == "__main__":
    if _handle_version(sys.argv):
        sys.exit(0)
    sys.exit(main(sys.argv))
