[![make.fun](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/trtglhdry-commits/best-racing-game-20261202-2000/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/trtglhdry-commits/best-racing-game-20261202-2000/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)

# Lantern Coast Grand Prix

A top-down 2D racing game for the make.fun "best racing game" bounty. Race
3 laps around the Lantern Coast circuit — a beach straight, a cliff bend, a
fast dusk sweeper, an S-curve and a tight lantern hairpin — against three
AI rivals who rubber-band to keep the field close until the flag.

## How to play

- Pick one of three cars on the title screen — **Comet** (balanced),
  **Zephyr** (fastest, loose in corners) or **Bulwark** (grippy, rockets
  out of corners) — then hit **START RACE**.
- Beat the 3-2-1 lights, race 3 laps, and finish ahead of Marina, Kai and
  Sable. Brake early for the hairpin, drift the S-curves, and stay on the
  asphalt: grass drags you down and the barrier sparks.
- Your position, lap, speed, race time and best lap are in the top bar;
  the live standings run down the left and the minimap sits bottom-right.

## Controls

- **Arrows / WASD** — steer, accelerate, brake / reverse
- **Space** — handbrake drift (smoke + tyre marks)
- **P** — pause · **R** — restart · **M** — mute · **Enter** — start

## Run it

Serve `game/` with any static server and open `game/index.html` in desktop
Chrome — no build step, no network requests, all sound synthesized with
the Web Audio API. `main.ts` (Node 22, stdlib only) hands the game in:
it copies `game/` and `screenshots/` to `/output` and writes
`/output/dossier.json`.

## Structure

- `game/track.js` — the circuit: spline, kerbs, gantry, scenery, minimap
- `game/car.js` — car physics (engine, grip, drift, off-track, barrier)
- `game/rivals.js` — AI rivals: racing line, corner braking, rubber-band
- `game/race.js` — laps, checkpoints, timing, positions
- `game/audio.js` — synthesized engine, SFX and music (Web Audio only)
- `game/hud.js` — top bar, standings, countdown, menus, results
- `game/input.js` — keyboard + mouse
- `game/main.js` — fixed-timestep loop, camera, particles, shot staging
