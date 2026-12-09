/* Bottom panel: dock (GlassAI apps + real X11 windows) and the system widget. */
(function () {
  "use strict";
  const { $, call, on, esc } = G;

  const OWN = ["files", "agent", "notes", "windows", "settings", ...Object.keys(G.TOOL_META)];
  let states = {};
  let focused = null;
  let windows = [];
  let apps = [];
  let kbd = null; // keyboard layouts (kbd:state)

  // ------------------------------------------------------------------ dock
  function appForWindow(w) {
    const cls = w.wmclass || "";
    const [inst, klass] = cls.split(".");
    return (
      apps.find((a) => a.wmclass && (a.wmclass === inst || a.wmclass === klass)) ||
      apps.find((a) => {
        const id = a.id.replace(/\.desktop$/, "").toLowerCase();
        return id === inst || id === klass || id.endsWith("." + inst);
      }) ||
      null
    );
  }

  function indicator(state) {
    if (state === "open") return `<span class="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-4 h-1 rounded-full bg-blue-400 transition-all"></span>`;
    if (state === "minimized") return `<span class="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1.5 h-1 rounded-full bg-slate-400 transition-all"></span>`;
    return "";
  }

  function renderDock() {
    const pinned = (G.settings && G.settings.pinned) || {};
    const parts = [];
    for (const id of OWN) {
      const state = states[id] || "closed";
      if (!pinned[id] && state === "closed") continue;
      const meta = G.APP_META[id];
      const active = state === "open" && focused === id;
      parts.push(`
        <button data-own="${id}" class="group relative p-2 rounded-xl transition-all active:scale-95 flex items-center justify-center ${
          state === "open" ? "bg-white/15 shadow-inner" : "hover:bg-white/10"
        } ${active ? "ring-1 ring-white/20" : ""}" title="${esc(meta.title)} · sağ tık: seçenekler">
          <i data-lucide="${meta.icon}" class="w-5 h-5 ${meta.color} transition-transform group-hover:scale-110"></i>
          ${indicator(state)}
        </button>`);
    }
    // foreign windows, grouped by class
    const groups = new Map();
    for (const w of windows) {
      const key = w.wmclass || w.id;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(w);
    }
    if (groups.size && parts.length) parts.push(`<div class="h-6 w-[1px] bg-white/15 mx-0.5"></div>`);
    for (const [key, list] of groups) {
      const app = appForWindow(list[0]);
      const visible = list.some((w) => !w.hidden);
      const isActive = list.some((w) => w.active);
      const img = app && app.iconPath
        ? `<img src="${G.fileUrl(app.iconPath)}" class="w-5 h-5 object-contain transition-transform group-hover:scale-110" draggable="false">`
        : `<i data-lucide="app-window" class="w-5 h-5 text-sky-300 transition-transform group-hover:scale-110"></i>`;
      parts.push(`
        <button data-class="${esc(key)}" class="group relative p-2 rounded-xl transition-all active:scale-95 flex items-center justify-center ${
          visible ? "bg-white/15 shadow-inner" : "hover:bg-white/10"
        } ${isActive ? "ring-1 ring-white/20" : ""}" title="${esc(list.map((w) => w.title).join("\n"))}">
          ${img}
          ${list.length > 1 ? `<span class="absolute -top-0.5 -right-0.5 text-[9px] font-bold bg-blue-500 text-white rounded-full w-4 h-4 flex items-center justify-center">${list.length}</span>` : ""}
          ${indicator(visible ? "open" : "minimized")}
        </button>`);
    }
    $("#taskbar-apps").innerHTML = parts.join("");

    const ai = states.ai || "closed";
    const ind = $("#ai-indicator");
    ind.className = "absolute -bottom-1 left-1/2 -translate-x-1/2 h-1 rounded-full transition-all " +
      (ai === "open" ? "w-4 bg-cyan-300" : ai === "minimized" ? "w-1.5 bg-slate-300" : "hidden");
    G.icons();
  }

  async function clickForeign(key) {
    const list = windows.filter((w) => (w.wmclass || w.id) === key);
    if (!list.length) return;
    const target = list.find((w) => w.active) ? list.find((w) => w.active) : list[0];
    if (target.active && !target.hidden) await call("shell:window-action", target.id, "minimize");
    else await call("shell:window-action", target.id, "activate");
  }

  function contextForOwn(id, btn) {
    const pinned = !!(G.settings.pinned || {})[id];
    const state = states[id] || "closed";
    const items = [];
    if (state === "open") items.push({ label: "Simge durumuna küçült", icon: "minus", command: ["shell:minimize-app", id] });
    else items.push({ label: "Pencereyi aç", icon: "app-window", command: ["shell:open", id] });
    if (id !== "ai") items.push({ label: pinned ? "Sabitlemeyi kaldır" : "Görev çubuğuna sabitle", icon: "pin", command: ["pin:toggle", id] });
    if (state !== "closed") items.push({ label: "Pencereyi kapat", icon: "x", danger: true, command: ["shell:close-app", id] });
    openContext(btn, G.APP_META[id].title, items);
  }

  function contextForForeign(key, btn) {
    const list = windows.filter((w) => (w.wmclass || w.id) === key);
    const items = [];
    for (const w of list.slice(0, 6)) {
      items.push({ label: w.title.slice(0, 40) || key, icon: "app-window", command: ["shell:window-action", w.id, "activate"] });
    }
    items.push({ label: "Küçült", icon: "minus", command: ["shell:window-action", list[0].id, "minimize"] });
    items.push({ label: list.length > 1 ? "Tümünü kapat" : "Kapat", icon: "x", danger: true, command: ["windows:close", list.map((w) => w.id)] });
    const app = appForWindow(list[0]);
    openContext(btn, app ? app.name : key, items);
  }

  function openContext(btn, title, items) {
    call("shell:popup", {
      kind: "context",
      width: 260,
      height: 64 + items.length * 38,
      anchor: G.screenRect(btn),
      data: { title, items },
    });
  }

  // ------------------------------------------------------- system widget
  const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
  const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  function tickClock() {
    const now = new Date();
    $("#live-clock").textContent = now.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
    const en = (G.settings && G.settings.lang) === "EN";
    $("#live-date").textContent = en
      ? `${MONTHS_EN[now.getMonth()]} ${now.getDate()}, ${now.getFullYear()}`
      : `${now.getDate()} ${MONTHS[now.getMonth()]} ${now.getFullYear()}`;
  }

  async function refreshStatus() {
    try {
      const bat = await call("sys:battery");
      const btn = $("#bat-btn");
      if (bat.present) {
        btn.classList.remove("hidden");
        $("#bat-text").textContent = `${bat.percent}%`;
        const name = bat.charging ? "battery-charging" : bat.percent < 20 ? "battery-low" : bat.percent < 60 ? "battery-medium" : "battery-full";
        btn.querySelector("svg, i").outerHTML = `<i data-lucide="${name}" class="w-4 h-4"></i>`;
        btn.title = `Batarya %${bat.percent}${bat.charging ? " · şarj oluyor" : ""}`;
      }
      const net = await call("sys:network");
      const nb = $("#net-btn");
      const icon = !net.online ? "wifi-off" : net.kind === "wifi" ? "wifi" : "network";
      nb.innerHTML = `<i data-lucide="${icon}" class="w-4 h-4"></i>`;
      nb.title = net.online ? `${net.kind === "wifi" ? "Wi-Fi" : "Bağlı"}: ${net.name}` : "Bağlantı yok";
      const vol = await call("sys:volume");
      const vb = $("#vol-btn");
      if (vol.available) {
        vb.classList.remove("hidden");
        vb.innerHTML = `<i data-lucide="${vol.muted || vol.percent === 0 ? "volume-x" : vol.percent < 50 ? "volume-1" : "volume-2"}" class="w-4 h-4"></i>`;
        vb.title = `Ses %${vol.percent}`;
      }
      G.icons();
    } catch {
      /* not fatal */
    }
  }

  function adaptWidgetColor() {
    const dark = G.settings.dark_theme !== false;
    $("#system-status-widget").style.color = dark ? "#ffffff" : "#000000";
    $("#system-status-widget").classList.toggle("drop-shadow-[0_1px_4px_rgba(0,0,0,0.45)]", dark);
  }

  function quickSettings(btn) {
    call("shell:popup", { kind: "quick", width: 340, height: 420, anchor: G.screenRect(btn) });
  }

  // ----------------------------------------------------------------- init
  G.ready(async () => {
    try {
      apps = await call("sys:apps");
    } catch {
      apps = [];
    }
    const s = await call("shell:states");
    states = s.states;
    focused = s.focused;
    const w = await call("shell:windows");
    windows = w.windows || [];
    renderDock();
    adaptWidgetColor();
    tickClock();
    setInterval(tickClock, 5000);
    refreshStatus();
    setInterval(refreshStatus, 20000);

    on("shell:apps", (payload) => {
      states = payload.states;
      focused = payload.focused;
      renderDock();
    });
    on("shell:windows", (payload) => {
      windows = payload.windows || [];
      renderDock();
    });
    document.addEventListener("glass:settings", () => {
      renderDock();
      adaptWidgetColor();
      tickClock();
    });
    document.addEventListener("glass:theme", adaptWidgetColor);

    $("#start-btn").addEventListener("click", () =>
      call("shell:popup", { kind: "start", width: 560, height: 700, anchor: G.screenRect($("#start-btn")) })
    );
    $("#ai-btn").addEventListener("click", () => call("shell:toggle", "ai"));
    $("#ai-btn").addEventListener("contextmenu", (e) => {
      e.preventDefault();
      contextForOwn("ai", $("#ai-btn"));
    });
    $("#taskbar-apps").addEventListener("click", (e) => {
      const own = e.target.closest("[data-own]");
      if (own) return call("shell:toggle", own.dataset.own);
      const fc = e.target.closest("[data-class]");
      if (fc) clickForeign(fc.dataset.class);
    });
    $("#taskbar-apps").addEventListener("contextmenu", (e) => {
      e.preventDefault();
      const own = e.target.closest("[data-own]");
      if (own) return contextForOwn(own.dataset.own, own);
      const fc = e.target.closest("[data-class]");
      if (fc) contextForForeign(fc.dataset.class, fc);
    });
    // keyboard layout indicator: click = next layout, right click = list
    const showKbd = (s) => {
      kbd = s;
      const btn = $("#lang-btn");
      btn.classList.toggle("hidden", !s || !s.available || !s.active);
      if (!s || !s.active) return;
      btn.textContent = s.active.short;
      btn.title = `Klavye: ${s.active.name}${s.layouts.length > 1 ? " · tıkla: sıradaki, sağ tık: liste" : " · sağ tık: düzen ekle"}`;
    };
    call("kbd:state").then(showKbd).catch(() => showKbd(null));
    on("kbd:changed", showKbd);
    $("#lang-btn").addEventListener("click", async () => {
      if (kbd && kbd.layouts.length < 2) return call("shell:open", "settings", { section: "keyboard" });
      showKbd(await call("kbd:next").catch(() => kbd));
    });
    $("#lang-btn").addEventListener("contextmenu", (e) => {
      e.preventDefault();
      const items = ((kbd && kbd.layouts) || []).map((l, i) => ({ label: `${l.short} — ${l.name}`, icon: i === 0 ? "check" : "keyboard", command: ["kbd:select", i] }));
      items.push({ label: "Klavye düzenleri…", icon: "settings", command: ["shell:open", "settings", { section: "keyboard" }] });
      openContext($("#lang-btn"), "Klavye düzeni", items);
    });
    for (const id of ["#net-btn", "#vol-btn", "#bat-btn", "#clock-btn"]) {
      $(id).addEventListener("click", (e) => quickSettings(e.currentTarget));
    }
  });
})();
