/* The reusable popup window: start menu, search, context menus, quick settings. */
(function () {
  "use strict";
  const { $, call, on, esc } = G;
  const root = () => $("#popup");
  let apps = null;
  let user = null;
  let context = null;

  async function loadApps() {
    if (!apps) {
      try {
        apps = await call("sys:apps");
      } catch {
        apps = [];
      }
    }
    return apps;
  }

  function appIcon(a, cls = "w-7 h-7") {
    return a.iconPath
      ? `<img src="${G.fileUrl(a.iconPath)}" class="${cls} object-contain" draggable="false">`
      : `<div class="${cls} rounded-lg bg-white/10 flex items-center justify-center"><i data-lucide="app-window" class="w-4 h-4 text-sky-300"></i></div>`;
  }

  async function run(command) {
    const [channel, ...args] = command;
    try {
      if (channel === "theme:toggle") {
        await G.saveSettings((s) => (s.dark_theme = !(s.dark_theme !== false)));
      } else if (channel === "pin:toggle") {
        await G.saveSettings((s) => {
          s.pinned = s.pinned || {};
          s.pinned[args[0]] = !s.pinned[args[0]];
        });
      } else if (channel === "windows:close") {
        for (const id of args[0]) await call("shell:window-action", id, "close");
      } else {
        await call(channel, ...args);
      }
    } catch (err) {
      G.toast(err.message, "error");
      return;
    }
    call("shell:hide-popup");
  }

  // ------------------------------------------------------------ start menu
  const OWN_GRID = [
    ["files", "folder", "bg-amber-500/20 text-amber-400"],
    ["ai", "bot", "bg-blue-500/20 text-blue-400"],
    ["agent", "cpu", "bg-violet-500/20 text-violet-300"],
    ["notes", "sticky-note", "bg-orange-500/20 text-orange-400"],
    ["windows", "app-window", "bg-sky-500/20 text-sky-300"],
    ["settings", "settings", "bg-slate-500/20 text-slate-300"],
  ];

  async function renderStart() {
    const list = await loadApps();
    user = user || (await call("sys:user"));
    root().innerHTML = `
      <div class="p-5 pb-3">
        <div class="flex items-center gap-2 px-3 py-2 rounded-full glass-panel-inner mb-4">
          <i data-lucide="search" class="w-4 h-4 text-slate-300"></i>
          <input id="start-q" class="bg-transparent outline-none text-sm flex-1 text-white placeholder-slate-400" placeholder="Uygulama ara…" autofocus>
        </div>
        <div class="flex items-center justify-between mb-3">
          <span class="text-xs font-semibold text-slate-300">Sabitlenen Uygulamalar</span>
          <button data-cmd='["shell:open","ai"]' class="text-[11px] px-2.5 py-1 rounded-full bg-blue-600/30 text-blue-300 hover:bg-blue-600/50 transition">AI Asistanı Aç &rarr;</button>
        </div>
        <div class="grid grid-cols-5 gap-2 text-center text-xs">
          ${OWN_GRID.map(
            ([id, icon, cls]) => `
            <button data-cmd='["shell:open","${id}"]' class="p-2 rounded-xl hover:bg-white/10 transition flex flex-col items-center gap-1.5">
              <div class="w-10 h-10 rounded-xl ${cls} flex items-center justify-center"><i data-lucide="${icon}" class="w-5 h-5"></i></div>
              <span class="text-slate-200 truncate w-full">${esc(G.APP_META[id].title)}</span>
            </button>`
          ).join("")}
        </div>
      </div>
      <div class="px-5 pb-2">
        <div class="text-xs font-semibold text-slate-300 mb-2">Sistem Araçları</div>
        <div class="grid grid-cols-4 gap-1.5">
          ${Object.entries(G.TOOL_META)
            .map(
              ([id, m]) => `<button data-cmd='["shell:open","${id}"]' class="flex items-center gap-2 p-1.5 rounded-xl hover:bg-white/10 text-left transition" title="${esc(m.title)} — ${esc(m.subtitle)}">
                <div class="w-7 h-7 shrink-0 rounded-lg bg-gradient-to-br ${m.tile} flex items-center justify-center keep-white"><i data-lucide="${m.icon}" class="w-3.5 h-3.5 text-white"></i></div>
                <div class="min-w-0 leading-tight"><div class="text-[11px] text-slate-100 truncate">${esc(m.title)}</div><div class="text-[9px] text-slate-400 truncate">${esc(m.subtitle)}</div></div></button>`
            )
            .join("")}
        </div>
      </div>
      <div class="px-5 flex items-center justify-between">
        <span class="text-xs font-semibold text-slate-300">Tüm Uygulamalar</span>
        <span class="text-[10px] text-slate-400">${list.length} uygulama</span>
      </div>
      <div id="start-list" class="flex-1 overflow-y-auto px-3 py-2 grid grid-cols-2 gap-1 content-start"></div>
      <div class="px-5 py-3 border-t border-white/10 flex items-center justify-between text-xs text-slate-400">
        <div class="flex items-center gap-2">
          <div class="w-7 h-7 rounded-full bg-gradient-to-tr from-sky-400 to-indigo-500 text-white flex items-center justify-center text-[10px] font-bold keep-white">${esc(user.initials)}</div>
          <div class="leading-tight"><div class="text-slate-200">${esc(user.name)}</div><div class="text-[10px]">${esc(user.host)}</div></div>
        </div>
        <div class="flex items-center gap-1">
          <button data-cmd='["sys:terminal"]' class="p-1.5 rounded-lg hover:bg-white/10 text-slate-300" title="Terminal"><i data-lucide="terminal" class="w-4 h-4"></i></button>
          <button data-cmd='["shell:session","lock"]' class="p-1.5 rounded-lg hover:bg-white/10 text-slate-300" title="Kilitle"><i data-lucide="lock" class="w-4 h-4"></i></button>
          <button id="power-btn" class="p-1.5 rounded-lg hover:bg-white/10 text-slate-300" title="Güç"><i data-lucide="power" class="w-4 h-4"></i></button>
        </div>
      </div>
      <div id="power-menu" class="hidden absolute right-4 bottom-14 w-48 rounded-xl glass-dark p-1.5 text-xs">
        <button data-cmd='["shell:session","suspend"]' class="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-white/10"><i data-lucide="moon" class="w-3.5 h-3.5"></i> Uyku</button>
        <button data-cmd='["shell:logout"]' class="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-white/10"><i data-lucide="log-out" class="w-3.5 h-3.5"></i> Oturumu kapat</button>
        <button data-cmd='["shell:session","reboot"]' class="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-white/10"><i data-lucide="rotate-cw" class="w-3.5 h-3.5"></i> Yeniden başlat</button>
        <button data-cmd='["shell:session","poweroff"]' class="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-rose-500/70"><i data-lucide="power" class="w-3.5 h-3.5"></i> Kapat</button>
      </div>`;
    const draw = (q) => {
      const needle = q.trim().toLocaleLowerCase("tr");
      const shown = list.filter((a) => !needle || `${a.name} ${a.comment} ${a.keywords}`.toLocaleLowerCase("tr").includes(needle));
      // GlassAI's own apps and the system tools come first when searching
      const own = needle
        ? Object.entries(G.APP_META).filter(([, m]) => `${m.title} ${m.subtitle || ""}`.toLocaleLowerCase("tr").includes(needle))
        : [];
      $("#start-list").innerHTML =
        own
          .map(
            ([id, m]) => `<button data-cmd='["shell:open","${id}"]' data-own class="flex items-center gap-2.5 p-2 rounded-xl hover:bg-white/10 text-left transition">
              <div class="w-7 h-7 shrink-0 rounded-lg bg-gradient-to-br ${m.tile || "from-sky-400 to-indigo-500"} flex items-center justify-center keep-white"><i data-lucide="${m.icon}" class="w-3.5 h-3.5 text-white"></i></div>
              <span class="text-xs text-slate-100 truncate">${esc(m.title)}</span></button>`
          )
          .join("") +
        shown
          .map(
            (a) => `<button data-app="${esc(a.id)}" class="flex items-center gap-2.5 p-2 rounded-xl hover:bg-white/10 text-left transition" title="${esc(a.comment)}">
              ${appIcon(a)}<span class="text-xs text-slate-100 truncate">${esc(a.name)}</span></button>`
          )
          .join("");
      if (!own.length && !shown.length)
        $("#start-list").innerHTML = `<div class="col-span-2 text-center text-xs text-slate-400 py-6">Uygulama bulunamadı</div>`;
      G.icons();
    };
    draw("");
    $("#start-q").addEventListener("input", (e) => draw(e.target.value));
    $("#start-q").addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        const first = $("#start-list [data-own], #start-list [data-app]");
        if (first) first.click();
      }
    });
    $("#power-btn").addEventListener("click", () => $("#power-menu").classList.toggle("hidden"));
    setTimeout(() => $("#start-q").focus(), 50);
  }

  // ---------------------------------------------------------------- search
  async function renderSearch() {
    const list = await loadApps();
    root().innerHTML = `
      <div class="p-3">
        <div class="flex items-center gap-3 px-4 py-2 rounded-full glass-panel-inner ring-2 ring-blue-500/60">
          <i data-lucide="search" class="w-4 h-4 text-slate-300"></i>
          <input id="q" class="bg-transparent outline-none text-sm flex-1 text-white placeholder-slate-400" placeholder="Uygulama, dosya veya AI'ya soru…">
          <i data-lucide="sparkles" class="w-4 h-4 text-blue-400"></i>
        </div>
      </div>
      <div id="results" class="flex-1 overflow-y-auto px-3 pb-3 space-y-1"></div>`;
    const draw = (q) => {
      const needle = q.trim().toLocaleLowerCase("tr");
      const rows = [];
      if (needle) {
        rows.push(`<button data-ask="${esc(q)}" class="w-full flex items-center gap-3 p-2.5 rounded-xl bg-blue-600/20 border border-blue-500/30 hover:bg-blue-600/30 text-left">
          <div class="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500 via-blue-500 to-cyan-400 flex items-center justify-center keep-white"><i data-lucide="bot" class="w-4 h-4 text-white"></i></div>
          <div class="min-w-0"><div class="text-xs font-semibold text-white">AI Asistan'a sor</div><div class="text-[11px] text-slate-300 truncate">${esc(q)}</div></div>
          <span class="ml-auto text-[10px] text-slate-400">Enter</span></button>`);
      }
      const own = Object.entries(G.APP_META).filter(
        ([, m]) => (!needle && !m.tool) || (needle && `${m.title} ${m.subtitle || ""}`.toLocaleLowerCase("tr").includes(needle))
      );
      for (const [id, m] of own) {
        rows.push(`<button data-cmd='["shell:open","${id}"]' class="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-white/10 text-left">
          <div class="w-8 h-8 rounded-lg bg-gradient-to-br ${m.tile} flex items-center justify-center keep-white"><i data-lucide="${m.icon}" class="w-4 h-4 text-white"></i></div>
          <span class="text-xs text-slate-100">${esc(m.title)}</span>${m.subtitle ? `<span class="text-[10px] text-slate-400">${esc(m.subtitle)}</span>` : ""}<span class="ml-auto text-[10px] text-slate-500">GlassAI</span></button>`);
      }
      const found = list.filter((a) => needle && `${a.name} ${a.comment} ${a.keywords}`.toLocaleLowerCase("tr").includes(needle)).slice(0, 8);
      for (const a of found) {
        rows.push(`<button data-app="${esc(a.id)}" class="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-white/10 text-left">
          ${appIcon(a, "w-8 h-8")}<div class="min-w-0"><div class="text-xs text-slate-100">${esc(a.name)}</div><div class="text-[10px] text-slate-400 truncate">${esc(a.comment)}</div></div></button>`);
      }
      $("#results").innerHTML = rows.join("");
      G.icons();
    };
    draw("");
    const input = $("#q");
    input.addEventListener("input", () => draw(input.value));
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && input.value.trim()) run(["shell:ask", input.value.trim()]);
      if (e.key === "Escape") call("shell:hide-popup");
    });
    setTimeout(() => input.focus(), 50);
  }

  // --------------------------------------------------------------- context
  function renderContext(data) {
    context = data;
    root().innerHTML = `
      <div class="p-1.5 text-xs text-slate-200">
        <div class="px-3 py-2 text-[11px] font-semibold text-slate-400 truncate">${esc(data.title || "")}</div>
        ${data.items
          .map(
            (item, i) => `<button data-item="${i}" class="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg ${
              item.danger ? "hover:bg-rose-500/70" : "hover:bg-white/10"
            } text-left transition"><i data-lucide="${item.icon || "circle"}" class="w-3.5 h-3.5"></i><span class="truncate">${esc(item.label)}</span></button>`
          )
          .join("")}
      </div>`;
  }

  // ---------------------------------------------------------------- quick
  async function renderQuick() {
    const [net, vol, bat, kb] = await Promise.all([
      call("sys:network").catch(() => ({})),
      call("sys:volume").catch(() => ({ available: false })),
      call("sys:battery").catch(() => ({ present: false })),
      call("kbd:state").catch(() => null),
    ]);
    const dark = G.settings.dark_theme !== false;
    const now = new Date();
    root().innerHTML = `
      <div class="p-4 space-y-3 text-xs">
        <div class="glass-panel-inner rounded-2xl p-3.5">
          <div class="text-2xl font-bold text-white">${now.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}</div>
          <div class="text-slate-300">${now.toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</div>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <div class="glass-panel-inner rounded-2xl p-3 flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-xl bg-sky-500/25 text-sky-300 flex items-center justify-center"><i data-lucide="${net.online ? "wifi" : "wifi-off"}" class="w-4 h-4"></i></div>
            <div class="min-w-0"><div class="font-semibold text-white">Ağ</div><div class="text-[10px] text-slate-400 truncate">${esc(net.name || "—")}</div></div>
          </div>
          <button data-cmd='["theme:toggle"]' class="glass-panel-inner rounded-2xl p-3 flex items-center gap-2.5 text-left hover:bg-white/10">
            <div class="w-8 h-8 rounded-xl bg-amber-500/25 text-amber-300 flex items-center justify-center"><i data-lucide="${dark ? "sun" : "moon"}" class="w-4 h-4"></i></div>
            <div><div class="font-semibold text-white">Zemin</div><div class="text-[10px] text-slate-400">${dark ? "Açığa geç" : "Koyuya geç"}</div></div>
          </button>
          <div class="glass-panel-inner rounded-2xl p-3 flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-xl bg-emerald-500/25 text-emerald-300 flex items-center justify-center"><i data-lucide="${bat.charging ? "battery-charging" : "battery"}" class="w-4 h-4"></i></div>
            <div><div class="font-semibold text-white">Batarya</div><div class="text-[10px] text-slate-400">${bat.present ? `%${bat.percent}` : "AC güç"}</div></div>
          </div>
          <button data-cmd='${kb && kb.layouts.length > 1 ? '["kbd:next"]' : '["shell:open","settings",{"section":"keyboard"}]'}' class="glass-panel-inner rounded-2xl p-3 flex items-center gap-2.5 text-left hover:bg-white/10">
            <div class="w-8 h-8 rounded-xl bg-violet-500/25 text-violet-300 flex items-center justify-center"><i data-lucide="keyboard" class="w-4 h-4"></i></div>
            <div class="min-w-0"><div class="font-semibold text-white">Klavye</div><div class="text-[10px] text-slate-400 truncate">${esc(kb && kb.active ? kb.active.name : "—")}</div></div>
          </button>
        </div>
        ${
          vol.available
            ? `<div class="glass-panel-inner rounded-2xl p-3.5">
                <div class="flex items-center justify-between mb-2"><span class="font-semibold text-white flex items-center gap-2"><i data-lucide="volume-2" class="w-4 h-4"></i> Ses</span><span id="vol-val" class="text-slate-400">%${vol.percent}</span></div>
                <input id="vol" type="range" min="0" max="100" value="${vol.percent}" class="w-full accent-blue-500">
              </div>`
            : ""
        }
        <div class="flex gap-2">
          <button data-cmd='["shell:open","settings"]' class="flex-1 flex items-center justify-center gap-2 py-2 rounded-xl glass-panel-inner hover:bg-white/10 text-slate-200"><i data-lucide="settings" class="w-3.5 h-3.5"></i> Ayarlar</button>
          <button data-cmd='["shell:session","lock"]' class="flex-1 flex items-center justify-center gap-2 py-2 rounded-xl glass-panel-inner hover:bg-white/10 text-slate-200"><i data-lucide="lock" class="w-3.5 h-3.5"></i> Kilitle</button>
        </div>
      </div>`;
    const slider = $("#vol");
    if (slider) {
      slider.addEventListener("input", G.debounce(() => call("sys:volume", Number(slider.value)), 80));
      slider.addEventListener("input", () => ($("#vol-val").textContent = `%${slider.value}`));
    }
  }

  // ---------------------------------------------------------------- events
  document.addEventListener("click", async (e) => {
    const cmd = e.target.closest("[data-cmd]");
    if (cmd) return run(JSON.parse(cmd.dataset.cmd));
    const appBtn = e.target.closest("[data-app]");
    if (appBtn) {
      const entry = (apps || []).find((a) => a.id === appBtn.dataset.app);
      if (entry) return run(["sys:launch", entry]);
    }
    const ask = e.target.closest("[data-ask]");
    if (ask) return run(["shell:ask", ask.dataset.ask]);
    const item = e.target.closest("[data-item]");
    if (item && context) return run(context.items[Number(item.dataset.item)].command);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") call("shell:hide-popup");
  });

  G.ready(async () => {
    on("popup:show", async ({ kind, data }) => {
      root().classList.remove("window-enter");
      void root().offsetWidth;
      root().classList.add("window-enter");
      if (kind === "start") await renderStart();
      else if (kind === "search") await renderSearch();
      else if (kind === "context") renderContext(data);
      else if (kind === "quick") await renderQuick();
      G.icons();
    });
  });
})();
