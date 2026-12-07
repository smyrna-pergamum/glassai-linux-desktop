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

  // settings.accent (#rrggbb) → --glass-accent / --glass-accent-rgb, also tints the orbs
  function applyAccent() {
    const root = document.documentElement;
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(G.settings.accent || "");
    if (!m) {
      root.style.removeProperty("--glass-accent");
      root.style.removeProperty("--glass-accent-rgb");
      document.querySelectorAll("[data-orb]").forEach((o) => (o.style.backgroundColor = ""));
      return;
    }
    const rgb = m.slice(1).map((h) => parseInt(h, 16)).join(" ");
    root.style.setProperty("--glass-accent", G.settings.accent);
    root.style.setProperty("--glass-accent-rgb", rgb);
    const orbs = document.querySelectorAll("[data-orb]");
    if (orbs[0]) orbs[0].style.backgroundColor = `rgb(${rgb} / 0.3)`;
  }

  // settings.wallpaper: { kind: "image", path, style } shows a picture
  // (SPINNAKER's rendered theme wallpaper); anything else keeps the glass look.
  function applyImage() {
    const wp = G.settings.wallpaper || {};
    const layer = $("#wallpaper-image");
    const on = wp.kind === "image" && !!wp.path;
    document.body.classList.toggle("has-wallpaper-image", on);
    layer.hidden = !on;
    if (on) {
      const url = G.fileUrl(wp.path);
      if (layer.dataset.url !== url) {
        layer.style.backgroundImage = `url("${url}")`;
        layer.dataset.url = url;
      }
      layer.dataset.style = wp.style || "fill";
    } else {
      layer.style.backgroundImage = "";
      delete layer.dataset.url;
    }
  }

  function applyWallpaper() {
    const dark = G.settings.dark_theme !== false;
    applyImage();
    applyAccent();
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
    // settings:changed (e.g. a SPINNAKER theme was applied) → new wallpaper / accent
    document.addEventListener("glass:settings", applyWallpaper);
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
