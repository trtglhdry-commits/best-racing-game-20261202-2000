// main.js — Lantern Coast Grand Prix: the loop, the camera, particles,
// the screen state machine, and deterministic screenshot staging.
// Fixed 60 Hz timestep; the simulation never reads the wall clock, so
// the same inputs always produce the same race.

import { buildTrack, drawStaticLayer, WORLD_W, WORLD_H } from './track.js';
import { CAR_SPECS, makeCar, stepCar, drawCar } from './car.js';
import { makeRivals, rivalInput } from './rivals.js';
import {
  createRace, gridCars, updateRaceCar, positions, ordinal,
  TOTAL_LAPS, COUNTDOWN_SECONDS,
} from './race.js';
import { AudioSys, Engine, Music, SFX } from './audio.js';
import { createInput } from './input.js';
import {
  drawTopBar, drawPositionTower, drawCountdown, drawMessage,
  drawTitle, drawPause, drawResults, drawMap,
} from './hud.js';

const canvas = document.getElementById('game');
const g = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const W = 1280, H = 720;
const DT = 1 / 60;
const ZOOM = 0.62;

const track = buildTrack();
const staticLayer = drawStaticLayer(track);
const input = createInput(canvas);

let selectedSpec = 0;
let cars = [];
let rivals = [];
let race = null;
let screen = 'title'; // title | race | paused
let frozen = false; // screenshot staging: render one frozen state
let shake = 0;
let time = 0; // wall-independent frame clock, seconds
let lastBeep = -1;
let forceDriftSteps = 0; // screenshot staging: hold the handbrake
let offTrackSfxAt = 0;
let driftSfxAt = 0;

const marks = []; // tyre marks: {x, y, angle, life}
const smoke = []; // drift smoke puffs
const sparks = []; // barrier scrape sparks

function buildCars() {
  cars = [];
  const player = makeCar(CAR_SPECS[selectedSpec], 0, 0, 0);
  player.isPlayer = true; player.name = CAR_SPECS[selectedSpec].name; player.number = '1';
  cars.push(player);
  rivals = makeRivals(track, selectedSpec);
  rivals.forEach((rival, i) => {
    const car = makeCar(CAR_SPECS[rival.specIndex], 0, 0, 0);
    car.color = rival.color; car.name = rival.name; car.number = String(i + 2);
    cars.push(car);
  });
}

function startRace() {
  race = createRace(cars);
  gridCars(race, track, 0);
  screen = 'race';
  lastBeep = -1;
  marks.length = 0; smoke.length = 0; sparks.length = 0;
  AudioSys.unlock();
  Engine.start();
}

function placeCarAt(car, frac, lateral, lap, lapStart, lapTimes, bestLap, entrySpeed = 300) {
  const p = track.pointAt(track.length * frac);
  car.x = p.x - Math.sin(p.angle) * lateral;
  car.y = p.y + Math.cos(p.angle) * lateral;
  car.angle = p.angle;
  car.vx = Math.cos(p.angle) * entrySpeed; car.vy = Math.sin(p.angle) * entrySpeed;
  car.lap = lap; car.s = track.length * frac;
  car.nearest = track.nearest(car.x, car.y, -1).index;
  car.prevS = car.s; car.checks = 0;
  // The staged car has already passed the checkpoints behind it, so a
  // later line crossing counts the lap instead of being ignored.
  car.checks = frac > 0.72 ? 3 : frac > 0.47 ? 2 : frac > 0.22 ? 1 : 0;
  car.lapStart = lapStart; car.lapTimes = lapTimes; car.bestLap = bestLap;
  car.progress = car.lap * track.length + car.s;
}

/** Autopilot: the same racing-line driver as the rivals, used to stage
 * screenshots and to let a staged race settle into a natural state. */
function autopilotInput(car, rivalDef) {
  const inp = rivalInput(rivalDef, car, track, cars[0].progress, DT, time);
  // Drift through sharp bends so the staged frames show smoke and marks.
  let maxCurv = 0;
  for (let d = 40; d <= 220; d += 40) {
    const c = Math.abs(track.pointAt(car.s + d).curv);
    if (c > maxCurv) maxCurv = c;
  }
  if (maxCurv > 0.028 && car.speed > 200) inp.drift = true;
  return inp;
}

const autoDef = { skill: 0.96, offset: 0, wobble: 0, aggression: 1 };

/** Deterministic screenshot staging: ?shot=start|cover|drift|finish.
 * The game steps a fixed number of fixed timesteps with the autopilot,
 * then freezes — the rendered frame is identical on every run. */
function setupShot(kind) {
  buildCars();
  race = createRace(cars);
  gridCars(race, track, 0);
  screen = 'race';
  const player = cars[0];
  if (kind === 'start') {
    race.countdown = 2.15;
    race.phase = 'countdown';
  } else if (kind === 'cover') {
    // Lap 2 of 3, storming up to the gantry on the final corner exit:
    // the cover shows the track, the checkered gantry, the HUD and a
    // 2nd-place fight. Lap 1 took 14.6s; lap 2 is 97% done at 28.7s.
    race.phase = 'racing'; race.countdown = 0; race.time = 28.7;
    placeCarAt(cars[1], 0.985, -14, 1, 14.6, [14.6], 14.6);
    placeCarAt(player, 0.97, 16, 1, 14.6, [14.6], 14.6);
    placeCarAt(cars[2], 0.95, -18, 1, 14.6, [14.6], 14.6);
    placeCarAt(cars[3], 0.935, 14, 1, 14.6, [14.6], 14.6);
    for (let i = 0; i < 60; i++) stepRace(DT, true);
  } else if (kind === 'drift') {
    // Lap 2, sideways through the lantern hairpin: smoke, tyre marks,
    // kerbs. Few steps, so the car is still mid-corner when it freezes.
    race.phase = 'racing'; race.countdown = 0; race.time = 27.1;
    placeCarAt(player, 0.86, -10, 1, 14.6, [14.6], 14.6, 420);
    placeCarAt(cars[1], 0.895, 12, 1, 14.6, [14.6], 14.6);
    placeCarAt(cars[2], 0.825, -16, 1, 14.6, [14.6], 14.6);
    placeCarAt(cars[3], 0.79, 16, 1, 14.6, [14.6], 14.6);
    forceDriftSteps = 45; // hold the handbrake through the hairpin
    for (let i = 0; i < 45; i++) stepRace(DT, true);
  } else if (kind === 'finish') {
    race.phase = 'finished'; race.countdown = 0; race.time = 44.4;
    const times = [44.4, 45.1, 45.9, 46.8];
    cars.forEach((car, i) => {
      car.finished = true; car.finishTime = times[i];
      car.lap = TOTAL_LAPS; car.lapTimes = [14.6, 14.8, 15.0];
      car.bestLap = 14.6; car.progress = TOTAL_LAPS * track.length;
    });
  }
  frozen = true;
}

function handleEvents(events) {
  for (const ev of events) {
    if (ev.type === 'smoke') {
      if (smoke.length < 120) smoke.push({ x: ev.x, y: ev.y, vx: 0, vy: 0, life: 1.6, size: 13 });
    } else if (ev.type === 'mark') {
      marks.push({ x: ev.x, y: ev.y, angle: ev.angle, life: 1 });
      if (marks.length > 600) marks.shift();
    } else if (ev.type === 'scrape') {
      shake = 9;
      if (sparks.length < 60) {
        for (let k = 0; k < 6; k++) {
          sparks.push({ x: ev.x, y: ev.y, vx: (k - 2.5) * 60, vy: -40 - k * 18, life: 0.4 });
        }
      }
    }
  }
}

function stepRace(dt, auto) {
  const player = cars[0];
  if (race.phase === 'countdown') {
    race.countdown -= dt;
    const n = Math.ceil(race.countdown);
    if (n !== lastBeep && n >= 1) { lastBeep = n; SFX.count(false); }
    if (race.countdown <= 0) {
      race.phase = 'racing'; race.time = 0;
      cars.forEach((c) => { c.lapStart = 0; });
      SFX.count(true);
      Music.start();
    }
    return;
  }
  if (race.phase !== 'racing' && race.phase !== 'finished') return;
  if (race.phase === 'racing') race.time += dt;

  // Player input: live keys, or the autopilot when staging screenshots.
  const pin = auto ? autopilotInput(player, autoDef) : input.drive();
  if (forceDriftSteps > 0) { pin.drift = true; forceDriftSteps--; }
  const events = [];
  stepCar(player, pin, dt, track, events);
  updateRaceCar(race, player, track, dt);
  handleEvents(events);

  rivals.forEach((rival, i) => {
    const car = cars[i + 1];
    if (car.finished) return;
    const ev = [];
    stepCar(car, rivalInput(rival, car, track, player.progress, dt, time), dt, track, ev);
    updateRaceCar(race, car, track, dt);
    handleEvents(ev);
  });

  // Wrong-way warning for the player.
  if (!player.finished && player.speed > 120) {
    const ds = player.progress - (player.prevProgress ?? player.progress);
    if (ds < -2) { race.message = 'WRONG WAY!'; race.messageUntil = race.time + 1.2; }
    player.prevProgress = player.progress;
  }

  // Sound + shake feedback, throttled so it never stacks.
  if (player.scraping && race.time - offTrackSfxAt > 0.4) { offTrackSfxAt = race.time; SFX.scrape(); }
  else if (player.offTrack && player.speed > 120 && race.time - offTrackSfxAt > 0.6) {
    offTrackSfxAt = race.time; SFX.offTrack();
  }
  if (player.drifting && race.time - driftSfxAt > 0.3) { driftSfxAt = race.time; SFX.drift(); }
  Engine.set(Math.min(1, player.speed / player.spec.topSpeed), race.phase === 'racing');

  // Particles age.
  for (const p of smoke) { p.life -= dt * 0.8; p.size += dt * 30; p.y -= dt * 8; }
  for (let i = smoke.length - 1; i >= 0; i--) if (smoke[i].life <= 0) smoke.splice(i, 1);
  for (const p of sparks) { p.life -= dt * 2.4; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 300 * dt; }
  for (let i = sparks.length - 1; i >= 0; i--) if (sparks[i].life <= 0) sparks.splice(i, 1);
  for (const m of marks) m.life -= dt * 0.02;
  if (shake > 0) shake = Math.max(0, shake - dt * 26);

  // Player finished: show results, stop the music, play the fanfare.
  if (player.finished && race.phase === 'racing') {
    race.phase = 'finished';
    Music.stop(); Engine.stop();
    const { pos } = positions(race);
    if (pos.get(player) === 1) SFX.win(); else SFX.lose();
  }
  // All rivals done too: nothing more to simulate.
  if (race.phase === 'finished' && cars.every((c) => c.finished)) {
    // Keep rendering the frozen table; stepping is harmless but idle.
  }
}

function updateTitle(dt) {
  for (const click of input.consumeClicks()) {
    AudioSys.unlock();
    const ui = titleUI;
    if (!ui) continue;
    for (const card of ui.cards) {
      if (click.x >= card.x && click.x <= card.x + card.w && click.y >= card.y && click.y <= card.y + card.h) {
        if (card.spec !== selectedSpec) { selectedSpec = card.spec; buildCars(); gridCars(race, track, 0); SFX.click(); }
      }
    }
    const b = ui.startBtn;
    if (click.x >= b.x && click.x <= b.x + b.w && click.y >= b.y && click.y <= b.y + b.h) {
      SFX.click(); startRace();
    }
  }
  if (input.pressed('Enter')) { startRace(); }
}

let titleUI = null;

function render() {
  const player = cars[0];
  // Camera follows the player, clamped inside the world with a margin.
  const viewW = W / ZOOM, viewH = H / ZOOM;
  let cx = player.x, cy = player.y;
  if (screen === 'title') { const s = track.pointAt(0); cx = s.x + 60; cy = s.y - 40; }
  cx = Math.max(viewW / 2 - 200, Math.min(WORLD_W - viewW / 2 + 200, cx));
  cy = Math.max(viewH / 2 - 200, Math.min(WORLD_H - viewH / 2 + 200, cy));
  const shx = Math.sin(time * 91) * shake, shy = Math.cos(time * 113) * shake;

  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#141021'; g.fillRect(0, 0, W, H);
  g.save();
  g.translate(W / 2, H / 2);
  g.scale(ZOOM, ZOOM);
  g.translate(-cx + shx, -cy + shy);
  g.drawImage(staticLayer, 0, 0);
  // Tyre marks.
  for (const m of marks) {
    if (m.life <= 0.05) continue;
    g.save(); g.translate(m.x, m.y); g.rotate(m.angle);
    g.fillStyle = `rgba(8,8,10,${0.65 * m.life})`;
    g.fillRect(-11, -3, 22, 6);
    g.restore();
  }
  // Cars, rivals first so the player draws on top.
  for (let i = cars.length - 1; i >= 0; i--) drawCar(g, cars[i]);
  // Smoke puffs.
  for (const p of smoke) {
    g.fillStyle = `rgba(215,215,220,${0.4 * p.life})`;
    g.beginPath(); g.arc(p.x, p.y, p.size, 0, 7); g.fill();
  }
  // Sparks.
  g.strokeStyle = '#ffb84d'; g.lineWidth = 2;
  for (const p of sparks) {
    g.globalAlpha = Math.max(0, p.life * 2);
    g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03); g.stroke();
  }
  g.globalAlpha = 1;
  g.restore();

  // Speed lines at the screen edges when flat-out.
  if (race && race.phase === 'racing' && player.speed > 400) {
    const a = Math.min(0.5, (player.speed - 400) / 300);
    g.strokeStyle = `rgba(255,255,255,${a})`; g.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      const y = ((i * 97 + Math.floor(time * 600)) % 700) + 10;
      g.beginPath(); g.moveTo(8, y); g.lineTo(8 + 46, y); g.stroke();
      g.beginPath(); g.moveTo(W - 8, y + 30); g.lineTo(W - 54, y + 30); g.stroke();
    }
  }

  // HUD + screens.
  if (screen === 'title') {
    titleUI = drawTitle(g, selectedSpec);
  } else if (race) {
    const { sorted, pos } = positions(race);
    drawTopBar(g, race, player, pos.get(player), AudioSys.isMuted());
    if (race.phase !== 'finished') {
      drawPositionTower(g, sorted, pos, player);
      drawMap(g, track, cars);
      drawCountdown(g, race);
      drawMessage(g, race);
      if (player.offTrack && player.speed > 60) {
        g.fillStyle = '#ffb84d'; g.font = 'bold 22px system-ui, sans-serif';
        g.textAlign = 'center'; g.fillText('OFF TRACK — SLOWING', 640, 92); g.textAlign = 'left';
      }
    }
    if (screen === 'paused') drawPause(g);
    else if (race.phase === 'finished') drawResults(g, race, sorted, player, pos.get(player));
  }
}

// ---- boot ----
buildCars();
race = createRace(cars);
gridCars(race, track, 0);
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
if (shot) setupShot(shot);

['pointerdown', 'keydown'].forEach((ev) =>
  window.addEventListener(ev, () => AudioSys.unlock(), { passive: true }));
window.addEventListener('keydown', (e) => {
  if (e.key === 'm' || e.key === 'M') AudioSys.toggleMute();
  if (e.key === 'p' || e.key === 'P') {
    if (screen === 'race' && race.phase !== 'finished') screen = 'paused';
    else if (screen === 'paused') screen = 'race';
  }
  if (e.key === 'r' || e.key === 'R') {
    if (screen !== 'title') { buildCars(); startRace(); }
  }
  if (e.key === 't' || e.key === 'T') {
    if (screen !== 'title') {
      buildCars(); race = createRace(cars); gridCars(race, track, 0);
      screen = 'title'; Music.stop(); Engine.stop();
    }
  }
});

let last = performance.now();
let acc = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const frame = Math.min(now - last, 250);
  last = now;
  time += frame / 1000;
  if (!frozen) {
    acc += frame;
    while (acc >= DT * 1000) {
      if (screen === 'title') updateTitle(DT);
      else if (screen === 'race') stepRace(DT, false);
      acc -= DT * 1000;
    }
    // Clicks on the title screen are consumed inside updateTitle; drain
    // any stray clicks elsewhere so they never pile up.
    input.consumeClicks();
  }
  render();
  // Debug hook for automated playtests: current race state, live.
  window.__race = {
    screen, phase: race ? race.phase : null,
    lap: cars[0] ? cars[0].lap : 0,
    pos: race ? positions(race).pos.get(cars[0]) : 0,
    speed: cars[0] ? Math.round(cars[0].speed) : 0,
    finished: cars[0] ? cars[0].finished : false,
    time: race ? race.time : 0,
    x: cars[0] ? Math.round(cars[0].x) : 0,
    y: cars[0] ? Math.round(cars[0].y) : 0,
  };
  if (statusEl && race) {
    statusEl.textContent = `Lap ${Math.min(cars[0].lap + 1, TOTAL_LAPS)} of ${TOTAL_LAPS}, ${ordinal(positions(race).pos.get(cars[0]))}, ${Math.round(cars[0].speed * 0.55)} kilometres per hour`;
  }
}
requestAnimationFrame(loop);
