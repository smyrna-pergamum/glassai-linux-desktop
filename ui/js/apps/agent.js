/* System Agent — governed tool use (policy + approval + audit) through the Python bridge. */
(function () {
  "use strict";
  G.apps = G.apps || {};
  const { $, call, on, esc } = G;

  const RISK = {
    read: ["Okuma", "bg-emerald-500/20 text-emerald-300 border-emerald-400/30"],
    write: ["Yazma", "bg-amber-500/20 text-amber-300 border-amber-400/30"],
    execute: ["Komut", "bg-orange-500/20 text-orange-300 border-orange-400/30"],
    network: ["Ağ", "bg-sky-500/20 text-sky-300 border-sky-400/30"],
    system: ["Sistem", "bg-rose-500/20 text-rose-300 border-rose-400/30"],
    destructive: ["Yıkıcı", "bg-rose-600/30 text-rose-200 border-rose-400/50"],
  };
  const riskBadge = (r) => {
    const [label, cls] = RISK[r] || [r || "?", "bg-white/10 text-slate-300 border-white/10"];
    return `<span class="px-1.5 py-0.5 rounded-md border text-[9px] ${cls}">${esc(label)}</span>`;
  };

  const EXAMPLES = [
    "İndirilenler klasöründeki en büyük 5 dosyayı listele",
    "Disk kullanımını özetle",
    "Masaüstünde 'notlar' adlı bir klasör oluştur",
    "Açık pencereleri listele",
  ];

  const state = { running: false, info: null, log: [], mode: "planner", dryRun: false, tab: "run" };
  let root;

  function layout() {
    root.classList.add("flex-col");
    root.innerHTML = `
      ${G.simpleHeader("shield-check", "text-emerald-400", "Sistem Ajanı", `<span id="policy-badge" class="text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-slate-300 mr-2"></span>`)}
      <div class="flex-1 min-h-0 flex">
        <div class="w-44 shrink-0 border-r border-white/10 p-3 space-y-1 text-xs bg-white/[0.02]">
          <button data-tab="run" class="w-full flex items-center gap-2 px-3 py-2 rounded-lg">${G.icon("play", "w-3.5 h-3.5")} Görev</button>
          <button data-tab="audit" class="w-full flex items-center gap-2 px-3 py-2 rounded-lg">${G.icon("scroll-text", "w-3.5 h-3.5")} Denetim kaydı</button>
          <button data-tab="policy" class="w-full flex items-center gap-2 px-3 py-2 rounded-lg">${G.icon("shield", "w-3.5 h-3.5")} Politika</button>
          <div class="pt-3 mt-3 border-t border-white/5 text-[10px] text-slate-400 leading-relaxed px-1">
            Her araç çağrısı politikadan geçer; riskli adımlar sizin onayınızı bekler ve hepsi denetim kaydına yazılır.
          </div>
        </div>
        <div id="agent-body" class="flex-1 min-w-0 flex flex-col"></div>
      </div>`;
  }

  function renderTabs() {
    root.querySelectorAll("[data-tab]").forEach((b) => {
      const active = b.dataset.tab === state.tab;
      b.className = `w-full flex items-center gap-2 px-3 py-2 rounded-lg transition ${active ? "bg-emerald-500/15 text-emerald-300 border border-emerald-400/25" : "text-slate-400 hover:bg-white/5 hover:text-white border border-transparent"}`;
    });
    const badge = $("#policy-badge");
    if (state.info) {
      const label = { ask: "Onay ister", strict: "Katı", auto: "Düşük risk serbest" }[state.info.mode] || state.info.mode;
      badge.textContent = `Politika: ${label}`;
    } else badge.textContent = "Ajan başlatılıyor…";
  }

  function logItem(item) {
    const p = item.payload;
    switch (item.kind) {
      case "user":
        return `<div class="flex justify-end"><div class="max-w-[80%] bg-emerald-600/70 text-white rounded-2xl rounded-br-md px-3.5 py-2 text-sm keep-white whitespace-pre-wrap">${esc(item.text)}</div></div>`;
      case "start":
        return `<div class="text-[10px] text-slate-500 pl-1">Planlayıcı: ${esc(p.backend || "")}</div>`;
      case "thought":
        return `<div class="flex items-start gap-2 text-xs text-slate-300 pl-1">${G.icon("brain", "w-3.5 h-3.5 text-violet-300 mt-0.5 shrink-0")}<span class="whitespace-pre-wrap selectable">${esc(p)}</span></div>`;
      case "plan":
        return `<div class="glass-panel-inner rounded-xl px-3 py-2 text-xs flex items-center gap-2">${G.icon("wrench", "w-3.5 h-3.5 text-sky-300 shrink-0")}
          <span class="font-mono text-sky-200">${esc(p.tool)}</span><span class="text-slate-300 truncate">${esc(p.summary || "")}</span></div>`;
      case "observation":
        return `<details class="rounded-xl ${p.denied ? "bg-rose-500/10 border border-rose-400/20" : p.ok ? "bg-white/[0.04] border border-white/10" : "bg-amber-500/10 border border-amber-400/20"} px-3 py-2 text-xs">
          <summary class="cursor-pointer select-none flex items-center gap-2">${G.icon(p.denied ? "ban" : p.ok ? "circle-check" : "circle-alert", `w-3.5 h-3.5 ${p.denied ? "text-rose-300" : p.ok ? "text-emerald-300" : "text-amber-300"}`)}
          <span class="font-mono">${esc(p.tool)}</span> ${riskBadge(p.risk)} <span class="text-slate-400">${p.denied ? "reddedildi" : p.ok ? "tamam" : "hata"}</span></summary>
          <pre class="mt-2 text-[11px] text-slate-300 whitespace-pre-wrap break-all max-h-48 overflow-y-auto selectable">${esc(p.output || "")}</pre></details>`;
      case "tool_denied":
        return `<div class="text-[11px] text-rose-300 pl-1">${G.icon("ban", "w-3 h-3 inline")} ${esc(p.tool)}: ${esc(p.reason || "reddedildi")}</div>`;
      case "tool_dry_run":
        return `<div class="text-[11px] text-amber-200 pl-1">${G.icon("flask-conical", "w-3 h-3 inline")} Deneme: ${esc(p.summary || p.tool)}</div>`;
      case "final":
      case "done":
        return `<div class="glass-panel-inner rounded-2xl px-3.5 py-2.5 text-sm text-slate-100 ${item.ok === false ? "border-rose-400/30" : ""}"><div class="msg-text selectable">${G.markdown(item.kind === "final" ? String(p) : item.text)}</div></div>`;
      case "output":
      case "status":
        return `<div class="text-xs text-slate-300 whitespace-pre-wrap font-mono pl-1 selectable">${esc(p)}</div>`;
      case "warning":
      case "error":
        return `<div class="text-[11px] ${item.kind === "error" ? "text-rose-300" : "text-amber-300"} pl-1">${G.icon("triangle-alert", "w-3 h-3 inline")} ${esc(typeof p === "string" ? p : item.text || JSON.stringify(p))}</div>`;
      default:
        return "";
    }
  }

  function renderRun() {
    const body = $("#agent-body");
    body.innerHTML = `
      <div id="agent-log" class="flex-1 min-h-0 overflow-y-auto p-4 space-y-2.5"></div>
      <div class="p-3 border-t border-white/10 bg-white/[0.02] space-y-2">
        <div class="flex items-center gap-2 glass-panel-inner rounded-full px-4 py-2">
          ${G.icon("target", "w-4 h-4 text-emerald-300 shrink-0")}
          <input id="goal" class="flex-1 bg-transparent outline-none text-sm text-white placeholder-slate-400" placeholder="Ajan için bir hedef yazın…" ${state.running ? "disabled" : ""}>
          <button id="run-btn" class="w-8 h-8 rounded-full ${state.running ? "bg-rose-500/85" : "bg-emerald-500/85"} border border-white/25 flex items-center justify-center text-white keep-white" title="${state.running ? "Durdur" : "Çalıştır"}">${G.icon(state.running ? "square" : "play", "w-3.5 h-3.5")}</button>
        </div>
        <div class="flex items-center gap-3 text-[11px] text-slate-300 px-2">
          <div class="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-white/5 border border-white/10">
            <button data-mode="planner" class="px-2.5 py-1 rounded-md ${state.mode === "planner" ? "bg-emerald-600 text-white keep-white" : "text-slate-400"}">Yerleşik planlayıcı</button>
            <button data-mode="runtime" class="px-2.5 py-1 rounded-md ${state.mode === "runtime" ? "bg-emerald-600 text-white keep-white" : "text-slate-400"}">Harici ajan (OpenCode)</button>
          </div>
          <label class="flex items-center gap-1.5 cursor-pointer"><input id="dry" type="checkbox" class="accent-emerald-500" ${state.dryRun ? "checked" : ""}> Deneme (çalıştırmadan göster)</label>
          ${state.running ? `<span class="ml-auto flex items-center gap-1.5 text-emerald-300">${G.icon("loader-circle", "w-3 h-3 animate-spin")} çalışıyor</span>` : ""}
        </div>
      </div>`;
    drawLog();
    const goal = $("#goal");
    goal.addEventListener("keydown", (e) => e.key === "Enter" && start());
    if (!state.running) goal.focus();
    G.icons();
  }

  function drawLog() {
    const log = $("#agent-log");
    if (!log) return;
    if (!state.log.length) {
      log.innerHTML = `<div class="h-full flex flex-col items-center justify-center text-center gap-3">
        <div class="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center">${G.icon("shield-check", "w-7 h-7 text-emerald-300")}</div>
        <div class="text-sm text-white font-semibold">Bilgisayarınızda güvenle iş yaptırın</div>
        <div class="grid grid-cols-2 gap-2 max-w-lg">${EXAMPLES.map((x) => `<button data-example="${esc(x)}" class="text-left p-2.5 rounded-xl glass-panel-inner hover:bg-white/15 text-[11px] text-slate-200">${esc(x)}</button>`).join("")}</div>
      </div>`;
    } else log.innerHTML = state.log.map(logItem).join("");
    G.icons();
    log.scrollTop = log.scrollHeight;
  }

  function push(item) {
    state.log.push(item);
    if (state.tab === "run") {
      const log = $("#agent-log");
      if (log && state.log.length > 1) {
        log.insertAdjacentHTML("beforeend", logItem(item));
        G.icons();
        log.scrollTop = log.scrollHeight;
      } else drawLog();
    }
  }

  function start(text) {
    if (state.running) {
      call("agent:send", { type: "cancel" });
      return;
    }
    const goal = (text || ($("#goal") && $("#goal").value) || "").trim();
    if (!goal) return;
    state.running = true;
    push({ kind: "user", text: goal });
    call("agent:send", { type: "run", goal, mode: state.mode, dry_run: state.dryRun });
    renderRun();
  }

  async function approval(msg) {
    const args = msg.arguments ? JSON.stringify(msg.arguments, null, 2) : "";
    const body = `<div class="flex items-center gap-2 mb-2"><span class="font-mono text-sky-200">${esc(msg.tool)}</span> ${riskBadge(msg.risk)}</div>
      <div class="text-slate-200 mb-2">${esc(msg.summary || "")}</div>
      ${msg.details ? `<div class="text-slate-400 mb-2">${esc(msg.details)}</div>` : ""}
      ${args && args !== "{}" ? `<pre class="text-[10px] bg-black/30 rounded-lg p-2 overflow-x-auto">${esc(args)}</pre>` : ""}`;
    const decision = await G.modal({
      title: "Ajan onay istiyor",
      body,
      buttons: [
        { label: "Reddet", value: "deny", danger: true },
        { label: "Bu oturumda izin ver", value: "allow_session" },
        { label: "Bir kez izin ver", value: "allow_once", primary: true },
      ],
    });
    call("agent:send", { type: "approval", id: msg.id, decision });
  }

  function onMessage(msg) {
    if (msg.type === "ready") return call("agent:send", { type: "info" });
    if (msg.type === "info") {
      state.info = msg;
      renderTabs();
      if (state.tab === "policy") renderPolicy();
      return;
    }
    if (msg.type === "event") return push({ kind: msg.kind, payload: msg.payload });
    if (msg.type === "approval_request") return approval(msg);
    if (msg.type === "done") {
      state.running = false;
      const last = state.log[state.log.length - 1];
      if (!(last && last.kind === "final" && String(last.payload) === msg.text)) push({ kind: "done", text: msg.text, ok: msg.ok });
      if (state.tab === "run") renderRun();
      return;
    }
    if (msg.type === "audit") {
      const pre = $("#audit-text");
      if (pre) {
        pre.textContent = msg.text || "Kayıt yok.";
        $("#audit-path").textContent = msg.path || "";
      }
      return;
    }
    if (msg.type === "error") {
      state.running = false;
      push({ kind: "error", text: msg.text, payload: msg.text });
      if (state.tab === "run") renderRun();
    }
  }

  function renderAudit() {
    $("#agent-body").innerHTML = `
      <div class="p-4 flex-1 min-h-0 flex flex-col gap-2">
        <div class="flex items-center justify-between text-xs">
          <span class="text-slate-400 font-mono truncate" id="audit-path"></span>
          <button id="audit-reload" class="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/10">Yenile</button>
        </div>
        <pre id="audit-text" class="flex-1 overflow-auto glass-panel-inner rounded-xl p-3 text-[11px] text-slate-300 whitespace-pre-wrap selectable">Yükleniyor…</pre>
      </div>`;
    call("agent:send", { type: "audit", lines: 80 });
  }

  function renderPolicy() {
    const a = G.settings.agent;
    const info = state.info;
    $("#agent-body").innerHTML = `
      <div class="p-4 overflow-y-auto space-y-3 text-xs">
        <div class="glass-panel-inner rounded-xl p-3.5">
          <div class="font-semibold text-white mb-1">Etkin politika</div>
          <pre class="text-[11px] text-slate-300 whitespace-pre-wrap selectable">${esc(info ? info.policy : "…")}</pre>
          ${info ? `<div class="text-[10px] text-slate-400 mt-2">Harici ajan: ${esc(info.runtime)}</div>` : ""}
        </div>
        <div class="glass-panel-inner rounded-xl p-3.5 space-y-3">
          <div class="font-semibold text-white">Onay kuralı</div>
          <div class="grid grid-cols-2 gap-2">
            <button data-policy="ask" class="p-2.5 rounded-xl border text-left ${a.mode !== "strict" ? "bg-emerald-500/15 border-emerald-400/30" : "bg-white/5 border-white/10"}">
              <div class="text-white font-medium">Onay iste</div><div class="text-[10px] text-slate-400">Okuma serbest; yazma, komut ve sistem işlemleri onay ister.</div></button>
            <button data-policy="strict" class="p-2.5 rounded-xl border text-left ${a.mode === "strict" ? "bg-emerald-500/15 border-emerald-400/30" : "bg-white/5 border-white/10"}">
              <div class="text-white font-medium">Katı</div><div class="text-[10px] text-slate-400">Her araç çağrısı onay ister.</div></button>
          </div>
          <div class="text-[10px] text-slate-400">İzin verilen klasörler, adım sınırı ve diğerleri: Ayarlar → Sistem Ajanı.</div>
        </div>
      </div>`;
    G.icons();
  }

  function show(tab) {
    state.tab = tab;
    renderTabs();
    if (tab === "run") renderRun();
    else if (tab === "audit") renderAudit();
    else renderPolicy();
  }

  G.apps.agent = {
    async mount(el, args) {
      root = el;
      layout();
      on("agent:message", onMessage);
      show("run");
      call("agent:send", { type: "info" });
      root.addEventListener("click", async (e) => {
        const t = (s) => e.target.closest(s);
        let b;
        if ((b = t("[data-tab]"))) return show(b.dataset.tab);
        if (t("#run-btn")) return start();
        if ((b = t("[data-example]"))) return start(b.dataset.example);
        if ((b = t("[data-mode]"))) {
          state.mode = b.dataset.mode;
          return renderRun();
        }
        if (t("#audit-reload")) return call("agent:send", { type: "audit", lines: 80 });
        if ((b = t("[data-policy]"))) {
          await G.saveSettings((s) => (s.agent.mode = b.dataset.policy));
          call("agent:send", { type: "info" });
          return renderPolicy();
        }
      });
      root.addEventListener("change", (e) => {
        if (e.target.id === "dry") state.dryRun = e.target.checked;
      });
      if (args && args.goal) start(args.goal);
    },
    args(next) {
      if (next.goal) {
        show("run");
        start(next.goal);
      }
    },
  };
})();
