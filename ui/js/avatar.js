/* Assistant avatars: the prototype's robot, and a HUD (heads-up display). */
(function () {
  "use strict";

  const ROBOT = (id) => `
    <svg class="w-full h-full" viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect x="16" y="42" width="10" height="24" rx="5" fill="#3B82F6"/>
      <rect x="94" y="42" width="10" height="24" rx="5" fill="#3B82F6"/>
      <rect x="24" y="24" width="72" height="54" rx="26" fill="url(#botHead${id})" stroke="#93C5FD" stroke-width="2"/>
      <rect x="33" y="34" width="54" height="34" rx="16" fill="#060D1F"/>
      <circle class="bot-eye" cx="48" cy="49" r="5.5" fill="#38BDF8"/>
      <circle class="bot-eye" cx="72" cy="49" r="5.5" fill="#38BDF8"/>
      <path d="M54 58C56.5 61 63.5 61 66 58" stroke="#38BDF8" stroke-width="2.5" stroke-linecap="round"/>
      <path d="M36 86C36 80 44 78 60 78C76 78 84 80 84 86L88 106H32L36 86Z" fill="url(#botHead${id})"/>
      <circle cx="60" cy="93" r="8" fill="#0F172A" stroke="#38BDF8" stroke-width="2"/>
      <circle class="bot-core" cx="60" cy="93" r="3.5" fill="#38BDF8"/>
      <defs>
        <linearGradient id="botHead${id}" x1="24" y1="24" x2="96" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#F8FAFC"/><stop offset="100%" stop-color="#94A3B8"/>
        </linearGradient>
      </defs>
    </svg>`;

  // 36 tick marks around the outer ring
  const ticks = Array.from({ length: 36 }, (_, i) => {
    const a = (i * 10 * Math.PI) / 180;
    const r1 = 55;
    const r2 = i % 3 === 0 ? 50 : 52.5;
    return `<line x1="${(60 + r1 * Math.cos(a)).toFixed(2)}" y1="${(60 + r1 * Math.sin(a)).toFixed(2)}" x2="${(60 + r2 * Math.cos(a)).toFixed(2)}" y2="${(60 + r2 * Math.sin(a)).toFixed(2)}" stroke="#7DD3FC" stroke-opacity="${i % 3 === 0 ? 0.8 : 0.35}" stroke-width="${i % 3 === 0 ? 1.2 : 0.8}"/>`;
  }).join("");

  const bars = [0, 1, 2, 3, 4, 5, 6]
    .map((i) => `<rect class="hud-bar" x="${46 + i * 4}" y="66" width="2.2" height="10" rx="1" fill="#38BDF8" style="animation-delay:${(i * 0.13).toFixed(2)}s"/>`)
    .join("");

  const HUD = (id) => `
    <svg class="w-full h-full" viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <radialGradient id="hudCore${id}" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stop-color="#38BDF8" stop-opacity="0.55"/>
          <stop offset="70%" stop-color="#2563EB" stop-opacity="0.12"/>
          <stop offset="100%" stop-color="#2563EB" stop-opacity="0"/>
        </radialGradient>
        <clipPath id="hudClip${id}"><circle cx="60" cy="60" r="27"/></clipPath>
      </defs>
      <circle cx="60" cy="60" r="56" stroke="#38BDF8" stroke-opacity="0.18"/>
      <g class="hud-ring hud-ring-1">${ticks}</g>
      <g class="hud-ring hud-ring-2">
        <circle cx="60" cy="60" r="44" stroke="#60A5FA" stroke-opacity="0.55" stroke-width="2" stroke-dasharray="46 23" stroke-linecap="round"/>
      </g>
      <g class="hud-ring hud-ring-3">
        <circle cx="60" cy="60" r="36" stroke="#22D3EE" stroke-width="1.4" stroke-dasharray="12 8 2 8" stroke-opacity="0.8"/>
        <circle cx="96" cy="60" r="2" fill="#22D3EE"/>
      </g>
      <circle cx="60" cy="60" r="28" fill="url(#hudCore${id})" stroke="#93C5FD" stroke-opacity="0.6"/>
      <g clip-path="url(#hudClip${id})">
        <rect class="hud-scan" x="32" y="59" width="56" height="1.5" fill="#E0F2FE" opacity="0.8"/>
      </g>
      <path d="M50 50 L56 50 M64 50 L70 50" stroke="#E0F2FE" stroke-width="2.4" stroke-linecap="round"/>
      <circle class="bot-core" cx="60" cy="58" r="3" fill="#E0F2FE"/>
      ${bars}
      <path d="M8 22 L8 8 L22 8 M98 8 L112 8 L112 22 M112 98 L112 112 L98 112 M22 112 L8 112 L8 98" stroke="#38BDF8" stroke-opacity="0.6" stroke-width="1.5"/>
      <text x="60" y="100" text-anchor="middle" font-size="5" fill="#7DD3FC" fill-opacity="0.85" font-family="monospace" letter-spacing="1">GLASSAI · ONLINE</text>
    </svg>`;

  let counter = 0;
  G.avatar = (kind, sizeClass = "w-40 h-40", innerClass = "w-32 h-32") => {
    const id = `${++counter}`;
    const art = kind === "hud" ? HUD(id) : ROBOT(id);
    const ring = kind === "hud"
      ? "bg-sky-500/10 border border-sky-400/30 shadow-[0_0_60px_rgba(56,189,248,0.35)]"
      : "bg-blue-500/15 border border-blue-400/30 shadow-[0_0_50px_rgba(59,130,246,0.35)]";
    return `<div class="${sizeClass} rounded-full ${ring} flex items-center justify-center bot-float" data-avatar>
      <div class="${innerClass}">${art}</div></div>`;
  };
})();
