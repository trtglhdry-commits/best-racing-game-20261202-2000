// hud.js — everything drawn on top of the race: the top bar (lap,
// position, speed, time), the position tower, the minimap, countdown
// lights, and the menu / pause / results screens. HUD text is big and
// sits on solid chips so it reads at a glance, even shrunk to a
// contact-sheet thumbnail. The HUD never covers the road: it lives in
// the top bar and the corners.

import { formatTime, ordinal, TOTAL_LAPS } from './race.js';
import { drawMinimap } from './track.js';
import { CAR_SPECS } from './car.js';

const W = 1280, H = 720;

function chip(g, x, y, w, h, r = 10) {
  g.fillStyle = 'rgba(8,10,18,0.72)';
  g.beginPath(); g.roundRect(x, y, w, h, r); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.16)'; g.lineWidth = 1; g.stroke();
}

/** Top bar: LAP, position, speed, race clock, best lap. */
export function drawTopBar(g, race, player, pos, muted) {
  chip(g, 0, 0, W, 62, 0);
  g.textBaseline = 'middle';
  // Lap.
  g.fillStyle = '#ffb84d'; g.font = 'bold 30px system-ui, sans-serif'; g.textAlign = 'left';
  g.fillText(`LAP ${Math.min(player.lap + 1, TOTAL_LAPS)}/${TOTAL_LAPS}`, 18, 32);
  // Position, big in the centre-left.
  g.fillStyle = '#fff'; g.font = 'bold 34px system-ui, sans-serif';
  g.fillText(ordinal(pos), 210, 32);
  g.fillStyle = '#9aa3b2'; g.font = 'bold 15px system-ui, sans-serif';
  g.fillText('POSITION', 210, 54);
  // Speed, big in the centre.
  const kmh = Math.round(player.speed * 0.55);
  g.fillStyle = '#fff'; g.font = 'bold 40px system-ui, sans-serif'; g.textAlign = 'center';
  g.fillText(`${kmh}`, 640, 28);
  g.fillStyle = '#9aa3b2'; g.font = 'bold 14px system-ui, sans-serif';
  g.fillText('km/h', 640, 52);
  // Clock + best lap, right side.
  g.textAlign = 'right';
  g.fillStyle = '#fff'; g.font = 'bold 24px ui-monospace, monospace';
  g.fillText(formatTime(race.time), 1130, 24);
  g.fillStyle = '#9aa3b2'; g.font = 'bold 14px system-ui, sans-serif';
  g.fillText(`BEST ${formatTime(player.bestLap)}`, 1130, 50);
  // Mute state.
  g.fillStyle = muted ? '#e74c3c' : '#9aa3b2'; g.font = 'bold 15px system-ui, sans-serif';
  g.fillText(muted ? 'MUTED (M)' : 'SOUND (M)', 1262, 32);
  g.textAlign = 'left';
}

/** Position tower down the left edge: who is where, and the gap. */
export function drawPositionTower(g, sorted, posMap, player) {
  chip(g, 12, 78, 208, 34 + sorted.length * 30);
  g.textBaseline = 'middle';
  sorted.forEach((car, i) => {
    const y = 78 + 34 + i * 30;
    g.fillStyle = car.color;
    g.beginPath(); g.arc(30, y, 7, 0, 7); g.fill();
    g.fillStyle = car.isPlayer ? '#fff' : '#c8cdd6';
    g.font = `${car.isPlayer ? 'bold' : '400'} 17px system-ui, sans-serif`;
    g.textAlign = 'left';
    const gap = i === 0 ? '' : `  +${Math.max(0, (sorted[0].progress - car.progress) / 10).toFixed(0)}m`;
    g.fillText(`${i + 1}  ${car.name}${car.isPlayer ? ' (YOU)' : ''}${gap}`, 44, y);
  });
}

/** Countdown lights + big number while the race is about to start. */
export function drawCountdown(g, race) {
  const n = Math.ceil(race.countdown);
  const frac = race.countdown - Math.floor(race.countdown);
  const showLights = race.phase === 'countdown' || (race.phase === 'racing' && race.time < 0.9);
  if (!showLights) { g.textAlign = 'left'; return; }
  // Three lights, top centre, lighting up as the count falls.
  for (let i = 0; i < 3; i++) {
    const lit = race.countdown <= 3 - i;
    g.fillStyle = lit ? '#ff3b30' : 'rgba(255,255,255,0.25)';
    g.beginPath(); g.arc(590 + i * 50, 96, 17, 0, 7); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.4)'; g.lineWidth = 2; g.stroke();
  }
  if (race.phase === 'countdown') {
    g.save();
    g.globalAlpha = 0.55 + 0.45 * frac;
    g.fillStyle = '#fff'; g.font = 'bold 150px system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 24;
    g.fillText(String(Math.max(1, n)), 640, 330);
    g.restore();
  } else if (race.phase === 'racing' && race.time < 0.9) {
    g.save();
    g.fillStyle = '#7dff5e'; g.font = 'bold 120px system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 24;
    g.fillText('GO!', 640, 330);
    g.restore();
  }
  g.textAlign = 'left';
}

/** Centre toast for FINAL LAP / FINISH / OFF TRACK warnings. */
export function drawMessage(g, race) {
  if (race.time < race.messageUntil && race.message) {
    g.save();
    g.fillStyle = race.message === 'FINISH!' ? '#7dff5e' : '#ffb84d';
    g.font = 'bold 54px system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = 'rgba(0,0,0,0.7)'; g.shadowBlur = 18;
    g.fillText(race.message, 640, 200);
    g.restore(); g.textAlign = 'left';
  }
}

/** Title screen: poster-style, car select, controls. Returns button rects. */
export function drawTitle(g, selectedSpec) {
  g.fillStyle = 'rgba(8,10,20,0.62)'; g.fillRect(0, 0, W, H);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#ffb84d'; g.font = 'bold 22px system-ui, sans-serif';
  g.fillText('A  3-LAP  DUEL  AROUND  THE  COAST  AT  DUSK', 640, 96);
  g.fillStyle = '#fff'; g.font = 'bold 78px system-ui, sans-serif';
  g.shadowColor = 'rgba(0,0,0,0.7)'; g.shadowBlur = 26;
  g.fillText('LANTERN COAST', 640, 168);
  g.fillStyle = '#ff7a1a'; g.font = 'bold 78px system-ui, sans-serif';
  g.fillText('GRAND PRIX', 640, 248);
  g.shadowBlur = 0;
  g.fillStyle = '#d5dae2'; g.font = '20px system-ui, sans-serif';
  g.fillText('Out-brake the hairpin. Drift the S-curves. Beat three rivals to the flag.', 640, 312);

  // Car cards.
  const cards = [];
  CAR_SPECS.forEach((spec, i) => {
    const x = 300 + i * 240, y = 360, w = 210, h = 150;
    const sel = i === selectedSpec;
    g.fillStyle = sel ? 'rgba(255,157,46,0.22)' : 'rgba(255,255,255,0.07)';
    g.beginPath(); g.roundRect(x, y, w, h, 14); g.fill();
    g.strokeStyle = sel ? '#ff9d2e' : 'rgba(255,255,255,0.25)';
    g.lineWidth = sel ? 3 : 1; g.stroke();
    // Car silhouette.
    g.save(); g.translate(x + w / 2, y + 52); g.rotate(0);
    g.fillStyle = spec.color;
    g.beginPath(); g.roundRect(-52, -13, 104, 26, 10); g.fill();
    g.fillStyle = 'rgba(16,20,30,0.92)';
    g.beginPath(); g.roundRect(-14, -8, 34, 16, 5); g.fill();
    g.fillStyle = spec.dark; g.fillRect(-58, -16, 5, 32);
    g.restore();
    g.fillStyle = '#fff'; g.font = 'bold 24px system-ui, sans-serif';
    g.fillText(spec.name, x + w / 2, y + 104);
    g.fillStyle = '#c8cdd6'; g.font = '14px system-ui, sans-serif';
    g.fillText(spec.desc, x + w / 2, y + 130);
    cards.push({ x, y, w, h, spec: i });
  });

  // Start button.
  const btn = { x: 490, y: 552, w: 300, h: 64 };
  g.fillStyle = '#ff7a1a'; g.beginPath(); g.roundRect(btn.x, btn.y, btn.w, btn.h, 14); g.fill();
  g.fillStyle = '#fff'; g.font = 'bold 30px system-ui, sans-serif';
  g.fillText('START RACE  ▶', 640, btn.y + 33);
  g.fillStyle = '#9aa3b2'; g.font = '17px system-ui, sans-serif';
  g.fillText('Arrows / WASD to drive  •  SPACE to drift  •  P pause  •  R restart  •  M mute', 640, 664);
  g.textAlign = 'left';
  return { cards, startBtn: btn };
}

/** Pause overlay. */
export function drawPause(g) {
  g.fillStyle = 'rgba(8,10,20,0.6)'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#fff'; g.font = 'bold 64px system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('PAUSED', 640, 330);
  g.fillStyle = '#c8cdd6'; g.font = '22px system-ui, sans-serif';
  g.fillText('Press P to keep racing  •  R to restart', 640, 392);
  g.textAlign = 'left';
}

/** Results screen: final order, total time, best lap, restart prompt. */
export function drawResults(g, race, sorted, player, pos) {
  g.fillStyle = 'rgba(8,10,20,0.68)'; g.fillRect(0, 0, W, H);
  chip(g, 340, 110, 600, 480, 18);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = pos === 1 ? '#ffd23e' : '#fff';
  g.font = 'bold 58px system-ui, sans-serif';
  g.fillText(pos === 1 ? '🏆  YOU WIN!' : `RACE COMPLETE — ${ordinal(pos)}`, 640, 170);
  g.fillStyle = '#d5dae2'; g.font = '22px system-ui, sans-serif';
  g.fillText(`Total time  ${formatTime(player.finishTime)}      Best lap  ${formatTime(player.bestLap)}`, 640, 226);
  sorted.forEach((car, i) => {
    const y = 286 + i * 46;
    g.fillStyle = car.color;
    g.beginPath(); g.arc(420, y, 9, 0, 7); g.fill();
    g.fillStyle = car.isPlayer ? '#fff' : '#c8cdd6';
    g.font = `${car.isPlayer ? 'bold' : '400'} 24px system-ui, sans-serif`;
    g.textAlign = 'left';
    g.fillText(`${i + 1}  ${car.name}${car.isPlayer ? '  (YOU)' : ''}`, 444, y);
    g.textAlign = 'right';
    g.fillText(formatTime(car.finishTime), 860, y);
    g.textAlign = 'center';
  });
  g.fillStyle = '#ffb84d'; g.font = 'bold 24px system-ui, sans-serif';
  g.fillText('Press R to race again  •  T for the title screen', 640, 540);
  g.textAlign = 'left';
}

/** Minimap wrapper so main.js only imports hud.js for overlays. */
export function drawMap(g, track, cars) {
  drawMinimap(g, 1036, 556, 232, 152, track, cars);
}
