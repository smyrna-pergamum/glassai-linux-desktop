/* Top search bar: dock windows cannot take keyboard focus in every window
   manager, so clicking opens the search popup exactly on top of the bar. */
(function () {
  "use strict";
  const { $, call } = G;
  G.ready(async () => {
    const bar = $("#top-search-bar");
    const open = (mode) => {
      const r = G.screenRect(bar);
      call("shell:popup", {
        kind: "search",
        width: Math.round(r.width) + 40,
        height: 470,
        position: { x: Math.round(r.x) - 20, y: Math.round(r.y) - 8 },
        data: { mode },
      });
    };
    bar.addEventListener("click", (e) => {
      if (e.target.closest("#ai-search")) return;
      open("search");
    });
    $("#ai-search").addEventListener("click", () => call("shell:open", "ai"));
  });
})();
