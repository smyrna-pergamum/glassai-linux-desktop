/* Notes — a single autosaved notepad (prototype "Notlar" window). */
(function () {
  "use strict";
  G.apps = G.apps || {};
  const { $, call } = G;

  G.apps.notes = {
    async mount(root) {
      root.classList.add("flex-col");
      root.innerHTML = `
        ${G.simpleHeader("sticky-note", "text-amber-300", "Notlar", `
          <span id="note-state" class="text-[10px] text-slate-400 mr-1"></span>
          <button id="note-ai" class="w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center text-sky-300 no-drag" title="Notları AI ile özetle">${G.icon("sparkles", "w-3.5 h-3.5")}</button>`)}
        <textarea id="note" spellcheck="false" class="flex-1 w-full resize-none bg-transparent outline-none p-5 text-sm leading-relaxed text-slate-100 placeholder-slate-500 selectable" placeholder="Bir şeyler yazın… Notlar otomatik kaydedilir."></textarea>
        <div class="h-8 shrink-0 border-t border-white/10 px-4 flex items-center justify-between text-[10px] text-slate-500">
          <span id="note-count"></span><span>~/.config/glassai-desktop/notes.txt</span>
        </div>`;
      G.icons();
      const note = $("#note");
      const stateEl = $("#note-state");
      const count = () => {
        const text = note.value;
        const words = text.trim() ? text.trim().split(/\s+/).length : 0;
        $("#note-count").textContent = `${words} kelime · ${text.length} karakter`;
      };
      note.value = (await call("sys:notes-read")) || "";
      count();
      const save = G.debounce(async () => {
        try {
          await call("sys:notes-write", note.value);
          stateEl.textContent = "Kaydedildi";
        } catch (err) {
          stateEl.textContent = "Kaydedilemedi";
          G.toast(err.message, "error");
        }
      }, 600);
      note.addEventListener("input", () => {
        stateEl.textContent = "Yazılıyor…";
        count();
        save();
      });
      $("#note-ai").addEventListener("click", () => {
        const text = note.value.trim();
        if (!text) return G.toast("Not boş", "info");
        call("shell:ask", `Aşağıdaki notlarımı maddeler halinde özetle ve yapılacakları çıkar:\n\n${text.slice(0, 6000)}`);
      });
      note.focus();
    },
  };
})();
