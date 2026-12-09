/* System Agent — OpenCode embedded in GlassAI.  The only setting is the model.
   Every tab is its own OpenCode session; tabs run side by side.
   Main process: electron/lib/opencode.js (opencode serve + /event stream). */
(function () {
  "use strict";
  G.apps = G.apps || {};
  const { $, call, on, esc } = G;

  const EXAMPLES = [
    "İndirilenler klasöründeki en büyük 5 dosyayı listele",
    "Disk kullanımını özetle",
    "Masaüstünde 'notlar' adlı bir klasör oluştur",
    "Ev klasörümde hangi Python projeleri var?",
  ];
  const PROVIDERS = { glassai: "GlassAI (yerel)", ollama: "Ollama", api: "API" };
  const PERMISSION = {
    bash: ["Komut çalıştırma", "terminal"],
    edit: ["Dosya değiştirme", "file-pen"],
    write: ["Dosya yazma", "file-plus"],
    webfetch: ["İnternetten okuma", "globe"],
    external_directory: ["Çalışma klasörü dışı", "folder-lock"],
  };
  const TOOL_ICON = { bash: "terminal", read: "file-text", write: "file-plus", edit: "file-pen", list: "folder-tree", glob: "folder-search", grep: "search", webfetch: "globe", todowrite: "list-checks", task: "bot" };
  const MAX_TABS = 8;

  const global = { models: [], current: "", available: true };
  const tabs = [];
  let tab = null; // the tab on screen
  let seq = 0;
  let root;
  let frame = 0;
  const dirty = new Set();

  function makeTab(id) {
    return {
      id: id || `t${++seq}`,
      title: "Yeni görev",
      session: null,
      busy: false,
      status: "",
      unread: false,
      items: [], // {key, kind: "user"|"part"|"permission"|"question"|"error"}
      parts: new Map(), // part id -> part
      roles: new Map(), // message id -> role
      asks: new Map(), // permission/question id -> request
    };
  }

  // ---------------------------------------------------------------- layout
  function layout() {
    root.classList.add("flex-col");
    root.innerHTML = `
      ${G.simpleHeader(
        "shield-check",
        "text-emerald-400",
        "Sistem Ajanı",
        `<span class="text-[10px] text-slate-400 mr-1 hidden sm:inline">OpenCode</span>
         <div class="flex items-center gap-1.5 glass-panel-inner rounded-lg pl-2 pr-1 py-0.5 mr-1">
           ${G.icon("cpu", "w-3.5 h-3.5 text-emerald-300")}
           <select id="model" class="bg-transparent outline-none text-[11px] text-slate-100 max-w-[220px] py-1" title="Model"></select>
         </div>
         <button id="add-model" class="p-1.5 rounded-lg hover:bg-white/10 text-slate-300" title="Başka model ekle (Modeller)">${G.icon("package-plus", "w-4 h-4")}</button>
         <button id="new-session" class="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 mr-1" title="Bu sekmeyi temizle">${G.icon("eraser", "w-4 h-4")}</button>`
      )}
      <div class="h-9 shrink-0 border-b border-white/10 px-2 flex items-center gap-1 bg-white/[0.02]">
        <div id="agent-tabs" class="flex items-center gap-1 min-w-0 overflow-x-auto"></div>
        <button id="tab-new" class="w-7 h-7 shrink-0 rounded-lg hover:bg-white/10 flex items-center justify-center text-slate-300" title="Yeni sekme (Ctrl+T)">${G.icon("plus", "w-4 h-4")}</button>
      </div>
      <div id="agent-log" class="flex-1 min-h-0 overflow-y-auto p-4 space-y-2.5"></div>
      <div class="p-3 border-t border-white/10 bg-white/[0.02] space-y-1.5">
        <div id="agent-status" class="text-[11px] text-emerald-300 px-3 h-4 flex items-center gap-1.5"></div>
        <div class="flex items-end gap-2 glass-panel-inner rounded-2xl px-4 py-2">
          ${G.icon("target", "w-4 h-4 text-emerald-300 shrink-0 mb-1.5")}
          <textarea id="goal" rows="1" class="flex-1 bg-transparent outline-none text-sm text-white placeholder-slate-400 resize-none max-h-32 py-1" placeholder="Ajana bir iş verin…"></textarea>
          <button id="run-btn" class="w-8 h-8 shrink-0 rounded-full border border-white/25 flex items-center justify-center text-white keep-white"></button>
        </div>
      </div>`;
  }

  function renderModels() {
    const sel = $("#model");
    if (!sel) return;
    if (!global.models.length) {
      sel.innerHTML = `<option value="">Model yok</option>`;
      return;
    }
    const groups = {};
    for (const m of global.models) (groups[m.provider] = groups[m.provider] || []).push(m);
    sel.innerHTML = Object.entries(groups)
      .map(
        ([p, list]) =>
          `<optgroup label="${esc(PROVIDERS[p] || p)}">${list
            .map((m) => `<option value="${esc(`${m.provider}/${m.id}`)}" ${`${m.provider}/${m.id}` === global.current ? "selected" : ""}>${esc(m.label)}</option>`)
            .join("")}</optgroup>`
      )
      .join("");
  }

  function renderTabs() {
    const bar = $("#agent-tabs");
    if (!bar) return;
    bar.innerHTML = tabs
      .map((t) => {
        const on = t === tab;
        const dot = t.busy
          ? `<span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" title="çalışıyor"></span>`
          : t.unread
            ? `<span class="w-1.5 h-1.5 rounded-full bg-sky-400 shrink-0" title="yeni"></span>`
            : "";
        return `<div data-tab="${t.id}" class="group flex items-center gap-1.5 h-7 pl-2.5 pr-1 rounded-lg cursor-pointer max-w-[190px] shrink-0 ${
          on ? "bg-white/15 text-white" : "text-slate-400 hover:bg-white/5 hover:text-slate-200"
        }" title="${esc(t.title)}">
          ${dot}<span class="text-[11px] truncate">${esc(t.title)}</span>
          <button data-tab-close="${t.id}" class="w-5 h-5 shrink-0 rounded-md flex items-center justify-center hover:bg-white/15 ${tabs.length > 1 ? "" : "invisible"} ${on ? "" : "opacity-0 group-hover:opacity-100"}" title="Sekmeyi kapat (Ctrl+W)">${G.icon("x", "w-3 h-3")}</button>
        </div>`;
      })
      .join("");
    $("#tab-new").classList.toggle("hidden", tabs.length >= MAX_TABS);
    G.icons();
  }

  function renderControls(t = tab) {
    renderTabs();
    if (t !== tab) return;
    const btn = $("#run-btn");
    btn.className = `w-8 h-8 shrink-0 rounded-full border border-white/25 flex items-center justify-center text-white keep-white ${tab.busy ? "bg-rose-500/85" : "bg-emerald-500/85"}`;
    btn.title = tab.busy ? "Durdur" : "Gönder";
    btn.innerHTML = G.icon(tab.busy ? "square" : "send-horizontal", "w-3.5 h-3.5");
    $("#agent-status").innerHTML =
      tab.busy || tab.status ? `${tab.busy ? G.icon("loader-circle", "w-3 h-3 animate-spin") : ""}<span>${esc(tab.status || "çalışıyor…")}</span>` : "";
    G.icons();
  }

  // ---------------------------------------------------------------- log
  function partHtml(p) {
    if (p.type === "text") {
      if (!p.text || p.synthetic) return "";
      return `<div class="glass-panel-inner rounded-2xl px-3.5 py-2.5 text-sm text-slate-100"><div class="msg-text selectable">${G.markdown(p.text)}</div></div>`;
    }
    if (p.type === "reasoning") {
      if (!p.text) return "";
      return `<details class="text-xs text-slate-400 pl-1"><summary class="cursor-pointer select-none flex items-center gap-1.5">${G.icon("brain", "w-3.5 h-3.5 text-violet-300")} Düşünce</summary>
        <div class="mt-1 whitespace-pre-wrap selectable">${esc(p.text)}</div></details>`;
    }
    if (p.type === "tool") {
      const s = p.state || {};
      const input = s.input || {};
      const what = input.command || input.filePath || input.path || input.pattern || input.url || s.title || "";
      const icon = { pending: "clock", running: "loader-circle", completed: "circle-check", error: "circle-alert" }[s.status] || "wrench";
      const color = { completed: "text-emerald-300", error: "text-amber-300", running: "text-sky-300 animate-spin" }[s.status] || "text-slate-400";
      const out = s.status === "error" ? s.error : s.output;
      return `<details class="rounded-xl ${s.status === "error" ? "bg-amber-500/10 border border-amber-400/20" : "bg-white/[0.04] border border-white/10"} px-3 py-2 text-xs">
        <summary class="cursor-pointer select-none flex items-center gap-2 min-w-0">${G.icon(icon, `w-3.5 h-3.5 shrink-0 ${color}`)}
          ${G.icon(TOOL_ICON[p.tool] || "wrench", "w-3.5 h-3.5 shrink-0 text-sky-300")}<span class="font-mono text-sky-200 shrink-0">${esc(p.tool)}</span>
          <span class="text-slate-300 truncate font-mono">${esc(String(what).slice(0, 160))}</span></summary>
        ${out ? `<pre class="mt-2 text-[11px] text-slate-300 whitespace-pre-wrap break-all max-h-56 overflow-y-auto selectable">${esc(String(out).slice(0, 8000))}</pre>` : ""}</details>`;
    }
    if (p.type === "patch" && p.files && p.files.length) {
      return `<div class="text-[11px] text-slate-400 pl-1">${G.icon("files", "w-3 h-3 inline")} Değişen dosyalar: ${p.files.map((f) => `<span class="font-mono text-slate-300">${esc(f.split("/").pop())}</span>`).join(", ")}</div>`;
    }
    return "";
  }

  function askHtml(item, t) {
    const r = t.asks.get(item.id);
    if (!r) return "";
    if (item.kind === "permission") {
      const [label, icon] = PERMISSION[r.permission] || [r.permission, "shield-question"];
      const meta = r.metadata || {};
      const detail = meta.command || meta.filepath || meta.filePath || meta.url || (r.patterns || []).join("\n");
      return `<div class="rounded-2xl border border-amber-400/40 bg-amber-500/10 p-3 text-xs space-y-2">
        <div class="flex items-center gap-2 text-amber-200 font-semibold">${G.icon(icon, "w-4 h-4")} Ajan izin istiyor: ${esc(label)}</div>
        ${detail ? `<pre class="text-[11px] bg-black/30 rounded-lg p-2 whitespace-pre-wrap break-all text-slate-200 selectable">${esc(String(detail).slice(0, 2000))}</pre>` : ""}
        <div class="flex gap-2 justify-end">
          <button data-perm="${esc(r.id)}" data-reply="reject" class="px-3 py-1.5 rounded-lg bg-rose-500/70 hover:bg-rose-500 text-white keep-white">Reddet</button>
          <button data-perm="${esc(r.id)}" data-reply="always" class="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/10">Hep izin ver</button>
          <button data-perm="${esc(r.id)}" data-reply="once" class="px-3 py-1.5 rounded-lg bg-emerald-500/85 hover:bg-emerald-500 text-white keep-white">Bir kez izin ver</button>
        </div></div>`;
    }
    const q = (r.questions || [])[0] || {};
    return `<div class="rounded-2xl border border-sky-400/40 bg-sky-500/10 p-3 text-xs space-y-2">
      <div class="flex items-center gap-2 text-sky-200 font-semibold">${G.icon("message-circle-question", "w-4 h-4")} ${esc(q.question || "Ajan bir soru soruyor")}</div>
      <div class="flex flex-wrap gap-2">${(q.options || [])
        .map((o) => `<button data-question="${esc(r.id)}" data-answer="${esc(o.label)}" class="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/10" title="${esc(o.description || "")}">${esc(o.label)}</button>`)
        .join("")}
        <button data-question="${esc(r.id)}" data-answer="" class="px-3 py-1.5 rounded-lg text-slate-400 hover:bg-white/10">Geç</button></div></div>`;
  }

  function itemHtml(item, t = tab) {
    if (item.kind === "user")
      return `<div class="flex justify-end"><div class="max-w-[80%] bg-emerald-600/70 text-white rounded-2xl rounded-br-md px-3.5 py-2 text-sm keep-white whitespace-pre-wrap selectable">${esc(item.text)}</div></div>`;
    if (item.kind === "error") return `<div class="text-[11px] text-rose-300 pl-1">${G.icon("triangle-alert", "w-3 h-3 inline")} ${esc(item.text)}</div>`;
    if (item.kind === "part") return partHtml(t.parts.get(item.key) || {});
    return askHtml(item, t);
  }

  function drawLog() {
    const log = $("#agent-log");
    if (!log) return;
    if (!tab.items.length) {
      log.innerHTML = `<div class="h-full flex flex-col items-center justify-center text-center gap-3">
        <div class="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center">${G.icon("shield-check", "w-7 h-7 text-emerald-300")}</div>
        <div class="text-sm text-white font-semibold">Bilgisayarınızda iş yaptırın</div>
        <div class="text-[11px] text-slate-400 max-w-md">${
          global.available
            ? "Ajan OpenCode ile çalışır. Dosya değiştirmek, komut çalıştırmak ve internete çıkmak için önce sizden izin ister. Her sekme ayrı bir görevdir; birkaç işi yan yana yürütebilirsiniz."
            : "OpenCode bulunamadı; GlassAI paketini yeniden kurun."
        }</div>
        <div class="grid grid-cols-2 gap-2 max-w-lg">${EXAMPLES.map((x) => `<button data-example="${esc(x)}" class="text-left p-2.5 rounded-xl glass-panel-inner hover:bg-white/15 text-[11px] text-slate-200">${esc(x)}</button>`).join("")}</div>
      </div>`;
    } else log.innerHTML = tab.items.map((it) => `<div data-item="${esc(it.key)}">${itemHtml(it)}</div>`).join("");
    G.icons();
    log.scrollTop = log.scrollHeight;
  }

  function add(item, t = tab) {
    t.items.push(item);
    if (t !== tab) {
      t.unread = true;
      return renderTabs();
    }
    const log = $("#agent-log");
    if (!log) return;
    if (t.items.length === 1) return drawLog();
    log.insertAdjacentHTML("beforeend", `<div data-item="${esc(item.key)}">${itemHtml(item)}</div>`);
    G.icons();
    log.scrollTop = log.scrollHeight;
  }

  // Part updates arrive many times a second: redraw once per frame.
  function touch(key, t = tab) {
    if (t !== tab) return;
    dirty.add(key);
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const log = $("#agent-log");
      if (!log) return;
      const stick = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
      for (const k of dirty) {
        const el = log.querySelector(`[data-item="${CSS.escape(k)}"]`);
        const item = tab.items.find((it) => it.key === k);
        if (el && item) {
          const open = el.querySelector("details")?.open;
          el.innerHTML = itemHtml(item);
          if (open && el.querySelector("details")) el.querySelector("details").open = true;
        }
      }
      dirty.clear();
      G.icons();
      if (stick) log.scrollTop = log.scrollHeight;
    });
  }

  // ---------------------------------------------------------------- events
  function onEvent(ev) {
    const p = ev.properties || {};
    if (ev.type === "glassai.status") {
      const t = tabs.find((x) => x.id === p.tab);
      if (!t) return;
      t.status = p.text || "";
      return renderControls(t);
    }
    if (ev.type === "glassai.server") {
      for (const t of tabs) {
        if (!t.busy) continue;
        t.busy = false;
        t.status = "";
        add({ key: `err-${Date.now()}-${t.id}`, kind: "error", text: `OpenCode kapandı. ${p.log || ""}` }, t);
      }
      return renderControls();
    }
    const sid = p.sessionID || (p.info && p.info.sessionID) || (p.part && p.part.sessionID);
    const t = sid && tabs.find((x) => x.session === sid);
    if (t) onSessionEvent(ev.type, p, t);
  }

  function onSessionEvent(type, p, t) {
    switch (type) {
      case "message.updated":
        t.roles.set(p.info.id, p.info.role);
        if (p.info.error && p.info.error.name !== "MessageAbortedError") {
          const e = p.info.error;
          add({ key: `err-${p.info.id}`, kind: "error", text: (e.data && e.data.message) || e.name || "Model hatası" }, t);
        }
        return;
      case "message.part.updated": {
        const part = p.part;
        if (t.roles.get(part.messageID) === "user") return;
        const known = t.parts.has(part.id);
        t.parts.set(part.id, { ...(t.parts.get(part.id) || {}), ...part });
        if (!known) {
          if (["step-start", "step-finish", "snapshot", "agent", "retry", "compaction"].includes(part.type)) return;
          add({ key: part.id, kind: "part" }, t);
        } else touch(part.id, t);
        if (part.type === "tool") {
          const st = part.state && part.state.status;
          t.status = st === "pending" || st === "running" ? `${part.tool} çalışıyor…` : "düşünüyor…";
        } else if (part.type === "reasoning") t.status = "düşünüyor…";
        else if (part.type === "text") t.status = "yazıyor…";
        return renderControls(t);
      }
      case "message.part.delta": {
        const part = t.parts.get(p.partID);
        if (!part) return;
        part[p.field] = (part[p.field] || "") + p.delta;
        return touch(p.partID, t);
      }
      case "session.status":
        t.busy = p.status && p.status.type !== "idle";
        if (p.status && p.status.type === "retry") t.status = `yeniden deneniyor: ${p.status.message || ""}`;
        if (!t.busy) t.status = "";
        return renderControls(t);
      case "session.idle":
        t.busy = false;
        t.status = "";
        return renderControls(t);
      case "session.error":
        if (p.error && p.error.name !== "MessageAbortedError")
          add({ key: `err-${Date.now()}`, kind: "error", text: (p.error.data && p.error.data.message) || p.error.name }, t);
        return;
      case "permission.asked":
        t.asks.set(p.id, p);
        return add({ key: p.id, id: p.id, kind: "permission" }, t);
      case "question.asked":
        t.asks.set(p.id, p);
        return add({ key: p.id, id: p.id, kind: "question" }, t);
      case "permission.replied":
      case "question.replied":
      case "question.rejected": {
        const id = p.requestID || p.permissionID || p.id;
        t.asks.delete(id);
        t.items = t.items.filter((it) => it.key !== id);
        if (t === tab) $("#agent-log")?.querySelector(`[data-item="${CSS.escape(id)}"]`)?.remove();
        return;
      }
      default:
    }
  }

  // ---------------------------------------------------------------- actions
  async function loadModels() {
    try {
      const r = await call("agent:models");
      global.models = r.models;
      global.current = r.current;
      global.available = r.available;
    } catch (err) {
      tab.status = err.message;
    }
    renderModels();
    renderControls();
  }

  async function send(text) {
    const t = tab;
    if (t.busy) {
      call("agent:abort", t.session).catch(() => {});
      return;
    }
    const goal = (text || $("#goal").value || "").trim();
    if (!goal) return;
    $("#goal").value = "";
    if (!t.items.length) t.title = goal.length > 28 ? goal.slice(0, 27) + "…" : goal;
    add({ key: `u-${Date.now()}`, kind: "user", text: goal }, t);
    t.busy = true;
    renderControls(t);
    try {
      const r = await call("agent:prompt", goal, t.session, t.id);
      t.session = r.session;
    } catch (err) {
      t.busy = false;
      t.status = "";
      add({ key: `err-${Date.now()}`, kind: "error", text: err.message }, t);
      renderControls(t);
    }
  }

  function show(t) {
    tab = t;
    t.unread = false;
    dirty.clear();
    drawLog();
    renderControls();
    $("#goal").focus();
  }

  function newTab() {
    if (tabs.length >= MAX_TABS) return G.toast(`En fazla ${MAX_TABS} sekme`, "info");
    const t = makeTab();
    tabs.push(t);
    show(t);
  }

  function closeTab(id) {
    const i = tabs.findIndex((t) => t.id === id);
    if (i < 0) return;
    const t = tabs[i];
    if (t.busy) call("agent:abort", t.session).catch(() => {});
    tabs.splice(i, 1);
    if (!tabs.length) tabs.push(makeTab());
    if (tab === t) show(tabs[Math.min(i, tabs.length - 1)]);
    else renderTabs();
  }

  // a fresh session in the same tab
  function clearTab() {
    const t = tab;
    if (t.busy) call("agent:abort", t.session).catch(() => {});
    const fresh = makeTab(t.id);
    tabs[tabs.indexOf(t)] = fresh;
    show(fresh);
  }

  G.apps.agent = {
    async mount(el, args) {
      root = el;
      layout();
      tab = makeTab();
      tabs.push(tab);
      drawLog();
      renderControls();
      on("agent:oc", onEvent);
      await loadModels();
      const goal = $("#goal");
      document.addEventListener("keydown", (e) => {
        if (!e.ctrlKey || e.altKey) return;
        const k = e.key.toLowerCase();
        if (k === "t") {
          e.preventDefault();
          newTab();
        } else if (k === "w" && tabs.length > 1) {
          e.preventDefault();
          closeTab(tab.id);
        } else if (k === "tab") {
          e.preventDefault();
          const i = tabs.indexOf(tab);
          show(tabs[(i + (e.shiftKey ? tabs.length - 1 : 1)) % tabs.length]);
        }
      });
      goal.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          send();
        }
      });
      goal.addEventListener("input", () => {
        goal.style.height = "auto";
        goal.style.height = Math.min(goal.scrollHeight, 128) + "px";
      });
      goal.focus();
      $("#model").addEventListener("focus", loadModels);
      $("#model").addEventListener("change", (e) => {
        global.current = e.target.value;
        call("agent:set-model", global.current);
      });
      root.addEventListener("click", (e) => {
        const t = (s) => e.target.closest(s);
        let b;
        if (t("#run-btn")) return send();
        if (t("#new-session")) return clearTab();
        if (t("#tab-new")) return newTab();
        if ((b = t("[data-tab-close]"))) return closeTab(b.dataset.tabClose);
        if ((b = t("[data-tab]"))) return show(tabs.find((x) => x.id === b.dataset.tab) || tab);
        if (t("#add-model")) return call("shell:open", "ai", { page: "models" });
        if ((b = t("[data-example]"))) return send(b.dataset.example);
        if ((b = t("[data-perm]"))) {
          b.closest("[data-item]").querySelectorAll("button").forEach((x) => (x.disabled = true));
          return call("agent:permission", b.dataset.perm, b.dataset.reply).catch((err) => add({ key: `err-${Date.now()}`, kind: "error", text: err.message }));
        }
        if ((b = t("[data-question]"))) {
          const answer = b.dataset.answer;
          return call("agent:question", b.dataset.question, answer ? [[answer]] : null).catch(() => {});
        }
      });
      if (args && args.goal) send(args.goal);
    },
    args(next) {
      if (!next.goal) return;
      // a task sent from outside gets its own tab when this one is in use
      if (tab.items.length && tabs.length < MAX_TABS) newTab();
      send(next.goal);
    },
  };
})();
