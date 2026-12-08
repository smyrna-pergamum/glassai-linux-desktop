/* System Agent — OpenCode embedded in GlassAI.  The only setting is the model.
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

  const state = {
    models: [],
    current: "",
    available: true,
    session: null,
    busy: false,
    status: "",
    items: [], // {key, kind: "user"|"part"|"permission"|"question"|"error"}
    parts: new Map(), // part id -> part
    roles: new Map(), // message id -> role
    asks: new Map(), // permission/question id -> request
  };
  let root;
  let frame = 0;
  const dirty = new Set();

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
         <button id="new-session" class="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 mr-1" title="Yeni oturum">${G.icon("square-pen", "w-4 h-4")}</button>`
      )}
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
    if (!state.models.length) {
      sel.innerHTML = `<option value="">Model yok</option>`;
      return;
    }
    const groups = {};
    for (const m of state.models) (groups[m.provider] = groups[m.provider] || []).push(m);
    sel.innerHTML = Object.entries(groups)
      .map(
        ([p, list]) =>
          `<optgroup label="${esc(PROVIDERS[p] || p)}">${list
            .map((m) => `<option value="${esc(`${m.provider}/${m.id}`)}" ${`${m.provider}/${m.id}` === state.current ? "selected" : ""}>${esc(m.label)}</option>`)
            .join("")}</optgroup>`
      )
      .join("");
  }

  function renderControls() {
    const btn = $("#run-btn");
    btn.className = `w-8 h-8 shrink-0 rounded-full border border-white/25 flex items-center justify-center text-white keep-white ${state.busy ? "bg-rose-500/85" : "bg-emerald-500/85"}`;
    btn.title = state.busy ? "Durdur" : "Gönder";
    btn.innerHTML = G.icon(state.busy ? "square" : "send-horizontal", "w-3.5 h-3.5");
    $("#agent-status").innerHTML = state.busy || state.status ? `${state.busy ? G.icon("loader-circle", "w-3 h-3 animate-spin") : ""}<span>${esc(state.status || "çalışıyor…")}</span>` : "";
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

  function askHtml(item) {
    const r = state.asks.get(item.id);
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

  function itemHtml(item) {
    if (item.kind === "user")
      return `<div class="flex justify-end"><div class="max-w-[80%] bg-emerald-600/70 text-white rounded-2xl rounded-br-md px-3.5 py-2 text-sm keep-white whitespace-pre-wrap selectable">${esc(item.text)}</div></div>`;
    if (item.kind === "error")
      return `<div class="text-[11px] text-rose-300 pl-1">${G.icon("triangle-alert", "w-3 h-3 inline")} ${esc(item.text)}</div>`;
    if (item.kind === "part") return partHtml(state.parts.get(item.key) || {});
    return askHtml(item);
  }

  function drawLog() {
    const log = $("#agent-log");
    if (!log) return;
    if (!state.items.length) {
      log.innerHTML = `<div class="h-full flex flex-col items-center justify-center text-center gap-3">
        <div class="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center">${G.icon("shield-check", "w-7 h-7 text-emerald-300")}</div>
        <div class="text-sm text-white font-semibold">Bilgisayarınızda iş yaptırın</div>
        <div class="text-[11px] text-slate-400 max-w-md">${state.available ? "Ajan OpenCode ile çalışır. Dosya değiştirmek, komut çalıştırmak ve internete çıkmak için önce sizden izin ister." : "OpenCode bulunamadı; GlassAI paketini yeniden kurun."}</div>
        <div class="grid grid-cols-2 gap-2 max-w-lg">${EXAMPLES.map((x) => `<button data-example="${esc(x)}" class="text-left p-2.5 rounded-xl glass-panel-inner hover:bg-white/15 text-[11px] text-slate-200">${esc(x)}</button>`).join("")}</div>
      </div>`;
    } else log.innerHTML = state.items.map((it) => `<div data-item="${esc(it.key)}">${itemHtml(it)}</div>`).join("");
    G.icons();
    log.scrollTop = log.scrollHeight;
  }

  function add(item) {
    state.items.push(item);
    const log = $("#agent-log");
    if (!log) return;
    if (state.items.length === 1) return drawLog();
    log.insertAdjacentHTML("beforeend", `<div data-item="${esc(item.key)}">${itemHtml(item)}</div>`);
    G.icons();
    log.scrollTop = log.scrollHeight;
  }

  // Part updates arrive many times a second: redraw once per frame.
  function touch(key) {
    dirty.add(key);
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const log = $("#agent-log");
      if (!log) return;
      const stick = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
      for (const k of dirty) {
        const el = log.querySelector(`[data-item="${CSS.escape(k)}"]`);
        const item = state.items.find((it) => it.key === k);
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
      state.status = p.text || "";
      return renderControls();
    }
    if (ev.type === "glassai.server") {
      if (state.busy) {
        state.busy = false;
        add({ key: `err-${Date.now()}`, kind: "error", text: `OpenCode kapandı. ${p.log || ""}` });
      }
      return renderControls();
    }
    if (!state.session || (p.sessionID && p.sessionID !== state.session) || (p.info && p.info.sessionID && p.info.sessionID !== state.session)) return;
    switch (ev.type) {
      case "message.updated":
        state.roles.set(p.info.id, p.info.role);
        if (p.info.error && p.info.error.name !== "MessageAbortedError") {
          const e = p.info.error;
          add({ key: `err-${p.info.id}`, kind: "error", text: (e.data && e.data.message) || e.name || "Model hatası" });
        }
        return;
      case "message.part.updated": {
        const part = p.part;
        if (state.roles.get(part.messageID) === "user") return;
        const known = state.parts.has(part.id);
        state.parts.set(part.id, { ...(state.parts.get(part.id) || {}), ...part });
        if (!known) {
          if (["step-start", "step-finish", "snapshot", "agent", "retry", "compaction"].includes(part.type)) return;
          add({ key: part.id, kind: "part" });
        } else touch(part.id);
        if (part.type === "tool") {
          const st = part.state && part.state.status;
          state.status = st === "pending" || st === "running" ? `${part.tool} çalışıyor…` : "düşünüyor…";
        } else if (part.type === "reasoning") state.status = "düşünüyor…";
        else if (part.type === "text") state.status = "yazıyor…";
        return renderControls();
      }
      case "message.part.delta": {
        const part = state.parts.get(p.partID);
        if (!part) return;
        part[p.field] = (part[p.field] || "") + p.delta;
        return touch(p.partID);
      }
      case "session.status":
        state.busy = p.status && p.status.type !== "idle";
        if (p.status && p.status.type === "retry") state.status = `yeniden deneniyor: ${p.status.message || ""}`;
        if (!state.busy) state.status = "";
        return renderControls();
      case "session.idle":
        state.busy = false;
        state.status = "";
        return renderControls();
      case "session.error":
        if (p.error && p.error.name !== "MessageAbortedError") add({ key: `err-${Date.now()}`, kind: "error", text: (p.error.data && p.error.data.message) || p.error.name });
        return;
      case "permission.asked":
        state.asks.set(p.id, p);
        return add({ key: p.id, id: p.id, kind: "permission" });
      case "question.asked":
        state.asks.set(p.id, p);
        return add({ key: p.id, id: p.id, kind: "question" });
      case "permission.replied":
      case "question.replied":
      case "question.rejected": {
        const id = p.requestID || p.permissionID || p.id;
        state.asks.delete(id);
        state.items = state.items.filter((it) => it.key !== id);
        $("#agent-log")?.querySelector(`[data-item="${CSS.escape(id)}"]`)?.remove();
        return;
      }
      default:
    }
  }

  // ---------------------------------------------------------------- actions
  async function loadModels() {
    try {
      const r = await call("agent:models");
      state.models = r.models;
      state.current = r.current;
      state.available = r.available;
      if (r.session && !state.session) state.session = r.session;
    } catch (err) {
      state.status = err.message;
    }
    renderModels();
    renderControls();
  }

  async function send(text) {
    if (state.busy) {
      call("agent:abort").catch(() => {});
      return;
    }
    const goal = (text || $("#goal").value || "").trim();
    if (!goal) return;
    $("#goal").value = "";
    add({ key: `u-${Date.now()}`, kind: "user", text: goal });
    state.busy = true;
    renderControls();
    try {
      const r = await call("agent:prompt", goal);
      state.session = r.session;
    } catch (err) {
      state.busy = false;
      state.status = "";
      add({ key: `err-${Date.now()}`, kind: "error", text: err.message });
      renderControls();
    }
  }

  function newSession() {
    if (state.busy) call("agent:abort").catch(() => {});
    call("agent:new-session");
    Object.assign(state, { session: null, busy: false, status: "", items: [] });
    state.parts.clear();
    state.roles.clear();
    state.asks.clear();
    drawLog();
    renderControls();
    $("#goal").focus();
  }

  G.apps.agent = {
    async mount(el, args) {
      root = el;
      layout();
      drawLog();
      renderControls();
      on("agent:oc", onEvent);
      await loadModels();
      const goal = $("#goal");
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
        state.current = e.target.value;
        call("agent:set-model", state.current);
      });
      root.addEventListener("click", (e) => {
        const t = (s) => e.target.closest(s);
        let b;
        if (t("#run-btn")) return send();
        if (t("#new-session")) return newSession();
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
      if (next.goal) send(next.goal);
    },
  };
})();
