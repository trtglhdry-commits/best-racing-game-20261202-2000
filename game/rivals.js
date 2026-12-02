// rivals.js — the three AI rivals. Each follows the racing line with its
// own lateral offset and skill, brakes for corners by reading the
// curvature ahead, and rubber-bands gently toward the player so the
// field stays close for the whole race instead of spreading out.

import { mulberry32 } from './track.js';

const RIVAL_DEFS = [
  { name: 'MARINA', color: '#22c8d8', skill: 0.97, offset: -16 },
  { name: 'KAI', color: '#b06ee8', skill: 0.93, offset: 14 },
  { name: 'SABLE', color: '#ffd23e', skill: 0.89, offset: 4 },
];

export function makeRivals(track, playerSpecIndex) {
  const rng = mulberry32(777);
  return RIVAL_DEFS.map((def, i) => ({
    ...def,
    // Rivals drive the other two car specs in rotation so every car on
    // the grid is visibly a different machine.
    specIndex: (playerSpecIndex + 1 + i) % 3,
    wobble: rng() * Math.PI * 2,
    aggression: 0.9 + rng() * 0.2,
  }));
}

/**
 * Drive one rival for a step. Returns an input shaped like the player's
 * ({up, down, left, right, drift}) so car.js steps both the same way.
 * `playerProgress` is the player's total race distance, for rubber-band.
 */
export function rivalInput(rival, car, track, playerProgress, dt, time) {
  const spec = car.spec;
  // Look ahead along the racing line; further ahead when fast, but
  // never so far that the car cuts the chord across a corner.
  const look = 60 + car.speed * 0.35;
  const target = track.pointAt(car.s + look);
  // Lateral offset weaves gently so rivals do not sit on one line.
  const weave = Math.sin(time * 0.7 + rival.wobble) * 10 + rival.offset;
  const tx = target.x - Math.sin(target.angle) * weave;
  const ty = target.y + Math.cos(target.angle) * weave;
  const dx = tx - car.x, dy = ty - car.y;
  const want = Math.atan2(dy, dx);
  let diff = want - car.angle;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;

  // Target speed from the curvature ahead: brake early for sharp bends.
  let maxCurv = 0;
  for (let d = 40; d <= 260; d += 40) {
    const c = Math.abs(track.pointAt(car.s + d).curv);
    if (c > maxCurv) maxCurv = c;
  }
  let targetSpeed = spec.topSpeed * rival.skill;
  if (maxCurv > 0.012) targetSpeed *= Math.max(0.40, 1 - (maxCurv - 0.012) * 18);
  // Rubber-band: a rival far behind the player runs a touch quicker,
  // one far ahead eases off — the field never spreads out.
  const gap = playerProgress - car.progress;
  targetSpeed *= 1 + Math.max(-0.10, Math.min(0.14, gap * 0.00045));

  const input = { up: false, down: false, left: false, right: false, drift: false };
  if (car.speed < targetSpeed) input.up = true;
  else if (car.speed > targetSpeed + 60) input.down = true;
  if (diff > 0.06) input.right = true;
  else if (diff < -0.06) input.left = true;
  // Drift through sharp bends, where it reads on screen.
  if (maxCurv > 0.028 && car.speed > 200) input.drift = true;
  return input;
}
