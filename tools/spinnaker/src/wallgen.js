// Procedural wallpapers: every theme can draw its own original artwork at any
// resolution (8K included), so no photo is needed offline.
// draw(theme, w, h) -> canvas

const TAU = Math.PI * 2;

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}
const hash = (str) => [...str].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

function hexA(hex, a) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h.slice(0, 6), 16);
  return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`;
}

function lin(g, x0, y0, x1, y1, stops) {
  const gr = g.createLinearGradient(x0, y0, x1, y1);
  stops.forEach((c, i) => gr.addColorStop(i / (stops.length - 1), c));
  return gr;
}

function fill(g, w, h, style) { g.fillStyle = style; g.fillRect(0, 0, w, h); }

function grain(g, w, h, amt = 0.05, r = Math.random) {
  const n = 512;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const x = c.getContext('2d');
  const id = x.createImageData(n, n);
  for (let i = 0; i < id.data.length; i += 4) {
    const v = r() * 255;
    id.data[i] = id.data[i + 1] = id.data[i + 2] = v;
    id.data[i + 3] = 255 * amt;
  }
  x.putImageData(id, 0, 0);
  g.save();
  g.globalCompositeOperation = 'overlay';
  g.fillStyle = g.createPattern(c, 'repeat');
  g.fillRect(0, 0, w, h);
  g.restore();
}

function blob(g, x, y, r, color, blur) {
  g.save();
  g.filter = `blur(${blur}px)`;
  g.fillStyle = color;
  g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  g.restore();
}

function ridge(g, w, h, base, amp, freq, color, r, jag = 0) {
  g.fillStyle = color;
  g.beginPath(); g.moveTo(0, h);
  const ph = r() * 10, ph2 = r() * 10;
  for (let x = 0; x <= w; x += w / 240) {
    const t = x / w;
    let y = base + Math.sin(t * freq + ph) * amp + Math.sin(t * freq * 2.7 + ph2) * amp * 0.35;
    if (jag) y += (r() - 0.5) * jag;
    g.lineTo(x, y);
  }
  g.lineTo(w, h); g.closePath(); g.fill();
}

function stars(g, w, h, n, r, color = '#fff', maxY = 1) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = hexA(color, 0.3 + r() * 0.7);
    const s = r() * 1.6 + 0.3;
    g.fillRect(r() * w, r() * h * maxY, s * (w / 1920), s * (w / 1920));
  }
}

function sparkle(g, x, y, s, color) {
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(x, y - s); g.quadraticCurveTo(x, y, x + s, y); g.quadraticCurveTo(x, y, x, y + s);
  g.quadraticCurveTo(x, y, x - s, y); g.quadraticCurveTo(x, y, x, y - s); g.fill();
}

// ------------------------------------------------------------- generators
const G = {
  mesh(g, w, h, c, r, k) {
    fill(g, w, h, lin(g, 0, 0, w, h, [c[0], c[c.length - 1]]));
    for (let i = 0; i < 9; i++) blob(g, r() * w, r() * h, (0.18 + r() * 0.3) * w, hexA(c[1 + (i % (c.length - 1))], 0.75), 120 * k);
    blob(g, w * 0.7, h * 0.35, w * 0.22, hexA(c[2], 0.6), 160 * k);
    grain(g, w, h, 0.05, r);
  },
  minimal(g, w, h, c, r, k) {
    fill(g, w, h, lin(g, 0, 0, 0, h, [c[0], c[1]]));
    g.strokeStyle = hexA(c[3], 0.18); g.lineWidth = 2 * k;
    g.beginPath(); g.arc(w * 0.72, h * 0.5, h * 0.32, 0, TAU); g.stroke();
    g.fillStyle = hexA(c[2], 0.5);
    g.beginPath(); g.arc(w * 0.72, h * 0.5, h * 0.2, 0, TAU); g.fill();
    g.fillStyle = hexA(c[3], 0.25); g.fillRect(w * 0.12, h * 0.78, w * 0.25, 2 * k);
    grain(g, w, h, 0.04, r);
  },
  linear(g, w, h, c, r, k) {
    fill(g, w, h, c[0]);
    const gr = g.createRadialGradient(w * 0.5, -h * 0.2, 0, w * 0.5, -h * 0.2, h * 1.1);
    gr.addColorStop(0, hexA(c[2], 0.55)); gr.addColorStop(0.45, hexA(c[1], 0.2)); gr.addColorStop(1, 'transparent');
    fill(g, w, h, gr);
    g.strokeStyle = 'rgba(255,255,255,.035)'; g.lineWidth = 1 * k;
    const s = 64 * k;
    for (let x = 0; x < w; x += s) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let y = 0; y < h; y += s) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    g.strokeStyle = hexA(c[2], 0.6); g.lineWidth = 1.5 * k;
    g.beginPath(); g.moveTo(w * 0.2, h); g.bezierCurveTo(w * 0.4, h * 0.55, w * 0.6, h * 0.55, w * 0.8, h); g.stroke();
    grain(g, w, h, 0.04, r);
  },
  city(g, w, h, c, r, k) {
    fill(g, w, h, lin(g, 0, 0, 0, h, [c[0], c[3], c[1]]));
    blob(g, w * 0.5, h * 0.75, w * 0.4, hexA(c[1], 0.55), 140 * k);
    for (let layer = 0; layer < 3; layer++) {
      const shade = ['#1b1035', '#120a26', '#07050f'][layer];
      let x = -20 * k;
      while (x < w) {
        const bw = (40 + r() * 120) * k * (1 + layer * 0.3);
        const bh = h * (0.25 + r() * 0.45) * (1 - layer * 0.18);
        g.fillStyle = shade; g.fillRect(x, h - bh, bw, bh);
        for (let wy = h - bh + 12 * k; wy < h - 10 * k; wy += 14 * k) {
          for (let wx = x + 6 * k; wx < x + bw - 8 * k; wx += 12 * k) {
            if (r() < 0.25) { g.fillStyle = hexA(r() < 0.5 ? c[2] : c[4], 0.25 + layer * 0.25); g.fillRect(wx, wy, 5 * k, 7 * k); }
          }
        }
        if (layer === 2 && r() < 0.3) { g.fillStyle = c[r() < 0.5 ? 1 : 2]; g.shadowColor = g.fillStyle; g.shadowBlur = 25 * k; g.fillRect(x + bw * 0.2, h - bh + 20 * k, bw * 0.6, 6 * k); g.shadowBlur = 0; }
        x += bw + 4 * k;
      }
    }
    g.strokeStyle = 'rgba(180,200,255,.18)'; g.lineWidth = 1 * k;
    for (let i = 0; i < 380; i++) { const x = r() * w, y = r() * h; g.beginPath(); g.moveTo(x, y); g.lineTo(x - 8 * k, y + 40 * k); g.stroke(); }
    grain(g, w, h, 0.06, r);
  },
  synth(g, w, h, c, r, k, t) {
    const hz = h * 0.62;
    fill(g, w, h, lin(g, 0, 0, 0, hz, [c[0], c[1], c[2]]));
    stars(g, w, h, 260, r, '#ffffff', 0.5);
    const sr = h * 0.24, sx = w / 2, sy = hz - sr * 0.15;
    g.save(); g.beginPath(); g.arc(sx, sy, sr, 0, TAU); g.clip();
    fill(g, w, h, lin(g, 0, sy - sr, 0, sy + sr, [c[3], c[2]]));
    g.fillStyle = c[1];
    for (let i = 0; i < 7; i++) { const y = sy + i * sr * 0.14; g.fillRect(sx - sr, y, sr * 2, sr * 0.03 + i * sr * 0.012); }
    g.restore();
    ridge(g, w, h, hz - h * 0.04, h * 0.05, 9, '#140724', r, 30 * k);
    g.fillStyle = '#0a0216'; g.fillRect(0, hz, w, h - hz);
    g.strokeStyle = t.wall.grid || c[4]; g.lineWidth = 2 * k; g.shadowColor = g.strokeStyle; g.shadowBlur = 12 * k;
    for (let i = -24; i <= 24; i++) { g.beginPath(); g.moveTo(w / 2 + i * w * 0.012, hz); g.lineTo(w / 2 + i * w * 0.12, h); g.stroke(); }
    for (let i = 1; i < 18; i++) { const y = hz + (h - hz) * Math.pow(i / 18, 2.1); g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    g.shadowBlur = 0;
  },
  bauhaus(g, w, h, c, r, k) {
    fill(g, w, h, c[0]);
    const cols = 6, rows = 4, s = Math.min(w / cols, h / rows);
    const ox = (w - s * cols) / 2, oy = (h - s * rows) / 2;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const x = ox + i * s, y = oy + j * s, col = c[1 + Math.floor(r() * 4)], kind = Math.floor(r() * 6);
      g.fillStyle = col;
      if (kind === 0) { g.beginPath(); g.arc(x + s / 2, y + s / 2, s * 0.42, 0, TAU); g.fill(); }
      else if (kind === 1) { g.beginPath(); g.arc(x + (r() < .5 ? 0 : s), y + s / 2, s / 2, 0, TAU); g.save(); g.rect(x, y, s, s); g.clip(); g.fill(); g.restore(); }
      else if (kind === 2) { g.beginPath(); g.moveTo(x, y + s); g.lineTo(x + s, y + s); g.lineTo(x + (r() < .5 ? 0 : s), y); g.fill(); }
      else if (kind === 3) { g.fillRect(x, y, s, s / 2); }
      else if (kind === 4) { g.save(); g.beginPath(); g.rect(x, y, s, s); g.clip(); g.beginPath(); g.arc(x, y, s, 0, TAU); g.fill(); g.restore(); }
    }
    grain(g, w, h, 0.07, r);
  },
  memphis(g, w, h, c, r, k) {
    fill(g, w, h, c[0]);
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (let i = 0; i < 70; i++) {
      const x = r() * w, y = r() * h, s = (20 + r() * 60) * k, col = c[1 + Math.floor(r() * (c.length - 1))];
      g.fillStyle = g.strokeStyle = col; g.lineWidth = 6 * k;
      const kind = i % 6;
      if (kind === 0) { g.beginPath(); for (let j = 0; j < 6; j++) g.lineTo(x + j * s * 0.4, y + (j % 2 ? s * 0.3 : 0)); g.stroke(); }
      else if (kind === 1) { g.beginPath(); g.arc(x, y, s * 0.5, 0, TAU); g.fill(); }
      else if (kind === 2) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + s, y + s * 0.2); g.lineTo(x + s * 0.3, y + s); g.closePath(); g.stroke(); }
      else if (kind === 3) { for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) { g.beginPath(); g.arc(x + a * 14 * k, y + b * 14 * k, 3.5 * k, 0, TAU); g.fill(); } }
      else if (kind === 4) { g.beginPath(); for (let j = 0; j < 30; j++) g.lineTo(x + j * s / 12, y + Math.sin(j * 0.8) * s * 0.2); g.stroke(); }
      else { g.save(); g.translate(x, y); g.rotate(r() * TAU); g.fillRect(-s / 2, -s / 8, s, s / 4); g.restore(); }
    }
  },
  bento(g, w, h, c, r, k) {
    fill(g, w, h, c[0]);
    const gap = 18 * k, cols = 8, rows = 5, cw = (w - gap * (cols + 1)) / cols, ch = (h - gap * (rows + 1)) / rows;
    const used = new Set();
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      if (used.has(`${i},${j}`)) continue;
      let sw = r() < 0.3 && i < cols - 1 ? 2 : 1, sh = r() < 0.3 && j < rows - 1 ? 2 : 1;
      for (let a = 0; a < sw; a++) for (let b = 0; b < sh; b++) if (used.has(`${i + a},${j + b}`)) { sw = 1; sh = 1; }
      for (let a = 0; a < sw; a++) for (let b = 0; b < sh; b++) used.add(`${i + a},${j + b}`);
      const x = gap + i * (cw + gap), y = gap + j * (ch + gap), ww = sw * cw + (sw - 1) * gap, hh = sh * ch + (sh - 1) * gap;
      const accent = r() < 0.22;
      g.fillStyle = accent ? c[2 + Math.floor(r() * 4)] : c[1];
      g.beginPath(); g.roundRect(x, y, ww, hh, 22 * k); g.fill();
      if (!accent) { g.fillStyle = 'rgba(255,255,255,.06)'; g.beginPath(); g.roundRect(x + 18 * k, y + 18 * k, ww * 0.4, 10 * k, 5 * k); g.fill(); }
    }
  },
  circuit(g, w, h, c, r, k) {
    fill(g, w, h, lin(g, 0, 0, w, h, [c[0], c[3]]));
    const s = 40 * k;
    g.lineWidth = 2 * k;
    for (let i = 0; i < 260; i++) {
      let x = Math.round(r() * w / s) * s, y = Math.round(r() * h / s) * s;
      const col = r() < 0.7 ? c[1] : c[2];
      g.strokeStyle = hexA(col, 0.25 + r() * 0.5); g.shadowColor = col; g.shadowBlur = 8 * k;
      g.beginPath(); g.moveTo(x, y);
      for (let j = 0; j < 4 + r() * 6; j++) {
        const d = Math.floor(r() * 4);
        x += d === 0 ? s : d === 1 ? -s : 0; y += d === 2 ? s : d === 3 ? -s : 0;
        if (r() < 0.3) { x += s; y += s; }
        g.lineTo(x, y);
      }
      g.stroke();
      g.fillStyle = col; g.beginPath(); g.arc(x, y, 4 * k, 0, TAU); g.fill();
    }
    g.shadowBlur = 0;
    grain(g, w, h, 0.05, r);
  },
  blobs(g, w, h, c, r, k) {
    fill(g, w, h, c[0]);
    for (let i = 0; i < 14; i++) {
      const x = r() * w, y = r() * h, rad = (60 + r() * 200) * k, col = c[1 + (i % (c.length - 1))];
      const gr = g.createRadialGradient(x - rad * 0.35, y - rad * 0.35, rad * 0.1, x, y, rad);
      gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.25, col); gr.addColorStop(1, hexA(col, 0.9));
      g.shadowColor = 'rgba(80,60,120,.25)'; g.shadowBlur = 50 * k; g.shadowOffsetY = 25 * k;
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, TAU); g.fill();
    }
    g.shadowColor = 'transparent';
  },
  surreal(g, w, h, c, r, k) {
    const hz = h * 0.66;
    fill(g, w, h, lin(g, 0, 0, 0, hz, [c[0], c[1]]));
    blob(g, w * 0.3, h * 0.2, w * 0.15, 'rgba(255,255,255,.6)', 60 * k);
    g.fillStyle = '#fff6e8'; g.beginPath(); g.arc(w * 0.78, h * 0.22, h * 0.07, 0, TAU); g.fill();
    const s = 70 * k;
    for (let j = 0; j < 14; j++) {
      const y0 = hz + (h - hz) * Math.pow(j / 14, 1.8), y1 = hz + (h - hz) * Math.pow((j + 1) / 14, 1.8);
      for (let i = -30; i < 30; i++) {
        const f0 = 0.15 + 0.85 * (j / 14), f1 = 0.15 + 0.85 * ((j + 1) / 14);
        g.fillStyle = (i + j) % 2 ? c[3] : c[2];
        g.beginPath(); g.moveTo(w / 2 + i * s * f0, y0); g.lineTo(w / 2 + (i + 1) * s * f0, y0); g.lineTo(w / 2 + (i + 1) * s * f1, y1); g.lineTo(w / 2 + i * s * f1, y1); g.fill();
      }
    }
    // arch door and floating spheres
    g.fillStyle = c[4]; const dw = w * 0.07, dh = h * 0.3, dx = w * 0.62;
    g.beginPath(); g.moveTo(dx, hz + 10 * k); g.lineTo(dx, hz - dh + dw / 2); g.arc(dx + dw / 2, hz - dh + dw / 2, dw / 2, Math.PI, 0); g.lineTo(dx + dw, hz + 10 * k); g.fill();
    g.fillStyle = lin(g, 0, hz - dh, 0, hz, [c[0], c[1]]); g.beginPath(); g.moveTo(dx + dw * 0.18, hz); g.lineTo(dx + dw * 0.18, hz - dh * 0.8 + dw * 0.32); g.arc(dx + dw / 2, hz - dh * 0.8 + dw * 0.32, dw * 0.32, Math.PI, 0); g.lineTo(dx + dw * 0.82, hz); g.fill();
    for (let i = 0; i < 5; i++) {
      const x = w * (0.15 + r() * 0.4), y = h * (0.25 + r() * 0.3), rad = (20 + r() * 60) * k;
      const gr = g.createRadialGradient(x - rad / 3, y - rad / 3, 2, x, y, rad); gr.addColorStop(0, '#fff'); gr.addColorStop(1, c[3]);
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, TAU); g.fill();
      g.fillStyle = 'rgba(44,30,59,.18)'; g.beginPath(); g.ellipse(x, hz + (h - hz) * 0.3, rad, rad * 0.18, 0, 0, TAU); g.fill();
    }
  },
  collage(g, w, h, c, r, k) {
    fill(g, w, h, c[0]); grain(g, w, h, 0.1, r);
    for (let i = 0; i < 22; i++) {
      g.save(); g.translate(r() * w, r() * h); g.rotate((r() - 0.5) * 0.5);
      const pw = (160 + r() * 380) * k, ph = (120 + r() * 300) * k;
      g.shadowColor = 'rgba(0,0,0,.18)'; g.shadowBlur = 14 * k; g.shadowOffsetY = 6 * k;
      g.fillStyle = c[1 + Math.floor(r() * 3)]; g.beginPath(); g.moveTo(-pw / 2, -ph / 2);
      for (let x = -pw / 2; x < pw / 2; x += 12 * k) g.lineTo(x, -ph / 2 + (r() - 0.5) * 6 * k);
      g.lineTo(pw / 2, ph / 2); g.lineTo(-pw / 2, ph / 2); g.closePath(); g.fill();
      g.shadowColor = 'transparent';
      if (r() < 0.5) { g.strokeStyle = 'rgba(43,38,34,.18)'; g.lineWidth = 1 * k; for (let y = -ph / 2 + 24 * k; y < ph / 2; y += 22 * k) { g.beginPath(); g.moveTo(-pw / 2 + 10 * k, y); g.lineTo(pw / 2 - 10 * k, y); g.stroke(); } }
      g.fillStyle = 'rgba(255,250,230,.6)'; g.fillRect(-40 * k, -ph / 2 - 14 * k, 80 * k, 26 * k);
      g.restore();
    }
    g.strokeStyle = c[4]; g.lineWidth = 4 * k; g.lineCap = 'round';
    for (let i = 0; i < 6; i++) { const x = r() * w, y = r() * h; g.beginPath(); for (let j = 0; j < 5; j++) { const a = j * TAU * 2 / 5 - Math.PI / 2; g.lineTo(x + Math.cos(a) * 30 * k, y + Math.sin(a) * 30 * k); } g.closePath(); g.stroke(); }
  },
  pixel(g, w, h, c, r) {
    const pw = 320, ph = Math.round(320 * h / w);
    const cv = document.createElement('canvas'); cv.width = pw; cv.height = ph;
    const x = cv.getContext('2d');
    const bands = [c[0], c[1], c[2], c[3]];
    bands.forEach((b, i) => { x.fillStyle = b; x.fillRect(0, Math.floor(i * ph * 0.16), pw, Math.ceil(ph * 0.16) + 1); });
    x.fillStyle = c[3]; x.fillRect(0, ph * 0.64, pw, ph);
    for (let i = 0; i < 60; i++) { x.fillStyle = c[8]; x.fillRect(Math.floor(r() * pw), Math.floor(r() * ph * 0.4), 1, 1); }
    x.fillStyle = c[7]; x.beginPath(); x.arc(pw * 0.78, ph * 0.22, 12, 0, TAU); x.fill();
    const mtn = (base, amp, col, step) => { x.fillStyle = col; let y = base; for (let i = 0; i < pw; i += step) { y += Math.round((r() - 0.5) * amp); y = Math.max(base - amp * 3, Math.min(base + amp, y)); x.fillRect(i, y, step, ph); } };
    mtn(ph * 0.5, 6, c[2], 4); mtn(ph * 0.62, 5, c[6], 3); mtn(ph * 0.74, 3, c[5], 2);
    for (let i = 0; i < 26; i++) { const tx = Math.floor(r() * pw), ty = Math.floor(ph * (0.75 + r() * 0.2)); x.fillStyle = c[6]; x.fillRect(tx - 2, ty - 6, 5, 6); x.fillRect(tx - 1, ty - 9, 3, 3); x.fillStyle = c[0]; x.fillRect(tx, ty, 1, 3); }
    g.imageSmoothingEnabled = false; g.drawImage(cv, 0, 0, w, h);
  },
  y2k(g, w, h, c, r, k) {
    fill(g, w, h, lin(g, 0, 0, w, h, ['#e9efff', c[0], '#f6e9ff']));
    g.strokeStyle = 'rgba(80,90,180,.12)'; g.lineWidth = 1 * k;
    for (let x = 0; x < w; x += 48 * k) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let y = 0; y < h; y += 48 * k) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    for (let i = 0; i < 7; i++) {
      const x = r() * w, y = r() * h, rad = (90 + r() * 200) * k;
      const gr = g.createLinearGradient(x - rad, y - rad, x + rad, y + rad);
      ['#ffffff', '#b9c3d6', c[1], '#f0f4ff', c[2], '#8e99b3', '#ffffff'].forEach((s, j, a) => gr.addColorStop(j / (a.length - 1), s));
      g.fillStyle = gr; g.beginPath();
      for (let a = 0; a <= TAU + 0.01; a += TAU / 60) { const rr = rad * (1 + 0.18 * Math.sin(a * 3 + i)); g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
      g.fill();
    }
    for (let i = 0; i < 40; i++) sparkle(g, r() * w, r() * h, (8 + r() * 26) * k, r() < 0.5 ? '#ffffff' : c[1 + Math.floor(r() * 3)]);
  },
  soft(g, w, h, c, r, k) {
    fill(g, w, h, c[0]);
    for (let i = 0; i < 5; i++) {
      const x = w * (0.15 + i * 0.18), y = h * (0.35 + (i % 2) * 0.3), rad = (70 + r() * 90) * k;
      g.shadowColor = 'rgba(163,177,198,.7)'; g.shadowBlur = 40 * k; g.shadowOffsetX = g.shadowOffsetY = 18 * k;
      g.fillStyle = c[0]; g.beginPath(); g.arc(x, y, rad, 0, TAU); g.fill();
      g.shadowColor = 'rgba(255,255,255,.9)'; g.shadowOffsetX = g.shadowOffsetY = -18 * k;
      g.beginPath(); g.arc(x, y, rad, 0, TAU); g.fill();
    }
    g.shadowColor = 'transparent';
  },
  editorial(g, w, h, c, r, k) {
    fill(g, w, h, c[0]); grain(g, w, h, 0.06, r);
    g.fillStyle = c[1]; g.font = `700 ${h * 0.95}px 'Playfair Display Variable', serif`; g.textBaseline = 'alphabetic';
    g.fillText('S', w * 0.52, h * 0.92);
    g.fillStyle = c[2]; g.fillRect(w * 0.08, h * 0.12, w * 0.07, 6 * k);
    g.strokeStyle = hexA(c[1], 0.8); g.lineWidth = 1.5 * k;
    for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(w * 0.08, h * (0.22 + i * 0.012)); g.lineTo(w * 0.36, h * (0.22 + i * 0.012)); g.stroke(); }
    g.font = `italic 400 ${44 * k}px 'Playfair Display Variable', serif`; g.fillText('Issue N°1', w * 0.08, h * 0.34);
    g.font = `500 ${15 * k}px 'Inter Variable', sans-serif`; g.fillText('THE  QUIET  DESK  ·  VOLUME  XII', w * 0.08, h * 0.39);
    g.fillRect(w * 0.08, h * 0.86, w * 0.84, 2 * k);
  },
  maximal(g, w, h, c, r, k) {
    fill(g, w, h, c[0]);
    const s = 90 * k;
    for (let y = 0; y < h + s; y += s) for (let x = 0; x < w + s; x += s) {
      const col = c[1 + Math.floor(r() * (c.length - 1))];
      g.fillStyle = col; const kind = Math.floor(r() * 5);
      if (kind === 0) { for (let p = 0; p < 8; p++) { g.beginPath(); g.ellipse(x + Math.cos(p * TAU / 8) * s * 0.22, y + Math.sin(p * TAU / 8) * s * 0.22, s * 0.16, s * 0.08, p * TAU / 8, 0, TAU); g.fill(); } g.fillStyle = c[0]; g.beginPath(); g.arc(x, y, s * 0.1, 0, TAU); g.fill(); }
      else if (kind === 1) { for (let q = 0; q < 4; q++) { g.fillStyle = q % 2 ? col : c[6]; g.beginPath(); g.arc(x, y, s * (0.45 - q * 0.1), 0, TAU); g.fill(); } }
      else if (kind === 2) { g.fillRect(x - s / 2, y - s / 2, s, s); g.fillStyle = c[6]; for (let q = 0; q < 4; q++) g.fillRect(x - s / 2, y - s / 2 + q * s / 4, s, s / 10); }
      else if (kind === 3) { g.beginPath(); g.moveTo(x - s / 2, y + s / 2); g.lineTo(x, y - s / 2); g.lineTo(x + s / 2, y + s / 2); g.fill(); }
    }
    grain(g, w, h, 0.05, r);
  },
  swiss(g, w, h, c, r, k) {
    fill(g, w, h, c[0]);
    g.fillStyle = c[1]; g.beginPath(); g.arc(w * 0.68, h * 0.42, h * 0.3, 0, TAU); g.fill();
    g.save(); g.translate(w * 0.5, h * 0.5); g.rotate(-0.38); g.fillStyle = c[2]; g.fillRect(-w, -h * 0.03, w * 2, h * 0.06); g.restore();
    g.strokeStyle = hexA(c[2], 0.15); g.lineWidth = 1 * k;
    for (let i = 1; i < 12; i++) { g.beginPath(); g.moveTo(w * i / 12, 0); g.lineTo(w * i / 12, h); g.stroke(); }
    g.fillStyle = c[2]; g.font = `700 ${h * 0.2}px 'Space Grotesk Variable', sans-serif`; g.fillText('01', w * 0.07, h * 0.9);
    g.font = `500 ${18 * k}px 'Inter Variable', sans-serif`; g.fillText('Form follows function.', w * 0.075, h * 0.14);
  },
  deco(g, w, h, c, r, k, t) {
    fill(g, w, h, lin(g, 0, 0, 0, h, [c[0], c[2], c[0]]));
    g.strokeStyle = hexA(c[1], 0.7); g.lineWidth = 2 * k;
    const s = 180 * k;
    for (let row = 0; row * s * 0.5 < h + s; row++) for (let col = -1; col * s < w + s; col++) {
      const x = col * s + (row % 2 ? s / 2 : 0), y = row * s * 0.5;
      for (let q = 1; q <= 5; q++) { g.beginPath(); g.arc(x, y + s * 0.5, s * 0.5 * q / 5, Math.PI, 0); g.stroke(); }
      if (t.wall.fan) for (let a = 0; a <= 8; a++) { const an = Math.PI + a * Math.PI / 8; g.beginPath(); g.moveTo(x, y + s * 0.5); g.lineTo(x + Math.cos(an) * s * 0.5, y + s * 0.5 + Math.sin(an) * s * 0.5); g.stroke(); }
    }
    const v = g.createRadialGradient(w / 2, h / 2, h * 0.2, w / 2, h / 2, w * 0.7); v.addColorStop(0, 'transparent'); v.addColorStop(1, 'rgba(0,0,0,.75)'); fill(g, w, h, v);
  },
  sketch(g, w, h, c, r, k) {
    fill(g, w, h, c[0]); grain(g, w, h, 0.08, r);
    g.strokeStyle = hexA(c[2], 0.12); g.lineWidth = 1 * k;
    for (let x = 0; x < w; x += 32 * k) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let y = 0; y < h; y += 32 * k) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    const rough = (fn, n = 2) => { for (let i = 0; i < n; i++) { g.beginPath(); fn((r() - 0.5) * 4 * k); g.stroke(); } };
    g.strokeStyle = hexA(c[1], 0.75); g.lineWidth = 1.6 * k;
    const cx = w * 0.62, cy = h * 0.48, R = h * 0.26;
    rough((j) => g.arc(cx + j, cy, R + j, 0, TAU));
    rough((j) => g.rect(cx - R * 1.4 + j, cy - R * 0.4, R * 2.8, R * 0.8));
    rough((j) => { g.moveTo(cx - R * 1.6, cy + j); g.lineTo(cx + R * 1.6, cy - j); });
    rough((j) => { g.moveTo(cx + j, cy - R * 1.5); g.lineTo(cx - j, cy + R * 1.5); });
    g.strokeStyle = c[2]; g.lineWidth = 2.5 * k; rough((j) => { g.moveTo(w * 0.15, h * 0.75 + j); g.bezierCurveTo(w * 0.25, h * 0.6, w * 0.35, h * 0.8, cx - R, cy + R * 0.6); });
    g.fillStyle = c[3]; g.font = `600 ${42 * k}px 'Caveat Variable', cursive`; g.fillText('idea → form', w * 0.12, h * 0.7);
    g.strokeStyle = hexA(c[1], 0.25); g.lineWidth = 1 * k;
    for (let i = 0; i < 120; i++) { const x = cx - R + r() * R * 0.8, y = cy + r() * R * 0.8; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 18 * k, y - 18 * k); g.stroke(); }
  },
  boho(g, w, h, c, r, k) {
    fill(g, w, h, c[0]);
    const cx = w * 0.5, base = h * 1.05;
    for (let i = 7; i > 0; i--) { g.fillStyle = c[1 + (i % (c.length - 1))]; g.beginPath(); g.arc(cx, base, h * 0.12 * i, Math.PI, 0); g.fill(); }
    g.fillStyle = c[4]; g.beginPath(); g.arc(w * 0.2, h * 0.28, h * 0.08, 0, TAU); g.fill();
    g.strokeStyle = c[4]; g.lineWidth = 4 * k;
    for (let a = 0; a < 16; a++) { const an = a * TAU / 16; g.beginPath(); g.moveTo(w * 0.2 + Math.cos(an) * h * 0.1, h * 0.28 + Math.sin(an) * h * 0.1); g.lineTo(w * 0.2 + Math.cos(an) * h * 0.13, h * 0.28 + Math.sin(an) * h * 0.13); g.stroke(); }
    g.fillStyle = c[3];
    for (let i = 0; i < 5; i++) { const x = w * (0.72 + i * 0.05), y = h * 0.3; g.beginPath(); g.ellipse(x, y + i * 18 * k, 16 * k, 50 * k, 0.4, 0, TAU); g.fill(); }
    grain(g, w, h, 0.08, r);
  },
  damask(g, w, h, c, r, k) {
    fill(g, w, h, c[0]);
    const s = 220 * k;
    g.strokeStyle = hexA(c[2], 0.35); g.fillStyle = hexA(c[1], 0.9); g.lineWidth = 2 * k;
    for (let y = 0; y < h + s; y += s) for (let x = 0; x < w + s; x += s) {
      const ox = (Math.round(y / s) % 2) * s / 2;
      g.save(); g.translate(x + ox, y);
      for (const sx of [1, -1]) {
        g.save(); g.scale(sx, 1);
        g.beginPath(); g.moveTo(0, -s * 0.4); g.bezierCurveTo(s * 0.3, -s * 0.3, s * 0.1, 0, s * 0.25, s * 0.1); g.bezierCurveTo(s * 0.35, s * 0.2, s * 0.1, s * 0.35, 0, s * 0.42); g.fill(); g.stroke();
        g.beginPath(); g.arc(s * 0.14, -s * 0.12, s * 0.05, 0, TAU); g.stroke();
        g.restore();
      }
      g.restore();
    }
    const v = g.createRadialGradient(w / 2, h / 2, h * 0.1, w / 2, h / 2, w * 0.7); v.addColorStop(0, 'transparent'); v.addColorStop(1, 'rgba(0,0,0,.7)'); fill(g, w, h, v);
  },
  enso(g, w, h, c, r, k) {
    fill(g, w, h, c[0]); grain(g, w, h, 0.1, r);
    const cx = w * 0.62, cy = h * 0.47, R = h * 0.27;
    for (let i = 0; i < 260; i++) {
      const a = -0.6 + (i / 260) * TAU * 0.92, wid = (18 + 14 * Math.sin(i / 260 * Math.PI)) * k;
      g.fillStyle = hexA(c[1], 0.07 + 0.08 * r());
      g.beginPath(); g.arc(cx + Math.cos(a) * R + (r() - .5) * 4 * k, cy + Math.sin(a) * R + (r() - .5) * 4 * k, wid, 0, TAU); g.fill();
    }
    g.fillStyle = hexA(c[2], 0.85); g.fillRect(w * 0.18, h * 0.62, 26 * k, 26 * k);
  },
  network(g, w, h, c, r, k) {
    fill(g, w, h, c[0]);
    blob(g, w * 0.3, h * 0.6, w * 0.3, hexA(c[1], 0.8), 140 * k);
    blob(g, w * 0.75, h * 0.3, w * 0.22, hexA(c[4], 0.35), 140 * k);
    const pts = Array.from({ length: 120 }, () => [r() * w, r() * h, (1 + r() * 3) * k]);
    for (const a of pts) for (const b of pts) {
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (d < 190 * k && d > 0) { g.strokeStyle = hexA(c[3], 0.25 * (1 - d / (190 * k))); g.lineWidth = 1 * k; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }
    }
    for (const p of pts) { g.fillStyle = c[2]; g.shadowColor = c[2]; g.shadowBlur = 12 * k; g.beginPath(); g.arc(p[0], p[1], p[2], 0, TAU); g.fill(); }
    g.shadowBlur = 0; grain(g, w, h, 0.04, r);
  },
  comic(g, w, h, c, r, k) {
    fill(g, w, h, c[0]);
    const cx = w * 0.6, cy = h * 0.45;
    for (let i = 0; i < 36; i++) { g.fillStyle = i % 2 ? c[0] : '#ffd23a'; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, w, i * TAU / 36, (i + 1) * TAU / 36); g.fill(); }
    for (let y = 0; y < h; y += 22 * k) for (let x = 0; x < w * 0.4; x += 22 * k) { g.fillStyle = hexA(c[1], 0.8); g.beginPath(); g.arc(x + (y / (22 * k) % 2) * 11 * k, y, 7 * k * (1 - x / (w * 0.4)), 0, TAU); g.fill(); }
    g.save(); g.translate(cx, cy); g.fillStyle = c[4]; g.strokeStyle = c[3]; g.lineWidth = 8 * k;
    g.beginPath(); for (let i = 0; i < 24; i++) { const rr = i % 2 ? h * 0.16 : h * 0.26; g.lineTo(Math.cos(i * TAU / 24) * rr * 1.4, Math.sin(i * TAU / 24) * rr); } g.closePath(); g.fill(); g.stroke();
    g.fillStyle = c[1]; g.font = `${h * 0.12}px Bangers, cursive`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 10 * k; g.strokeText('POW!', 0, 0); g.fillText('POW!', 0, 0);
    g.restore(); g.textAlign = 'start';
  },
  hud(g, w, h, c, r, k) {
    fill(g, w, h, lin(g, 0, 0, 0, h, [c[0], c[2]]));
    g.strokeStyle = hexA(c[1], 0.08); g.lineWidth = 1 * k;
    for (let x = 0; x < w; x += 40 * k) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let y = 0; y < h; y += 40 * k) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    const cx = w * 0.5, cy = h * 0.5;
    g.shadowColor = c[1]; g.shadowBlur = 14 * k;
    for (let i = 1; i <= 7; i++) {
      g.strokeStyle = hexA(i === 5 ? c[3] : c[1], 0.25 + 0.08 * i); g.lineWidth = (i % 3 ? 2 : 6) * k;
      const R = h * 0.06 * i + 40 * k, s = r() * TAU, e = s + TAU * (0.3 + r() * 0.6);
      g.beginPath(); g.arc(cx, cy, R, s, e); g.stroke();
    }
    g.lineWidth = 2 * k; g.strokeStyle = hexA(c[1], 0.6);
    for (let a = 0; a < 120; a++) { const an = a * TAU / 120, R = h * 0.46, l = a % 10 ? 8 * k : 22 * k; g.beginPath(); g.moveTo(cx + Math.cos(an) * R, cy + Math.sin(an) * R); g.lineTo(cx + Math.cos(an) * (R + l), cy + Math.sin(an) * (R + l)); g.stroke(); }
    g.shadowBlur = 0;
    g.fillStyle = hexA(c[1], 0.05); for (let y = 0; y < h; y += 4 * k) g.fillRect(0, y, w, 1 * k);
  },
  sunrays(g, w, h, c, r, k) {
    fill(g, w, h, c[0]);
    const cx = w / 2, cy = h * 1.05;
    for (let i = 0; i < 28; i++) { g.fillStyle = i % 2 ? hexA(c[2], 0.35) : 'transparent'; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, w, Math.PI + i * Math.PI / 28, Math.PI + (i + 1) * Math.PI / 28); g.fill(); }
    [c[4], c[1], c[2], c[3]].forEach((col, i) => { g.fillStyle = col; g.beginPath(); g.arc(cx, cy, h * (0.55 - i * 0.11), Math.PI, 0); g.fill(); });
    grain(g, w, h, 0.1, r);
  },
  mountains(g, w, h, c, r, k) {
    fill(g, w, h, lin(g, 0, 0, 0, h, [c[0], c[1], c[3] ?? c[1], c[4] ?? c[2]]));
    stars(g, w, h, 140, r, '#ffffff', 0.4);
    blob(g, w * 0.5, h * 0.55, w * 0.25, hexA(c[4] ?? c[3], 0.4), 100 * k);
    ridge(g, w, h, h * 0.55, h * 0.08, 5, hexA(c[2], 0.75), r, 8 * k);
    ridge(g, w, h, h * 0.66, h * 0.07, 7, hexA(c[1], 0.95), r, 6 * k);
    ridge(g, w, h, h * 0.78, h * 0.05, 9, c[0], r, 4 * k);
    grain(g, w, h, 0.04, r);
  },
  topo(g, w, h, c, r, k) {
    fill(g, w, h, c[0]);
    g.lineWidth = 1.6 * k;
    const ph = [r() * 9, r() * 9, r() * 9];
    for (let i = 0; i < 44; i++) {
      g.strokeStyle = hexA(i % 5 ? c[2] : c[1], i % 5 ? 0.55 : 0.8);
      g.beginPath();
      for (let x = -20; x <= w + 20; x += 12 * k) {
        const t = x / w;
        const y = i * h / 36 - h * 0.1 + Math.sin(t * 5 + ph[0] + i * 0.08) * h * 0.06 + Math.sin(t * 11 + ph[1] - i * 0.05) * h * 0.025 + Math.sin(t * 2 + ph[2]) * h * 0.08;
        x < 0 ? g.moveTo(x, y) : g.lineTo(x, y);
      }
      g.stroke();
    }
    grain(g, w, h, 0.08, r);
  },
  flat(g, w, h, c) { fill(g, w, h, lin(g, 0, 0, 0, h, [c[0], c[1]])); },
  ribbons(g, w, h, c, r, k) {
    fill(g, w, h, c[0]);
    for (let i = 0; i < 5; i++) {
      g.save(); g.filter = `blur(${(6 - i) * 6 * k}px)`;
      g.fillStyle = hexA(c[1 + (i % 3)], 0.35 + i * 0.1);
      g.beginPath(); g.moveTo(0, h * (0.5 + i * 0.05));
      g.bezierCurveTo(w * 0.3, h * (0.2 + i * 0.08), w * 0.6, h * (0.9 - i * 0.05), w, h * (0.4 + i * 0.07));
      g.lineTo(w, h * (0.5 + i * 0.07)); g.bezierCurveTo(w * 0.6, h * (1 - i * 0.05), w * 0.3, h * (0.3 + i * 0.08), 0, h * (0.6 + i * 0.05)); g.fill();
      g.restore();
    }
  },
  aero(g, w, h, c, r, k) {
    fill(g, w, h, lin(g, 0, 0, w, h, [c[0], c[1]]));
    for (let i = 0; i < 6; i++) {
      g.save(); g.filter = `blur(${2 * k}px)`; g.strokeStyle = hexA(i % 2 ? c[2] : c[3], 0.5); g.lineWidth = (30 + i * 12) * k;
      g.beginPath(); g.moveTo(-w * 0.1, h * (0.3 + i * 0.1)); g.bezierCurveTo(w * 0.3, h * (0.1 + i * 0.12), w * 0.6, h * (0.9 - i * 0.05), w * 1.1, h * (0.35 + i * 0.08)); g.stroke(); g.restore();
    }
    for (let i = 0; i < 30; i++) { const x = r() * w, y = r() * h, rr = (6 + r() * 40) * k; const gr = g.createRadialGradient(x - rr / 3, y - rr / 3, 1, x, y, rr); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,.05)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, rr, 0, TAU); g.fill(); }
  },
  hills(g, w, h, c, r, k) {
    fill(g, w, h, lin(g, 0, 0, 0, h, [c[0], '#ffffff']));
    g.fillStyle = c[1]; g.beginPath(); g.arc(w * 0.75, h * 0.25, h * 0.1, 0, TAU); g.fill();
    ridge(g, w, h, h * 0.58, h * 0.06, 4, c[2], r);
    ridge(g, w, h, h * 0.7, h * 0.05, 6, c[3], r);
    ridge(g, w, h, h * 0.82, h * 0.04, 8, c[4], r);
    for (let i = 0; i < 9; i++) { const x = r() * w, y = h * (0.62 + r() * 0.1), s = (30 + r() * 30) * k; g.fillStyle = c[4]; g.fillRect(x - 2 * k, y, 4 * k, s); g.save(); g.translate(x, y); for (let b = 0; b < 3; b++) { g.rotate(TAU / 3); g.fillStyle = '#ffffff'; g.fillRect(0, -2 * k, s * 0.7, 4 * k); } g.restore(); }
  },
  rain(g, w, h, c, r, k) {
    fill(g, w, h, c[0]);
    const s = 20 * k, glyphs = 'ｱｲｳｴｵｶｷｸｹｺ0123456789ABCDEF<>{}[]/*+=';
    g.font = `${s}px 'IBM Plex Mono', monospace`;
    for (let x = 0; x < w; x += s) {
      const len = Math.floor(r() * 40), start = Math.floor(r() * (h / s));
      for (let j = 0; j < len; j++) {
        const a = j === len - 1 ? 1 : 0.1 + 0.6 * (j / len);
        g.fillStyle = j === len - 1 ? '#d7ffd9' : hexA(c[1], a);
        g.fillText(glyphs[Math.floor(r() * glyphs.length)], x, (start + j) * s);
      }
    }
  },
  frutiger(g, w, h, c, r, k) {
    fill(g, w, h, lin(g, 0, 0, 0, h, [c[0], c[1], '#ffffff']));
    blob(g, w * 0.3, h * 0.25, w * 0.15, 'rgba(255,255,255,.8)', 50 * k);
    g.fillStyle = lin(g, 0, h * 0.7, 0, h, [c[2], c[3]]);
    g.beginPath(); g.moveTo(0, h * 0.78); g.quadraticCurveTo(w * 0.5, h * 0.62, w, h * 0.8); g.lineTo(w, h); g.lineTo(0, h); g.fill();
    for (let i = 0; i < 40; i++) { const x = r() * w, y = r() * h * 0.75, rr = (10 + r() * 60) * k; const gr = g.createRadialGradient(x - rr / 3, y - rr / 3, 1, x, y, rr); gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(0.7, 'rgba(255,255,255,.1)'); gr.addColorStop(1, 'rgba(255,255,255,.5)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, rr, 0, TAU); g.fill(); }
  },
  gears(g, w, h, c, r, k) {
    fill(g, w, h, lin(g, 0, 0, w, h, [c[0], c[2]]));
    const gear = (x, y, R, teeth, col) => {
      g.strokeStyle = col; g.lineWidth = 6 * k; g.beginPath();
      for (let i = 0; i < teeth * 2; i++) { const a = i * Math.PI / teeth; const rr = i % 2 ? R : R * 1.15; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
      g.closePath(); g.stroke(); g.beginPath(); g.arc(x, y, R * 0.35, 0, TAU); g.stroke();
      for (let i = 0; i < 6; i++) { const a = i * TAU / 6; g.beginPath(); g.moveTo(x + Math.cos(a) * R * 0.35, y + Math.sin(a) * R * 0.35); g.lineTo(x + Math.cos(a) * R * 0.9, y + Math.sin(a) * R * 0.9); g.stroke(); }
    };
    for (let i = 0; i < 14; i++) gear(r() * w, r() * h, (50 + r() * 180) * k, 10 + Math.floor(r() * 14), hexA(r() < 0.5 ? c[1] : c[3], 0.25 + r() * 0.4));
    const v = g.createRadialGradient(w / 2, h / 2, h * 0.2, w / 2, h / 2, w * 0.7); v.addColorStop(0, 'transparent'); v.addColorStop(1, 'rgba(0,0,0,.6)'); fill(g, w, h, v);
  },
  kawaii(g, w, h, c, r, k) {
    fill(g, w, h, lin(g, 0, 0, w, h, [c[0], '#fff1f8']));
    const heart = (x, y, s, col) => { g.fillStyle = col; g.beginPath(); g.moveTo(x, y + s * 0.3); g.bezierCurveTo(x, y, x - s / 2, y, x - s / 2, y + s * 0.3); g.bezierCurveTo(x - s / 2, y + s * 0.6, x, y + s * 0.8, x, y + s); g.bezierCurveTo(x, y + s * 0.8, x + s / 2, y + s * 0.6, x + s / 2, y + s * 0.3); g.bezierCurveTo(x + s / 2, y, x, y, x, y + s * 0.3); g.fill(); };
    const cloud = (x, y, s) => { g.fillStyle = '#ffffff'; [[0, 0, 1], [0.8, 0.1, 0.8], [-0.8, 0.15, 0.7], [0.3, -0.4, 0.75]].forEach(([dx, dy, rr]) => { g.beginPath(); g.arc(x + dx * s, y + dy * s, rr * s, 0, TAU); g.fill(); }); g.fillStyle = c[1]; g.beginPath(); g.arc(x - s * 0.3, y, s * 0.08, 0, TAU); g.arc(x + s * 0.3, y, s * 0.08, 0, TAU); g.fill(); };
    for (let i = 0; i < 6; i++) cloud(r() * w, r() * h, (40 + r() * 50) * k);
    for (let i = 0; i < 40; i++) { const col = c[1 + Math.floor(r() * 4)]; r() < 0.5 ? heart(r() * w, r() * h, (14 + r() * 26) * k, col) : sparkle(g, r() * w, r() * h, (8 + r() * 18) * k, col); }
  },
  waves(g, w, h, c, r, k) {
    fill(g, w, h, lin(g, 0, 0, 0, h, [c[0], c[1]]));
    blob(g, w * 0.5, h * 0.1, w * 0.3, hexA(c[3], 0.25), 140 * k);
    for (let i = 0; i < 6; i++) {
      const col = c[Math.min(c.length - 1, 1 + Math.floor(i * (c.length - 1) / 6))];
      g.fillStyle = hexA(col, 0.35 + i * 0.1);
      g.beginPath(); g.moveTo(0, h);
      const base = h * (0.45 + i * 0.09), ph = r() * 9;
      for (let x = 0; x <= w; x += w / 200) g.lineTo(x, base + Math.sin(x / w * 6 + ph) * h * 0.03 + Math.sin(x / w * 13 + ph) * h * 0.012);
      g.lineTo(w, h); g.fill();
    }
    grain(g, w, h, 0.05, r);
  },
  aurora(g, w, h, c, r, k) {
    fill(g, w, h, lin(g, 0, 0, 0, h, [c[0], c[4]]));
    stars(g, w, h, 400, r, '#ffffff', 0.8);
    for (let i = 0; i < 4; i++) {
      g.save(); g.filter = `blur(${40 * k}px)`; g.globalCompositeOperation = 'screen';
      const col = c[1 + (i % 3)];
      for (let x = 0; x < w; x += 6 * k) {
        const y = h * (0.28 + i * 0.06) + Math.sin(x / w * 5 + i) * h * 0.08;
        const gr = g.createLinearGradient(0, y - h * 0.25, 0, y); gr.addColorStop(0, 'transparent'); gr.addColorStop(1, hexA(col, 0.12));
        g.fillStyle = gr; g.fillRect(x, y - h * 0.25, 8 * k, h * 0.25);
      }
      g.restore();
    }
    ridge(g, w, h, h * 0.8, h * 0.06, 6, '#02030a', r, 10 * k);
  },
  sakura(g, w, h, c, r, k) {
    fill(g, w, h, lin(g, 0, 0, 0, h, [c[4], c[0]]));
    g.strokeStyle = c[3]; g.lineCap = 'round';
    const branch = (x, y, a, len, wd) => { if (wd < 1 * k) return; const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len; g.lineWidth = wd; g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke(); branch(x2, y2, a - 0.4 - r() * 0.3, len * 0.75, wd * 0.68); branch(x2, y2, a + 0.3 + r() * 0.3, len * 0.7, wd * 0.62); if (wd < 6 * k) for (let i = 0; i < 4; i++) { g.fillStyle = hexA(c[r() < 0.5 ? 1 : 2], 0.85); g.beginPath(); g.arc(x2 + (r() - .5) * 30 * k, y2 + (r() - .5) * 30 * k, (5 + r() * 8) * k, 0, TAU); g.fill(); } };
    branch(w * 1.02, h * 0.1, Math.PI * 0.85, h * 0.28, 26 * k);
    for (let i = 0; i < 90; i++) { g.save(); g.translate(r() * w, r() * h); g.rotate(r() * TAU); g.fillStyle = hexA(c[r() < .5 ? 1 : 2], 0.7); g.beginPath(); g.ellipse(0, 0, 9 * k, 5 * k, 0, 0, TAU); g.fill(); g.restore(); }
  },
  gothic(g, w, h, c, r, k) {
    fill(g, w, h, lin(g, 0, 0, 0, h, [c[0], c[1]]));
    const arch = (x, y, aw, ah, col, lw) => { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.moveTo(x - aw / 2, y); g.lineTo(x - aw / 2, y - ah * 0.6); g.quadraticCurveTo(x - aw / 2, y - ah, x, y - ah * 1.1); g.quadraticCurveTo(x + aw / 2, y - ah, x + aw / 2, y - ah * 0.6); g.lineTo(x + aw / 2, y); g.stroke(); };
    for (let i = 0; i < 9; i++) arch(w * (0.1 + i * 0.1), h, w * 0.08, h * 0.6, hexA(c[3], 0.35), 3 * k);
    const cx = w / 2, cy = h * 0.38, R = h * 0.22;
    g.save(); g.shadowColor = c[2]; g.shadowBlur = 50 * k;
    for (let i = 0; i < 12; i++) { const a = i * TAU / 12; g.fillStyle = hexA(i % 2 ? c[2] : c[3], 0.7); g.beginPath(); g.ellipse(cx + Math.cos(a) * R * 0.6, cy + Math.sin(a) * R * 0.6, R * 0.32, R * 0.14, a, 0, TAU); g.fill(); }
    g.restore();
    g.strokeStyle = hexA('#e8e2f0', 0.5); g.lineWidth = 3 * k; g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.stroke(); g.beginPath(); g.arc(cx, cy, R * 0.25, 0, TAU); g.stroke();
    const v = g.createRadialGradient(cx, cy, h * 0.1, cx, cy, w * 0.7); v.addColorStop(0, 'transparent'); v.addColorStop(1, 'rgba(0,0,0,.8)'); fill(g, w, h, v);
  },
  blueprint(g, w, h, c, r, k) {
    fill(g, w, h, c[0]);
    for (const [step, a] of [[20, 0.08], [100, 0.2]]) { g.strokeStyle = hexA(c[1], a); g.lineWidth = 1 * k; for (let x = 0; x < w; x += step * k) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); } for (let y = 0; y < h; y += step * k) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); } }
    g.strokeStyle = hexA(c[1], 0.85); g.lineWidth = 2 * k;
    const cx = w * 0.6, cy = h * 0.5;
    [0.3, 0.22, 0.08].forEach((f) => { g.beginPath(); g.arc(cx, cy, h * f, 0, TAU); g.stroke(); });
    for (let i = 0; i < 12; i++) { const a = i * TAU / 12; g.beginPath(); g.arc(cx + Math.cos(a) * h * 0.26, cy + Math.sin(a) * h * 0.26, h * 0.015, 0, TAU); g.stroke(); }
    g.setLineDash([12 * k, 8 * k]); g.beginPath(); g.moveTo(cx - h * 0.4, cy); g.lineTo(cx + h * 0.4, cy); g.moveTo(cx, cy - h * 0.4); g.lineTo(cx, cy + h * 0.4); g.stroke(); g.setLineDash([]);
    g.fillStyle = c[1]; g.font = `${16 * k}px 'IBM Plex Mono', monospace`; g.fillText('Ø 600  ·  SCALE 1:20  ·  SPINNAKER WORKS', w * 0.06, h * 0.92);
  },
  mondrian(g, w, h, c, r, k) {
    fill(g, w, h, c[0]);
    const lw = 14 * k;
    const split = (x, y, ww, hh, d) => {
      if (d > 4 || (ww < w * 0.12 && hh < h * 0.12)) { if (r() < 0.32) { g.fillStyle = c[1 + Math.floor(r() * 3)]; g.fillRect(x, y, ww, hh); } return; }
      if (ww > hh ? r() < 0.8 : r() < 0.2) { const s = ww * (0.3 + r() * 0.4); split(x, y, s, hh, d + 1); split(x + s, y, ww - s, hh, d + 1); g.fillStyle = c[4]; g.fillRect(x + s - lw / 2, y, lw, hh); }
      else { const s = hh * (0.3 + r() * 0.4); split(x, y, ww, s, d + 1); split(x, y + s, ww, hh - s, d + 1); g.fillStyle = c[4]; g.fillRect(x, y + s - lw / 2, ww, lw); }
    };
    split(0, 0, w, h, 0);
  },
  ink(g, w, h, c, r, k) {
    fill(g, w, h, c[0]); grain(g, w, h, 0.1, r);
    for (let i = 0; i < 4; i++) {
      g.save(); g.filter = `blur(${(4 - i) * 5 * k}px)`;
      ridge(g, w, h, h * (0.45 + i * 0.12), h * (0.12 - i * 0.02), 4 + i * 2, hexA(c[1], 0.15 + i * 0.18), r, 6 * k);
      g.restore();
    }
    g.fillStyle = c[2]; g.beginPath(); g.arc(w * 0.78, h * 0.25, h * 0.06, 0, TAU); g.fill();
  },
  dunes(g, w, h, c, r, k) {
    fill(g, w, h, lin(g, 0, 0, 0, h * 0.5, ['#ffe9c9', c[0]]));
    g.fillStyle = '#fff7e6'; g.beginPath(); g.arc(w * 0.3, h * 0.25, h * 0.07, 0, TAU); g.fill();
    for (let i = 0; i < 5; i++) {
      const col = c[Math.min(c.length - 1, i + 1)] ?? c[4];
      g.fillStyle = lin(g, 0, h * (0.45 + i * 0.1), w, h, [col, c[Math.min(c.length - 1, i + 2)] ?? col]);
      g.beginPath(); g.moveTo(0, h);
      const base = h * (0.5 + i * 0.1), ph = r() * 6;
      for (let x = 0; x <= w; x += w / 200) { const t = x / w; g.lineTo(x, base - Math.pow(Math.abs(Math.sin(t * 2.4 + ph)), 1.6) * h * 0.12); }
      g.lineTo(w, h); g.fill();
    }
    grain(g, w, h, 0.07, r);
  },
  lofi(g, w, h, c, r, k) {
    fill(g, w, h, lin(g, 0, 0, 0, h, [c[0], c[1], c[2], c[3]]));
    g.fillStyle = hexA('#fff0e5', 0.9); g.beginPath(); g.arc(w * 0.5, h * 0.62, h * 0.16, 0, TAU); g.fill();
    let x = 0;
    while (x < w) { const bw = (30 + r() * 90) * k, bh = h * (0.1 + r() * 0.3); g.fillStyle = c[4]; g.fillRect(x, h - bh, bw, bh); for (let wy = h - bh + 10 * k; wy < h; wy += 16 * k) for (let wx = x + 6 * k; wx < x + bw - 6 * k; wx += 12 * k) if (r() < 0.2) { g.fillStyle = hexA(c[3], 0.8); g.fillRect(wx, wy, 5 * k, 7 * k); } x += bw + 3 * k; }
    grain(g, w, h, 0.1, r);
  },
  grain(g, w, h, c, r, k) {
    fill(g, w, h, lin(g, 0, 0, w, h, [c[0], c[1]]));
    grain(g, w, h, 0.14, r);
    g.fillStyle = c[2]; g.fillRect(w * 0.08, h * 0.88, w * 0.12, 3 * k);
  },
};

/** Draws the theme's own wallpaper onto a new canvas of the given size. */
export function drawWallpaper(theme, w, h) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d');
  const k = w / 1920;
  const fn = G[theme.wall.gen] || G.mesh;
  fn(g, w, h, theme.wall.colors, rng(hash(theme.id)), k, theme);
  return cv;
}

const thumbCache = new Map();
/** Small data URL for cards and previews (cached). */
export function wallpaperThumb(theme, w = 480, h = 270) {
  const key = `${theme.id}:${JSON.stringify(theme.wall)}:${w}`;
  if (!thumbCache.has(key)) thumbCache.set(key, drawWallpaper(theme, w, h).toDataURL('image/jpeg', 0.85));
  return thumbCache.get(key);
}

export const GENERATORS = Object.keys(G);
