// audio.js — every sound is synthesized with the Web Audio API: no audio
// files, no network, no randomness in scheduling. The context only
// starts after the first gesture, and everything no-ops silently when
// audio is unavailable (headless runs still play).

const AudioSys = (() => {
  let ctx = null, master = null, musicBus = null, sfxBus = null, noiseBuf = null;
  let muted = false;
  try { muted = localStorage.getItem('lcgp-muted') === '1'; } catch (_) { /* storage unavailable */ }

  // Seeded PRNG for the shared noise buffer — deterministic, never Math.random.
  let _s = 0x9e3779b9;
  function rnd() {
    _s |= 0; _s = (_s + 0x6d2b79f5) | 0;
    let t = Math.imul(_s ^ (_s >>> 15), 1 | _s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = muted ? 0 : 0.9;
      master.connect(ctx.destination);
      musicBus = ctx.createGain(); musicBus.gain.value = 0.30; musicBus.connect(master);
      sfxBus = ctx.createGain(); sfxBus.gain.value = 0.9; sfxBus.connect(master);
      const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = rnd() * 2 - 1;
      noiseBuf = buf;
    } catch (_) { ctx = null; }
    return ctx;
  }

  function unlock() {
    const c = ensure(); if (!c) return;
    if (c.state === 'suspended') c.resume().catch(() => {});
  }

  function setMuted(m) {
    muted = !!m;
    try { localStorage.setItem('lcgp-muted', muted ? '1' : '0'); } catch (_) {}
    if (ctx && master) master.gain.setTargetAtTime(muted ? 0 : 0.9, ctx.currentTime, 0.02);
  }

  return {
    ensure, unlock, setMuted, toggleMute() { setMuted(!muted); return muted; },
    isMuted() { return muted; },
    get ctx() { return ctx; }, get musicBus() { return musicBus; },
    get sfxBus() { return sfxBus; }, get noiseBuf() { return noiseBuf; },
  };
})();

function tone({ type = 'sine', freq = 440, freqEnd = null, at = 0, dur = 0.15, vol = 0.4, bus = null }) {
  const c = AudioSys.ensure(); if (!c) return;
  try {
    const t0 = c.currentTime + at;
    const osc = c.createOscillator(), g = c.createGain();
    osc.type = type; osc.frequency.setValueAtTime(Math.max(1, freq), t0);
    if (freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(1, freqEnd), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.004);
    g.gain.setTargetAtTime(0.0001, t0 + 0.004, dur / 4);
    osc.connect(g); g.connect(bus || AudioSys.sfxBus);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  } catch (_) {}
}

function noise({ at = 0, dur = 0.2, vol = 0.4, filter = 'lowpass', freq = 1200, freqEnd = null, q = 1, bus = null }) {
  const c = AudioSys.ensure(); if (!c || !AudioSys.noiseBuf) return;
  try {
    const t0 = c.currentTime + at;
    const src = c.createBufferSource(); src.buffer = AudioSys.noiseBuf; src.loop = true;
    const f = c.createBiquadFilter(); f.type = filter; f.Q.value = q;
    f.frequency.setValueAtTime(freq, t0);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(Math.max(10, freqEnd), t0 + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.003);
    g.gain.setTargetAtTime(0.0001, t0 + 0.003, dur / 4);
    src.connect(f); f.connect(g); g.connect(bus || AudioSys.sfxBus);
    src.start(t0); src.stop(t0 + dur + 0.05);
  } catch (_) {}
}

function note(freq, at, dur, type = 'square', vol = 0.25) {
  tone({ type, freq, at, dur, vol });
}

export const SFX = {
  click() {
    tone({ type: 'sine', freq: 1900, freqEnd: 900, dur: 0.05, vol: 0.2 });
  },
  count(final = false) {
    tone({ type: 'sine', freq: final ? 880 : 440, dur: final ? 0.35 : 0.14, vol: 0.35 });
  },
  scrape() {
    noise({ dur: 0.16, vol: 0.4, filter: 'bandpass', freq: 2400, q: 2 });
    tone({ type: 'sawtooth', freq: 180, freqEnd: 90, dur: 0.12, vol: 0.15 });
  },
  drift() {
    noise({ dur: 0.28, vol: 0.16, filter: 'bandpass', freq: 900, q: 1.5 });
  },
  offTrack() {
    noise({ dur: 0.2, vol: 0.2, freq: 500, freqEnd: 200 });
  },
  win() {
    [523, 659, 784, 1047].forEach((f, i) => note(f, i * 0.11, 0.22, 'square', 0.22));
    note(1319, 0.44, 0.5, 'square', 0.22);
    tone({ type: 'sine', freq: 2093, at: 0.44, dur: 0.5, vol: 0.1 });
  },
  lose() {
    [392, 370, 349, 311].forEach((f, i) => note(f, i * 0.16, 0.25, 'triangle', 0.22));
  },
};

// Engine hum: two detuned oscillators whose pitch follows speed. One
// node pair for the whole race; setEngine(speed01) retunes it per frame.
const Engine = (() => {
  let osc1 = null, osc2 = null, gain = null, started = false;
  function start() {
    const c = AudioSys.ensure(); if (!c || started) return;
    try {
      osc1 = c.createOscillator(); osc1.type = 'sawtooth';
      osc2 = c.createOscillator(); osc2.type = 'square';
      gain = c.createGain(); gain.gain.value = 0.0;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
      osc1.connect(lp); osc2.connect(lp); lp.connect(gain); gain.connect(AudioSys.sfxBus);
      osc1.start(); osc2.start(); started = true;
    } catch (_) {}
  }
  function set(speed01, racing) {
    if (!started || !AudioSys.ctx) return;
    try {
      const t = AudioSys.ctx.currentTime;
      const f = 55 + speed01 * 165;
      osc1.frequency.setTargetAtTime(f, t, 0.05);
      osc2.frequency.setTargetAtTime(f * 1.5 + 3, t, 0.05);
      gain.gain.setTargetAtTime(racing ? 0.05 + speed01 * 0.05 : 0.02, t, 0.1);
    } catch (_) {}
  }
  function stop() {
    if (!started) return;
    try { gain.gain.setTargetAtTime(0, AudioSys.ctx.currentTime, 0.1); } catch (_) {}
  }
  return { start, set, stop };
})();

// Music: a tiny 16-step sequencer, C major pentatonic lead over roots,
// quiet under the SFX. Deterministic: patterns only, no random notes.
const Music = (() => {
  let timer = null, step = 0, nextTime = 0, bar = 0;
  const BPM = 126, SPB = 60 / BPM / 4;
  const N = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const TRACK = {
    lead: [72, null, 76, null, 79, null, 76, null, 81, null, 79, 76, 74, 76, null, null],
    bass: [48, null, null, 48, null, null, 53, null, 45, null, null, 45, null, null, 50, null],
    hat: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0],
    kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
  };
  function scheduleStep(s, t) {
    const at = Math.max(0, t - AudioSys.ctx.currentTime);
    const shift = bar % 4 === 3 ? 2 : 0; // every 4th bar lifts the lead
    if (TRACK.lead[s] != null) {
      tone({ type: 'square', freq: N(TRACK.lead[s] + shift), at, dur: SPB * 0.9, vol: 0.10, bus: AudioSys.musicBus });
    }
    if (TRACK.bass[s] != null) {
      tone({ type: 'triangle', freq: N(TRACK.bass[s]), at, dur: SPB * 1.8, vol: 0.18, bus: AudioSys.musicBus });
    }
    if (TRACK.hat[s]) noise({ at, dur: 0.03, vol: 0.05, filter: 'highpass', freq: 6000, bus: AudioSys.musicBus });
    if (TRACK.kick[s]) tone({ type: 'sine', freq: 120, freqEnd: 45, at, dur: 0.12, vol: 0.24, bus: AudioSys.musicBus });
  }
  function tick() {
    const c = AudioSys.ctx; if (!c) return;
    while (nextTime < c.currentTime + 0.1) {
      scheduleStep(step, nextTime);
      nextTime += SPB; step = (step + 1) % 16;
      if (step === 0) bar++;
    }
  }
  function start() {
    const c = AudioSys.ensure(); if (!c) return;
    if (timer) clearInterval(timer);
    step = 0; bar = 0; nextTime = c.currentTime + 0.05;
    timer = setInterval(tick, 25);
  }
  function stop() { if (timer) { clearInterval(timer); timer = null; } }
  return { start, stop };
})();

export { AudioSys, Engine, Music };
