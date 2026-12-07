// Decorative SVG artwork: the glass bloom, the PC tower, the globe and the platform emblem.

let n = 0;
const uid = (p) => `${p}${++n}`;

/** Folded glass ribbons, the hero artwork. */
export function bloom() {
  const a = uid('ba'), b = uid('bb'), c = uid('bc'), g = uid('bg'), f = uid('bf');
  // Each ribbon is a wide curved sheet with a bright folded edge.
  const ribbon = (rot, fill, op, s = 1) => `<g transform="rotate(${rot}) scale(${s})">
      <path d="M0 0C10-60 70-130 160-150C230-165 270-120 250-95C200-120 130-100 70-55C40-32 18-14 0 0Z" fill="url(#${fill})" opacity="${op}"/>
      <path d="M0 0C10-60 70-130 160-150C230-165 270-120 250-95" fill="none" stroke="#e8fbff" stroke-opacity=".7" stroke-width="1.6"/>
    </g>`;
  return `<svg class="bloom" viewBox="0 0 420 300" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <defs>
      <linearGradient id="${a}" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#0a2aa8"/><stop offset=".45" stop-color="#2e86ff"/><stop offset=".8" stop-color="#8fdcff"/><stop offset="1" stop-color="#e6fbff"/></linearGradient>
      <linearGradient id="${b}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#133bd0"/><stop offset=".55" stop-color="#3c9cff"/><stop offset="1" stop-color="#c9f2ff"/></linearGradient>
      <linearGradient id="${c}" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#050f5c"/><stop offset=".6" stop-color="#1d4fe0"/><stop offset="1" stop-color="#5fb4ff"/></linearGradient>
      <radialGradient id="${g}" cx=".45" cy=".6" r=".55"><stop offset="0" stop-color="#4fb8ff" stop-opacity=".8"/><stop offset="1" stop-color="#4fb8ff" stop-opacity="0"/></radialGradient>
      <filter id="${f}" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="14"/></filter>
    </defs>
    <ellipse cx="200" cy="180" rx="170" ry="120" fill="url(#${g})" filter="url(#${f})"/>
    <g transform="translate(150 250)">
      ${ribbon(-62, c, 0.95, 1.05)}
      ${ribbon(-40, a, 0.9, 1.1)}
      ${ribbon(-18, b, 0.88, 1.12)}
      ${ribbon(4, a, 0.92, 1.05)}
      ${ribbon(26, b, 0.85, 0.95)}
      ${ribbon(48, c, 0.9, 0.85)}
      ${ribbon(70, a, 0.8, 0.72)}
    </g>
  </svg>`;
}

/** Glass tower with three RGB fans. */
export function tower() {
  const glass = uid('tg'), ring = uid('tr'), glow = uid('tw');
  const fan = (cy) => `
    <circle cx="74" cy="${cy}" r="22" fill="#05091a" stroke="url(#${ring})" stroke-width="5" filter="url(#${glow})"/>
    <circle cx="74" cy="${cy}" r="14" fill="none" stroke="#1a2a55" stroke-width="1"/>
    <g fill="#16224a">${[0, 72, 144, 216, 288].map((r) => `<path transform="rotate(${r} 74 ${cy})" d="M74 ${cy}c4-6 10-10 13-8-2 5-7 8-13 8z"/>`).join('')}</g>
    <circle cx="74" cy="${cy}" r="4" fill="#2b3d73"/>`;
  return `<svg class="tower" viewBox="0 0 150 230" aria-hidden="true">
    <defs>
      <linearGradient id="${glass}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2a3a66" stop-opacity=".9"/><stop offset=".5" stop-color="#0b1330" stop-opacity=".95"/><stop offset="1" stop-color="#05091a"/></linearGradient>
      <linearGradient id="${ring}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff4fd8"/><stop offset=".35" stop-color="#7a5cff"/><stop offset=".65" stop-color="#22d3ff"/><stop offset="1" stop-color="#ffd84f"/></linearGradient>
      <filter id="${glow}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    </defs>
    <path d="M30 14 128 6v212l-98-6z" fill="#070c20"/>
    <path d="M128 6 142 14v200l-14 4z" fill="#0d1636"/>
    <path d="M38 22 120 15v196l-82-5z" fill="url(#${glass})" stroke="#4a64a8" stroke-opacity=".5"/>
    ${fan(62)}${fan(114)}${fan(166)}
    <path d="M100 24l14-1v180l-14-1z" fill="#0c1430" opacity=".9"/>
    <path d="M42 24 70 22 48 205 40 204z" fill="#fff" opacity=".06"/>
    <rect x="132" y="24" width="4" height="8" rx="2" fill="#38d0ff"/>
  </svg>`;
}

/** Shiny glass globe. */
export function globe() {
  const g = uid('gg'), h = uid('gh');
  return `<svg class="globe" viewBox="0 0 80 80" aria-hidden="true">
    <defs>
      <radialGradient id="${g}" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="#9fe6ff"/><stop offset=".45" stop-color="#2f8dff"/><stop offset="1" stop-color="#0b2a9a"/></radialGradient>
      <linearGradient id="${h}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    </defs>
    <circle cx="40" cy="40" r="34" fill="url(#${g})"/>
    <g fill="none" stroke="#d8f4ff" stroke-opacity=".55" stroke-width="1.3">
      <ellipse cx="40" cy="40" rx="14" ry="34"/><ellipse cx="40" cy="40" rx="27" ry="34"/>
      <path d="M6 40h68M10 24h60M10 56h60"/>
    </g>
    <ellipse cx="34" cy="22" rx="20" ry="11" fill="url(#${h})"/>
  </svg>`;
}

/** Glass emblem for the platform card (a stylised screen with a bloom). */
export function emblem(platform) {
  const a = uid('ea'), b = uid('eb');
  const mark = {
    windows: '<g transform="translate(60 52)" fill="#e9f8ff" opacity=".95"><rect x="-22" y="-22" width="20" height="20" rx="2"/><rect x="2" y="-22" width="20" height="20" rx="2" opacity=".8"/><rect x="-22" y="2" width="20" height="20" rx="2" opacity=".8"/><rect x="2" y="2" width="20" height="20" rx="2" opacity=".65"/></g>',
    macos: '<g transform="translate(60 52)"><circle r="22" fill="none" stroke="#e9f8ff" stroke-width="5"/><circle r="9" fill="#e9f8ff" opacity=".85"/></g>',
    linux: '<g transform="translate(60 52)" fill="none" stroke="#e9f8ff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"><path d="m-22-14 14 14-14 14"/><path d="M2 16h20"/></g>',
  }[platform] || '<g transform="translate(60 52)"><circle r="20" fill="#e9f8ff" opacity=".85"/></g>';
  return `<svg class="emblem" viewBox="0 0 120 120" aria-hidden="true">
    <defs>
      <linearGradient id="${a}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7fd9ff"/><stop offset=".55" stop-color="#2177ff"/><stop offset="1" stop-color="#0b2da8"/></linearGradient>
      <linearGradient id="${b}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    </defs>
    <g transform="skewY(-6) translate(0 10)">
      <rect x="14" y="14" width="92" height="76" rx="12" fill="url(#${a})"/>
      <rect x="14" y="14" width="92" height="34" rx="12" fill="url(#${b})"/>
      ${mark}
    </g>
  </svg>`;
}
