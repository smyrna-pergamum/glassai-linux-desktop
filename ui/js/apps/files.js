/* Files — layout of the prototype's "Dosyalarım" window, on the real file system. */
(function () {
  "use strict";
  G.apps = G.apps || {};
  const { $, call, esc } = G;

  const DIRS = [
    ["DESKTOP", "Masaüstü", "monitor", "from-sky-400 to-blue-600", "text-sky-400"],
    ["DOCUMENTS", "Belgeler", "file-text", "from-slate-300 to-slate-500", "text-amber-400"],
    ["DOWNLOAD", "İndirilenler", "download", "from-emerald-400 to-teal-600", "text-emerald-400"],
    ["MUSIC", "Müzik", "music", "from-orange-400 to-rose-500", "text-rose-400"],
    ["PICTURES", "Resimler", "image", "from-blue-400 to-indigo-600", "text-blue-400"],
    ["VIDEOS", "Videolar", "video", "from-purple-400 to-violet-600", "text-purple-400"],
  ];

  const EXT_ICON = {
    image: [["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"], "image", "text-sky-400"],
    video: [["mp4", "mkv", "webm", "avi", "mov"], "video", "text-purple-400"],
    audio: [["mp3", "ogg", "flac", "wav", "m4a", "opus"], "music", "text-rose-400"],
    pdf: [["pdf"], "file-text", "text-rose-300"],
    doc: [["doc", "docx", "odt", "rtf", "txt", "md"], "file-text", "text-blue-300"],
    sheet: [["xls", "xlsx", "ods", "csv"], "sheet", "text-emerald-400"],
    code: [["js", "ts", "py", "sh", "json", "html", "css", "c", "rs", "go", "java"], "file-code", "text-amber-300"],
    archive: [["zip", "tar", "gz", "xz", "7z", "rar", "deb", "appimage", "iso"], "archive", "text-orange-300"],
    web: [["htm"], "globe", "text-emerald-400"],
  };
  function fileIcon(row) {
    if (row.dir) return ["folder", "text-amber-400"];
    for (const [exts, icon, color] of Object.values(EXT_ICON)) if (exts.includes(row.ext)) return [icon, color];
    return ["file", "text-slate-300"];
  }

  const state = { view: "home", path: null, back: [], forward: [], dirs: {}, user: null, hidden: false, selected: null, listing: null };
  let root;

  function relDay(ms) {
    const d = new Date(ms);
    const today = new Date();
    const diff = Math.floor((new Date(today.toDateString()) - new Date(d.toDateString())) / 86400000);
    if (diff === 0) return "Bugün";
    if (diff === 1) return "Dün";
    return d.toLocaleDateString("tr-TR", { day: "numeric", month: "short" });
  }

  function favorites() {
    return G.settings.favorites || [];
  }

  function layout() {
    root.innerHTML = `
      <div class="w-52 glass-sidebar p-4 flex flex-col shrink-0">
        <div class="flex items-center gap-2 mb-5 px-1 drag" data-titlebar>
          <div class="w-7 h-7 rounded-lg bg-gradient-to-b from-amber-300 to-amber-500 flex items-center justify-center keep-white">${G.icon("folder", "w-4 h-4 text-white")}</div>
          <span class="text-sm font-semibold text-white">Dosyalarım</span>
        </div>
        <div class="space-y-0.5 text-xs" id="files-side"></div>
        <div class="mt-auto pt-4 border-t border-white/5 text-[11px] text-slate-400 px-2 space-y-2">
          <label class="flex items-center gap-2 cursor-pointer"><input type="checkbox" id="show-hidden" class="accent-blue-500"> Gizli dosyalar</label>
          <button id="open-term" class="flex items-center gap-2 hover:text-white">${G.icon("terminal", "w-3.5 h-3.5")} Burada terminal</button>
        </div>
      </div>
      <div class="flex-1 flex flex-col bg-white/[0.02] min-w-0">
        <div class="h-12 border-b border-white/10 px-4 flex items-center justify-between bg-white/[0.03] drag" data-titlebar>
          <div class="flex items-center gap-3 text-slate-300 no-drag min-w-0">
            <button data-nav-btn="back" class="hover:text-white disabled:opacity-30">${G.icon("arrow-left")}</button>
            <button data-nav-btn="forward" class="hover:text-white disabled:opacity-30">${G.icon("arrow-right")}</button>
            <button data-nav-btn="reload" class="hover:text-white">${G.icon("rotate-cw", "w-3.5 h-3.5")}</button>
            <div id="crumbs" class="flex items-center gap-1.5 text-xs bg-white/10 border border-white/10 px-3 py-1 rounded-full text-slate-200 ml-2 min-w-0 overflow-hidden"></div>
          </div>
          ${G.winControls("square")}
        </div>
        <div id="files-body" class="p-5 overflow-y-auto flex-1 space-y-5"></div>
      </div>`;
  }

  function renderSide() {
    const item = (key, label, icon, color, active, pathValue) => `
      <div data-go="${esc(pathValue)}" class="group flex items-center justify-between px-3 py-1.5 rounded-lg cursor-pointer ${active ? "bg-white/10 text-white" : "text-slate-300 hover:bg-white/5"}">
        <div class="flex items-center gap-2.5 min-w-0">${G.icon(icon, `w-3.5 h-3.5 ${color}`)} <span class="truncate">${esc(label)}</span></div>
        ${key ? G.icon("pin", "w-3 h-3 text-slate-500") : ""}
      </div>`;
    const html = [
      `<div data-home class="flex items-center gap-2.5 px-3 py-1.5 rounded-lg cursor-pointer ${state.view === "home" ? "bg-white/10 text-white" : "text-slate-300 hover:bg-white/5"}">${G.icon("home", "w-3.5 h-3.5 text-amber-400")} Ana Sayfa</div>`,
      state.user ? item("", "Ev klasörü", "house", "text-slate-300", state.path === state.user.home, state.user.home) : "",
      `<div class="pt-3 pb-1 px-3 text-[10px] uppercase tracking-wider text-slate-500">Sabitlenenler</div>`,
      ...DIRS.filter(([k]) => state.dirs[k] && state.dirs[k].exists).map(([k, label, icon, , color]) =>
        item(k, label, icon, color, state.view === "dir" && state.path === state.dirs[k].path, state.dirs[k].path)
      ),
      favorites().length ? `<div class="pt-3 pb-1 px-3 text-[10px] uppercase tracking-wider text-slate-500">Favoriler</div>` : "",
      ...favorites()
        .filter((f) => f.dir)
        .map((f) => item("", f.name, "star", "text-amber-400", state.path === f.path, f.path)),
      `<div data-go="/" class="flex items-center gap-2.5 px-3 py-1.5 rounded-lg cursor-pointer ${state.path === "/" ? "bg-white/10 text-white" : "text-slate-300 hover:bg-white/5"}">${G.icon("hard-drive", "w-3.5 h-3.5 text-slate-400")} Dosya sistemi</div>`,
    ];
    $("#files-side").innerHTML = html.join("");
  }

  function renderCrumbs() {
    const c = $("#crumbs");
    if (state.view === "home") {
      c.innerHTML = `${G.icon("home", "w-3.5 h-3.5 text-amber-400")}<span>&gt;</span><span>Ana Sayfa</span>`;
    } else {
      const parts = state.path.split("/").filter(Boolean);
      let acc = "";
      c.innerHTML =
        `<span data-go="/" class="cursor-pointer hover:text-white">${G.icon("hard-drive", "w-3.5 h-3.5 text-slate-400")}</span>` +
        parts
          .map((p) => {
            acc += "/" + p;
            return `<span class="text-slate-500">&gt;</span><span data-go="${esc(acc)}" class="cursor-pointer hover:text-white truncate">${esc(p)}</span>`;
          })
          .join("");
    }
    root.querySelector('[data-nav-btn="back"]').disabled = !state.back.length;
    root.querySelector('[data-nav-btn="forward"]').disabled = !state.forward.length;
  }

  async function renderHome() {
    const body = $("#files-body");
    const recent = await call("sys:recent").catch(() => []);
    const favs = favorites();
    body.innerHTML = `
      <div class="flex items-center justify-between">
        <h2 class="text-xl font-bold text-white">Ana Sayfa</h2>
      </div>
      <div class="glass-panel-inner rounded-xl p-4">
        <div class="flex items-center justify-between mb-3">
          <span class="text-xs font-medium text-slate-200 flex items-center gap-1.5">${G.icon("pin", "w-3.5 h-3.5 text-slate-300")} Hızlı Erişim</span>
        </div>
        <div class="grid grid-cols-3 sm:grid-cols-6 gap-3 text-center">
          ${DIRS.map(([k, label, icon, grad]) => {
            const d = state.dirs[k] || { exists: false, count: 0 };
            return `<div data-go="${esc(d.path || "")}" class="p-2.5 rounded-xl hover:bg-white/10 cursor-pointer transition group ${d.exists ? "" : "opacity-40 pointer-events-none"}">
              <div class="w-10 h-9 mx-auto mb-1.5 rounded-lg bg-gradient-to-b ${grad} flex items-center justify-center shadow group-hover:scale-105 transition keep-white">${G.icon(icon, `w-5 h-5 ${k === "DOCUMENTS" ? "text-slate-900" : "text-white"}`)}</div>
              <div class="text-xs font-medium text-white">${label}</div>
              <div class="text-[10px] text-slate-500">${d.exists ? `${d.count} öğe` : "yok"}</div>
            </div>`;
          }).join("")}
        </div>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div class="glass-panel-inner rounded-xl p-4">
          <div class="text-xs font-medium text-slate-200 mb-3 flex items-center gap-1.5">${G.icon("star", "w-3.5 h-3.5 text-amber-400")} Favoriler</div>
          <div class="space-y-1.5 text-xs">
            ${favs.length
              ? favs
                  .map((f) => {
                    const [icon, color] = fileIcon(f);
                    return `<div data-open="${esc(f.path)}" data-isdir="${f.dir ? 1 : 0}" class="flex items-center justify-between p-1.5 rounded-lg hover:bg-white/10 cursor-pointer transition">
                      <div class="flex items-center gap-2.5 min-w-0">${G.icon(icon, `w-4 h-4 ${color}`)}
                      <div class="min-w-0"><div class="text-white font-medium truncate">${esc(f.name)}</div><div class="text-[10px] text-slate-400 truncate">${esc(f.path.split("/").slice(-2, -1)[0] || "/")}</div></div></div>
                      <button data-unfav="${esc(f.path)}" class="text-slate-500 hover:text-rose-300" title="Favorilerden çıkar">${G.icon("x", "w-3 h-3")}</button>
                    </div>`;
                  })
                  .join("")
              : `<div class="text-[11px] text-slate-400">Bir dosyaya sağ tıklayıp "Favorilere ekle" deyin.</div>`}
          </div>
        </div>
        <div class="glass-panel-inner rounded-xl p-4">
          <div class="text-xs font-medium text-slate-200 mb-3 flex items-center gap-1.5">${G.icon("clock", "w-3.5 h-3.5 text-slate-300")} Son Kullanılanlar</div>
          <div class="space-y-1.5 text-xs">
            ${recent.length
              ? recent
                  .map((r) => {
                    const [icon, color] = fileIcon({ ext: r.name.split(".").pop().toLowerCase() });
                    return `<div data-open="${esc(r.path)}" data-isdir="0" class="flex items-center justify-between p-1.5 rounded-lg hover:bg-white/10 cursor-pointer transition">
                      <div class="flex items-center gap-2.5 min-w-0">${G.icon(icon, `w-4 h-4 ${color}`)}<span class="text-white truncate">${esc(r.name)}</span></div>
                      <span class="text-[10px] text-slate-400 shrink-0 ml-2">${esc(r.folder)}</span>
                    </div>`;
                  })
                  .join("")
              : `<div class="text-[11px] text-slate-400">Henüz kayıt yok.</div>`}
          </div>
        </div>
      </div>`;
    G.icons();
  }

  async function renderDir() {
    const body = $("#files-body");
    let listing;
    try {
      listing = await call("sys:list-dir", state.path, state.hidden);
    } catch (err) {
      body.innerHTML = `<div class="glass-panel-inner rounded-xl p-4 text-xs text-rose-200">${G.icon("triangle-alert", "w-4 h-4 inline mr-1")} ${esc(err.message)}</div>`;
      G.icons();
      return;
    }
    state.listing = listing;
    const title = listing.path === "/" ? "Dosya sistemi" : listing.path.split("/").pop();
    body.innerHTML = `
      <div class="flex items-center justify-between">
        <h2 class="text-xl font-bold text-white truncate">${esc(title)}</h2>
        <div class="flex items-center gap-3 text-slate-400">
          <button id="new-folder" title="Yeni klasör" class="hover:text-white">${G.icon("folder-plus", "w-4 h-4")}</button>
          <button id="fav-here" title="Bu klasörü favorilere ekle" class="hover:text-amber-300">${G.icon("star", "w-4 h-4")}</button>
          <span class="text-[11px]">${listing.rows.length} öğe</span>
        </div>
      </div>
      <div class="glass-panel-inner rounded-xl overflow-hidden">
        <div class="grid grid-cols-[1fr_90px_90px] gap-2 px-4 py-2 text-[10px] uppercase tracking-wider text-slate-500 border-b border-white/5"><span>Ad</span><span class="text-right">Boyut</span><span class="text-right">Değiştirilme</span></div>
        <div class="max-h-full">
          ${listing.rows.length
            ? listing.rows
                .map((r) => {
                  const [icon, color] = fileIcon(r);
                  return `<div data-open="${esc(r.path)}" data-isdir="${r.dir ? 1 : 0}" data-row="${esc(r.path)}" class="grid grid-cols-[1fr_90px_90px] gap-2 px-4 py-1.5 text-xs hover:bg-white/10 cursor-pointer ${state.selected === r.path ? "bg-blue-500/20" : ""}">
                    <span class="flex items-center gap-2.5 min-w-0">${G.icon(icon, `w-4 h-4 shrink-0 ${color}`)}<span class="truncate text-slate-100">${esc(r.name)}</span></span>
                    <span class="text-right text-slate-400">${r.dir ? "—" : G.bytes(r.size)}</span>
                    <span class="text-right text-slate-400">${r.mtime ? relDay(r.mtime) : ""}</span>
                  </div>`;
                })
                .join("")
            : `<div class="text-center text-xs text-slate-400 py-10">Klasör boş</div>`}
        </div>
      </div>`;
    G.icons();
  }

  async function render() {
    renderSide();
    renderCrumbs();
    G.icons();
    if (state.view === "home") await renderHome();
    else await renderDir();
  }

  function go(target, push = true) {
    const current = state.view === "home" ? null : state.path;
    if (push) {
      state.back.push(current);
      state.forward = [];
    }
    if (target === null) {
      state.view = "home";
      state.path = null;
    } else {
      state.view = "dir";
      state.path = target;
    }
    state.selected = null;
    render();
  }

  async function open(p, isDir) {
    if (isDir) return go(p);
    try {
      await call("sys:open-path", p);
    } catch (err) {
      G.toast(err.message, "error");
    }
  }

  async function toggleFavorite(p, isDir) {
    await G.saveSettings((s) => {
      s.favorites = s.favorites || [];
      const i = s.favorites.findIndex((f) => f.path === p);
      if (i >= 0) s.favorites.splice(i, 1);
      else s.favorites.push({ path: p, name: p.split("/").pop() || "/", dir: Boolean(isDir), ext: (p.split(".").pop() || "").toLowerCase() });
    });
  }

  function rowMenu(p, isDir, x, y) {
    const isFav = favorites().some((f) => f.path === p);
    const items = [
      { label: isDir ? "Aç" : "Varsayılan uygulamayla aç", icon: "external-link", run: () => open(p, isDir) },
      { label: isFav ? "Favorilerden çıkar" : "Favorilere ekle", icon: "star", run: () => toggleFavorite(p, isDir) },
      { label: "Yolu kopyala", icon: "copy", run: () => navigator.clipboard.writeText(p) },
      { label: "AI'ya sor", icon: "sparkles", run: () => call("shell:ask", `Şu dosya hakkında bilgi ver ve ne yapabileceğimi öner: ${p}`) },
      { label: "Çöpe taşı", icon: "trash-2", danger: true, run: async () => {
          const ok = await G.modal({ title: "Çöpe taşınsın mı?", body: esc(p), buttons: [{ label: "Vazgeç", value: "no" }, { label: "Çöpe taşı", value: "yes", danger: true }] });
          if (ok !== "yes") return;
          try {
            await call("sys:trash", p);
            render();
          } catch (err) {
            G.toast(err.message, "error");
          }
        } },
    ];
    closeMenu();
    const menu = document.createElement("div");
    menu.id = "row-menu";
    menu.className = "fixed z-[70] w-52 rounded-xl glass-dark p-1.5 text-xs shadow-2xl";
    menu.style.left = `${Math.min(x, innerWidth - 220)}px`;
    menu.style.top = `${Math.min(y, innerHeight - 200)}px`;
    menu.innerHTML = items
      .map((it, i) => `<button data-mi="${i}" class="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-left ${it.danger ? "text-rose-300 hover:bg-rose-500/20" : "text-slate-200 hover:bg-white/10"}">${G.icon(it.icon, "w-3.5 h-3.5")} ${it.label}</button>`)
      .join("");
    document.body.appendChild(menu);
    G.icons();
    menu.addEventListener("click", (e) => {
      const b = e.target.closest("[data-mi]");
      if (!b) return;
      closeMenu();
      items[Number(b.dataset.mi)].run();
    });
  }
  const closeMenu = () => {
    const m = document.getElementById("row-menu");
    if (m) m.remove();
  };

  G.apps.files = {
    async mount(el, args) {
      root = el;
      layout();
      [state.user, state.dirs] = await Promise.all([call("sys:user"), call("sys:user-dirs")]);
      if (args && args.path) {
        state.view = "dir";
        state.path = args.path;
      }
      await render();

      document.addEventListener("click", (e) => {
        if (!e.target.closest("#row-menu")) closeMenu();
      });
      document.addEventListener("glass:settings", () => {
        renderSide();
        G.icons();
        if (state.view === "home") renderHome();
      });
      root.addEventListener("contextmenu", (e) => {
        const row = e.target.closest("[data-open]");
        if (!row) return;
        e.preventDefault();
        rowMenu(row.dataset.open, row.dataset.isdir === "1", e.clientX, e.clientY);
      });
      root.addEventListener("click", async (e) => {
        const t = (s) => e.target.closest(s);
        let el2;
        if ((el2 = t("[data-unfav]"))) {
          e.stopPropagation();
          return toggleFavorite(el2.dataset.unfav);
        }
        if (t("[data-home]")) return go(null);
        if ((el2 = t("[data-go]"))) return el2.dataset.go && go(el2.dataset.go);
        if ((el2 = t("[data-row]"))) {
          state.selected = el2.dataset.row;
          root.querySelectorAll("[data-row]").forEach((r) => r.classList.toggle("bg-blue-500/20", r === el2));
          return;
        }
        if ((el2 = t("[data-open]"))) return open(el2.dataset.open, el2.dataset.isdir === "1");
        if ((el2 = t("[data-nav-btn]"))) {
          const a = el2.dataset.navBtn;
          if (a === "reload") {
            state.dirs = await call("sys:user-dirs");
            return render();
          }
          const from = a === "back" ? state.back : state.forward;
          const to = a === "back" ? state.forward : state.back;
          if (!from.length) return;
          to.push(state.view === "home" ? null : state.path);
          return go(from.pop(), false);
        }
        if (t("#new-folder")) {
          const name = await askName();
          if (!name) return;
          try {
            await call("sys:mkdir", `${state.path.replace(/\/$/, "")}/${name}`);
            render();
          } catch (err) {
            G.toast(err.message, "error");
          }
          return;
        }
        if (t("#fav-here")) return toggleFavorite(state.path, true);
        if (t("#open-term")) return call("sys:terminal", state.path || (state.user && state.user.home));
      });
      root.addEventListener("dblclick", (e) => {
        const row = e.target.closest("[data-row]");
        if (row) open(row.dataset.row, row.dataset.isdir === "1");
      });
      $("#show-hidden").addEventListener("change", (e) => {
        state.hidden = e.target.checked;
        if (state.view === "dir") renderDir();
      });
    },
    args(next) {
      if (next.path) go(next.path);
    },
  };

  async function askName() {
    const host = $("#modal-host");
    return new Promise((resolve) => {
      host.innerHTML = `
        <div class="fixed inset-0 z-[80] bg-black/30 backdrop-blur-sm flex items-center justify-center p-6 rounded-2xl">
          <div class="w-full max-w-sm rounded-2xl glass-dark p-5 text-slate-200 window-enter">
            <div class="text-sm font-semibold text-white mb-3">Yeni klasör</div>
            <input id="nf-name" class="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-sky-400/50" placeholder="Klasör adı">
            <div class="flex justify-end gap-2 mt-4">
              <button data-nf="cancel" class="px-3.5 py-1.5 rounded-lg text-xs bg-white/10 hover:bg-white/20 border border-white/10">Vazgeç</button>
              <button data-nf="ok" class="px-3.5 py-1.5 rounded-lg text-xs bg-blue-500/85 hover:bg-blue-500 text-white border border-white/20">Oluştur</button>
            </div>
          </div>
        </div>`;
      const input = $("#nf-name");
      input.focus();
      const done = (v) => {
        host.innerHTML = "";
        resolve(v && !v.includes("/") ? v : null);
      };
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") done(input.value.trim());
        if (e.key === "Escape") done(null);
      });
      host.querySelector('[data-nf="ok"]').addEventListener("click", () => done(input.value.trim()));
      host.querySelector('[data-nf="cancel"]').addEventListener("click", () => done(null));
    });
  }
})();
