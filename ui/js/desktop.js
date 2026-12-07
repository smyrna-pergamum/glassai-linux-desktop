/* Desktop layer: wallpaper + shortcuts + right-click menu. */
(function () {
  "use strict";
  const { $, call, esc } = G;

  const SHORTCUTS = [
    { app: "files", label: "Dosyalarım", icon: "folder", tile: "from-sky-400 to-blue-600" },
    { app: "ai", label: "AI Asistan", icon: "bot", tile: "from-indigo-500 via-blue-500 to-cyan-400" },
    { app: "agent", label: "Sistem Ajanı", icon: "cpu", tile: "from-violet-500 to-fuchsia-600" },
    { action: "browser", label: "Tarayıcı", icon: "globe", tile: "from-cyan-400 to-teal-600" },
    { app: "notes", label: "Notlar", icon: "sticky-note", tile: "from-amber-400 to-orange-500" },
    { action: "terminal", label: "Terminal", icon: "terminal", tile: "from-slate-600 to-slate-800" },
  ];

  function render() {
    $("#shortcuts").innerHTML = SHORTCUTS.map(
      (s, i) => `
      <button data-index="${i}" class="group flex flex-col items-center gap-1.5 w-20 p-2 rounded-xl hover:bg-white/10 transition">
        <div class="w-11 h-11 rounded-xl bg-gradient-to-br ${s.tile} flex items-center justify-center shadow-lg group-hover:scale-105 transition keep-white">
          <i data-lucide="${s.icon}" class="w-6 h-6 text-white"></i>
        </div>
        <span class="desktop-icon-label text-[11px] font-medium text-white drop-shadow">${esc(s.label)}</span>
      </button>`
    ).join("");
    G.icons();
  }

  async function activate(s) {
    try {
      if (s.app) await call("shell:open", s.app);
      else if (s.action === "browser") await call("sys:open-url", "https://duckduckgo.com");
      else if (s.action === "terminal") await call("sys:terminal");
    } catch (err) {
      G.toast(err.message, "error");
    }
  }

  function applyWallpaper() {
    const dark = G.settings.dark_theme !== false;
    document.body.classList.toggle("wallpaper-dark", dark);
    document.body.classList.toggle("wallpaper-light", !dark);
    $("#waves").style.opacity = dark ? "0.65" : "0.45";
    document.querySelectorAll("[data-orb]").forEach((o) => (o.style.opacity = dark ? "1" : "0.55"));
    document.querySelectorAll(".desktop-icon-label").forEach((l) => {
      l.style.color = dark ? "#ffffff" : "#0f172a";
    });
  }

  G.ready(async () => {
    render();
    applyWallpaper();
    document.addEventListener("glass:theme", applyWallpaper);
    $("#shortcuts").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-index]");
      if (btn) activate(SHORTCUTS[Number(btn.dataset.index)]);
    });
    document.body.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      call("shell:popup", {
        kind: "context",
        width: 240,
        height: 236,
        anchor: { x: window.screenX + e.clientX + 120, y: window.screenY + e.clientY, width: 0, height: 0 },
        below: true,
        data: {
          title: "Masaüstü",
          items: [
            { label: "Terminal aç", icon: "terminal", command: ["sys:terminal"] },
            { label: "Dosyalar", icon: "folder", command: ["shell:open", "files"] },
            { label: "AI Asistan", icon: "bot", command: ["shell:open", "ai"] },
            { label: G.settings.dark_theme !== false ? "Açık zemine geç" : "Koyu zemine geç", icon: "sun", command: ["theme:toggle"] },
            { label: "Ayarlar", icon: "settings", command: ["shell:open", "settings"] },
          ],
        },
      });
    });
  });
})();
