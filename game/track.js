// track.js — the Lantern Coast circuit: one closed loop, its geometry,
// its pre-rendered scenery layer, and the minimap. Everything here is
// deterministic: the same control points always build the same track.

export const WORLD_W = 2800;
export const WORLD_H = 1900;
export const TRACK_HALF = 48; // asphalt half-width in world units

// Control points, clockwise from the start/finish straight on the beach.
// The loop has a long beach straight, a cliff bend, a fast dusk sweeper,
// an S-curve, and a tight lantern hairpin — each corner wants a different
// braking point, which is what makes the lap interesting.
const CONTROL = [
  [500, 1500], [1100, 1520], [1800, 1500], [2300, 1350],
  [2500, 1000], [2350, 600], [1900, 420], [1400, 500],
  [1000, 380], [600, 550], [380, 900], [420, 1250],
];

const SUBDIV = 48; // samples per control segment

/** Deterministic PRNG (mulberry32) — scenery placement must not vary. */
export function mulberry32(seed) {
  let s = seed >>> 0;
  return function () {
    s |= 0; s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (
    2 * p1 +
    (-p0 + p2) * t +
    (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
    (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  );
}

/** Sample the closed Catmull-Rom spline into dense centreline points. */
export function buildTrack() {
  const n = CONTROL.length;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL[(i - 1 + n) % n];
    const p1 = CONTROL[i];
    const p2 = CONTROL[(i + 1) % n];
    const p3 = CONTROL[(i + 2) % n];
    for (let k = 0; k < SUBDIV; k++) {
      const t = k / SUBDIV;
      pts.push({ x: catmull(p0[0], p1[0], p2[0], p3[0], t), y: catmull(p0[1], p1[1], p2[1], p3[1], t) });
    }
  }
  // Tangent angle, curvature, and cumulative distance per sample.
  const count = pts.length;
  const cum = new Float64Array(count + 1);
  for (let i = 0; i < count; i++) {
    const a = pts[(i - 1 + count) % count];
    const b = pts[(i + 1) % count];
    pts[i].angle = Math.atan2(b.y - a.y, b.x - a.x);
    const prev = pts[(i - 1 + count) % count].angle;
    let d = pts[i].angle - prev;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    pts[i].curv = d;
    const nx = pts[(i + 1) % count];
    cum[i + 1] = cum[i] + Math.hypot(nx.x - pts[i].x, nx.y - pts[i].y);
  }
  const length = cum[count];

  function nearest(x, y, hint) {
    // Search a window around the hint first (cars move continuously), and
    // fall back to a full scan when the hint is stale.
    let best = -1, bestD = Infinity;
    const scan = (from, to) => {
      for (let k = from; k < to; k++) {
        const i = ((k % count) + count) % count;
        const dx = pts[i].x - x, dy = pts[i].y - y;
        const d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = i; }
      }
    };
    if (hint >= 0) scan(hint - 48, hint + 48);
    if (best < 0 || bestD > 120 * 120) { bestD = Infinity; scan(0, count); }
    return { index: best, dist: Math.sqrt(bestD), s: cum[best] };
  }

  function pointAt(s) {
    s = ((s % length) + length) % length;
    let lo = 0, hi = count;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= s) lo = mid; else hi = mid;
    }
    const a = pts[lo], b = pts[(lo + 1) % count];
    const span = cum[lo + 1] - cum[lo] || 1;
    const t = (s - cum[lo]) / span;
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      angle: a.angle,
      curv: a.curv,
      index: lo,
    };
  }

  return { pts, cum, length, nearest, pointAt };
}

// Corner names painted on the grass so the track reads at a glance.
const CORNER_LABELS = [
  { s: 0.08, name: 'BEACH STRAIGHT', dx: 0, dy: 120 },
  { s: 0.30, name: 'CLIFF BEND', dx: 130, dy: 0 },
  { s: 0.50, name: 'DUSK SWEEPER', dx: 0, dy: -110 },
  { s: 0.66, name: 'S-CURVES', dx: 0, dy: 115 },
  { s: 0.86, name: 'LANTERN HAIRPIN', dx: -150, dy: 0 },
];

/** Pre-render the whole static world once: sea, sand, grass, asphalt,
// kerbs, gantry, palms, lanterns, grandstand and lighthouse. The race
// loop then draws one image per frame instead of thousands of shapes. */
export function drawStaticLayer(track) {
  const c = document.createElement('canvas');
  c.width = WORLD_W; c.height = WORLD_H;
  const g = c.getContext('2d');
  const { pts, length, pointAt } = track;
  const count = pts.length;

  // Dusk grass.
  const grass = g.createLinearGradient(0, 0, 0, WORLD_H);
  grass.addColorStop(0, '#1d2f24'); grass.addColorStop(1, '#16241c');
  g.fillStyle = grass; g.fillRect(0, 0, WORLD_W, WORLD_H);

  // Sea along the bottom edge, sand between sea and track.
  g.fillStyle = '#8a7a58'; g.fillRect(0, 1560, WORLD_W, 90);
  const sea = g.createLinearGradient(0, 1650, 0, WORLD_H);
  sea.addColorStop(0, '#1d3f5e'); sea.addColorStop(1, '#0d2138');
  g.fillStyle = sea; g.fillRect(0, 1650, WORLD_W, WORLD_H - 1650);
  g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 2;
  for (let y = 1680; y < WORLD_H; y += 42) {
    g.beginPath();
    for (let x = 0; x <= WORLD_W; x += 40) g.lineTo(x, y + Math.sin(x * 0.02 + y) * 4);
    g.stroke();
  }

  const path = () => {
    g.beginPath();
    g.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < count; i++) g.lineTo(pts[i].x, pts[i].y);
    g.closePath();
  };

  // Asphalt ribbon.
  g.lineJoin = 'round'; g.lineCap = 'round';
  path(); g.strokeStyle = '#2e3138'; g.lineWidth = TRACK_HALF * 2; g.stroke();
  path(); g.strokeStyle = '#35383f'; g.lineWidth = TRACK_HALF * 2 - 10; g.stroke();

  // Centre dashes.
  path(); g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 3;
  g.setLineDash([26, 34]); g.stroke(); g.setLineDash([]);

  // Edge lines, offset from the centreline by the half-width.
  const edge = (side) => {
    g.beginPath();
    for (let i = 0; i <= count; i++) {
      const p = pts[i % count];
      const nx = -Math.sin(p.angle) * side, ny = Math.cos(p.angle) * side;
      if (i === 0) g.moveTo(p.x + nx, p.y + ny); else g.lineTo(p.x + nx, p.y + ny);
    }
    g.closePath();
  };
  edge(TRACK_HALF - 5); g.strokeStyle = '#e8e6da'; g.lineWidth = 3; g.stroke();
  edge(-(TRACK_HALF - 5)); g.strokeStyle = '#e8e6da'; g.lineWidth = 3; g.stroke();

  // Red/white kerbs on the outside of sharp corners.
  for (let i = 0; i < count; i += 2) {
    const p = pts[i];
    if (Math.abs(p.curv) < 0.02) continue;
    const side = p.curv > 0 ? 1 : -1; // outside of the bend
    const nx = -Math.sin(p.angle) * side, ny = Math.cos(p.angle) * side;
    const block = Math.floor(i / 2) % 2 === 0;
    g.fillStyle = block ? '#c23b2e' : '#f2efe4';
    const ox = p.x + nx * (TRACK_HALF - 2), oy = p.y + ny * (TRACK_HALF - 2);
    g.save(); g.translate(ox, oy); g.rotate(p.angle);
    g.fillRect(-7, -7, 14, 14); g.restore();
  }

  // Start/finish gantry: checkered strip across the track at s = 0.
  const start = pointAt(0);
  g.save(); g.translate(start.x, start.y); g.rotate(start.angle);
  const sq = 12, cols = 8;
  for (let r = 0; r < 2; r++) {
    for (let col = 0; col < cols; col++) {
      g.fillStyle = (r + col) % 2 === 0 ? '#111' : '#f5f2e6';
      g.fillRect(-TRACK_HALF + col * (TRACK_HALF * 2 / cols), -sq + r * sq, TRACK_HALF * 2 / cols, sq);
    }
  }
  // Gantry posts + banner.
  g.fillStyle = '#20242c';
  g.fillRect(-TRACK_HALF - 8, -14, 8, 28); g.fillRect(TRACK_HALF, -14, 8, 28);
  g.fillStyle = '#ff9d2e'; g.fillRect(-TRACK_HALF - 8, -22, TRACK_HALF * 2 + 16, 9);
  g.restore();
  g.fillStyle = '#ffb84d'; g.font = 'bold 26px system-ui, sans-serif';
  g.textAlign = 'center'; g.fillText('LANTERN COAST GP', start.x, start.y - 84);

  // Corner name labels on the grass.
  g.fillStyle = 'rgba(255,255,255,0.34)';
  g.font = 'bold 24px system-ui, sans-serif'; g.textAlign = 'center';
  for (const label of CORNER_LABELS) {
    const p = pointAt(length * label.s);
    g.fillText(label.name, p.x + label.dx, p.y + label.dy);
  }

  // Scenery: palms, lantern posts, tyre stacks, grandstand, lighthouse.
  const rng = mulberry32(20261202);
  const farFromTrack = (x, y, min) => {
    for (let i = 0; i < count; i += 6) {
      const dx = pts[i].x - x, dy = pts[i].y - y;
      if (dx * dx + dy * dy < min * min) return false;
    }
    return true;
  };
  // Palm trees.
  for (let n = 0; n < 90; n++) {
    const x = 60 + rng() * (WORLD_W - 120);
    const y = 60 + rng() * (WORLD_H - 120);
    if (y > 1560 || !farFromTrack(x, y, 105)) continue;
    g.strokeStyle = '#4a3626'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + 6, y - 26); g.stroke();
    g.strokeStyle = '#2e5d3a'; g.lineWidth = 4;
    for (let f = 0; f < 5; f++) {
      const a = -Math.PI / 2 + (f - 2) * 0.5;
      g.beginPath(); g.moveTo(x + 6, y - 26);
      g.quadraticCurveTo(x + 6 + Math.cos(a) * 16, y - 26 + Math.sin(a) * 12, x + 6 + Math.cos(a) * 26, y - 26 + Math.sin(a) * 20);
      g.stroke();
    }
  }
  // Lantern posts along the track, alternating sides, warm glow.
  for (let s = 60; s < length; s += 150) {
    const p = pointAt(s);
    const side = (Math.floor(s / 150) % 2 === 0) ? 1 : -1;
    const nx = -Math.sin(p.angle) * side, ny = Math.cos(p.angle) * side;
    const lx = p.x + nx * (TRACK_HALF + 22), ly = p.y + ny * (TRACK_HALF + 22);
    g.strokeStyle = '#3a3230'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(lx, ly); g.lineTo(lx, ly - 30); g.stroke();
    const glow = g.createRadialGradient(lx, ly - 32, 1, lx, ly - 32, 26);
    glow.addColorStop(0, 'rgba(255,176,66,0.95)'); glow.addColorStop(1, 'rgba(255,176,66,0)');
    g.fillStyle = glow; g.beginPath(); g.arc(lx, ly - 32, 26, 0, 7); g.fill();
    g.fillStyle = '#ffd27a'; g.beginPath(); g.arc(lx, ly - 32, 5, 0, 7); g.fill();
  }
  // Tyre stacks guarding the hairpin and cliff bend.
  for (const frac of [0.30, 0.86]) {
    const p = pointAt(length * frac);
    for (let k = -2; k <= 2; k++) {
      const tx = p.x + Math.cos(p.angle) * k * 26 - Math.sin(p.angle) * (TRACK_HALF + 26);
      const ty = p.y + Math.sin(p.angle) * k * 26 + Math.cos(p.angle) * (TRACK_HALF + 26);
      g.fillStyle = '#17181c'; g.beginPath(); g.arc(tx, ty, 11, 0, 7); g.fill();
      g.strokeStyle = '#3d4048'; g.lineWidth = 3; g.beginPath(); g.arc(tx, ty, 6, 0, 7); g.stroke();
    }
  }
  // Grandstand beside the start straight, clear of the gantry banner.
  const gs = pointAt(length * 0.06);
  g.save(); g.translate(gs.x, gs.y - 165); g.rotate(0);
  g.fillStyle = '#262a33'; g.fillRect(-90, -46, 180, 46);
  g.fillStyle = '#ff9d2e'; g.fillRect(-90, -46, 180, 8);
  const crowd = ['#e74c3c', '#f1c40f', '#3498db', '#ecf0f1', '#9b59b6', '#1abc9c'];
  for (let r = 0; r < 3; r++) {
    for (let k = 0; k < 14; k++) {
      g.fillStyle = crowd[(r * 14 + k) % crowd.length];
      g.beginPath(); g.arc(-80 + k * 12, -32 + r * 12, 4, 0, 7); g.fill();
    }
  }
  g.restore();
  // Lighthouse in the sea, bottom-right, beam sweeping the water.
  g.fillStyle = '#e8e2d2'; g.fillRect(2548, 1730, 26, 110);
  g.fillStyle = '#c23b2e'; g.fillRect(2548, 1752, 26, 14); g.fillRect(2548, 1790, 26, 14);
  g.fillStyle = '#ffd27a'; g.beginPath(); g.arc(2561, 1724, 9, 0, 7); g.fill();
  const beam = g.createLinearGradient(2561, 1724, 2300, 1780);
  beam.addColorStop(0, 'rgba(255,210,122,0.35)'); beam.addColorStop(1, 'rgba(255,210,122,0)');
  g.fillStyle = beam; g.beginPath();
  g.moveTo(2561, 1724); g.lineTo(2300, 1740); g.lineTo(2300, 1820); g.closePath(); g.fill();

  return c;
}

/** Draw the minimap: track outline plus one dot per car. */
export function drawMinimap(g, x, y, w, h, track, cars) {
  const pad = 8;
  const sx = (w - pad * 2) / WORLD_W, sy = (h - pad * 2) / WORLD_H;
  const s = Math.min(sx, sy);
  const ox = x + (w - WORLD_W * s) / 2, oy = y + (h - WORLD_H * s) / 2;
  g.save();
  g.fillStyle = 'rgba(10,12,20,0.72)';
  g.beginPath(); g.roundRect(x, y, w, h, 10); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 1; g.stroke();
  g.beginPath();
  track.pts.forEach((p, i) => {
    const px = ox + p.x * s, py = oy + p.y * s;
    if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
  });
  g.closePath();
  g.strokeStyle = '#c8cdd6'; g.lineWidth = 3; g.stroke();
  for (const car of cars) {
    g.fillStyle = car.color;
    g.beginPath(); g.arc(ox + car.x * s, oy + car.y * s, car.isPlayer ? 5 : 4, 0, 7); g.fill();
    g.strokeStyle = '#fff'; g.lineWidth = 1; g.stroke();
  }
  g.restore();
}
