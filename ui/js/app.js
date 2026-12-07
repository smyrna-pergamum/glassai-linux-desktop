/* App window host: frame behaviour shared by every GlassAI app. */
(function () {
  "use strict";
  const { $, $$, call, on } = G;

  const params = new URLSearchParams(location.search);
  const appId = params.get("app") || "files";
  let args = {};
  try {
    args = JSON.parse(params.get("args") || "{}");
  } catch {
    args = {};
  }

  // window controls in the prototype's two styles --------------------------
  G.winControls = (style = "square") => {
    if (style === "round") {
      return `<div class="flex items-center gap-2 no-drag">
        <button data-win="minimize" class="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 flex items-center justify-center text-slate-200 hover:text-white transition" title="Simge durumuna küçült"><i data-lucide="minus" class="w-4 h-4"></i></button>
        <button data-win="maximize" class="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 flex items-center justify-center text-slate-200 hover:text-white transition" title="Ekranı kapla"><i data-lucide="square" class="w-3.5 h-3.5"></i></button>
        <button data-win="close" class="w-8 h-8 rounded-full bg-white/10 hover:bg-rose-500/80 border border-white/15 flex items-center justify-center text-slate-200 hover:text-white transition" title="Kapat"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>`;
    }
    return `<div class="flex items-center gap-2 no-drag">
      <button data-win="minimize" class="w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center text-slate-400 hover:text-white transition" title="Simge durumuna küçült"><i data-lucide="minus" class="w-4 h-4"></i></button>
      <button data-win="maximize" class="w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center text-slate-400 hover:text-white transition" title="Ekranı kapla"><i data-lucide="square" class="w-3.5 h-3.5"></i></button>
      <button data-win="close" class="w-7 h-7 rounded-lg hover:bg-rose-500/80 flex items-center justify-center text-slate-400 hover:text-white transition" title="Kapat"><i data-lucide="x" class="w-4 h-4"></i></button>
    </div>`;
  };

  // simple header used by notes / settings / agent (prototype style)
  G.simpleHeader = (icon, iconColor, title, extra = "") => `
    <div class="h-12 shrink-0 border-b border-white/10 px-4 flex items-center justify-between bg-white/[0.04] drag" data-titlebar>
      <div class="flex items-center gap-2">
        <i data-lucide="${icon}" class="w-4 h-4 ${iconColor}"></i>
        <span class="text-xs font-semibold text-white">${G.esc(title)}</span>
      </div>
      <div class="flex items-center gap-2">${extra}${G.winControls("square")}</div>
    </div>`;

  // in-window modal (approvals, confirmations) -------------------------------
  G.modal = ({ title, body, buttons }) =>
    new Promise((resolve) => {
      const host = $("#modal-host");
      host.innerHTML = `
        <div class="fixed inset-0 z-[80] bg-black/30 backdrop-blur-sm flex items-center justify-center p-6 rounded-2xl">
          <div class="w-full max-w-md rounded-2xl glass-dark p-5 text-slate-200 window-enter">
            <div class="text-sm font-semibold text-white mb-2">${G.esc(title)}</div>
            <div class="text-xs text-slate-300 whitespace-pre-wrap max-h-72 overflow-y-auto selectable">${body}</div>
            <div class="flex justify-end gap-2 mt-4">
              ${buttons
                .map(
                  (b) => `<button data-modal="${b.value}" class="px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${
                    b.primary ? "bg-blue-500/85 hover:bg-blue-500 text-white border border-white/20" : b.danger ? "bg-rose-500/20 hover:bg-rose-500/40 text-rose-200 border border-rose-400/30" : "bg-white/10 hover:bg-white/20 border border-white/10"
                  }">${G.esc(b.label)}</button>`
                )
                .join("")}
            </div>
          </div>
        </div>`;
      host.querySelectorAll("[data-modal]").forEach((btn) =>
        btn.addEventListener("click", () => {
          host.innerHTML = "";
          resolve(btn.dataset.modal);
        })
      );
    });

  // frame behaviour -----------------------------------------------------------
  function setMaximized(max) {
    const win = $("#win");
    win.classList.toggle("rounded-2xl", !max);
    win.classList.toggle("rounded-none", max);
    $$(".resize-handle").forEach((h) => (h.style.display = max ? "none" : ""));
    $$('[data-win="maximize"]').forEach((b) => (b.innerHTML = G.icon(max ? "copy" : "square", "w-3.5 h-3.5")));
    G.icons();
  }

  function installResize() {
    for (const handle of $$(".resize-handle")) {
      handle.addEventListener("pointerdown", async (e) => {
        e.preventDefault();
        handle.setPointerCapture(e.pointerId);
        const start = await call("win:bounds");
        const sx = e.screenX;
        const sy = e.screenY;
        const edge = handle.dataset.edge;
        let pending = null;
        let frame = 0;
        const move = (ev) => {
          const dx = ev.screenX - sx;
          const dy = ev.screenY - sy;
          const r = { ...start };
          if (edge.includes("e")) r.width = start.width + dx;
          if (edge.includes("s")) r.height = start.height + dy;
          if (edge.includes("w")) {
            r.width = start.width - dx;
            r.x = start.x + dx;
          }
          if (edge.includes("n")) {
            r.height = start.height - dy;
            r.y = start.y + dy;
          }
          pending = r;
          if (!frame) {
            frame = requestAnimationFrame(() => {
              frame = 0;
              if (pending) call("win:set-bounds", pending);
            });
          }
        };
        const up = () => {
          handle.removeEventListener("pointermove", move);
          handle.removeEventListener("pointerup", up);
          handle.removeEventListener("pointercancel", up);
        };
        handle.addEventListener("pointermove", move);
        handle.addEventListener("pointerup", up);
        handle.addEventListener("pointercancel", up);
      });
    }
  }

  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-win]");
    if (!btn) return;
    const action = btn.dataset.win;
    call(`win:${action}`).then((value) => {
      if (action === "maximize") setMaximized(value);
    });
  });
  document.addEventListener("dblclick", (e) => {
    if (e.target.closest("[data-titlebar]") && !e.target.closest("button, input")) {
      call("win:maximize").then(setMaximized);
    }
  });

  G.ready(async () => {
    const app = G.apps && G.apps[appId];
    document.title = (G.APP_META[appId] || {}).title || "GlassAI";
    if (!app) {
      $("#win").innerHTML = `<div class="m-auto text-sm">Bilinmeyen uygulama: ${G.esc(appId)}</div>`;
      return;
    }
    await app.mount($("#win"), args);
    installResize();
    on("win:maximized", setMaximized);
    on("app:args", (next) => app.args && app.args(next));
  });
})();
