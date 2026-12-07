// Animated wallpapers. Each scene gets (g, w, h, colors) once and returns a
// frame(t, dt, ctx) function. They run behind the desktop icons at <= 30 fps
// and pause while a full-screen app is in front.
const TAU = Math.PI * 2;
const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));

function rgba(hex, a) {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16);
  return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`;
}
function vgrad(g, h, stops) {
  const gr = g.createLinearGradient(0, 0, 0, h);
  stops.forEach((c, i) => gr.addColorStop(i / (stops.length - 1), c));
  return gr;
}
function hills(g, w, h, base, amp, freq, color, seed) {
  g.fillStyle = color; g.beginPath(); g.moveTo(0, h);
  for (let x = 0; x <= w; x += 8) g.lineTo(x, base + Math.sin(x / w * freq + seed) * amp + Math.sin(x / w * freq * 2.3 + seed * 2) * amp * 0.4);
  g.lineTo(w, h); g.fill();
}

// ----------------------------------------------------------- weather layers
function makeRain(w, h, n, len = 1) {
  return Array.from({ length: n }, () => ({ x: rnd(w * 1.2) - w * 0.1, y: rnd(h), v: rnd(700, 1200), l: rnd(14, 30) * len, a: rnd(0.15, 0.45) }));
}
function drawRain(g, drops, w, h, dt, wind = 0.12, color = '#c8d8ff') {
  g.strokeStyle = rgba(color, 0.35); g.lineWidth = 1.2; g.beginPath();
  for (const d of drops) {
    d.y += d.v * dt; d.x += d.v * dt * wind;
    if (d.y > h) { d.y = -d.l; d.x = rnd(w * 1.2) - w * 0.1; }
    g.moveTo(d.x, d.y); g.lineTo(d.x - d.l * wind, d.y - d.l);
  }
  g.stroke();
}
function makeSnow(w, h, n) {
  return Array.from({ length: n }, () => ({ x: rnd(w), y: rnd(h), r: rnd(0.8, 3.2), v: rnd(25, 70), p: rnd(TAU) }));
}
function drawSnow(g, flakes, w, h, t, dt, wind = 12) {
  g.fillStyle = 'rgba(255,255,255,.85)';
  for (const f of flakes) {
    f.y += f.v * dt * (f.r / 2); f.x += (Math.sin(t * 0.8 + f.p) * 18 + wind) * dt;
    if (f.y > h + 5) { f.y = -5; f.x = rnd(w); }
    if (f.x > w + 5) f.x = -5;
    g.globalAlpha = 0.35 + f.r / 5; g.beginPath(); g.arc(f.x, f.y, f.r, 0, TAU); g.fill();
  }
  g.globalAlpha = 1;
}
function makeClouds(w, h, n) {
  return Array.from({ length: n }, () => ({ x: rnd(w * 1.4) - w * 0.2, y: rnd(h * 0.05, h * 0.45), s: rnd(0.6, 1.6), v: rnd(6, 18), puffs: Array.from({ length: 6 }, () => [rnd(-90, 90), rnd(-20, 20), rnd(40, 80)]) }));
}
function drawClouds(g, clouds, w, dt, color, alpha) {
  for (const c of clouds) {
    c.x += c.v * dt; if (c.x - 200 * c.s > w) c.x = -220 * c.s;
    g.fillStyle = rgba(color, alpha);
    for (const [dx, dy, r] of c.puffs) { g.beginPath(); g.arc(c.x + dx * c.s, c.y + dy * c.s, r * c.s, 0, TAU); g.fill(); }
  }
}
function makeStars(w, h, n) { return Array.from({ length: n }, () => ({ x: rnd(w), y: rnd(h * 0.7), r: rnd(0.4, 1.6), p: rnd(TAU), s: rnd(0.5, 2) })); }
function drawStars(g, stars, t, alpha = 1) {
  for (const s of stars) { g.fillStyle = `rgba(255,255,255,${(0.4 + 0.6 * Math.abs(Math.sin(t * s.s + s.p))) * alpha})`; g.fillRect(s.x, s.y, s.r * 1.5, s.r * 1.5); }
}

// ----------------------------------------------------------- scenes
export const SCENES = {
  rain(g, w, h, c) {
    const drops = makeRain(w, h, 420);
    const beads = Array.from({ length: 140 }, () => ({ x: rnd(w), y: rnd(h), r: rnd(2, 7), v: 0 }));
    return (t, dt) => {
      g.fillStyle = vgrad(g, h, [c[0], c[1]]); g.fillRect(0, 0, w, h);
      hills(g, w, h, h * 0.7, 30, 5, rgba(c[2], 0.5), 1); hills(g, w, h, h * 0.8, 24, 8, rgba(c[0], 0.85), 3);
      drawRain(g, drops, w, h, dt, 0.08, c[3]);
      for (const b of beads) {
        if (Math.random() < 0.002) b.v = rnd(40, 160);
        b.y += b.v * dt; b.v *= 0.985;
        if (b.y > h + 10) { b.y = -10; b.x = rnd(w); }
        const gr = g.createRadialGradient(b.x - b.r / 3, b.y - b.r / 3, 0, b.x, b.y, b.r);
        gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,.05)');
        g.fillStyle = gr; g.beginPath(); g.arc(b.x, b.y, b.r, 0, TAU); g.fill();
      }
    };
  },
  snow(g, w, h, c) {
    const flakes = makeSnow(w, h, 380), stars = makeStars(w, h, 160);
    return (t, dt) => {
      g.fillStyle = vgrad(g, h, [c[0], c[1], c[2]]); g.fillRect(0, 0, w, h);
      drawStars(g, stars, t, 0.6);
      g.fillStyle = 'rgba(255,255,240,.9)'; g.beginPath(); g.arc(w * 0.8, h * 0.2, h * 0.05, 0, TAU); g.fill();
      hills(g, w, h, h * 0.72, 34, 4, '#dfe8f5', 2); hills(g, w, h, h * 0.82, 26, 7, '#f4f8ff', 5);
      drawSnow(g, flakes, w, h, t, dt);
    };
  },
  drive(g, w, h, c) {
    const stars = makeStars(w, h * 0.6, 200);
    return (t) => {
      const hz = h * 0.6;
      g.fillStyle = vgrad(g, hz, [c[0], c[1], c[2]]); g.fillRect(0, 0, w, hz);
      drawStars(g, stars, t, 0.8);
      const sr = h * 0.22, sx = w / 2, sy = hz - sr * 0.2;
      g.save(); g.beginPath(); g.arc(sx, sy, sr, 0, TAU); g.clip();
      g.fillStyle = vgrad(g, h, [c[3], c[3], c[2], c[2]]); g.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);
      g.fillStyle = c[1]; for (let i = 0; i < 7; i++) { const y = sy + ((i * sr * 0.15 + t * 12) % (sr * 1.05)); g.fillRect(sx - sr, y, sr * 2, 2 + (y - sy) * 0.05); }
      g.restore();
      g.fillStyle = '#0a0216'; g.fillRect(0, hz, w, h - hz);
      g.strokeStyle = c[4]; g.lineWidth = 2; g.shadowColor = c[4]; g.shadowBlur = 12;
      g.beginPath();
      for (let i = -24; i <= 24; i++) { g.moveTo(w / 2 + i * w * 0.012, hz); g.lineTo(w / 2 + i * w * 0.14, h); }
      const off = (t * 0.6) % 1;
      for (let i = 0; i < 20; i++) { const y = hz + (h - hz) * Math.pow((i + off) / 20, 2.2); g.moveTo(0, y); g.lineTo(w, y); }
      g.stroke(); g.shadowBlur = 0;
    };
  },
  aurora(g, w, h, c) {
    const stars = makeStars(w, h, 320);
    return (t) => {
      g.fillStyle = vgrad(g, h, [c[0], c[4]]); g.fillRect(0, 0, w, h);
      drawStars(g, stars, t);
      g.save(); g.globalCompositeOperation = 'lighter';
      for (let k = 0; k < 3; k++) {
        const col = c[1 + k];
        for (let x = 0; x < w; x += 6) {
          const y = h * (0.3 + k * 0.06) + Math.sin(x / w * 4 + t * 0.25 + k) * h * 0.08 + Math.sin(x / w * 11 - t * 0.4) * h * 0.02;
          const hh = h * (0.18 + 0.08 * Math.sin(x / w * 7 + t * 0.5 + k));
          const gr = g.createLinearGradient(0, y - hh, 0, y);
          gr.addColorStop(0, 'transparent'); gr.addColorStop(1, rgba(col, 0.09));
          g.fillStyle = gr; g.fillRect(x, y - hh, 7, hh);
        }
      }
      g.restore();
      hills(g, w, h, h * 0.82, h * 0.05, 6, '#02030a', 4);
    };
  },
  warp(g, w, h, c) {
    const st = Array.from({ length: 700 }, () => ({ x: rnd(-1, 1), y: rnd(-1, 1), z: rnd(0.05, 1) }));
    return (t, dt) => {
      g.fillStyle = rgba(c[0], 0.35); g.fillRect(0, 0, w, h);
      const cx = w / 2, cy = h / 2;
      for (const s of st) {
        const pz = s.z; s.z -= dt * 0.22;
        if (s.z <= 0.02) { s.x = rnd(-1, 1); s.y = rnd(-1, 1); s.z = 1; continue; }
        const x1 = cx + (s.x / pz) * w * 0.5, y1 = cy + (s.y / pz) * h * 0.5;
        const x2 = cx + (s.x / s.z) * w * 0.5, y2 = cy + (s.y / s.z) * h * 0.5;
        g.strokeStyle = rgba(s.z < 0.3 ? c[1] : c[2], 1 - s.z); g.lineWidth = (1 - s.z) * 2.5;
        g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
      }
    };
  },
  matrix(g, w, h, c) {
    const fs = 18, cols = Math.ceil(w / fs), ys = Array.from({ length: cols }, () => rnd(-h, 0));
    const glyphs = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿ0123456789<>{}[]=+*/';
    g.fillStyle = c[0]; g.fillRect(0, 0, w, h);
    let acc = 0;
    return (t, dt) => {
      acc += dt; if (acc < 1 / 20) return; acc = 0;
      g.fillStyle = rgba(c[0], 0.12); g.fillRect(0, 0, w, h);
      g.font = `${fs}px 'IBM Plex Mono', monospace`;
      for (let i = 0; i < cols; i++) {
        g.fillStyle = Math.random() < 0.04 ? '#e8ffe8' : c[1];
        g.fillText(glyphs[Math.floor(Math.random() * glyphs.length)], i * fs, ys[i]);
        ys[i] += fs; if (ys[i] > h && Math.random() > 0.975) ys[i] = 0;
      }
    };
  },
  ocean(g, w, h, c) {
    const sparkles = Array.from({ length: 90 }, () => ({ x: rnd(w), y: rnd(h * 0.5, h), p: rnd(TAU) }));
    return (t) => {
      g.fillStyle = vgrad(g, h, [c[4], c[3], c[2]]); g.fillRect(0, 0, w, h * 0.5);
      g.fillStyle = 'rgba(255,250,230,.85)'; g.beginPath(); g.arc(w * 0.7, h * 0.32, h * 0.07, 0, TAU); g.fill();
      for (let k = 0; k < 6; k++) {
        const base = h * (0.48 + k * 0.09);
        g.fillStyle = rgba(c[Math.min(2, k % 3)], 0.55 + k * 0.08);
        g.beginPath(); g.moveTo(0, h);
        for (let x = 0; x <= w; x += 10) g.lineTo(x, base + Math.sin(x / w * (6 + k) + t * (0.5 + k * 0.15)) * (8 + k * 4) + Math.sin(x / w * 17 - t * 0.9) * 3);
        g.lineTo(w, h); g.fill();
      }
      for (const s of sparkles) { const a = Math.max(0, Math.sin(t * 2 + s.p)); g.fillStyle = `rgba(255,255,255,${a * 0.6})`; g.fillRect(s.x, s.y, 3, 1.5); }
    };
  },
  fireflies(g, w, h, c) {
    const flies = Array.from({ length: 90 }, () => ({ x: rnd(w), y: rnd(h * 0.3, h), vx: rnd(-20, 20), vy: rnd(-15, 15), p: rnd(TAU) }));
    const trees = Array.from({ length: 34 }, (_, i) => ({ x: (i / 34) * w + rnd(-20, 20), hgt: rnd(0.35, 0.7) * h, wd: rnd(40, 90) }));
    return (t, dt) => {
      g.fillStyle = vgrad(g, h, [c[0], c[1]]); g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(255,255,230,.8)'; g.beginPath(); g.arc(w * 0.25, h * 0.18, h * 0.04, 0, TAU); g.fill();
      for (const tr of trees) { g.fillStyle = c[2]; g.beginPath(); g.moveTo(tr.x, h - tr.hgt); g.lineTo(tr.x - tr.wd, h); g.lineTo(tr.x + tr.wd, h); g.fill(); }
      for (const f of flies) {
        f.vx += rnd(-10, 10) * dt; f.vy += rnd(-10, 10) * dt; f.x += f.vx * dt; f.y += f.vy * dt;
        if (f.x < 0 || f.x > w) f.vx *= -1; if (f.y < h * 0.2 || f.y > h) f.vy *= -1;
        const a = 0.3 + 0.7 * Math.max(0, Math.sin(t * 1.6 + f.p));
        const gr = g.createRadialGradient(f.x, f.y, 0, f.x, f.y, 14);
        gr.addColorStop(0, rgba(c[3], a)); gr.addColorStop(1, rgba(c[3], 0));
        g.fillStyle = gr; g.beginPath(); g.arc(f.x, f.y, 14, 0, TAU); g.fill();
      }
    };
  },
  lava(g, w, h, c) {
    const blobs = Array.from({ length: 9 }, (_, i) => ({ x: rnd(w * 0.15, w * 0.85), y: rnd(h), r: rnd(h * 0.08, h * 0.2), v: rnd(15, 45) * (i % 2 ? 1 : -1), p: rnd(TAU), col: c[1 + (i % 3)] }));
    return (t, dt) => {
      g.fillStyle = vgrad(g, h, [c[0], c[4]]); g.fillRect(0, 0, w, h);
      g.save(); g.filter = 'blur(40px)';
      for (const b of blobs) {
        b.y += b.v * dt; if (b.y < -b.r) b.v = Math.abs(b.v); if (b.y > h + b.r) b.v = -Math.abs(b.v);
        g.fillStyle = b.col; g.beginPath(); g.arc(b.x + Math.sin(t * 0.3 + b.p) * 60, b.y, b.r, 0, TAU); g.fill();
      }
      g.restore();
    };
  },
  plexus(g, w, h, c) {
    const pts = Array.from({ length: 110 }, () => ({ x: rnd(w), y: rnd(h), vx: rnd(-25, 25), vy: rnd(-25, 25) }));
    return (t, dt) => {
      g.fillStyle = vgrad(g, h, [c[0], c[4]]); g.fillRect(0, 0, w, h);
      const R = Math.min(w, h) * 0.16;
      for (const p of pts) { p.x += p.vx * dt; p.y += p.vy * dt; if (p.x < 0 || p.x > w) p.vx *= -1; if (p.y < 0 || p.y > h) p.vy *= -1; }
      g.lineWidth = 1;
      for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
        const a = pts[i], b = pts[j], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < R) { g.strokeStyle = rgba(c[3], 0.35 * (1 - d / R)); g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); }
      }
      for (const p of pts) { g.fillStyle = c[2]; g.beginPath(); g.arc(p.x, p.y, 2.2, 0, TAU); g.fill(); }
    };
  },

  /** Follows the real weather: sky by time of day, then sun, clouds, rain, snow, fog or storm. */
  weather(g, w, h, c, ctx) {
    const stars = makeStars(w, h, 220), clouds = makeClouds(w, h, 9), drops = makeRain(w, h, 520), drizzle = makeRain(w, h, 200, 0.6), flakes = makeSnow(w, h, 420);
    let flash = 0;
    return (t, dt) => {
      const wx = ctx.weather || { kind: 'clear', isDay: true, wind: 8 };
      const day = wx.isDay !== false;
      const kind = wx.kind;
      const overcast = kind === 'cloudy' && wx.code === 3;
      const grey = overcast || kind === 'rain' || kind === 'storm' || kind === 'drizzle' || kind === 'fog' || kind === 'snow';
      const sky = day ? (grey ? ['#5b6676', '#8d98a6', '#b7c0c9'] : kind === 'cloudy' ? ['#5f88b8', '#9cbad8', '#d8e4ef'] : ['#2e7bd6', '#6fb0ef', '#cfe7fb'])
        : (grey ? ['#0d1118', '#1b2230', '#2a3242'] : ['#050915', '#111a36', '#28305a']);
      g.fillStyle = vgrad(g, h, sky); g.fillRect(0, 0, w, h);
      if (!day && !grey) drawStars(g, stars, t, kind === 'cloudy' ? 0.4 : 1);
      if (kind === 'clear' || (kind === 'cloudy' && !overcast)) {
        const x = w * 0.75, y = h * 0.22, r = h * 0.07;
        if (day) {
          g.save(); g.translate(x, y); g.rotate(t * 0.05);
          for (let i = 0; i < 12; i++) { g.rotate(TAU / 12); g.fillStyle = 'rgba(255,240,180,.08)'; g.beginPath(); g.moveTo(0, 0); g.lineTo(w, -40); g.lineTo(w, 40); g.fill(); }
          g.restore();
          const gr = g.createRadialGradient(x, y, 0, x, y, r * 4); gr.addColorStop(0, 'rgba(255,245,200,.9)'); gr.addColorStop(0.25, 'rgba(255,230,150,.4)'); gr.addColorStop(1, 'rgba(255,230,150,0)');
          g.fillStyle = gr; g.beginPath(); g.arc(x, y, r * 4, 0, TAU); g.fill();
        } else { g.fillStyle = 'rgba(245,245,230,.92)'; g.beginPath(); g.arc(x, y, r * 0.7, 0, TAU); g.fill(); g.fillStyle = sky[0]; g.beginPath(); g.arc(x + r * 0.3, y - r * 0.15, r * 0.65, 0, TAU); g.fill(); }
      }
      hills(g, w, h, h * 0.74, 28, 4, day ? rgba(c[2] || '#3a6b4a', grey ? 0.55 : 0.85) : '#0b0f18', 2);
      hills(g, w, h, h * 0.84, 22, 7, day ? rgba(c[3] || '#244a33', grey ? 0.7 : 1) : '#05070c', 5);
      if (kind !== 'clear') drawClouds(g, clouds, w, dt * (1 + (wx.wind || 8) / 10), day ? (grey ? '#9aa3ad' : '#ffffff') : '#2a3140', overcast ? 0.8 : kind === 'cloudy' ? 0.55 : 0.4);
      if (kind === 'rain' || kind === 'storm') drawRain(g, drops, w, h, dt, Math.min(0.4, (wx.wind || 10) / 60));
      if (kind === 'drizzle') drawRain(g, drizzle, w, h, dt * 0.7, 0.05);
      if (kind === 'snow') drawSnow(g, flakes, w, h, t, dt, (wx.wind || 8));
      if (kind === 'fog') for (let i = 0; i < 4; i++) { const y = h * (0.45 + i * 0.12) + Math.sin(t * 0.2 + i) * 10; const gr = g.createLinearGradient(0, y - 60, 0, y + 60); gr.addColorStop(0, 'rgba(220,225,230,0)'); gr.addColorStop(0.5, 'rgba(220,225,230,.45)'); gr.addColorStop(1, 'rgba(220,225,230,0)'); g.fillStyle = gr; g.fillRect(0, y - 60, w, 120); }
      if (kind === 'storm') {
        if (flash <= 0 && Math.random() < dt * 0.25) flash = 0.35;
        if (flash > 0) { g.fillStyle = `rgba(230,235,255,${flash})`; g.fillRect(0, 0, w, h); flash -= dt; }
      }
    };
  },
  // Low Earth orbit: the planet's limb with its blue atmosphere, city lights
  // on the night side, slow cloud bands, a passing station and stars.
  orbit(g, w, h, c) {
    const stars = makeStars(w, h * 1.4, 420);
    const R = w * 1.25, cx = w * 0.5, cy = h + R * 0.78;
    const lights = Array.from({ length: 260 }, () => ({ a: rnd(-0.55, 0.15), d: rnd(0.0, 0.08), s: rnd(0.6, 1.8) }));
    const bands = Array.from({ length: 9 }, () => ({ a: rnd(-0.6, 0.6), d: rnd(0.01, 0.1), l: rnd(0.05, 0.16), v: rnd(0.002, 0.006) }));
    return (t) => {
      g.fillStyle = c[0]; g.fillRect(0, 0, w, h);
      drawStars(g, stars, t * 0.3, 0.9);
      const rot = t * 0.004;
      // planet body
      const body = g.createRadialGradient(cx - R * 0.3, cy - R * 0.9, R * 0.1, cx, cy, R);
      body.addColorStop(0, '#2b6cb0'); body.addColorStop(0.55, '#0d2a5a'); body.addColorStop(1, '#030914');
      g.fillStyle = body; g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.fill();
      g.save(); g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.clip();
      // cloud bands drift with the rotation
      g.globalAlpha = 0.18;
      for (const b of bands) {
        const a = -Math.PI / 2 + b.a + ((rot * b.v * 160) % 1.2) - 0.6;
        g.strokeStyle = '#ffffff'; g.lineWidth = R * 0.02;
        g.beginPath(); g.arc(cx, cy, R * (1 - b.d), a, a + b.l); g.stroke();
      }
      g.globalAlpha = 1;
      // night side city lights
      for (const p of lights) {
        const a = -Math.PI / 2 + p.a - (rot % 0.3);
        const x = cx + Math.cos(a) * R * (1 - p.d), y = cy + Math.sin(a) * R * (1 - p.d);
        g.fillStyle = `rgba(255,205,120,${0.35 + 0.35 * Math.sin(t * p.s + p.a * 9) ** 2})`;
        g.fillRect(x, y, 1.6, 1.6);
      }
      g.restore();
      // atmosphere glow on the limb
      const glow = g.createRadialGradient(cx, cy, R * 0.985, cx, cy, R * 1.04);
      glow.addColorStop(0, 'rgba(120,190,255,.0)'); glow.addColorStop(0.3, rgba(c[2], 0.85)); glow.addColorStop(1, 'rgba(60,120,255,0)');
      g.fillStyle = glow; g.beginPath(); g.arc(cx, cy, R * 1.04, 0, TAU); g.fill();
      // a station crossing the sky every 40 s
      const k = (t % 40) / 40;
      const sx = -60 + k * (w + 120), sy = h * 0.22 + Math.sin(k * Math.PI) * -h * 0.06;
      g.fillStyle = '#e8eefc'; g.fillRect(sx - 3, sy - 1.5, 6, 3);
      g.fillStyle = rgba(c[3], 0.9); g.fillRect(sx - 14, sy - 4, 8, 8); g.fillRect(sx + 6, sy - 4, 8, 8);
      g.fillStyle = `rgba(255,80,60,${0.5 + 0.5 * Math.sin(t * 6)})`; g.fillRect(sx + 2, sy - 3, 2, 2);
    };
  },
};

export const SCENE_IDS = Object.keys(SCENES);

/** Starts a scene on a canvas. Returns {stop, setWeather}. */
export function runScene(canvas, id, colors, opts = {}) {
  const g = canvas.getContext('2d');
  const ctx = { weather: opts.weather || null };
  let w = 0, h = 0, frame = null;
  const setup = () => {
    w = canvas.width = Math.round(canvas.clientWidth * (opts.scale || 1));
    h = canvas.height = Math.round(canvas.clientHeight * (opts.scale || 1));
    frame = (SCENES[id] || SCENES.weather)(g, w, h, colors, ctx);
  };
  setup();
  let last = performance.now(), start = last, raf = 0, paused = false;
  const fps = opts.fps || 30;
  const loop = (now) => {
    raf = requestAnimationFrame(loop);
    if (paused || now - last < 1000 / fps - 2) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    frame((now - start) / 1000, dt, ctx);
  };
  raf = requestAnimationFrame(loop);
  const ro = new ResizeObserver(() => setup());
  ro.observe(canvas);
  return {
    stop() { cancelAnimationFrame(raf); ro.disconnect(); },
    pause(p) { paused = p; },
    setWeather(wx) { ctx.weather = wx; },
  };
}

const thumbs = new Map();
/** A still frame of a scene, for tiles and cards. */
export function sceneThumb(id, colors, w = 480, h = 270, weather = null) {
  const key = `${id}|${colors.join()}|${w}x${h}|${weather?.kind || ''}${weather?.isDay ?? ''}`;
  if (thumbs.has(key)) return thumbs.get(key);
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d');
  const ctx = { weather };
  const frame = (SCENES[id] || SCENES.weather)(g, w, h, colors, ctx);
  for (let i = 0; i < 40; i++) frame(2 + i / 30, 1 / 30, ctx);
  const url = cv.toDataURL('image/jpeg', 0.85);
  thumbs.set(key, url);
  return url;
}
