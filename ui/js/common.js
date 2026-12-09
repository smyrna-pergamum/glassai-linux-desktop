/* Shared helpers for every GlassAI page (desktop, panel, popup, apps). */
(function () {
  "use strict";

  const G = (window.G = window.G || {});
  G.api = window.glass;
  G.call = (...args) => window.glass.call(...args);
  G.on = (...args) => window.glass.on(...args);

  G.esc = (text) =>
    String(text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  G.$ = (sel, root = document) => root.querySelector(sel);
  G.$$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  G.icons = () => {
    if (window.lucide) window.lucide.createIcons({ attrs: { "stroke-width": 2 } });
  };

  G.icon = (name, cls = "w-4 h-4") => `<i data-lucide="${name}" class="${cls}"></i>`;

  G.fileUrl = (p) => "file://" + String(p).split("/").map(encodeURIComponent).join("/");

  G.bytes = (n) => {
    n = Number(n) || 0;
    const units = ["B", "KB", "MB", "GB", "TB"];
    let i = 0;
    while (n >= 1024 && i < units.length - 1) {
      n /= 1024;
      i++;
    }
    return i === 0 ? `${n} B` : `${n.toFixed(n < 10 ? 1 : 0)} ${units[i]}`;
  };

  G.number = (n) => new Intl.NumberFormat("tr-TR", { notation: "compact" }).format(n || 0);

  // theme -------------------------------------------------------------------
  G.settings = null;
  G.applyTheme = (settings) => {
    const dark = settings ? settings.dark_theme !== false : true;
    document.documentElement.classList.toggle("theme-dark", dark);
    document.documentElement.classList.toggle("theme-light", !dark);
    // accent colour from a SPINNAKER theme (settings.accent = #rrggbb), every shell window
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec((settings && settings.accent) || "");
    const rootStyle = document.documentElement.style;
    if (m) {
      rootStyle.setProperty("--glass-accent", settings.accent);
      rootStyle.setProperty("--glass-accent-rgb", m.slice(1).map((h) => parseInt(h, 16)).join(" "));
    } else {
      rootStyle.removeProperty("--glass-accent");
      rootStyle.removeProperty("--glass-accent-rgb");
    }
    document.dispatchEvent(new CustomEvent("glass:theme", { detail: { dark } }));
  };
  G.saveSettings = async (mutator) => {
    const next = JSON.parse(JSON.stringify(await G.api.settings.get()));
    mutator(next);
    G.settings = await G.api.settings.save(next);
    return G.settings;
  };
  G.ready = async (fn) => {
    G.settings = await G.api.settings.get();
    G.applyTheme(G.settings);
    G.api.settings.onChange((s) => {
      G.settings = s;
      G.applyTheme(s);
      document.dispatchEvent(new CustomEvent("glass:settings", { detail: s }));
    });
    await fn();
    G.icons();
  };

  // toast -------------------------------------------------------------------
  G.toast = (message, kind = "info") => {
    let host = document.getElementById("toast-host");
    if (!host) {
      host = document.createElement("div");
      host.id = "toast-host";
      host.className = "fixed bottom-4 left-1/2 -translate-x-1/2 z-[100] flex flex-col items-center gap-2 pointer-events-none";
      document.body.appendChild(host);
    }
    const el = document.createElement("div");
    const color = kind === "error" ? "border-rose-400/40" : kind === "ok" ? "border-emerald-400/40" : "border-white/20";
    el.className = `glass-dark ${color} px-4 py-2 rounded-xl text-xs text-white shadow-xl window-enter`;
    el.textContent = message;
    host.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  };

  // minimal, safe markdown for chat answers ----------------------------------
  G.markdown = (text) => {
    const blocks = [];
    let src = String(text || "").replace(/```(\w*)\n?([\s\S]*?)(```|$)/g, (_m, _lang, code) => {
      blocks.push(`<pre><code>${G.esc(code.replace(/\n$/, ""))}</code></pre>`);
      return `\u0000${blocks.length - 1}\u0000`;
    });
    src = G.esc(src)
      .replace(/`([^`\n]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?]|$)/g, "$1<em>$2</em>");
    const lines = src.split("\n");
    const out = [];
    let list = null;
    let para = [];
    const flushPara = () => {
      if (para.length) out.push(`<p>${para.join("<br>")}</p>`);
      para = [];
    };
    const flushList = () => {
      if (list) out.push(`<${list.tag}>${list.items.map((i) => `<li>${i}</li>`).join("")}</${list.tag}>`);
      list = null;
    };
    for (const line of lines) {
      const ul = /^\s*[-*•]\s+(.*)$/.exec(line);
      const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
      const heading = /^#{1,4}\s+(.*)$/.exec(line);
      if (ul || ol) {
        flushPara();
        const tag = ul ? "ul" : "ol";
        if (!list || list.tag !== tag) {
          flushList();
          list = { tag, items: [] };
        }
        list.items.push((ul || ol)[1]);
      } else if (heading) {
        flushPara();
        flushList();
        out.push(`<p><strong>${heading[1]}</strong></p>`);
      } else if (!line.trim()) {
        flushPara();
        flushList();
      } else {
        flushList();
        para.push(line);
      }
    }
    flushPara();
    flushList();
    return out.join("").replace(/\u0000(\d+)\u0000/g, (_m, i) => blocks[Number(i)]);
  };

  G.debounce = (fn, ms) => {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  };

  G.uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

  // screen rectangle of an element (for anchored popups)
  G.screenRect = (el) => {
    const r = el.getBoundingClientRect();
    return { x: window.screenX + r.left, y: window.screenY + r.top, width: r.width, height: r.height };
  };

  G.APP_META = {
    ai: { title: "AI Asistan", icon: "bot", tile: "from-indigo-500 via-blue-500 to-cyan-400", color: "text-blue-400" },
    files: { title: "Dosyalar", icon: "folder", tile: "from-sky-400 to-blue-600", color: "text-amber-400" },
    agent: { title: "Sistem Ajanı", icon: "cpu", tile: "from-violet-500 to-fuchsia-600", color: "text-violet-300" },
    windows: { title: "Windows Uygulamaları", icon: "app-window", tile: "from-sky-400 to-indigo-600", color: "text-sky-300" },
    notes: { title: "Notlar", icon: "sticky-note", tile: "from-amber-400 to-orange-500", color: "text-orange-400" },
    settings: { title: "Ayarlar", icon: "settings", tile: "from-slate-400 to-slate-600", color: "text-slate-300" },
  };

  // bundled system tools (electron/tools/index.js); opened like apps, own windows
  G.TOOL_META = {
    muster: { title: "Muster", subtitle: "Görev Yöneticisi", icon: "activity", tile: "from-emerald-400 to-teal-600", color: "text-emerald-400" },
    binnacle: { title: "Binnacle", subtitle: "Kaynak Yöneticisi", icon: "gauge", tile: "from-cyan-400 to-violet-600", color: "text-cyan-300" },
    navarch: { title: "NAVARCH", subtitle: "Sistem Özellikleri", icon: "monitor-cog", tile: "from-sky-400 to-blue-700", color: "text-sky-400" },
    bosun: { title: "Bosun", subtitle: "Aygıt Yöneticisi", icon: "cpu", tile: "from-teal-300 to-cyan-700", color: "text-teal-300" },
    bridge: { title: "Bridge", subtitle: "Bilgisayar Yönetimi", icon: "server-cog", tile: "from-blue-400 to-indigo-700", color: "text-blue-300" },
    logbook: { title: "Logbook", subtitle: "Ayar Defteri", icon: "book-key", tile: "from-amber-300 to-orange-600", color: "text-amber-300" },
    spinnaker: { title: "SPINNAKER", subtitle: "Tema Stüdyosu", icon: "palette", tile: "from-pink-400 to-purple-600", color: "text-pink-300" },
    heliograph: { title: "Heliograph", subtitle: "Ekran Klavyesi", icon: "keyboard", tile: "from-yellow-300 to-amber-600", color: "text-yellow-300" },
  };
  for (const [id, m] of Object.entries(G.TOOL_META)) G.APP_META[id] = { ...m, tool: true };
})();
