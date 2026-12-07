/* Models page (inside the AI Assistant): recommended models, Hugging Face search,
   downloads through Ollama or as GGUF files for llama.cpp, and one-click "use". */
(function () {
  "use strict";
  G.apps = G.apps || {};
  const { $, call, on, esc } = G;

  const jobs = new Map(); // repo|file -> { id, kind, completed, total, status, state, error }
  let host = null;
  let opts = {};
  let listening = false;
  let cache = { recommended: [], ollama: null, tags: [], local: [], llama: null, search: [], files: {} };

  const inputCls = "bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-sky-400/50 placeholder-slate-500";
  const btn = "px-3 py-1.5 rounded-lg text-[11px] font-medium border transition";
  const btnPrimary = `${btn} bg-blue-500/85 hover:bg-blue-500 text-white border-white/20 keep-white`;
  const btnGhost = `${btn} bg-white/10 hover:bg-white/20 border-white/10 text-slate-200`;
  const btnDanger = `${btn} bg-rose-500/15 hover:bg-rose-500/35 border-rose-400/30 text-rose-200`;

  const backend = () => G.settings.models.backend || "ollama";
  const ollamaBase = () => (G.settings.models.ollama_url || "http://127.0.0.1:11434").replace(/\/+$/, "");
  const jobKey = (repo, file) => `${repo}|${file || ""}`;

  function progressHtml(job) {
    const pct = job.total ? Math.min(100, Math.round((job.completed / job.total) * 100)) : 0;
    return `<div class="mt-2">
      <div class="h-1.5 rounded-full bg-white/10 overflow-hidden"><div class="h-full bg-gradient-to-r from-sky-400 to-blue-500 transition-all" style="width:${pct}%"></div></div>
      <div class="flex justify-between text-[10px] text-slate-400 mt-1"><span class="truncate">${esc(job.status || "Bekleniyor")}</span>
      <span>${job.total ? `${G.bytes(job.completed)} / ${G.bytes(job.total)} · ${pct}%` : ""}</span></div></div>`;
  }

  // ------------------------------------------------------------ installed?
  function installedFor(repo) {
    if (backend() === "ollama") {
      const prefix = `hf.co/${repo}`.toLowerCase();
      return cache.tags.find((t) => t.name.toLowerCase().startsWith(prefix));
    }
    return cache.local.find((f) => f.repo.toLowerCase() === repo.toLowerCase());
  }

  function currentModel() {
    const p = G.settings.ai.providers.local || {};
    return G.settings.ai.engine === "local" ? p.model || "" : "";
  }

  // ------------------------------------------------------------------ use
  async function useOllama(name) {
    await G.saveSettings((s) => {
      s.ai.engine = "local";
      s.ai.providers.local = { ...(s.ai.providers.local || {}), base_url: `${ollamaBase()}/v1`, model: name };
      s.models.backend = "ollama";
    });
    G.toast(`Asistan artık ${name} kullanıyor`, "ok");
    opts.onUse && opts.onUse();
  }

  async function useGguf(file) {
    try {
      await call("models:llama-start", file.path);
    } catch (err) {
      return G.toast(err.message, "error");
    }
    const port = G.settings.models.llama_port || 8080;
    await G.saveSettings((s) => {
      s.ai.engine = "local";
      s.ai.providers.local = { ...(s.ai.providers.local || {}), base_url: `http://127.0.0.1:${port}/v1`, model: file.name.replace(/\.gguf$/i, "") };
      s.models.backend = "gguf";
    });
    G.toast("llama-server başlatıldı; model yükleniyor…", "ok");
    setTimeout(refreshInstalled, 1500);
    opts.onUse && opts.onUse();
  }

  // ------------------------------------------------------------- download
  async function download(repo, fileHint) {
    let file = fileHint;
    let quant = "Q4_K_M";
    try {
      if (!file) {
        const files = cache.files[repo] || (cache.files[repo] = await call("models:files", repo));
        const pick = await call("models:pick", files);
        if (!pick) return G.toast("Bu depoda tek parça GGUF dosyası yok", "error");
        file = pick.path;
        quant = pick.quant || quant;
      } else {
        const files = cache.files[repo] || [];
        const f = files.find((x) => x.path === file);
        if (f && f.quant) quant = f.quant;
      }
    } catch (err) {
      return G.toast(err.message, "error");
    }
    if (backend() === "ollama" && !(cache.ollama && cache.ollama.running)) {
      return G.toast("Ollama çalışmıyor. Önce başlatın veya GGUF moduna geçin.", "error");
    }
    const id = G.uid();
    const job = { id, kind: backend() === "ollama" ? "ollama" : "gguf", repo, file, quant, completed: 0, total: 0, status: "Başlatılıyor…", state: "running" };
    jobs.set(jobKey(repo), job);
    redraw();
    try {
      await call("models:job", { id, kind: job.kind, repo, file, quant });
    } catch (err) {
      job.state = "error";
      job.error = err.message;
      redraw();
    }
  }

  function onProgress(p) {
    const job = [...jobs.values()].find((j) => j.id === p.id);
    if (!job) return;
    Object.assign(job, p);
    if (p.state === "done") {
      jobs.delete(jobKey(job.repo));
      G.toast(`${job.repo.split("/")[1]} indirildi`, "ok");
      refreshInstalled();
      return;
    }
    if (p.state === "error") job.status = p.error;
    // update only the progress bar to keep focus/scroll
    const slot = host && host.querySelector(`[data-progress="${CSS.escape(job.repo)}"]`);
    if (slot && p.state === "running") slot.innerHTML = progressHtml(job);
    else redraw();
  }

  // --------------------------------------------------------------- render
  function actionButtons(repo, extra = "") {
    const job = jobs.get(jobKey(repo));
    if (job && job.state === "running") {
      return `<button data-cancel="${esc(job.id)}" class="${btnDanger}">İptal</button>`;
    }
    const inst = installedFor(repo);
    if (inst) {
      const name = backend() === "ollama" ? inst.name : inst.name.replace(/\.gguf$/i, "");
      const active = currentModel() === name;
      return active
        ? `<span class="${btn} bg-emerald-500/20 border-emerald-400/30 text-emerald-200">${G.icon("check", "w-3 h-3 inline")} Kullanılıyor</span>`
        : `<button data-use="${esc(repo)}" class="${btnPrimary}">Kullan</button>`;
    }
    return `${extra}<button data-download="${esc(repo)}" class="${btnPrimary}">${G.icon("download", "w-3 h-3 inline -mt-0.5")} İndir</button>`;
  }

  function recommendedCard(m) {
    const job = jobs.get(jobKey(m.repo));
    const tagColor = (t) =>
      t === "Önerilen" ? "bg-blue-500/25 text-blue-200 border-blue-400/30" : "bg-white/10 text-slate-300 border-white/10";
    return `<div class="glass-panel-inner rounded-2xl p-3.5 flex flex-col">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="text-sm font-semibold text-white truncate">${esc(m.name)}</div>
          <div class="text-[10px] text-slate-400 truncate font-mono">${esc(m.repo)}</div>
        </div>
        <div class="text-right shrink-0 text-[10px] text-slate-400"><div class="text-xs text-white font-semibold">${m.size_gb} GB</div>≥ ${m.ram_gb} GB RAM</div>
      </div>
      <div class="flex flex-wrap gap-1 mt-2">${m.tags.map((t) => `<span class="px-1.5 py-0.5 rounded-md border text-[9px] ${tagColor(t)}">${esc(t)}</span>`).join("")}</div>
      <p class="text-[11px] text-slate-300 mt-2 flex-1">${esc(m.desc)}</p>
      <div data-progress="${esc(m.repo)}">${job ? progressHtml(job) : ""}</div>
      ${job && job.state === "error" ? `<div class="text-[10px] text-rose-300 mt-1">${esc(job.error || job.status)}</div>` : ""}
      <div class="flex justify-end gap-2 mt-2.5">
        <button data-hf="${esc(m.repo)}" class="${btnGhost}" title="Hugging Face sayfası">${G.icon("external-link", "w-3 h-3")}</button>
        ${actionButtons(m.repo)}
      </div>
    </div>`;
  }

  function backendCard() {
    const o = cache.ollama;
    const isOllama = backend() === "ollama";
    let status;
    if (isOllama) {
      if (!o) status = `<span class="text-slate-400">Kontrol ediliyor…</span>`;
      else if (o.running) status = `<span class="text-emerald-300">● Ollama ${esc(o.version)} çalışıyor</span>`;
      else if (o.installed)
        status = `<span class="text-amber-300">● Ollama kurulu ama çalışmıyor</span> <button id="ollama-serve" class="${btnPrimary} ml-2">Başlat</button>`;
      else
        status = `<span class="text-rose-300">● Ollama kurulu değil.</span> <span class="text-slate-300">Terminalde:</span>
          <code class="selectable font-mono text-[10px] bg-black/30 px-1.5 py-0.5 rounded">curl -fsSL https://ollama.com/install.sh | sh</code>
          <button id="ollama-copy" class="${btnGhost} ml-1">Kopyala</button>`;
    } else {
      const l = cache.llama;
      status = l && l.running
        ? `<span class="text-emerald-300">● llama-server çalışıyor: ${esc((l.model || "").split("/").pop())}</span> <button id="llama-stop" class="${btnDanger} ml-2">Durdur</button>`
        : `<span class="text-slate-300">llama-server kapalı. İndirilen bir modelde "Kullan" ile başlar.</span>`;
    }
    return `<div class="glass-panel-inner rounded-2xl p-3.5 flex flex-wrap items-center gap-3">
      <div class="grid grid-cols-2 gap-1 p-1 rounded-xl bg-white/5 border border-white/10 text-[11px] shrink-0">
        <button data-backend="ollama" class="px-3 py-1.5 rounded-lg ${isOllama ? "bg-blue-600 text-white keep-white" : "text-slate-400 hover:text-white"}">Ollama</button>
        <button data-backend="gguf" class="px-3 py-1.5 rounded-lg ${!isOllama ? "bg-blue-600 text-white keep-white" : "text-slate-400 hover:text-white"}">GGUF · llama.cpp</button>
      </div>
      <div class="text-[11px] flex-1 min-w-0 flex flex-wrap items-center gap-1">${status}</div>
      <button id="models-refresh" class="${btnGhost}" title="Yenile">${G.icon("refresh-cw", "w-3 h-3")}</button>
    </div>`;
  }

  function installedSection() {
    const rows = [];
    if (backend() === "ollama") {
      for (const t of cache.tags) {
        const active = currentModel() === t.name;
        rows.push(`<div class="flex items-center gap-3 p-2.5 rounded-xl hover:bg-white/5">
          <div class="w-8 h-8 rounded-lg bg-sky-500/20 text-sky-300 flex items-center justify-center shrink-0">${G.icon("box", "w-4 h-4")}</div>
          <div class="min-w-0 flex-1"><div class="text-xs text-white truncate">${esc(t.name)}</div>
          <div class="text-[10px] text-slate-400">${G.bytes(t.size)} ${t.params ? "· " + esc(t.params) : ""} ${t.quant ? "· " + esc(t.quant) : ""}</div></div>
          ${active ? `<span class="text-[10px] text-emerald-300">Kullanılıyor</span>` : `<button data-use-tag="${esc(t.name)}" class="${btnPrimary}">Kullan</button>`}
          <button data-del-tag="${esc(t.name)}" class="${btnDanger}">${G.icon("trash-2", "w-3 h-3")}</button>
        </div>`);
      }
    } else {
      for (const f of cache.local) {
        const name = f.name.replace(/\.gguf$/i, "");
        const active = currentModel() === name && cache.llama && cache.llama.running;
        rows.push(`<div class="flex items-center gap-3 p-2.5 rounded-xl hover:bg-white/5">
          <div class="w-8 h-8 rounded-lg bg-violet-500/20 text-violet-300 flex items-center justify-center shrink-0">${G.icon("file-box", "w-4 h-4")}</div>
          <div class="min-w-0 flex-1"><div class="text-xs text-white truncate">${esc(f.name)}</div>
          <div class="text-[10px] text-slate-400 truncate">${G.bytes(f.size)} · ${esc(f.repo)}</div></div>
          ${active ? `<span class="text-[10px] text-emerald-300">Kullanılıyor</span>` : `<button data-use-file="${esc(f.path)}" class="${btnPrimary}">Kullan</button>`}
          <button data-del-file="${esc(f.path)}" class="${btnDanger}">${G.icon("trash-2", "w-3 h-3")}</button>
        </div>`);
      }
    }
    return `<div class="glass-panel-inner rounded-2xl p-3">
      <div class="text-xs font-semibold text-white px-1 mb-1.5">Yüklü modeller</div>
      ${rows.length ? rows.join("") : `<div class="text-[11px] text-slate-400 px-1 py-2">Henüz model yok. Aşağıdan birini indirin.</div>`}
    </div>`;
  }

  function searchSection() {
    const results = cache.search
      .map((r) => {
        const files = cache.files[r.repo];
        const open = cache.openRepo === r.repo;
        const job = jobs.get(jobKey(r.repo));
        return `<div class="rounded-xl ${open ? "bg-white/5" : ""}">
          <div class="flex items-center gap-3 p-2.5 rounded-xl hover:bg-white/5">
            <div class="min-w-0 flex-1">
              <div class="text-xs text-white truncate font-mono">${esc(r.repo)}</div>
              <div class="text-[10px] text-slate-400">${G.icon("download", "w-2.5 h-2.5 inline")} ${G.number(r.downloads)} · ♥ ${G.number(r.likes)}</div>
            </div>
            <button data-files="${esc(r.repo)}" class="${btnGhost}">${open ? "Gizle" : "Dosyalar"}</button>
            ${actionButtons(r.repo)}
          </div>
          <div data-progress="${esc(r.repo)}" class="px-2.5">${job ? progressHtml(job) : ""}</div>
          ${
            open
              ? `<div class="px-2.5 pb-2.5 space-y-1">${
                  !files
                    ? `<div class="text-[11px] text-slate-400">Yükleniyor…</div>`
                    : files.length
                      ? files
                          .map(
                            (f) => `<div class="flex items-center gap-2 text-[11px] pl-2">
                              <span class="font-mono text-slate-200 truncate flex-1">${esc(f.path)}</span>
                              <span class="text-slate-400 shrink-0">${G.bytes(f.size)}</span>
                              ${f.projector ? `<span class="text-[9px] text-slate-500">görüntü projektörü</span>` : f.split ? `<span class="text-[9px] text-slate-500">parçalı</span>` : `<button data-download-file="${esc(f.path)}" data-repo="${esc(r.repo)}" class="${btnGhost} !py-1">İndir</button>`}
                            </div>`
                          )
                          .join("")
                      : `<div class="text-[11px] text-slate-400">GGUF dosyası bulunamadı.</div>`
                }</div>`
              : ""
          }
        </div>`;
      })
      .join("");
    return `<div class="glass-panel-inner rounded-2xl p-3">
      <div class="flex items-center justify-between px-1 mb-2">
        <span class="text-xs font-semibold text-white">Hugging Face'te ara</span>
        <span class="text-[10px] text-slate-400">Yalnızca GGUF depoları · en çok indirilen</span>
      </div>
      <div class="flex gap-2">
        <input id="hf-query" value="${esc(cache.query || "")}" class="${inputCls} flex-1" placeholder="ör. qwen, llama, mistral, turkish…">
        <button id="hf-search" class="${btnPrimary}">Ara</button>
      </div>
      <div class="mt-2 space-y-0.5">${cache.searching ? `<div class="text-[11px] text-slate-400 p-2">Aranıyor…</div>` : results}</div>
      <details class="mt-3 text-[11px] text-slate-300">
        <summary class="cursor-pointer select-none text-slate-400">Gelişmiş: Hugging Face token ve model klasörü</summary>
        <div class="grid grid-cols-2 gap-2 mt-2">
          <input id="hf-token" type="password" value="${esc(G.settings.models.hf_token || "")}" class="${inputCls}" placeholder="hf_… (yalnızca gated modeller için)">
          <input id="model-dir" value="${esc(G.settings.models.dir || "")}" class="${inputCls} font-mono" placeholder="GGUF klasörü">
          <input id="ollama-url" value="${esc(G.settings.models.ollama_url || "")}" class="${inputCls} font-mono" placeholder="http://127.0.0.1:11434">
          <input id="llama-bin" value="${esc(G.settings.models.llama_server || "")}" class="${inputCls} font-mono" placeholder="llama-server">
        </div>
        <div class="flex justify-end mt-2"><button id="adv-save" class="${btnGhost}">Kaydet</button></div>
      </details>
    </div>`;
  }

  function redraw() {
    if (!host || !host.isConnected || host.dataset.view !== "models") return;
    const scroller = host.querySelector("#models-scroll");
    const top = scroller ? scroller.scrollTop : 0;
    const q = host.querySelector("#hf-query");
    if (q) cache.query = q.value;
    host.innerHTML = `
      <div id="models-scroll" class="p-7 pt-6 flex-1 min-h-0 overflow-y-auto space-y-4">
        <div class="pr-32"><h2 class="text-xl font-bold text-white">Modeller</h2>
          <p class="text-xs text-slate-300 mt-0.5">Hugging Face'ten istediğiniz modeli indirin; tek tıkla asistana bağlayın. Her şey bu bilgisayarda çalışır.</p></div>
        ${backendCard()}
        ${installedSection()}
        <div>
          <div class="text-xs font-semibold text-white mb-2 px-1">Önerilen modeller</div>
          <div class="grid grid-cols-2 xl:grid-cols-3 gap-3">${cache.recommended.map(recommendedCard).join("")}</div>
        </div>
        ${searchSection()}
      </div>`;
    G.icons();
    const s = host.querySelector("#models-scroll");
    if (s) s.scrollTop = top;
  }

  async function refreshInstalled() {
    const [ollama, llama, local] = await Promise.all([
      call("models:ollama-status").catch(() => ({ running: false, installed: false })),
      call("models:llama-status").catch(() => null),
      call("models:local").catch(() => []),
    ]);
    cache.ollama = ollama;
    cache.llama = llama;
    cache.local = local;
    cache.tags = ollama.running ? await call("models:ollama-tags").catch(() => []) : [];
    redraw();
  }

  async function search() {
    const q = $("#hf-query").value.trim();
    if (!q) return;
    cache.query = q;
    cache.searching = true;
    redraw();
    try {
      cache.search = await call("models:search", q);
      if (!cache.search.length) G.toast("Sonuç bulunamadı", "info");
    } catch (err) {
      G.toast(err.message, "error");
    }
    cache.searching = false;
    redraw();
    const input = $("#hf-query");
    if (input) input.focus();
  }

  async function onClick(e) {
    const t = (sel) => e.target.closest(sel);
    let el;
    if ((el = t("[data-backend]"))) {
      await G.saveSettings((s) => (s.models.backend = el.dataset.backend));
      return redraw();
    }
    if (t("#models-refresh")) return refreshInstalled();
    if (t("#ollama-serve")) {
      try {
        await call("models:ollama-serve");
        G.toast("Ollama başlatılıyor…", "info");
        setTimeout(refreshInstalled, 2500);
      } catch (err) {
        G.toast(err.message, "error");
      }
      return;
    }
    if (t("#ollama-copy")) {
      navigator.clipboard.writeText("curl -fsSL https://ollama.com/install.sh | sh");
      return G.toast("Komut kopyalandı", "ok");
    }
    if (t("#llama-stop")) {
      await call("models:llama-stop");
      return refreshInstalled();
    }
    if ((el = t("[data-hf]"))) return call("sys:open-url", `https://huggingface.co/${el.dataset.hf}`);
    if ((el = t("[data-download]"))) return download(el.dataset.download);
    if ((el = t("[data-download-file]"))) return download(el.dataset.repo, el.dataset.downloadFile);
    if ((el = t("[data-cancel]"))) {
      await call("models:cancel", el.dataset.cancel);
      for (const [k, j] of jobs) if (j.id === el.dataset.cancel) jobs.delete(k);
      return redraw();
    }
    if ((el = t("[data-use]"))) {
      const inst = installedFor(el.dataset.use);
      if (!inst) return;
      return backend() === "ollama" ? useOllama(inst.name) : useGguf(inst);
    }
    if ((el = t("[data-use-tag]"))) return useOllama(el.dataset.useTag);
    if ((el = t("[data-use-file]"))) {
      const f = cache.local.find((x) => x.path === el.dataset.useFile);
      return f && useGguf(f);
    }
    if ((el = t("[data-del-tag]"))) {
      const name = el.dataset.delTag;
      const ok = await G.modal({ title: "Model silinsin mi?", body: G.esc(name), buttons: [{ label: "Vazgeç", value: "no" }, { label: "Sil", value: "yes", danger: true }] });
      if (ok !== "yes") return;
      await call("models:ollama-delete", name).catch((err) => G.toast(err.message, "error"));
      return refreshInstalled();
    }
    if ((el = t("[data-del-file]"))) {
      const p = el.dataset.delFile;
      const ok = await G.modal({ title: "Dosya silinsin mi?", body: G.esc(p), buttons: [{ label: "Vazgeç", value: "no" }, { label: "Sil", value: "yes", danger: true }] });
      if (ok !== "yes") return;
      await call("models:delete-local", p).catch((err) => G.toast(err.message, "error"));
      return refreshInstalled();
    }
    if (t("#hf-search")) return search();
    if ((el = t("[data-files]"))) {
      const repo = el.dataset.files;
      cache.openRepo = cache.openRepo === repo ? null : repo;
      redraw();
      if (cache.openRepo && !cache.files[repo]) {
        try {
          cache.files[repo] = await call("models:files", repo);
        } catch (err) {
          cache.files[repo] = [];
          G.toast(err.message, "error");
        }
        redraw();
      }
      return;
    }
    if (t("#adv-save")) {
      await G.saveSettings((s) => {
        s.models.hf_token = $("#hf-token").value.trim();
        s.models.dir = $("#model-dir").value.trim() || s.models.dir;
        s.models.ollama_url = $("#ollama-url").value.trim() || s.models.ollama_url;
        s.models.llama_server = $("#llama-bin").value.trim() || s.models.llama_server;
      });
      G.toast("Kaydedildi", "ok");
      refreshInstalled();
    }
  }

  G.modelsPage = async (el, options = {}) => {
    host = el;
    opts = options;
    if (!listening) {
      listening = true;
      on("models:progress", onProgress);
    }
    if (!el.dataset.modelsBound) {
      el.dataset.modelsBound = "1";
      el.addEventListener("click", (e) => {
        if (host === el && el.dataset.view === "models") onClick(e);
      });
      el.addEventListener("keydown", (e) => {
        if (host === el && el.dataset.view === "models" && e.key === "Enter" && e.target.id === "hf-query") search();
      });
    }
    redraw();
    if (!cache.recommended.length) cache.recommended = await call("models:recommended");
    redraw();
    refreshInstalled();
  };
})();
