/* Settings — appearance, system agent policy, about. AI settings live in the assistant. */
(function () {
  "use strict";
  G.apps = G.apps || {};
  const { $, $$, call, esc } = G;

  const SECTIONS = [
    ["appearance", "palette", "Görünüm"],
    ["ai", "sparkles", "AI Asistan"],
    ["agent", "shield-check", "Sistem Ajanı"],
    ["about", "info", "Hakkında"],
  ];
  const inputCls = "w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-sky-400/50 placeholder-slate-500";
  let root;
  let section = "appearance";

  const card = (title, body, hint = "") => `
    <div class="glass-panel-inner rounded-2xl p-4">
      <div class="text-sm font-semibold text-white">${title}</div>
      ${hint ? `<div class="text-[11px] text-slate-400 mt-0.5">${hint}</div>` : ""}
      <div class="mt-3">${body}</div>
    </div>`;

  const toggleRow = (id, label, hint, on) => `
    <div class="flex items-center justify-between gap-3 py-1.5">
      <div><div class="text-xs text-slate-100">${label}</div>${hint ? `<div class="text-[10px] text-slate-400">${hint}</div>` : ""}</div>
      <button data-toggle="${id}" class="toggle ${on ? "on" : ""}"></button>
    </div>`;

  function layout() {
    root.classList.add("flex-col");
    root.innerHTML = `
      ${G.simpleHeader("settings", "text-slate-300", "Ayarlar")}
      <div class="flex-1 min-h-0 flex">
        <div id="set-nav" class="w-48 shrink-0 border-r border-white/10 p-3 space-y-1 text-xs bg-white/[0.02]"></div>
        <div id="set-body" class="flex-1 min-w-0 overflow-y-auto p-5 space-y-3"></div>
      </div>`;
  }

  function renderNav() {
    $("#set-nav").innerHTML = SECTIONS.map(
      ([id, icon, label]) => `<button data-sec="${id}" class="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg transition ${
        section === id ? "bg-blue-600/20 text-blue-300 border border-blue-500/30" : "text-slate-400 hover:bg-white/5 hover:text-white border border-transparent"
      }">${G.icon(icon, "w-3.5 h-3.5")} ${label}</button>`
    ).join("");
  }

  function renderAppearance() {
    const dark = G.settings.dark_theme;
    const avatar = G.settings.assistant.avatar;
    const themeTile = (isDark, label) => `
      <button data-theme="${isDark ? "dark" : "light"}" class="rounded-2xl overflow-hidden border-2 ${dark === isDark ? "border-sky-400" : "border-white/10 hover:border-white/30"} text-left">
        <div class="h-20 ${isDark ? "wallpaper-dark" : "wallpaper-light"} relative">
          <div class="absolute bottom-2 left-1/2 -translate-x-1/2 w-24 h-4 rounded-full ${isDark ? "bg-black/40" : "bg-white/60"} border border-white/20"></div>
        </div>
        <div class="px-3 py-2 text-xs ${dark === isDark ? "text-white" : "text-slate-300"}">${label}</div>
      </button>`;
    return (
      card(
        "Görünen ad",
        `<div class="flex gap-2 max-w-md"><input id="display-name" value="${esc(G.settings.display_name || "")}" class="${inputCls}" placeholder="Boş: sistemdeki kullanıcı adı">
         <button id="display-name-save" class="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs border border-white/10 shrink-0">Kaydet</button></div>`,
        "Başlat menüsünde ve AI Asistan'ın karşılamasında görünür."
      ) +
      card("Tema", `<div class="grid grid-cols-2 gap-3 max-w-md">${themeTile(true, "Koyu cam")}${themeTile(false, "Açık cam")}</div>`, "Masaüstü, panel ve tüm pencereler birlikte değişir.") +
      card(
        "Asistan görünümü",
        `<div class="flex gap-3">${[
          ["robot", "Robot"],
          ["hud", "HUD"],
        ]
          .map(
            ([id, label]) => `<button data-avatar="${id}" class="flex flex-col items-center gap-2 p-3 rounded-2xl border-2 ${avatar === id ? "border-sky-400 bg-white/5" : "border-white/10 hover:border-white/30"}">
              ${G.avatar(id, "w-20 h-20", "w-16 h-16")}<span class="text-xs text-white">${label}</span></button>`
          )
          .join("")}</div>`
      ) +
      card(
        "Panel",
        `<div class="text-xs text-slate-300">Panele uygulama sabitlemek için simgesine sağ tıklayın → <em>Görev çubuğuna sabitle</em>.</div>
         <div class="flex flex-wrap gap-1.5 mt-2">${Object.entries(G.settings.pinned || {}).filter(([id, on]) => on && G.APP_META[id]).map(([p]) => `<span class="px-2 py-1 rounded-lg bg-white/10 text-[11px] text-slate-200">${esc((G.APP_META[p] || {}).title || p)}</span>`).join("")}</div>`
      )
    );
  }

  function renderAI() {
    const p = G.settings.ai.providers[G.settings.ai.engine] || {};
    return card(
      "AI Asistan",
      `<div class="text-xs text-slate-300 space-y-1">
        <div>Motor: <strong class="text-white">${esc(G.settings.ai.engine)}</strong></div>
        <div>Model: <strong class="text-white">${esc(p.model || "—")}</strong></div>
      </div>
      <div class="flex gap-2 mt-3">
        <button data-open-ai="engine" class="px-3 py-1.5 rounded-lg bg-blue-500/85 hover:bg-blue-500 text-white text-xs border border-white/20 keep-white">Asistan ayarlarını aç</button>
        <button data-open-ai="models" class="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs border border-white/10">Model indir</button>
      </div>`,
      "Motor, model, Hugging Face indirmeleri ve entegrasyonlar AI Asistan içinden yönetilir."
    );
  }

  function renderAgent() {
    const a = G.settings.agent;
    return (
      card(
        "Onay ve güvenlik",
        `${toggleRow("enabled", "Sistem ajanı etkin", "Kapalıyken ajan ve MCP araçları çalışmaz.", a.enabled)}
         ${toggleRow("allow_network", "Ağ araçlarına izin ver", "İndirme ve HTTP istekleri", a.allow_network)}
         ${toggleRow("dry_run", "Varsayılan olarak deneme modu", "Araçlar çalıştırılmaz, yalnızca ne yapılacağı gösterilir.", a.dry_run)}
         ${toggleRow("audit", "Denetim kaydı", "~/.local/share/glassai/audit.log", a.audit)}
         <div class="grid grid-cols-2 gap-2 mt-3">
           ${[["ask", "Onay iste", "Yazma/komut/sistem için onay"], ["strict", "Katı", "Her çağrı için onay"]]
             .map(([id, label, hint]) => `<button data-mode="${id}" class="p-2.5 rounded-xl border text-left ${(a.mode === "strict" ? "strict" : "ask") === id ? "bg-emerald-500/15 border-emerald-400/30" : "bg-white/5 border-white/10"}"><div class="text-xs text-white">${label}</div><div class="text-[10px] text-slate-400">${hint}</div></button>`)
             .join("")}
         </div>`
      ) +
      card(
        "Sınırlar",
        `<div class="grid grid-cols-2 gap-3">
          <label class="block"><span class="block text-[11px] text-slate-300 mb-1">En fazla adım</span><input id="max-steps" type="number" min="1" max="50" value="${a.max_steps}" class="${inputCls}"></label>
          <label class="block"><span class="block text-[11px] text-slate-300 mb-1">Komut zaman aşımı (sn)</span><input id="cmd-timeout" type="number" min="5" max="3600" value="${a.command_timeout}" class="${inputCls}"></label>
          <label class="block col-span-2"><span class="block text-[11px] text-slate-300 mb-1">İzin verilen klasörler (satır başına bir tane)</span>
            <textarea id="roots" rows="3" class="${inputCls} font-mono resize-none">${esc((a.allowed_roots || []).join("\n"))}</textarea></label>
        </div>`
      ) +
      card(
        "Harici ajan (OpenCode vb.)",
        `${toggleRow("runtime", "Harici ajanı etkinleştir", "Sistem Ajanı'nda 'Harici ajan' modu bu komutu çalıştırır.", a.runtime.enabled)}
         <div class="grid grid-cols-2 gap-3 mt-2">
           <input id="rt-cmd" value="${esc(a.runtime.command)}" class="${inputCls} font-mono" placeholder="opencode">
           <input id="rt-args" value="${esc(a.runtime.args)}" class="${inputCls} font-mono" placeholder="run">
         </div>`
      ) +
      `<div class="flex justify-end"><button id="agent-save" class="px-5 py-2 rounded-xl bg-blue-500/85 hover:bg-blue-500 text-white text-xs font-medium border border-white/20 keep-white">Kaydet</button></div>`
    );
  }

  async function renderAbout() {
    const info = await G.api.info();
    const user = await call("sys:user");
    return card(
      "GlassAI Desktop",
      `<div class="text-xs text-slate-300 space-y-1.5">
        <div>Sürüm: <strong class="text-white">${esc(info.version)}</strong></div>
        <div>Electron ${esc(info.electron)} · Chromium ${esc(info.chrome)} · Node ${esc(info.node)}</div>
        <div>Oturum: ${info.session ? "GlassAI masaüstü ortamı" : "Uygulama modu"}</div>
        <div>Kullanıcı: ${esc(user.username)}@${esc(user.host)}</div>
        <div>Ayar dosyası: <span class="font-mono">${esc(info.settingsFile || "~/.config/glassai-desktop/settings.json")}</span></div>
      </div>`,
      "Cam efektli, yapay zekâ destekli Linux masaüstü ortamı."
    );
  }

  async function render() {
    renderNav();
    const body = $("#set-body");
    if (section === "appearance") body.innerHTML = renderAppearance();
    else if (section === "ai") body.innerHTML = renderAI();
    else if (section === "agent") body.innerHTML = renderAgent();
    else body.innerHTML = await renderAbout();
    G.icons();
  }

  const draft = {};

  G.apps.settings = {
    async mount(el, args) {
      root = el;
      if (args && args.section) section = args.section;
      layout();
      await render();
      document.addEventListener("glass:settings", () => section !== "agent" && render());
      root.addEventListener("click", async (e) => {
        const t = (s) => e.target.closest(s);
        let b;
        if ((b = t("[data-sec]"))) {
          section = b.dataset.sec;
          return render();
        }
        if (t("#display-name-save")) {
          const name = $("#display-name").value.trim().slice(0, 60);
          await G.saveSettings((s) => (s.display_name = name));
          return G.toast("Görünen ad kaydedildi", "ok");
        }
        if ((b = t("[data-theme]"))) return G.saveSettings((s) => (s.dark_theme = b.dataset.theme === "dark"));
        if ((b = t("[data-avatar]"))) return G.saveSettings((s) => (s.assistant.avatar = b.dataset.avatar));
        if ((b = t("[data-open-ai]"))) return call("shell:open", "ai", { page: b.dataset.openAi });
        if ((b = t("[data-toggle]"))) {
          b.classList.toggle("on");
          draft[b.dataset.toggle] = b.classList.contains("on");
          return;
        }
        if ((b = t("[data-mode]"))) {
          draft.mode = b.dataset.mode;
          $$("[data-mode]").forEach((x) => {
            const active = x === b;
            x.classList.toggle("bg-emerald-500/15", active);
            x.classList.toggle("border-emerald-400/30", active);
            x.classList.toggle("bg-white/5", !active);
            x.classList.toggle("border-white/10", !active);
          });
          return;
        }
        if (t("#agent-save")) {
          await G.saveSettings((s) => {
            const a = s.agent;
            for (const key of ["enabled", "allow_network", "dry_run", "audit"]) if (key in draft) a[key] = draft[key];
            if ("runtime" in draft) a.runtime.enabled = draft.runtime;
            if (draft.mode) a.mode = draft.mode;
            a.max_steps = Math.max(1, Number($("#max-steps").value) || a.max_steps);
            a.command_timeout = Math.max(5, Number($("#cmd-timeout").value) || a.command_timeout);
            a.allowed_roots = $("#roots").value.split("\n").map((x) => x.trim()).filter(Boolean);
            a.runtime.command = $("#rt-cmd").value.trim() || a.runtime.command;
            a.runtime.args = $("#rt-args").value.trim();
          });
          for (const k of Object.keys(draft)) delete draft[k];
          G.toast("Ajan ayarları kaydedildi", "ok");
        }
      });
    },
    args(next) {
      if (next.section) {
        section = next.section;
        render();
      }
    },
  };
})();
