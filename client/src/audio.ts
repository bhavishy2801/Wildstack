/** All sound is synthesised, so there are no audio files to load or license. */
type Sfx = 'tick' | 'deal' | 'select' | 'chips' | 'mult' | 'times' | 'cash' | 'level' | 'win' | 'lose' | 'buy' | 'deny' | 'shatter' | 'total' | 'join' | 'slam' | 'boss' | 'shutter' | 'open';

let ctx: AudioContext | null = null;
let sfx: GainNode;
let amb: GainNode;
let rainGain: GainNode;
let noiseBuf: AudioBuffer;
let vol = { sound: 0.7, ambience: 0.4 };
let beat = 0;
let clock = 0;

function start(): void {
  if (ctx) return;
  ctx = new AudioContext();
  const out = ctx.createDynamicsCompressor();
  out.connect(ctx.destination);
  sfx = ctx.createGain();
  amb = ctx.createGain();
  sfx.connect(out);
  amb.connect(out);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const rain = ctx.createBufferSource();
  rain.buffer = noiseBuf;
  rain.loop = true;
  const lo = ctx.createBiquadFilter();
  lo.type = 'lowpass';
  lo.frequency.value = 1500;
  const hi = ctx.createBiquadFilter();
  hi.type = 'highpass';
  hi.frequency.value = 320;
  rainGain = ctx.createGain();
  rainGain.gain.value = 0.12;
  rain.connect(lo).connect(hi).connect(rainGain).connect(amb);
  rain.start();
  apply();
  clock = ctx.currentTime + 0.5;
  setInterval(music, 400);
}
/** Browsers only allow sound after a gesture. */
for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => { start(); if (ctx!.state === 'suspended') void ctx!.resume(); }, { passive: true });
document.addEventListener('visibilitychange', () => { if (ctx) void (document.hidden ? ctx.suspend() : ctx.resume()); });

function apply(): void {
  if (!ctx) return;
  sfx.gain.setTargetAtTime(vol.sound ** 2, ctx.currentTime, 0.05);
  amb.gain.setTargetAtTime(vol.ambience ** 2, ctx.currentTime, 0.1);
}
export function setVolume(sound: number, ambience: number): void { vol = { sound, ambience }; apply(); }
export function setRain(v: number): void { if (ctx) rainGain.gain.setTargetAtTime(0.05 + 0.22 * v, ctx.currentTime, 1.5); }

function tone(to: AudioNode, f: number, at: number, len: number, gain: number, type: OscillatorType = 'sine', slide = 1): void {
  const o = ctx!.createOscillator();
  const g = ctx!.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, at);
  if (slide !== 1) o.frequency.exponentialRampToValueAtTime(f * slide, at + len);
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(gain, at + Math.min(0.008, len / 4));
  g.gain.exponentialRampToValueAtTime(0.0005, at + len);
  o.connect(g).connect(to);
  o.start(at);
  o.stop(at + len + 0.02);
}
function hiss(at: number, len: number, freq: number, gain: number, q = 1): void {
  const s = ctx!.createBufferSource();
  s.buffer = noiseBuf;
  const f = ctx!.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx!.createGain();
  g.gain.setValueAtTime(gain, at);
  g.gain.exponentialRampToValueAtTime(0.0005, at + len);
  s.connect(f).connect(g).connect(sfx);
  s.start(at, Math.random() * 2, len + 0.05);
}

/** Slow four-chord loop with sparse high notes, scheduled just ahead of time. */
const CHORDS = [[110, 164.81, 196, 261.63], [87.31, 130.81, 174.61, 220], [98, 146.83, 196, 246.94], [82.41, 123.47, 164.81, 196]];
const HIGH = [440, 523.25, 587.33, 659.25, 783.99];
function music(): void {
  if (!ctx || ctx.state !== 'running') return;
  if (clock < ctx.currentTime) clock = ctx.currentTime + 0.1;
  while (clock < ctx.currentTime + 1) {
    const chord = CHORDS[Math.floor(beat / 8) % 4]!;
    if (vol.ambience > 0) {
      if (beat % 8 === 0) for (const f of chord) { tone(amb, f, clock, 5.4, 0.05, 'triangle'); tone(amb, f * 1.004, clock, 5.4, 0.03); }
      if (beat % 4 === 0) tone(amb, chord[0]! / 2, clock, 1.6, 0.11);
      if (Math.random() < 0.3) tone(amb, HIGH[Math.floor(Math.random() * 5)]!, clock, 1.8, 0.022);
    }
    beat++;
    clock += 0.68;
  }
}

export function play(s: Sfx, step = 0): void {
  if (!ctx || ctx.state !== 'running' || vol.sound === 0) return;
  const t = ctx.currentTime;
  const up = 2 ** (Math.min(step, 26) / 12);
  switch (s) {
    case 'tick': return tone(sfx, 900, t, 0.04, 0.1, 'triangle');
    case 'select': hiss(t, 0.05, 2600, 0.16); return tone(sfx, 520, t, 0.05, 0.08, 'triangle');
    case 'deal': return hiss(t, 0.09, 1900 + Math.random() * 700, 0.22);
    case 'chips': tone(sfx, 620 * up, t, 0.11, 0.16, 'triangle'); return hiss(t, 0.03, 4200, 0.1);
    case 'mult': tone(sfx, 370 * up, t, 0.16, 0.18, 'triangle'); return tone(sfx, 740 * up, t, 0.1, 0.05, 'square');
    case 'times': tone(sfx, 220 * up, t, 0.3, 0.22, 'sawtooth', 1.5); return tone(sfx, 660 * up, t + 0.04, 0.24, 0.1);
    case 'cash': tone(sfx, 1320, t, 0.09, 0.12); return tone(sfx, 1760, t + 0.06, 0.16, 0.12);
    case 'buy': tone(sfx, 660, t, 0.1, 0.13); return tone(sfx, 990, t + 0.07, 0.16, 0.13);
    case 'level': return [523, 659, 784, 1047].forEach((f, i) => tone(sfx, f, t + i * 0.07, 0.22, 0.12, 'triangle'));
    case 'total': tone(sfx, 110, t, 0.35, 0.3, 'sine', 0.6); return hiss(t, 0.25, 900, 0.16);
    case 'slam': tone(sfx, 92, t, 0.2, 0.3, 'sine', 0.55); return hiss(t, 0.1, 700, 0.2);
    case 'shutter': for (let i = 0; i < 6; i++) hiss(t + i * 0.035, 0.05, 1300 - i * 90, 0.13, 2); return tone(sfx, 70, t + 0.21, 0.16, 0.18, 'sine', 0.7);
    case 'open': for (let i = 0; i < 5; i++) hiss(t + i * 0.07, 0.07, 2600 + i * 350, 0.16, 1.4); return [784, 1047, 1319, 1568].forEach((f, i) => tone(sfx, f, t + 0.42 + i * 0.05, 0.4, 0.1, 'triangle'));
    case 'boss': tone(sfx, 55, t, 1.3, 0.34, 'sawtooth', 0.8); tone(sfx, 82.4, t + 0.38, 0.9, 0.2, 'sawtooth', 0.8); return hiss(t + 0.38, 0.5, 420, 0.4);
    case 'win': return [523, 659, 784, 1047, 1319].forEach((f, i) => tone(sfx, f, t + i * 0.09, 0.45, 0.13, 'triangle'));
    case 'lose': return [330, 277, 220, 165].forEach((f, i) => tone(sfx, f, t + i * 0.17, 0.5, 0.14, 'triangle'));
    case 'shatter': hiss(t, 0.3, 5200, 0.32, 0.7); return tone(sfx, 2400, t, 0.16, 0.08, 'triangle', 0.5);
    case 'deny': return tone(sfx, 160, t, 0.14, 0.16, 'square', 0.8);
    case 'join': tone(sfx, 587, t, 0.12, 0.1); return tone(sfx, 880, t + 0.09, 0.2, 0.1);
  }
}
export function thunder(): void {
  if (!ctx || ctx.state !== 'running' || vol.ambience === 0) return;
  // Sound arrives after the flash: about one second for each 343 m.
  const t = ctx.currentTime + 0.8 + Math.random() * 1.8;
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  s.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.setValueAtTime(420, t);
  f.frequency.exponentialRampToValueAtTime(60, t + 3);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.9, t + 0.08);
  g.gain.exponentialRampToValueAtTime(0.001, t + 3.2);
  s.connect(f).connect(g).connect(amb);
  s.start(t);
  s.stop(t + 3.3);
}
