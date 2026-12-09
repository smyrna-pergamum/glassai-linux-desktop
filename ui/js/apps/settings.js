/* Settings — appearance, system agent model, about. AI settings live in the assistant. */
(function () {
  "use strict";
  G.apps = G.apps || {};
  const { $, call, esc } = G;

  const SECTIONS = [
    ["appearance", "palette", "Görünüm"],
    ["keyboard", "keyboard", "Klavye"],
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

  async function renderAgent() {
    let info = { models: [], current: "" };
    try {
      info = await call("agent:models");
    } catch {
      /* shown as empty */
    }
    const groups = { glassai: "GlassAI (yerel)", ollama: "Ollama", api: "API" };
    const options = Object.entries(groups)
      .map(([p, label]) => {
        const list = info.models.filter((m) => m.provider === p);
        return list.length
          ? `<optgroup label="${label}">${list.map((m) => `<option value="${esc(`${m.provider}/${m.id}`)}" ${`${m.provider}/${m.id}` === info.current ? "selected" : ""}>${esc(m.label)}</option>`).join("")}</optgroup>`
          : "";
      })
      .join("");
    return card(
      "Model",
      `<select id="agent-model" class="${inputCls}">${options || '<option value="">Model yok</option>'}</select>
       <div class="flex gap-2 mt-3">
         <button data-open-agent class="px-3 py-1.5 rounded-lg bg-emerald-500/85 hover:bg-emerald-500 text-white text-xs border border-white/20 keep-white">Sistem Ajanı'nı aç</button>
         <button data-open-ai="models" class="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs border border-white/10">Başka model ekle</button>
       </div>`,
      "Sistem Ajanı OpenCode ile çalışır. Qwen3 1.7B sistemle birlikte gelir; Modeller'den indirdiğiniz GGUF ve Ollama modelleri de burada listelenir. Ajan, dosya değiştirmeden, komut çalıştırmadan ve internete çıkmadan önce izin ister."
    );
  }

  // ------------------------------------------------------------ keyboard
  let kb = null; // kbd:state
  let catalog = null; // kbd:catalog
  let draftKb = null; // { layouts: [{layout, variant}], toggle }
  let kbDirty = false; // the user edited the draft: keep it when the layout switches

  async function renderKeyboard() {
    try {
      kb = await call("kbd:state");
      catalog = catalog || (await call("kbd:catalog"));
    } catch (err) {
      return card("Klavye", `<div class="text-xs text-rose-300">${esc(err.message)}</div>`);
    }
    if (!kb.available) return card("Klavye", '<div class="text-xs text-slate-300">setxkbmap bulunamadı (x11-xkb-utils paketi).</div>');
    if (!draftKb) draftKb = { layouts: kb.layouts.map(({ layout, variant }) => ({ layout, variant })), toggle: kb.toggle || "grp:alt_shift_toggle" };
    const name = (l) => {
      const base = (catalog.layouts.find((x) => x.id === l.layout) || {}).name || l.layout;
      const v = l.variant ? ((catalog.variants[l.layout] || []).find((x) => x.id === l.variant) || {}).name || l.variant : "";
      return v || base;
    };
    const rows = draftKb.layouts
      .map(
        (l, i) => `<div class="flex items-center gap-2 px-3 py-2 rounded-xl bg-white/5 border border-white/10">
          <span class="w-10 text-center text-[11px] font-bold text-sky-300">${esc(l.layout.toUpperCase().slice(0, 3))}</span>
          <span class="flex-1 text-xs text-white truncate">${esc(name(l))}</span>
          ${i === 0 ? '<span class="text-[10px] text-emerald-300 mr-1">etkin</span>' : ""}
          <button data-kb-up="${i}" class="w-6 h-6 rounded-lg hover:bg-white/10 flex items-center justify-center text-slate-300 ${i === 0 ? "invisible" : ""}" title="Yukarı">${G.icon("arrow-up", "w-3.5 h-3.5")}</button>
          <button data-kb-del="${i}" class="w-6 h-6 rounded-lg hover:bg-rose-500/40 flex items-center justify-center text-slate-300 ${draftKb.layouts.length < 2 ? "invisible" : ""}" title="Kaldır">${G.icon("x", "w-3.5 h-3.5")}</button>
        </div>`
      )
      .join("");
    const layoutOptions = catalog.layouts
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name, "tr"))
      .map((l) => `<option value="${esc(l.id)}">${esc(l.name)} (${esc(l.id)})</option>`)
      .join("");
    const toggles = kb.toggles.map(([id, label]) => `<option value="${esc(id)}" ${id === draftKb.toggle ? "selected" : ""}>${esc(label)}</option>`).join("");
    const full = draftKb.layouts.length >= 4;
    return (
      card("Klavye düzenleri", `<div class="space-y-1.5 max-w-lg">${rows}</div>
        <div class="flex gap-2 mt-3 max-w-lg ${full ? "hidden" : ""}">
          <input id="kb-filter" class="${inputCls} !w-40" placeholder="Ara…">
          <select id="kb-layout" class="${inputCls}">${layoutOptions}</select>
          <select id="kb-variant" class="${inputCls}"><option value="">Varsayılan</option></select>
          <button id="kb-add" class="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs border border-white/10 shrink-0">Ekle</button>
        </div>`,
        "En fazla 4 düzen. Üstteki etkin düzendir; paneldeki kısaltmaya tıklayarak ya da kısayolla sıradakine geçersiniz.") +
      card("Geçiş kısayolu", `<select id="kb-toggle" class="${inputCls} max-w-xs">${toggles}</select>`, "Düzenler arasında geçmek için basılacak tuşlar.") +
      `<div class="flex gap-2"><button id="kb-save" class="px-4 py-2 rounded-xl bg-blue-500/85 hover:bg-blue-500 text-white text-xs border border-white/20 keep-white">Uygula ve kaydet</button>
        <button id="kb-reset" class="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs border border-white/10">Vazgeç</button></div>`
    );
  }

  function fillVariants() {
    const sel = $("#kb-layout");
    const list = (catalog && catalog.variants[sel.value]) || [];
    $("#kb-variant").innerHTML = '<option value="">Varsayılan</option>' + list.map((v) => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join("");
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
    else if (section === "agent") body.innerHTML = await renderAgent();
    else if (section === "keyboard") {
      body.innerHTML = await renderKeyboard();
      if ($("#kb-layout")) {
        $("#kb-layout").value = draftKb.layouts.some((l) => l.layout === "us") ? "tr" : "us";
        fillVariants();
      }
    }
    else body.innerHTML = await renderAbout();
    G.icons();
  }

  G.apps.settings = {
    async mount(el, args) {
      root = el;
      if (args && args.section) section = args.section;
      layout();
      await render();
      document.addEventListener("glass:settings", () => !["agent", "keyboard"].includes(section) && render());
      // the active layout changed (shortcut, panel): follow it unless the draft has edits
      G.on("kbd:changed", () => {
        if (kbDirty) return;
        draftKb = null;
        if (section === "keyboard") render();
      });
      root.addEventListener("input", (e) => {
        if (e.target.id !== "kb-filter") return;
        const q = e.target.value.toLocaleLowerCase("tr");
        const sel = $("#kb-layout");
        let first = null;
        for (const o of sel.options) {
          const hit = !q || o.textContent.toLocaleLowerCase("tr").includes(q);
          o.hidden = !hit;
          if (hit && !first) first = o;
        }
        if (first && sel.selectedOptions[0] && sel.selectedOptions[0].hidden) {
          sel.value = first.value;
          fillVariants();
        }
      });
      root.addEventListener("change", (e) => {
        if (e.target.id === "kb-layout") return fillVariants();
        if (e.target.id === "kb-toggle") {
          draftKb.toggle = e.target.value;
          kbDirty = true;
        }
        if (e.target.id === "agent-model") call("agent:set-model", e.target.value).then(() => G.toast("Model seçildi", "ok"));
      });
      root.addEventListener("click", async (e) => {
        const t = (s) => e.target.closest(s);
        let b;
        if ((b = t("[data-sec]"))) {
          section = b.dataset.sec;
          return render();
        }
        if (t("#kb-add")) {
          const l = { layout: $("#kb-layout").value, variant: $("#kb-variant").value };
          if (!draftKb.layouts.some((x) => x.layout === l.layout && x.variant === l.variant)) draftKb.layouts.push(l);
          kbDirty = true;
          return render();
        }
        if ((b = t("[data-kb-del]"))) {
          draftKb.layouts.splice(Number(b.dataset.kbDel), 1);
          kbDirty = true;
          return render();
        }
        if ((b = t("[data-kb-up]"))) {
          const i = Number(b.dataset.kbUp);
          [draftKb.layouts[i - 1], draftKb.layouts[i]] = [draftKb.layouts[i], draftKb.layouts[i - 1]];
          kbDirty = true;
          return render();
        }
        if (t("#kb-reset")) {
          draftKb = null;
          kbDirty = false;
          return render();
        }
        if (t("#kb-save")) {
          try {
            await call("kbd:apply", draftKb.layouts, draftKb.toggle);
            draftKb = null;
            kbDirty = false;
            G.toast("Klavye düzenleri uygulandı", "ok");
          } catch (err) {
            G.toast(err.message, "error");
          }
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
        if (t("[data-open-agent]")) return call("shell:open", "agent");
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
