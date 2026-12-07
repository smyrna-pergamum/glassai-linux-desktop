/* Glass frame for the bundled system tools.  The tool's own page is laid over
   the body by the main process (a transparent WebContentsView, 48px below the
   top and 6px from the other edges), so this only draws the title bar and the
   glass behind the tool. */
(function () {
  "use strict";
  G.apps = G.apps || {};

  G.apps.toolframe = {
    mount(el, args) {
      const id = (args && args.tool) || "";
      const m = G.TOOL_META[id] || { title: id, subtitle: "", icon: "app-window", tile: "from-slate-400 to-slate-600" };
      document.title = `${m.title} — ${m.subtitle}`;
      el.classList.add("flex-col");
      el.innerHTML = `
        <div class="h-12 shrink-0 px-4 flex items-center justify-between drag" data-titlebar>
          <div class="flex items-center gap-2.5 min-w-0">
            <div class="w-6 h-6 rounded-lg bg-gradient-to-br ${m.tile} flex items-center justify-center keep-white shadow-lg">
              <i data-lucide="${m.icon}" class="w-3.5 h-3.5 text-white"></i>
            </div>
            <span class="text-xs font-semibold text-white">${G.esc(m.title)}</span>
            <span class="text-[11px] text-slate-400 truncate">${G.esc(m.subtitle)}</span>
          </div>
          ${G.winControls("square")}
        </div>
        <div id="tool-loading" class="flex-1 mx-1.5 mb-1.5 rounded-xl flex items-center justify-center">
          <div class="flex items-center gap-2 text-xs text-slate-400">
            <i data-lucide="loader-2" class="w-4 h-4 animate-spin"></i> ${G.esc(m.title)} yükleniyor…
          </div>
        </div>`;
      G.icons();
      // the tool's view covers this area; drop the spinner so it can't show through
      const clear = () => {
        const box = document.getElementById("tool-loading");
        if (box) box.innerHTML = "";
      };
      G.on("tool:loaded", clear);
      setTimeout(clear, 4000);
    },
  };
})();
