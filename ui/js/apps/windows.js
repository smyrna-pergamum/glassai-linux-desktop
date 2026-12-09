/* Windows Uygulamaları — run .exe/.msi files with Wine, list the programs
   Wine installed, and reach Wine's own tools. */
(function () {
  "use strict";
  G.apps = G.apps || {};
  const { $, call, esc } = G;

  const TOOLS = [
    ["winecfg", "sliders-horizontal", "Wine ayarları", "Windows sürümü, ekran, sürücüler"],
    ["uninstaller", "package-x", "Program kaldır", "Kurulu Windows programlarını sil"],
    ["explorer", "folder-tree", "Windows Gezgini", "C: sürücüsünde gezin"],
    ["notepad", "file-text", "Not Defteri", "Wine'ın Not Defteri"],
    ["regedit", "book-key", "Kayıt Defteri", "Windows kayıt defteri (regedit)"],
    ["taskmgr", "activity", "Görev Yöneticisi", "Çalışan Windows programları"],
    ["winetricks", "wand-sparkles", "Winetricks", ".NET, Visual C++, yazı tipleri…"],
    ["stop", "octagon-x", "Hepsini durdur", "Takılan Windows programlarını kapat"],
  ];

  let root;
  let st = null;
  let busy = "";

  const btn = (cls) => `px-3.5 py-2 rounded-xl text-xs font-medium border transition ${cls}`;

  function programIcon(p) {
    return p.iconPath
      ? `<img src="${G.fileUrl(p.iconPath)}" class="w-9 h-9 object-contain" alt="">`
      : `<div class="w-9 h-9 rounded-xl bg-sky-500/20 text-sky-300 flex items-center justify-center">${G.icon("app-window", "w-4 h-4")}</div>`;
  }

  async function render() {
    try {
      st = await call("wine:status");
    } catch (err) {
      st = { installed: false, error: err.message };
    }
    const progs = st.installed ? await call("wine:programs").catch(() => []) : [];
    const body = $("#win-body");

    if (!st.installed) {
      body.innerHTML = `
        <div class="max-w-lg mx-auto mt-10 text-center space-y-4">
          <div class="w-16 h-16 mx-auto rounded-2xl bg-gradient-to-br from-sky-400 to-indigo-600 flex items-center justify-center text-white">${G.icon("app-window", "w-8 h-8")}</div>
          <div class="text-lg font-semibold text-white">Wine kurulu değil</div>
          <div class="text-xs text-slate-300 leading-relaxed">Windows programları (.exe, .msi) Linux'ta <strong>Wine</strong> ile çalışır. Wine açık kaynaklıdır ve dağıtımın kendi deposundan kurulur (32-bit desteğiyle birlikte yaklaşık 1–1,5 GB).</div>
          <button id="win-install" class="${btn("bg-blue-500/85 hover:bg-blue-500 text-white border-white/20 keep-white")}">${G.icon("download", "w-3.5 h-3.5 inline mr-1")} Wine'ı kur</button>
          <div class="text-[11px] text-slate-500">Bir terminal açılır ve <span class="font-mono">sudo apt install wine winetricks</span> çalışır. Bittiğinde bu pencere kendini yeniler.</div>
        </div>`;
      G.icons();
      return;
    }

    body.innerHTML = `
      <div class="glass-panel-inner rounded-2xl p-4 flex items-center gap-4">
        <div class="w-12 h-12 rounded-2xl bg-gradient-to-br from-sky-400 to-indigo-600 flex items-center justify-center text-white shrink-0">${G.icon("app-window", "w-6 h-6")}</div>
        <div class="flex-1 min-w-0">
          <div class="text-sm font-semibold text-white">Windows programı çalıştır</div>
          <div class="text-[11px] text-slate-400">${esc(st.version || "Wine")} · ${st.ready ? "ortam hazır" : "ilk çalıştırmada ortam hazırlanır (1–2 dk)"}${st.wine32 ? "" : " · yalnız 64-bit"}</div>
        </div>
        <button id="win-run" class="${btn("bg-blue-500/85 hover:bg-blue-500 text-white border-white/20 keep-white")}" ${busy ? "disabled" : ""}>${G.icon("play", "w-3.5 h-3.5 inline mr-1")} .exe / .msi seç</button>
      </div>
      ${
        st.ready
          ? ""
          : `<div class="glass-panel-inner rounded-2xl p-3 flex items-center gap-3 text-xs text-slate-300">
              ${G.icon("info", "w-4 h-4 text-sky-300 shrink-0")}
              <span class="flex-1">Wine ortamı (C: sürücüsü) henüz yok. Şimdi hazırlayabilirsiniz ya da ilk programı açtığınızda kendiliğinden kurulur.</span>
              <button id="win-prepare" class="${btn("bg-white/10 hover:bg-white/20 border-white/10")}" ${busy ? "disabled" : ""}>${busy === "prepare" ? "Hazırlanıyor…" : "Hazırla"}</button>
            </div>`
      }
      <div>
        <div class="text-xs font-semibold text-slate-300 mb-2 mt-1">Kurulu Windows programları</div>
        ${
          progs.length
            ? `<div class="grid grid-cols-2 gap-2">${progs
                .map(
                  (p, i) => `<button data-prog="${i}" class="glass-panel-inner rounded-2xl p-2.5 flex items-center gap-3 text-left hover:bg-white/10">
                    ${programIcon(p)}<div class="min-w-0"><div class="text-xs text-white truncate">${esc(p.name)}</div><div class="text-[10px] text-slate-400 truncate">${esc(p.comment || p.id.replace(/\.desktop$/, ""))}</div></div></button>`
                )
                .join("")}</div>`
            : `<div class="text-[11px] text-slate-500 px-1">Henüz yok. Bir kurulum dosyası (.exe/.msi) çalıştırdığınızda, kurduğu programlar burada ve Başlat menüsünde görünür.</div>`
        }
      </div>
      <div>
        <div class="text-xs font-semibold text-slate-300 mb-2 mt-1">Araçlar</div>
        <div class="grid grid-cols-2 gap-2">${TOOLS.filter(([id]) => id !== "winetricks" || st.winetricks)
          .map(
            ([id, icon, title, hint]) => `<button data-tool="${id}" class="glass-panel-inner rounded-2xl p-2.5 flex items-center gap-3 text-left hover:bg-white/10">
              <div class="w-8 h-8 rounded-xl ${id === "stop" ? "bg-rose-500/20 text-rose-300" : "bg-white/10 text-slate-200"} flex items-center justify-center">${G.icon(icon, "w-4 h-4")}</div>
              <div class="min-w-0"><div class="text-xs text-white">${esc(title)}</div><div class="text-[10px] text-slate-400 truncate">${esc(hint)}</div></div></button>`
          )
          .join("")}
          <button data-drive class="glass-panel-inner rounded-2xl p-2.5 flex items-center gap-3 text-left hover:bg-white/10">
            <div class="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center">${G.icon("hard-drive", "w-4 h-4")}</div>
            <div class="min-w-0"><div class="text-xs text-white">C: sürücüsü</div><div class="text-[10px] text-slate-400 truncate font-mono">${esc(st.drive_c)}</div></div></button>
        </div>
      </div>
      <div class="text-[10px] text-slate-500 leading-relaxed px-1">Dosyalar uygulamasında bir .exe ya da .msi dosyasına çift tıklamak da onu Wine ile açar. Her program Wine'da çalışmaz; uyumluluk için <span class="font-mono">appdb.winehq.org</span> adresine bakabilirsiniz.</div>`;
    root._progs = progs;
    G.icons();
  }

  async function runFile(file) {
    if (!file) return;
    const first = !st.ready;
    await call("wine:run", file);
    G.toast(first ? "Wine ortamı hazırlanıyor, program birazdan açılacak…" : "Program başlatıldı", "ok");
    if (first) setTimeout(render, 30000);
  }

  G.apps.windows = {
    async mount(el, args) {
      root = el;
      root.classList.add("flex-col");
      root.innerHTML = `
        ${G.simpleHeader("app-window", "text-sky-300", "Windows Uygulamaları", `
          <button id="win-refresh" class="w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center text-slate-300 no-drag" title="Yenile">${G.icon("refresh-cw", "w-3.5 h-3.5")}</button>`)}
        <div id="win-body" class="flex-1 min-h-0 overflow-y-auto p-5 space-y-3"></div>`;
      await render();
      if (args && args.file) {
        if (st.installed) runFile(args.file).catch((err) => G.toast(err.message, "error"));
        else G.toast("Bu dosyayı açmak için önce Wine'ı kurun", "info");
      }
      // after "Wine'ı kur": check again when the window gets focus
      window.addEventListener("focus", () => !st.installed && render());

      root.addEventListener("click", async (e) => {
        const t = (s) => e.target.closest(s);
        let b;
        try {
          if (t("#win-refresh")) return render();
          if (t("#win-install")) {
            await call("wine:install");
            return G.toast("Terminalde kurulumu tamamlayın", "info");
          }
          if (t("#win-run")) return runFile(await call("wine:pick"));
          if (t("#win-prepare")) {
            busy = "prepare";
            render();
            try {
              await call("wine:prepare");
              G.toast("Wine ortamı hazır", "ok");
            } finally {
              busy = "";
              render();
            }
            return;
          }
          if ((b = t("[data-prog]"))) {
            await call("wine:launch", root._progs[Number(b.dataset.prog)]);
            return G.toast("Başlatılıyor…", "ok");
          }
          if ((b = t("[data-tool]"))) {
            await call("wine:tool", b.dataset.tool);
            return G.toast(b.dataset.tool === "stop" ? "Windows programları durduruldu" : "Açılıyor…", "ok");
          }
          if (t("[data-drive]")) return call("shell:open", "files", { path: st.drive_c });
        } catch (err) {
          G.toast(err.message, "error");
        }
      });
    },
    args(next) {
      if (next && next.file) runFile(next.file).catch((err) => G.toast(err.message, "error"));
    },
  };
})();
