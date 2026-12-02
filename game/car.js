// car.js — one car's physics and how it is drawn. The same step runs
// for the player and for every rival, so the field races by one ruleset.

import { TRACK_HALF } from './track.js';

// Three selectable cars, each with a different trade-off: top speed,
// acceleration and grip never all point the same way, so the choice
// changes how every corner is driven.
export const CAR_SPECS = [
  {
    id: 'comet', name: 'COMET', color: '#ff7a1a', dark: '#c85a08',
    topSpeed: 520, accel: 340, grip: 5.2, turn: 2.9,
    desc: 'Balanced — quick everywhere',
    nose: 'sleek', spoiler: true, length: 46, width: 22,
  },
  {
    id: 'zephyr', name: 'ZEPHYR', color: '#22c8d8', dark: '#0e8ba0',
    topSpeed: 580, accel: 300, grip: 3.9, turn: 3.2,
    desc: 'Fastest — loose in corners',
    nose: 'long', spoiler: false, length: 52, width: 20,
  },
  {
    id: 'bulwark', name: 'BULWARK', color: '#8fd41f', dark: '#5da30a',
    topSpeed: 480, accel: 400, grip: 6.4, turn: 2.6,
    desc: 'Grippy — rockets out of corners',
    nose: 'stub', spoiler: true, length: 42, width: 24,
  },
];

export function makeCar(spec, x, y, angle) {
  return {
    spec, color: spec.color, isPlayer: false,
    x, y, angle, vx: 0, vy: 0,
    speed: 0, drifting: false, offTrack: false, scraping: false,
    nearest: 0, lap: 0, s: 0, progress: 0, finished: false,
    finishTime: 0, bestLap: 0, lapStart: 0, lapTimes: [],
    smoke: 0, // cooldown for smoke puffs while drifting
  };
}

/**
 * Arcade car step. Velocity is split into forward and lateral parts:
 * the engine pushes forward, steering turns the nose, and grip bleeds
 * lateral speed away — less grip while the handbrake is held, which is
 * what makes a drift. Off the asphalt the car drags hard; past the
 * barrier line it scrapes, sparks, and is pushed back onto the track.
 * Returns nothing; mutates the car. `events` collects scrape/drift
 * notifications for sound and particles.
 */
export function stepCar(car, input, dt, track, events) {
  const spec = car.spec;

  // Steering turns the nose first; velocity is then decomposed in the
  // NEW frame, so a turning nose leaves the velocity behind as lateral
  // slide — grip bleeds it away, the handbrake lets it build into a drift.
  const steer = (input.left ? -1 : 0) + (input.right ? 1 : 0);
  const ofx = Math.cos(car.angle), ofy = Math.sin(car.angle);
  const preVf = car.vx * ofx + car.vy * ofy; // forward speed before the turn
  const turnRate = spec.turn * (0.55 + 0.45 * (1 - Math.abs(preVf) / spec.topSpeed));
  const speedFactor = Math.min(1, Math.abs(preVf) / 220);
  car.angle += steer * turnRate * speedFactor * (preVf >= 0 ? 1 : -1) * dt * (input.drift ? 1.4 : 1);

  const fx = Math.cos(car.angle), fy = Math.sin(car.angle);
  let vf = car.vx * fx + car.vy * fy; // forward speed
  let vl = -car.vx * fy + car.vy * fx; // lateral speed

  // Engine / brake / reverse.
  if (input.up) vf += spec.accel * dt;
  if (input.down) vf -= (vf > 20 ? 620 : 260) * dt;
  // Drag grows with speed; rolling drag always applies.
  vf -= vf * (0.22 + Math.abs(vf) * 0.00045) * dt;
  if (vf > spec.topSpeed) vf = spec.topSpeed;
  if (vf < -140) vf = -140;

  // Grip: lateral speed decays toward zero. Drifting cuts grip hard.
  const grip = input.drift ? spec.grip * 0.32 : spec.grip;
  vl *= Math.exp(-grip * dt);
  // The handbrake kicks the tail out: steering while sliding adds
  // lateral speed, which is what makes a drift read on screen.
  if (input.drift && Math.abs(vf) > 180) vl += steer * 170 * dt;

  // Recompose velocity from the (possibly turned) nose.
  const nfx = Math.cos(car.angle), nfy = Math.sin(car.angle);
  car.vx = nfx * vf - nfy * vl;
  car.vy = nfy * vf + nfx * vl;
  car.x += car.vx * dt;
  car.y += car.vy * dt;

  // Track position: nearest centreline sample, distance off the asphalt.
  const near = track.nearest(car.x, car.y, car.nearest);
  car.nearest = near.index;
  car.s = near.s;
  const off = near.dist - TRACK_HALF;
  car.offTrack = off > 0;
  car.scraping = false;
  if (off > 0) {
    // Grass and sand drag the car down hard.
    car.vx *= Math.exp(-1.6 * dt);
    car.vy *= Math.exp(-1.6 * dt);
    if (off > 34) {
      // Barrier: push back onto the track, kill outward speed, spark.
      const p = track.pts[near.index];
      const nx = (car.x - p.x) / (near.dist || 1), ny = (car.y - p.y) / (near.dist || 1);
      car.x = p.x + nx * (TRACK_HALF + 30);
      car.y = p.y + ny * (TRACK_HALF + 30);
      const out = car.vx * nx + car.vy * ny;
      if (out > 0) { car.vx -= nx * out * 1.4; car.vy -= ny * out * 1.4; }
      car.scraping = true;
      if (events) events.push({ type: 'scrape', x: car.x, y: car.y });
    }
  }

  car.speed = Math.hypot(car.vx, car.vy);
  // Only the handbrake makes a drift: ordinary cornering slides a
  // little, but smoke and tyre marks belong to a real slide.
  car.drifting = input.drift && Math.abs(vl) > 45 && car.speed > 170 && !car.offTrack;
  if (car.drifting && events) {
    car.smoke -= dt;
    if (car.smoke <= 0) {
      car.smoke = 0.05;
      const bx = car.x - nfx * spec.length * 0.45, by = car.y - nfy * spec.length * 0.45;
      events.push({ type: 'smoke', x: bx, y: by });
      events.push({ type: 'mark', x: bx, y: by, angle: car.angle });
    }
  }
}

/** Draw one car from above: body, nose shape, cabin, spoiler, number,
 * headlights. Silhouette + colour tell the cars apart at a glance. */
export function drawCar(g, car) {
  const spec = car.spec;
  const L = spec.length, W = spec.width;
  g.save();
  g.translate(car.x, car.y);
  g.rotate(car.angle);
  // Soft shadow, offset down-right.
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.beginPath(); g.roundRect(-L / 2 + 3, -W / 2 + 4, L, W, 7); g.fill();
  // Body — the car's own colour (rivals carry their identity colour,
  // the player carries the chosen spec colour).
  g.fillStyle = car.color;
  g.beginPath();
  if (spec.nose === 'long') {
    g.moveTo(L / 2 + 6, 0); g.lineTo(L / 2 - 4, -W / 2); g.lineTo(-L / 2, -W / 2);
    g.lineTo(-L / 2, W / 2); g.lineTo(L / 2 - 4, W / 2); g.closePath();
  } else if (spec.nose === 'stub') {
    g.roundRect(-L / 2, -W / 2, L, W, 9);
  } else {
    g.moveTo(L / 2, 0); g.lineTo(L / 2 - 8, -W / 2); g.lineTo(-L / 2 + 4, -W / 2);
    g.lineTo(-L / 2 + 4, W / 2); g.lineTo(L / 2 - 8, W / 2); g.closePath();
  }
  g.fill();
  // Dark outline so the car reads on any asphalt.
  g.strokeStyle = spec.dark; g.lineWidth = 2; g.stroke();
  // Cabin / windshield.
  g.fillStyle = 'rgba(16,20,30,0.92)';
  g.beginPath(); g.roundRect(-L * 0.12, -W * 0.32, L * 0.32, W * 0.64, 4); g.fill();
  g.fillStyle = 'rgba(140,200,255,0.5)';
  g.beginPath(); g.roundRect(L * 0.12, -W * 0.30, L * 0.10, W * 0.60, 3); g.fill();
  // Spoiler.
  if (spec.spoiler) {
    g.fillStyle = spec.dark;
    g.fillRect(-L / 2 - 2, -W / 2 - 2, 5, W + 4);
  }
  // Racing stripe + number.
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.fillRect(-L * 0.05, -2, L * 0.42, 4);
  g.fillStyle = '#fff'; g.font = 'bold 11px system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(car.number || '1', -L * 0.28, 0);
  // Headlights.
  g.fillStyle = '#ffe9a8';
  g.fillRect(L / 2 - 3, -W / 2 + 2, 3, 4); g.fillRect(L / 2 - 3, W / 2 - 6, 3, 4);
  g.restore();
}
