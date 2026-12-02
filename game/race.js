// race.js — laps, checkpoints, timing and positions. A lap counts only
// after the car has passed the quarter, half and three-quarter marks in
// order, so cutting a corner cannot fake a lap. Positions come from
// total race distance (laps completed plus distance along the lap).

export const TOTAL_LAPS = 3;
export const COUNTDOWN_SECONDS = 3;

export function createRace(cars) {
  return {
    cars,
    time: 0, // race clock, seconds since GO
    countdown: COUNTDOWN_SECONDS,
    phase: 'countdown', // countdown | racing | finished
    lapTimes: [],
    message: '',
    messageUntil: 0,
    wrongWay: false,
  };
}

/** Place the cars on the grid behind the start line, player last. */
export function gridCars(race, track, playerIndex) {
  const start = track.pointAt(0);
  const order = [];
  for (let i = 0; i < race.cars.length; i++) order.push(i);
  // Player starts at the back of the 4-car grid: the comeback is the race.
  order.sort((a, b) => (a === playerIndex ? 1 : 0) - (b === playerIndex ? 1 : 0));
  race.cars.forEach((car, i) => {
    const slot = order.indexOf(i);
    const row = Math.floor(slot / 2), col = slot % 2;
    const back = 30 + row * 62;
    const side = col === 0 ? -22 : 22;
    car.x = start.x - Math.cos(start.angle) * back - Math.sin(start.angle) * side;
    car.y = start.y - Math.sin(start.angle) * back + Math.cos(start.angle) * side;
    car.angle = start.angle;
    car.vx = 0; car.vy = 0; car.speed = 0;
    car.lap = 0; car.s = 0; car.progress = 0; car.finished = false;
    car.finishTime = 0; car.bestLap = 0; car.lapStart = 0; car.lapTimes = [];
    const near = track.nearest(car.x, car.y, -1);
    car.nearest = near.index;
    // The grid sits behind the line, so the nearest centreline point is
    // near the end of the lap: progress is negative until the car
    // crosses the line, which keeps the grid order in the standings.
    car.s = near.s; car.prevS = near.s;
    car.progress = near.s - track.length;
    car.checks = 0; // bitmask of checkpoints passed this lap
  });
}

function fmt(t) {
  if (!t || t <= 0) return '--:--.---';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(3)}`;
}
export { fmt as formatTime };

/** Advance lap/position bookkeeping for one car after its physics step. */
export function updateRaceCar(race, car, track, dt) {
  if (car.finished) return;
  const s = car.s;
  const prev = car.prevS ?? 0;
  // Moving backwards along the track (wrong way) is a big negative jump.
  let ds = s - prev;
  if (ds < -track.length / 2) ds += track.length;
  if (ds > track.length / 2) ds -= track.length;
  car.prevS = s;

  // Checkpoints at 25/50/75% of the lap, in order. A car sitting on the
  // grid behind the line is not mid-lap, so it collects none of them.
  const behindLine = car.lap === 0 && s > track.length * 0.85;
  const frac = s / track.length;
  if (!behindLine) {
    if (car.checks === 0 && frac > 0.22 && frac < 0.45) car.checks = 1;
    else if (car.checks === 1 && frac > 0.47 && frac < 0.72) car.checks = 2;
    else if (car.checks === 2 && frac > 0.72) car.checks = 3;
  }

  // Crossed the line: the wrap from ~length back to ~0.
  if (prev > track.length * 0.85 && s < track.length * 0.15 && car.checks === 3) {
    car.checks = 0;
    const lapTime = race.time - car.lapStart;
    if (car.lap > 0 || lapTime > 1) {
      car.lapTimes.push(lapTime);
      if (!car.bestLap || lapTime < car.bestLap) car.bestLap = lapTime;
    }
    car.lapStart = race.time;
    car.lap += 1;
    if (car.isPlayer) {
      if (car.lap === TOTAL_LAPS - 1) {
        race.message = 'FINAL LAP'; race.messageUntil = race.time + 2.5;
      } else if (car.lap < TOTAL_LAPS) {
        race.message = `LAP ${car.lap + 1}`; race.messageUntil = race.time + 1.5;
      }
    }
    if (car.lap >= TOTAL_LAPS) {
      car.finished = true;
      car.finishTime = race.time;
      if (car.isPlayer) {
        race.message = 'FINISH!'; race.messageUntil = race.time + 3;
      }
    }
  }
  car.progress = car.lap * track.length + (behindLine ? s - track.length : s);
}

/** Positions 1..4 by total race distance; finished cars keep their order. */
export function positions(race) {
  const sorted = [...race.cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
  const pos = new Map();
  sorted.forEach((car, i) => pos.set(car, i + 1));
  return { sorted, pos };
}

export function ordinal(n) {
  return n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`;
}
