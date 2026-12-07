/* AI Assistant — layout of web-prototype/index-v2.html, wired to the real engines. */
(function () {
  "use strict";
  G.apps = G.apps || {};
  const { $, $$, call, on, esc } = G;

  const NAV = [
    ["chat", "message-square", "Sohbet"],
    ["models", "package", "Modeller"],
    ["tasks", "square-check", "Görevler"],
    ["notes", "file-text", "Notlar"],
    ["integrations", "blocks", "Entegrasyonlar"],
    ["engine", "settings", "Ayarlar"],
  ];

  const PROMPTS_LEFT = [
    "Bu ay için bir içerik planı oluştur",
    "Masaüstündeki son PDF belgelerini özetle",
  ];
  const PROMPTS_RIGHT = [
    "Linux'ta disk alanını nasıl boşaltırım?",
    "Ekibime toplantı e-postası yazmama yardım et",
  ];
  const PILLS = [
    ["search", "text-sky-300", "Açıkla", "Şunu basitçe açıkla: "],
    ["pencil", "text-purple-300", "Yeniden yaz", "Şu metni daha akıcı yeniden yaz: "],
    ["sparkles", "text-amber-300", "Beyin Fırtınası", "Şu konuda 10 yaratıcı fikir üret: "],
  ];

  const state = {
    page: "chat",
    history: [], // {role, content}
    feed: [], // rendered items
    busy: false,
    requestId: null,
    streaming: "",
    thinkingStream: "",
    status: { ok: null, text: "Kontrol ediliyor…" },
    user: null,
    engines: [],
    stats: { count: 0, totalMs: 0 },
  };

  let root;

  // ------------------------------------------------------------------ shell
  function layout() {
    root.innerHTML = `
      <div class="w-56 glass-sidebar p-5 flex flex-col justify-between shrink-0">
        <div>
          <div class="flex items-center gap-2.5 mb-6 drag" data-titlebar>
            <div class="w-8 h-8 rounded-xl bg-blue-600/80 border border-white/20 flex items-center justify-center text-white shadow-lg shadow-blue-600/30 keep-white">
              <i data-lucide="bot" class="w-4 h-4"></i>
            </div>
            <span class="font-bold text-base text-white tracking-tight">AI Asistan</span>
            <span id="status-dot" class="w-2 h-2 rounded-full bg-slate-500" title=""></span>
          </div>
          <nav id="ai-nav" class="space-y-1 text-xs"></nav>
        </div>
        <div class="pt-4 border-t border-white/5 space-y-3">
          <div class="px-2 text-xs text-slate-400">
            <div class="mb-1.5">Asistan görünümü</div>
            <div id="avatar-switch" class="grid grid-cols-2 gap-1 p-1 rounded-xl bg-white/5 border border-white/10"></div>
          </div>
          <div class="flex items-center gap-2.5 p-2 rounded-xl bg-white/5">
            <div id="user-initials" class="w-8 h-8 rounded-full bg-gradient-to-tr from-sky-400 to-indigo-500 flex items-center justify-center text-white font-bold text-xs keep-white shrink-0"></div>
            <div class="overflow-hidden">
              <div id="user-name" class="text-xs font-semibold text-white truncate"></div>
              <div id="user-engine" class="text-[10px] text-blue-400 truncate"></div>
            </div>
          </div>
        </div>
      </div>
      <div class="flex-1 flex flex-col min-w-0 relative">
        <div class="absolute top-0 left-0 right-32 h-14 drag" data-titlebar></div>
        <div class="absolute top-4 right-4 z-20">${G.winControls("round")}</div>
        <div id="ai-page" class="flex-1 min-h-0 flex flex-col"></div>
      </div>
      <div id="ai-right" class="w-72 bg-black/20 backdrop-blur-2xl border-l border-white/10 p-4 pt-16 flex flex-col gap-3 overflow-y-auto shrink-0"></div>`;
  }

  function renderNav() {
    $("#ai-nav").innerHTML = NAV.map(([id, icon, label]) => {
      const active = state.page === id;
      return `<button data-nav="${id}" class="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl transition ${
        active ? "bg-blue-600/20 text-blue-400 border border-blue-500/30 font-medium" : "text-slate-400 hover:bg-white/5 hover:text-white border border-transparent"
      }">${G.icon(icon)}<span>${label}</span></button>`;
    }).join("");
    const avatar = G.settings.assistant.avatar;
    $("#avatar-switch").innerHTML = [
      ["robot", "bot", "Robot"],
      ["hud", "scan-face", "HUD"],
    ]
      .map(
        ([id, icon, label]) => `<button data-avatar-kind="${id}" class="flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] transition ${
          avatar === id ? "bg-blue-600 text-white shadow keep-white" : "text-slate-400 hover:text-white hover:bg-white/10"
        }">${G.icon(icon, "w-3.5 h-3.5")}${label}</button>`
      )
      .join("");
    G.icons();
  }

  function renderUser() {
    const engine = state.engines.find(([id]) => id === G.settings.ai.engine);
    const p = G.settings.ai.providers[G.settings.ai.engine] || {};
    $("#user-initials").textContent = state.user ? state.user.initials : "?";
    $("#user-name").textContent = state.user ? state.user.name : "";
    $("#user-engine").textContent = p.model || (engine ? engine[1] : G.settings.ai.engine);
    const dot = $("#status-dot");
    dot.className = `w-2 h-2 rounded-full ${state.status.ok === true ? "bg-emerald-400" : state.status.ok === false ? "bg-rose-400" : "bg-slate-500"}`;
    dot.title = state.status.text;
  }

  function show(page) {
    if (page === "notes") return call("shell:open", "notes");
    state.page = page;
    renderNav();
    $("#ai-right").classList.toggle("hidden", page !== "chat");
    const host = $("#ai-page");
    host.dataset.view = page;
    if (page === "chat") renderChat(host);
    else if (page === "models") G.modelsPage(host, { onUse: afterModelChange });
    else if (page === "tasks") renderTasksPage(host);
    else if (page === "integrations") renderIntegrations(host);
    else if (page === "engine") renderEngine(host);
    if (page === "chat") renderRight();
    G.icons();
  }

  // ------------------------------------------------------------------- chat
  function renderChat(host) {
    const name = state.user ? state.user.name.split(" ")[0] : "";
    const avatarKind = G.settings.assistant.avatar;
    const hasConversation = state.feed.length > 0;
    host.innerHTML = `
      <div class="flex-1 min-h-0 flex flex-col justify-between p-5 sm:p-7 relative">
        <div class="shrink-0 pr-32">
          <h1 class="text-xl sm:text-2xl font-bold text-white drop-shadow-sm">Merhaba${name ? ", " + esc(name) : ""}! <span class="text-sky-300">Hoş Geldin</span> 👋</h1>
          <p class="text-sm sm:text-base text-slate-200/90 mt-0.5">Bugün sana nasıl yardımcı olabilirim?</p>
        </div>

        <div id="stage" class="flex-1 min-h-0 flex flex-col items-center justify-center relative ${state.busy ? "thinking" : ""}">
          ${
            hasConversation
              ? `<div class="w-full max-w-3xl flex items-center gap-3 py-3 shrink-0">
                   ${G.avatar(avatarKind, "w-14 h-14", "w-11 h-11")}
                   <div class="min-w-0"><div class="text-xs font-semibold text-white">GlassAI</div>
                   <div id="chat-status" class="text-[11px] text-slate-400 truncate">${esc(state.busy ? "Yanıt hazırlanıyor…" : modelLabel())}</div></div>
                   <button id="new-chat" class="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-panel-inner hover:bg-white/15 text-[11px] text-slate-200">${G.icon("plus", "w-3 h-3")} Yeni sohbet</button>
                 </div>
                 <div id="feed" class="w-full max-w-3xl flex-1 min-h-0 overflow-y-auto space-y-3 px-1 pb-2"></div>`
              : `<div class="grid grid-cols-3 items-center gap-4 w-full max-w-2xl">
                   <div class="space-y-3">${PROMPTS_LEFT.map(promptCard).join("")}</div>
                   <div class="flex flex-col items-center justify-center relative">${G.avatar(avatarKind)}</div>
                   <div class="space-y-3">${PROMPTS_RIGHT.map(promptCard).join("")}</div>
                 </div>
                 <div id="setup-hint" class="w-full max-w-2xl mt-5"></div>`
          }
        </div>

        <div class="space-y-3 shrink-0 pt-3">
          <div class="flex items-center gap-2 glass-panel-inner rounded-full px-4 py-2 focus-within:border-white/35 transition shadow-lg max-w-3xl mx-auto w-full">
            <i data-lucide="sparkles" class="w-4 h-4 text-sky-300 shrink-0"></i>
            <input type="text" id="ai-input" placeholder="Mesajınızı buraya yazın..." class="bg-transparent border-none outline-none text-xs sm:text-sm text-white placeholder-slate-300/70 flex-1">
            <button id="send-btn" class="w-8 h-8 rounded-full ${state.busy ? "bg-rose-500/85 hover:bg-rose-500" : "bg-blue-500/85 hover:bg-blue-500"} border border-white/25 flex items-center justify-center text-white shadow-md shadow-blue-600/40 transition keep-white" title="${state.busy ? "Durdur" : "Gönder"}">
              ${G.icon(state.busy ? "square" : "send", "w-3.5 h-3.5")}
            </button>
          </div>
          <div class="flex flex-wrap items-center justify-center gap-2 text-[11px]">
            ${PILLS.map(
              ([icon, color, label], i) => `<button data-pill="${i}" class="flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-panel-inner hover:bg-white/15 text-slate-200 transition">${G.icon(icon, `w-3 h-3 ${color}`)} ${label}</button>`
            ).join("")}
          </div>
        </div>
      </div>`;
    if (hasConversation) renderFeed();
    else renderSetupHint();
    const input = $("#ai-input");
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        submit();
      }
    });
    $("#send-btn").addEventListener("click", () => (state.busy ? stop() : submit()));
    const nc = $("#new-chat");
    if (nc) nc.addEventListener("click", newChat);
    setTimeout(() => input.focus(), 30);
    G.icons();
  }

  const promptCard = (text) =>
    `<button data-prompt="${esc(text)}" class="w-full text-left p-3 rounded-2xl glass-panel-inner hover:bg-white/15 hover:border-white/30 text-xs text-slate-100 transition">${esc(text)}</button>`;

  function modelLabel() {
    const p = G.settings.ai.providers[G.settings.ai.engine] || {};
    const engine = state.engines.find(([id]) => id === G.settings.ai.engine);
    return [p.model || "", engine ? engine[1] : ""].filter(Boolean).join(" · ");
  }

  async function renderSetupHint() {
    const host = $("#setup-hint");
    if (!host) return;
    if (state.status.ok === false || (state.status.ok && !state.status.hasModel)) {
      host.innerHTML = `
        <div class="glass-panel-inner rounded-2xl p-3.5 flex items-center gap-3 text-xs">
          <div class="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center shrink-0">${G.icon("triangle-alert")}</div>
          <div class="flex-1 min-w-0">
            <div class="font-semibold text-white">Asistan henüz bir modele bağlı değil</div>
            <div class="text-slate-300 truncate">${esc(state.status.text)}</div>
          </div>
          <button data-nav="models" class="px-3 py-1.5 rounded-lg bg-blue-500/85 hover:bg-blue-500 text-white border border-white/20 shrink-0 keep-white">Model indir</button>
          <button data-nav="engine" class="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 shrink-0">Ayarlar</button>
        </div>`;
      G.icons();
    } else host.innerHTML = "";
  }

  function renderFeed() {
    const feed = $("#feed");
    if (!feed) return;
    feed.innerHTML = state.feed.map(itemHtml).join("") + (state.busy ? streamingHtml() : "");
    G.icons();
    feed.scrollTop = feed.scrollHeight;
  }

  function itemHtml(item) {
    if (item.kind === "user") {
      return `<div class="flex justify-end"><div class="max-w-[80%] bg-blue-600/85 text-white rounded-2xl rounded-br-md px-3.5 py-2 text-sm selectable whitespace-pre-wrap shadow keep-white">${esc(item.text)}</div></div>`;
    }
    if (item.kind === "tool") {
      return `<div class="flex items-center gap-2 text-[11px] text-slate-400 pl-1">${G.icon("wrench", "w-3 h-3")} ${esc(item.text)}</div>`;
    }
    if (item.kind === "error") {
      return `<div class="glass-panel-inner border-rose-400/40 bg-rose-500/10 rounded-2xl px-3.5 py-2.5 text-xs text-rose-200 selectable">${G.icon("triangle-alert", "w-3.5 h-3.5 inline mr-1")} ${esc(item.text)}</div>`;
    }
    const thinking = item.thinking
      ? `<details class="mb-2 text-[11px] text-slate-400"><summary class="cursor-pointer select-none">Düşünme adımları</summary><div class="mt-1 whitespace-pre-wrap selectable">${esc(item.thinking)}</div></details>`
      : "";
    return `<div class="flex gap-2.5">
      <div class="max-w-[88%] glass-panel-inner rounded-2xl rounded-tl-md px-3.5 py-2.5 text-sm text-slate-100">
        ${thinking}<div class="msg-text selectable">${G.markdown(item.text)}</div>
        ${item.meta ? `<div class="mt-1.5 text-[10px] text-slate-500">${esc(item.meta)}</div>` : ""}
      </div></div>`;
  }

  function visibleStream(text) {
    const open = text.indexOf("<think>");
    if (open < 0) return text;
    const close = text.indexOf("</think>");
    if (close < 0) return text.slice(0, open);
    return text.slice(0, open) + text.slice(close + 8);
  }

  function streamingHtml() {
    const visible = visibleStream(state.streaming).trim();
    const thinking = state.thinkingStream || (state.streaming.includes("<think>") && !state.streaming.includes("</think>"));
    const thoughtTail = state.thinkingStream ? state.thinkingStream.slice(-220) : "";
    return `<div class="flex gap-2.5" id="streaming">
      <div class="max-w-[88%] glass-panel-inner rounded-2xl rounded-tl-md px-3.5 py-2.5 text-sm text-slate-100">
        ${visible ? `<div class="msg-text caret selectable">${G.markdown(visible)}</div>` : `<div class="flex items-center gap-2 text-xs text-slate-400">${G.icon("loader-circle", "w-3.5 h-3.5 animate-spin")} ${thinking ? "Düşünüyor…" : "Yanıt hazırlanıyor…"}</div>
           ${thoughtTail ? `<div class="mt-1.5 text-[11px] text-slate-500 italic whitespace-pre-wrap max-h-16 overflow-hidden">…${esc(thoughtTail)}</div>` : ""}`}
      </div></div>`;
  }

  const updateStreaming = (() => {
    let scheduled = false;
    return () => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        const feed = $("#feed");
        if (!feed) return;
        const old = $("#streaming");
        const nearBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 80;
        if (old) old.outerHTML = streamingHtml();
        else feed.insertAdjacentHTML("beforeend", streamingHtml());
        G.icons();
        if (nearBottom) feed.scrollTop = feed.scrollHeight;
      });
    };
  })();

  async function send(text) {
    text = (text || "").trim();
    if (!text || state.busy) return;
    state.feed.push({ kind: "user", text });
    state.history.push({ role: "user", content: text });
    state.busy = true;
    state.streaming = "";
    state.thinkingStream = "";
    state.requestId = G.uid();
    if (state.page !== "chat") show("chat");
    else renderChat($("#ai-page"));
    try {
      await call("ai:ask", state.requestId, state.history.slice(-24));
    } catch (err) {
      finish({ kind: "error", text: err.message });
    }
  }

  function submit() {
    const input = $("#ai-input");
    if (!input) return;
    const text = input.value;
    input.value = "";
    send(text);
  }

  function stop() {
    if (state.requestId) call("ai:stop", state.requestId);
  }

  function newChat() {
    if (state.busy) stop();
    state.history = [];
    state.feed = [];
    state.streaming = "";
    renderChat($("#ai-page"));
  }

  function finish(item) {
    if (item) state.feed.push(item);
    state.busy = false;
    state.requestId = null;
    state.streaming = "";
    state.thinkingStream = "";
    if (state.page === "chat") renderChat($("#ai-page"));
    renderRight();
  }

  function onAiEvent(event) {
    if (event.id !== state.requestId) return;
    if (event.kind === "token") {
      state.streaming += event.text;
      updateStreaming();
    } else if (event.kind === "thinking") {
      state.thinkingStream += event.text;
      updateStreaming();
    } else if (event.kind === "reset") {
      state.streaming = "";
      updateStreaming();
    } else if (event.kind === "status") {
      const s = $("#chat-status");
      if (s) s.textContent = event.text;
    } else if (event.kind === "tool") {
      state.feed.push({ kind: "tool", text: event.text });
      renderFeed();
    } else if (event.kind === "done") {
      state.history.push({ role: "assistant", content: event.text });
      state.stats.count += 1;
      state.stats.totalMs += event.ms || 0;
      const secs = ((event.ms || 0) / 1000).toFixed(1);
      const tokens = event.usage && event.usage.completion_tokens ? ` · ${event.usage.completion_tokens} token` : "";
      finish({ kind: "ai", text: event.text, thinking: event.thinking, meta: `${event.model || ""} · ${secs} sn${tokens}` });
    } else if (event.kind === "error") {
      finish({ kind: "error", text: event.text });
      checkEngine();
    }
  }

  // ------------------------------------------------------------ right panel
  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function renderRight() {
    const host = $("#ai-right");
    if (!host || state.page !== "chat") return;
    const p = G.settings.ai.providers[G.settings.ai.engine] || {};
    const engine = state.engines.find(([id]) => id === G.settings.ai.engine);
    const mcp = G.settings.ai.mcp;
    const tasks = (G.settings.tasks || []).filter((t) => !t.date || t.date === todayKey());
    const done = tasks.filter((t) => t.done).length;
    const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
    const avg = state.stats.count ? (state.stats.totalMs / state.stats.count / 1000).toFixed(1) : "—";
    const serverColors = ["bg-violet-500/25 text-violet-300", "bg-orange-500/25 text-orange-300", "bg-emerald-500/25 text-emerald-300", "bg-sky-500/25 text-sky-300"];
    host.innerHTML = `
      <div class="glass-panel-inner rounded-2xl p-3.5">
        <div class="flex items-center justify-between mb-2.5">
          <span class="text-xs font-semibold text-white">Motor</span>
          <button data-nav="engine" class="text-[10px] text-sky-300 hover:underline">Değiştir</button>
        </div>
        <div class="flex items-center gap-2.5">
          <div class="w-9 h-9 rounded-xl bg-blue-500/20 text-blue-300 flex items-center justify-center shrink-0">${G.icon("cpu")}</div>
          <div class="min-w-0 text-[11px]">
            <div class="text-white font-medium truncate">${esc(p.model || "Model seçilmedi")}</div>
            <div class="text-slate-400 truncate">${esc(engine ? engine[1] : "")}</div>
          </div>
        </div>
        <div class="mt-2.5 flex items-center gap-2 text-[10px] ${state.status.ok ? "text-emerald-300" : state.status.ok === false ? "text-rose-300" : "text-slate-400"}">
          <span class="w-1.5 h-1.5 rounded-full ${state.status.ok ? "bg-emerald-400" : state.status.ok === false ? "bg-rose-400" : "bg-slate-500"}"></span>
          <span class="truncate" title="${esc(state.status.text)}">${esc(state.status.ok ? "Bağlı" : state.status.ok === false ? "Bağlantı yok" : "Kontrol ediliyor…")}</span>
          <button id="recheck" class="ml-auto text-slate-400 hover:text-white" title="Yeniden test et">${G.icon("refresh-cw", "w-3 h-3")}</button>
        </div>
      </div>

      <div class="glass-panel-inner rounded-2xl p-3.5">
        <div class="flex items-center justify-between mb-3">
          <span class="text-xs font-semibold text-white">Entegrasyonlar</span>
          <button data-nav="integrations" class="text-[10px] text-sky-300 hover:underline">Tümü</button>
        </div>
        <div class="grid grid-cols-3 gap-2 text-center text-[10px]">
          ${mcp.servers
            .slice(0, 3)
            .map(
              (s, i) => `<button data-mcp-toggle="${i}" class="p-1.5 rounded-xl ${mcp.enabled && s.enabled ? "bg-white/10 border-sky-400/40" : "bg-white/5 border-white/10 opacity-60"} hover:bg-white/15 border transition" title="${esc(s.command + " " + s.args)}">
                <div class="w-7 h-7 mx-auto mb-1 rounded-lg ${serverColors[i % 4]} flex items-center justify-center font-bold">${esc((s.name[0] || "?").toUpperCase())}</div>
                <span class="text-slate-200 block truncate">${esc(s.name.replace("glassai-", ""))}</span>
              </button>`
            )
            .join("")}
        </div>
        <div class="mt-2 text-[10px] text-slate-400">${mcp.enabled ? "MCP araçları açık" : "MCP araçları kapalı · tıklayınca açılır"}</div>
      </div>

      <div class="glass-panel-inner rounded-2xl p-3.5">
        <div class="flex items-center justify-between mb-2.5">
          <span class="text-xs font-semibold text-white">Bugünün Görevleri</span>
          <span class="text-[10px] text-sky-300">${tasks.length} Görev</span>
        </div>
        <div class="space-y-1 text-xs max-h-40 overflow-y-auto">
          ${tasks.length
            ? tasks
                .map(
                  (t) => `<label class="flex items-center justify-between p-1.5 rounded-lg hover:bg-white/10 cursor-pointer">
                  <div class="flex items-center gap-2 min-w-0"><input type="checkbox" data-task="${t.id}" ${t.done ? "checked" : ""} class="accent-blue-500 rounded">
                  <span class="truncate ${t.done ? "line-through text-slate-400" : "text-slate-200"}">${esc(t.title)}</span></div>
                  <span class="text-[10px] text-slate-400 shrink-0">${esc(t.time || "")}</span></label>`
                )
                .join("")
            : `<div class="text-[11px] text-slate-400 p-1.5">Bugün için görev yok.</div>`}
        </div>
        <div class="mt-2 flex items-center gap-1.5">
          <input id="quick-task" class="flex-1 min-w-0 bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-[11px] text-white outline-none focus:border-sky-400/50 placeholder-slate-400" placeholder="Görev ekle…">
          <button id="quick-task-add" class="w-6 h-6 rounded-lg bg-blue-500/80 text-white flex items-center justify-center keep-white">${G.icon("plus", "w-3.5 h-3.5")}</button>
        </div>
      </div>

      <div class="glass-panel-inner rounded-2xl p-3.5">
        <div class="flex items-center justify-between mb-3">
          <span class="text-xs font-semibold text-white">Verimlilik</span>
          <span class="text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-slate-300">Bugün</span>
        </div>
        <div class="flex items-center gap-4">
          <div class="relative w-16 h-16 flex items-center justify-center shrink-0">
            <svg class="w-16 h-16 -rotate-90" viewBox="0 0 36 36">
              <path class="text-white/10" stroke-width="3.5" stroke="currentColor" fill="none" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" />
              <path class="text-sky-400" stroke-dasharray="${pct}, 100" stroke-width="3.5" stroke-linecap="round" stroke="currentColor" fill="none" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" />
            </svg>
            <span class="absolute text-xs font-bold text-white">${pct}%</span>
          </div>
          <div class="space-y-1 text-[11px]">
            <div class="text-slate-300">Tamamlanan: <strong class="text-white">${done}/${tasks.length}</strong></div>
            <div class="text-slate-300">Yanıt: <strong class="text-white">${state.stats.count}</strong></div>
            <div class="text-slate-300">Ort. süre: <strong class="text-emerald-300">${avg} sn</strong></div>
          </div>
        </div>
      </div>`;
    G.icons();
    $("#recheck").addEventListener("click", checkEngine);
    const addQuick = async () => {
      const input = $("#quick-task");
      const title = input.value.trim();
      if (!title) return;
      const now = new Date();
      await G.saveSettings((s) => {
        s.tasks = s.tasks || [];
        s.tasks.push({ id: G.uid(), title, time: now.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }), date: todayKey(), done: false });
      });
    };
    $("#quick-task-add").addEventListener("click", addQuick);
    $("#quick-task").addEventListener("keydown", (e) => e.key === "Enter" && addQuick());
  }

  // ------------------------------------------------------------ tasks page
  function renderTasksPage(host) {
    const tasks = G.settings.tasks || [];
    host.innerHTML = `
      <div class="p-7 pt-6 flex flex-col min-h-0 flex-1">
        <div class="pr-32 mb-4"><h2 class="text-xl font-bold text-white">Görevler</h2><p class="text-xs text-slate-300 mt-0.5">Yerel olarak saklanır; AI'ya "görevlerimi özetle" diyebilirsiniz.</p></div>
        <div class="glass-panel-inner rounded-2xl p-3 flex items-center gap-2 mb-4">
          <input id="task-title" class="flex-1 bg-transparent outline-none text-sm text-white placeholder-slate-400" placeholder="Yeni görev…">
          <input id="task-date" type="date" value="${todayKey()}" class="bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-xs text-slate-200">
          <input id="task-time" type="time" class="bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-xs text-slate-200">
          <button id="task-add" class="px-3 py-1.5 rounded-lg bg-blue-500/85 hover:bg-blue-500 text-white text-xs border border-white/20 keep-white">Ekle</button>
        </div>
        <div class="flex-1 overflow-y-auto space-y-1.5">
          ${tasks.length
            ? [...tasks]
                .sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`))
                .map(
                  (t) => `<div class="flex items-center gap-3 p-2.5 rounded-xl glass-panel-inner">
                    <input type="checkbox" data-task="${t.id}" ${t.done ? "checked" : ""} class="accent-blue-500">
                    <span class="flex-1 text-sm ${t.done ? "line-through text-slate-400" : "text-slate-100"}">${esc(t.title)}</span>
                    <span class="text-[11px] text-slate-400">${esc(t.date || "")} ${esc(t.time || "")}</span>
                    <button data-task-del="${t.id}" class="p-1 rounded-lg hover:bg-rose-500/40 text-slate-400 hover:text-white">${G.icon("trash-2", "w-3.5 h-3.5")}</button>
                  </div>`
                )
                .join("")
            : `<div class="text-center text-xs text-slate-400 py-10">Henüz görev yok.</div>`}
        </div>
      </div>`;
    $("#task-add").addEventListener("click", async () => {
      const title = $("#task-title").value.trim();
      if (!title) return;
      await G.saveSettings((s) => {
        s.tasks = s.tasks || [];
        s.tasks.push({ id: G.uid(), title, date: $("#task-date").value, time: $("#task-time").value, done: false });
      });
    });
  }

  // ------------------------------------------------------ integrations page
  function renderIntegrations(host) {
    const mcp = JSON.parse(JSON.stringify(G.settings.ai.mcp));
    host.innerHTML = `
      <div class="p-7 pt-6 flex flex-col min-h-0 flex-1 overflow-y-auto">
        <div class="pr-32 mb-4"><h2 class="text-xl font-bold text-white">Entegrasyonlar</h2>
          <p class="text-xs text-slate-300 mt-0.5">MCP sunucuları asistana araç sağlar: sistem ajanı (politika + onay + denetim), Claude Code, Codex veya kendi sunucunuz.</p></div>
        <div class="glass-panel-inner rounded-2xl p-3.5 flex items-center justify-between mb-3">
          <div><div class="text-sm font-semibold text-white">MCP araçlarını kullan</div>
          <div class="text-[11px] text-slate-400">Küçük yerel modellerde (≤4B) araç şeması yanıtları yavaşlatabilir.</div></div>
          <button id="mcp-master" class="toggle ${mcp.enabled ? "on" : ""}"></button>
        </div>
        <div id="mcp-list" class="space-y-2"></div>
        <div class="flex flex-wrap gap-2 mt-3 text-xs">
          <button data-preset="governance" class="px-3 py-1.5 rounded-lg glass-panel-inner hover:bg-white/15">+ GlassAI ajan</button>
          <button data-preset="claude" class="px-3 py-1.5 rounded-lg glass-panel-inner hover:bg-white/15">+ Claude Code</button>
          <button data-preset="codex" class="px-3 py-1.5 rounded-lg glass-panel-inner hover:bg-white/15">+ Codex</button>
          <button data-preset="custom" class="px-3 py-1.5 rounded-lg glass-panel-inner hover:bg-white/15">+ Özel sunucu</button>
          <button id="mcp-save" class="ml-auto px-4 py-1.5 rounded-lg bg-blue-500/85 hover:bg-blue-500 text-white border border-white/20 keep-white">Kaydet</button>
        </div>
      </div>`;
    const draw = () => {
      $("#mcp-list").innerHTML = mcp.servers
        .map(
          (s, i) => `<div class="glass-panel-inner rounded-2xl p-3 space-y-2">
            <div class="flex items-center gap-2">
              <button data-srv-toggle="${i}" class="toggle ${s.enabled ? "on" : ""}"></button>
              <input data-srv="${i}" data-field="name" value="${esc(s.name)}" class="flex-1 bg-white/5 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-sky-400/50">
              <button data-srv-del="${i}" class="px-2.5 py-1.5 rounded-lg bg-rose-500/15 border border-rose-400/30 text-rose-200 text-xs hover:bg-rose-500/30">Sil</button>
            </div>
            <div class="flex gap-2">
              <input data-srv="${i}" data-field="command" value="${esc(s.command)}" placeholder="komut" class="w-1/3 bg-white/5 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-sky-400/50 font-mono">
              <input data-srv="${i}" data-field="args" value="${esc(s.args)}" placeholder="argümanlar" class="flex-1 bg-white/5 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-sky-400/50 font-mono">
            </div></div>`
        )
        .join("");
    };
    draw();
    host.addEventListener("input", (e) => {
      const el = e.target.closest("[data-srv]");
      if (el) mcp.servers[Number(el.dataset.srv)][el.dataset.field] = el.value;
    });
    host.addEventListener("click", async (e) => {
      if (e.target.closest("#mcp-master")) {
        mcp.enabled = !mcp.enabled;
        e.target.closest("#mcp-master").classList.toggle("on", mcp.enabled);
      }
      const tog = e.target.closest("[data-srv-toggle]");
      if (tog) {
        const s = mcp.servers[Number(tog.dataset.srvToggle)];
        s.enabled = !s.enabled;
        tog.classList.toggle("on", s.enabled);
      }
      const del = e.target.closest("[data-srv-del]");
      if (del) {
        mcp.servers.splice(Number(del.dataset.srvDel), 1);
        draw();
      }
      const preset = e.target.closest("[data-preset]");
      if (preset) {
        const p = {
          governance: { name: "glassai-governance", command: "glassai-agent", args: "mcp", enabled: true },
          claude: { name: "claude-code", command: "claude", args: "mcp serve", enabled: true },
          codex: { name: "codex", command: "codex", args: "mcp-server", enabled: true },
          custom: { name: "yeni-sunucu", command: "", args: "", enabled: true },
        }[preset.dataset.preset];
        mcp.servers.push(p);
        draw();
      }
      if (e.target.closest("#mcp-save")) {
        await G.saveSettings((s) => (s.ai.mcp = mcp));
        G.toast("Entegrasyonlar kaydedildi", "ok");
      }
    });
  }

  // ------------------------------------------------------------ engine page
  function field(label, html, hint = "") {
    return `<label class="block"><span class="block text-[11px] font-semibold text-slate-300 mb-1">${label}</span>${html}${
      hint ? `<span class="block text-[10px] text-slate-400 mt-1">${hint}</span>` : ""
    }</label>`;
  }
  const inputCls = "w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-sky-400/50 placeholder-slate-500";

  const ENGINE_NOTES = {
    local: "Ollama: http://127.0.0.1:11434/v1 · llama.cpp: http://127.0.0.1:8080/v1 · LM Studio: http://127.0.0.1:1234/v1. Modeller sayfasından Hugging Face modeli indirip tek tıkla bağlayabilirsiniz.",
    magnitude: "Magnitude masaüstü uygulaması çalışırken OpenAI uyumlu API'yi http://127.0.0.1:10100/inference/v1 adresinde sunar.",
    api: "OpenAI, OpenRouter, Groq, Mistral gibi /v1 ile biten bir adres. Anahtar yalnızca bu bilgisayarda, 0600 izinli settings.json içinde tutulur.",
    claude: "Claude Code kurulu ve oturum açmış olmalı. Varsayılan: claude -p --output-format json",
    codex: "OpenAI Codex CLI kurulu ve oturum açmış olmalı. Varsayılan: codex exec --skip-git-repo-check",
  };

  function renderEngine(host) {
    const ai = JSON.parse(JSON.stringify(G.settings.ai));
    let engine = ai.engine;
    host.innerHTML = `
      <div class="p-7 pt-6 flex flex-col min-h-0 flex-1 overflow-y-auto">
        <div class="pr-32 mb-4"><h2 class="text-xl font-bold text-white">Asistan Ayarları</h2>
          <p class="text-xs text-slate-300 mt-0.5">Motor, model ve davranış. Sistem ajanı da aynı motoru kullanır.</p></div>
        <div class="grid grid-cols-2 gap-4">
          <div class="glass-panel-inner rounded-2xl p-4 space-y-3 col-span-2">
            ${field("AI motoru", `<select id="eng" class="glass-select ${inputCls}">${state.engines
              .map(([id, label]) => `<option value="${id}" ${id === engine ? "selected" : ""}>${esc(label)}</option>`)
              .join("")}</select>`)}
            <div id="eng-note" class="text-[11px] text-slate-400"></div>
            <div id="eng-fields" class="grid grid-cols-2 gap-3"></div>
            <div class="flex items-center gap-2 pt-1">
              <button id="eng-test" class="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs border border-white/10">Bağlantıyı test et</button>
              <span id="eng-result" class="text-[11px] text-slate-400 truncate"></span>
            </div>
          </div>
          <div class="glass-panel-inner rounded-2xl p-4 space-y-3 col-span-2">
            ${field("Sistem komutu (kişilik ve dil kuralları)", `<textarea id="sys-prompt" rows="4" class="${inputCls} resize-none">${esc(ai.system_prompt)}</textarea>`)}
            <div class="grid grid-cols-2 gap-3">
              ${field(`Yaratıcılık (temperature): <span id="temp-val">${ai.temperature}</span>`, `<input id="temp" type="range" min="0" max="2" step="0.1" value="${ai.temperature}" class="w-full accent-blue-500">`)}
              ${field("Zaman aşımı (sn)", `<input id="timeout" type="number" min="10" max="1800" value="${ai.request_timeout}" class="${inputCls}">`)}
            </div>
            <div class="flex items-center justify-between gap-3">
              <div><div class="text-[11px] font-semibold text-slate-300">Düşünme modu</div>
              <div class="text-[10px] text-slate-400">Qwen 3.5, Gemma 4 gibi modeller yanıttan önce uzun uzun düşünür. Kapalıyken yerel modeller çok daha hızlı yanıt verir.</div></div>
              <button id="thinking-toggle" class="toggle ${ai.thinking ? "on" : ""}"></button>
            </div>
          </div>
        </div>
        <div class="flex justify-end mt-4"><button id="eng-save" class="px-5 py-2 rounded-xl bg-blue-500/85 hover:bg-blue-500 text-white text-xs font-medium border border-white/20 shadow-lg keep-white">Kaydet</button></div>
      </div>`;

    const readFields = () => {
      $$("[data-pf]").forEach((el) => {
        ai.providers[engine] = ai.providers[engine] || {};
        ai.providers[engine][el.dataset.pf] = el.value;
      });
    };
    const drawFields = () => {
      const p = ai.providers[engine] || {};
      $("#eng-note").textContent = ENGINE_NOTES[engine] || "";
      if (engine === "claude" || engine === "codex") {
        $("#eng-fields").innerHTML =
          field("Komut", `<input data-pf="command" value="${esc(p.command || "")}" class="${inputCls} font-mono">`) +
          field("Argümanlar", `<input data-pf="args" value="${esc(p.args || "")}" class="${inputCls} font-mono">`) +
          field("Model (opsiyonel)", `<input data-pf="model" value="${esc(p.model || "")}" class="${inputCls}">`, "Boş: CLI'nin varsayılanı");
      } else {
        $("#eng-fields").innerHTML =
          field("Sunucu adresi (base URL)", `<input data-pf="base_url" value="${esc(p.base_url || "")}" class="${inputCls} font-mono">`) +
          field(
            "Model",
            `<div class="flex gap-2"><input data-pf="model" id="model-input" list="model-list" value="${esc(p.model || "")}" class="${inputCls}" placeholder="boş: sunucudaki ilk model"><datalist id="model-list"></datalist>
             <button id="model-fetch" class="px-3 rounded-xl bg-white/10 hover:bg-white/20 text-xs border border-white/10 shrink-0">Listele</button></div>`
          ) +
          field("API anahtarı", `<input data-pf="api_key" type="password" value="${esc(p.api_key || "")}" class="${inputCls}" placeholder="gerekmiyorsa boş">`);
        $("#model-fetch").addEventListener("click", async () => {
          readFields();
          $("#eng-result").textContent = "Modeller getiriliyor…";
          try {
            const list = await call("ai:models", { ...G.settings, ai: { ...ai, engine } });
            $("#model-list").innerHTML = list.map((m) => `<option value="${esc(m)}">`).join("");
            $("#eng-result").textContent = `${list.length} model bulundu — alana tıklayıp seçin.`;
            $("#model-input").focus();
          } catch (err) {
            $("#eng-result").textContent = `⚠ ${err.message}`;
          }
        });
      }
    };
    drawFields();
    $("#eng").addEventListener("change", (e) => {
      readFields();
      engine = e.target.value;
      drawFields();
    });
    $("#thinking-toggle").addEventListener("click", (e) => {
      ai.thinking = !ai.thinking;
      e.currentTarget.classList.toggle("on", ai.thinking);
    });
    $("#temp").addEventListener("input", (e) => ($("#temp-val").textContent = e.target.value));
    $("#eng-test").addEventListener("click", async () => {
      readFields();
      $("#eng-result").textContent = "Test ediliyor…";
      try {
        const msg = await call("ai:test", { ...G.settings, ai: { ...ai, engine } });
        $("#eng-result").textContent = `✓ ${msg}`;
      } catch (err) {
        $("#eng-result").textContent = `⚠ ${err.message}`;
      }
    });
    $("#eng-save").addEventListener("click", async () => {
      readFields();
      ai.engine = engine;
      ai.system_prompt = $("#sys-prompt").value;
      ai.temperature = Number($("#temp").value);
      ai.request_timeout = Number($("#timeout").value) || 180;
      await G.saveSettings((s) => (s.ai = ai));
      G.toast("Asistan ayarları kaydedildi", "ok");
      checkEngine();
    });
  }

  // --------------------------------------------------------------- engine
  async function checkEngine() {
    state.status = { ok: null, text: "Kontrol ediliyor…" };
    renderUser();
    try {
      const text = await call("ai:test");
      const p = G.settings.ai.providers[G.settings.ai.engine] || {};
      state.status = { ok: true, text, hasModel: !/0 model/.test(text) };
      if (!p.model && ["local", "magnitude", "api"].includes(G.settings.ai.engine)) {
        state.status.hasModel = !/boş/.test(text);
      }
    } catch (err) {
      state.status = { ok: false, text: err.message };
    }
    renderUser();
    if (state.page === "chat") {
      renderRight();
      renderSetupHint();
    }
  }

  function afterModelChange() {
    checkEngine();
  }

  // ---------------------------------------------------------------- mount
  G.apps.ai = {
    async mount(el, args) {
      root = el;
      root.classList.remove("rounded-2xl");
      root.classList.add("rounded-3xl");
      layout();
      [state.user, state.engines] = await Promise.all([call("sys:user"), G.api.settings.engines()]);
      renderUser();
      show("chat");
      on("ai:event", onAiEvent);
      document.addEventListener("glass:settings", () => {
        renderNav();
        renderUser();
        if (state.page === "chat") {
          renderRight();
          if (!state.feed.length) renderChat($("#ai-page"));
        } else if (state.page === "tasks") renderTasksPage($("#ai-page"));
      });
      root.addEventListener("click", async (e) => {
        const nav = e.target.closest("[data-nav]");
        if (nav) return show(nav.dataset.nav);
        const kind = e.target.closest("[data-avatar-kind]");
        if (kind) {
          await G.saveSettings((s) => (s.assistant.avatar = kind.dataset.avatarKind));
          if (state.page === "chat") renderChat($("#ai-page"));
          return;
        }
        const prompt = e.target.closest("[data-prompt]");
        if (prompt) return send(prompt.dataset.prompt);
        const pill = e.target.closest("[data-pill]");
        if (pill) {
          const input = $("#ai-input");
          input.value = PILLS[Number(pill.dataset.pill)][3];
          input.focus();
          return;
        }
        const mcpToggle = e.target.closest("[data-mcp-toggle]");
        if (mcpToggle) {
          const i = Number(mcpToggle.dataset.mcpToggle);
          await G.saveSettings((s) => {
            if (!s.ai.mcp.enabled) {
              s.ai.mcp.enabled = true;
              s.ai.mcp.servers[i].enabled = true;
            } else s.ai.mcp.servers[i].enabled = !s.ai.mcp.servers[i].enabled;
          });
          return;
        }
        const del = e.target.closest("[data-task-del]");
        if (del) await G.saveSettings((s) => (s.tasks = (s.tasks || []).filter((t) => t.id !== del.dataset.taskDel)));
      });
      root.addEventListener("change", async (e) => {
        const box = e.target.closest("[data-task]");
        if (box) {
          await G.saveSettings((s) => {
            const t = (s.tasks || []).find((x) => x.id === box.dataset.task);
            if (t) t.done = box.checked;
          });
        }
      });
      await checkEngine();
      if (args && args.prompt) send(args.prompt);
      if (args && args.page) show(args.page);
    },
    args(next) {
      if (next.prompt) send(next.prompt);
      if (next.page) show(next.page);
    },
  };
})();
