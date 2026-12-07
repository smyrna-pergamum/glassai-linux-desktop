"""GlassAI Desktop — a glassmorphism desktop shell for Linux.

The package is split so that the AI stack (``glassai.config``, ``glassai.ai``,
``glassai.mcp``) and the whole agent stack (``glassai.agent``) stay importable
without PyGObject, which keeps them testable on any platform.  GTK code lives in
``glassai.app``, ``glassai.panels``, ``glassai.windows`` and ``glassai.theme``.
"""

__version__ = "0.3.0"
APP_NAME = "GlassAI Desktop"
APP_ID = "org.glassai.DesktopShell"
