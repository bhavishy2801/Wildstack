/** Synthesises every sound of the app into assets/sound, with the recipes of client/src/audio.ts. No recordings, nothing to license. */
import { writeFileSync } from 'node:fs';
import { hash32 } from '../../shared/rng.ts';

const RATE = 22050;
type Type = 'sine' | 'triangle' | 'square' | 'sawtooth';
let k = 0;
const noise = (): number => (hash32(`n${k++}`) / 2 ** 31) - 1;
const wave = (t: Type, p: number): number => {
  const f = p - Math.floor(p);
  return t === 'sine' ? Math.sin(2 * Math.PI * f) : t === 'triangle' ? 1 - 4 * Math.abs(((f + 0.25) % 1) - 0.5) : t === 'square' ? (f < 0.5 ? 0.7 : -0.7) : 2 * f - 1;
};
/** Everything wraps round the end, so a looped buffer has no seam. */
class Track {
  d: Float64Array;
  constructor(sec: number) { this.d = new Float64Array(Math.round(sec * RATE)); }
  add(at: number, len: number, f: (t: number, i: number) => number): void {
    const a = Math.round(at * RATE);
    for (let i = 0; i < len * RATE; i++) this.d[(a + i) % this.d.length]! += f(i / RATE, i);
  }
  tone(f: number, at: number, len: number, gain: number, type: Type = 'sine', slide = 1): void {
    const up = Math.min(0.008, len / 4);
    let p = 0;
    this.add(at, len, (t) => {
      p += (f * slide ** (t / len)) / RATE;
      return wave(type, p) * (t < up ? (gain * t) / up : gain * (0.0005 / gain) ** ((t - up) / (len - up)));
    });
  }
  hiss(at: number, len: number, freq: number, gain: number, q = 1): void {
    const w = (2 * Math.PI * Math.min(freq, RATE * 0.45)) / RATE;
    const al = Math.sin(w) / (2 * q);
    let x1 = 0; let x2 = 0; let y1 = 0; let y2 = 0;
    this.add(at, len, (t) => {
      const x = noise();
      const y = (al * x - al * x2 + 2 * Math.cos(w) * y1 - (1 - al) * y2) / (1 + al);
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      return y * gain * (0.0005 / gain) ** (t / len);
    });
  }
  save(name: string, gain: number): void {
    const b = Buffer.alloc(44 + this.d.length * 2);
    b.write('RIFF', 0); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
    b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(this.d.length * 2, 40);
    this.d.forEach((v, i) => b.writeInt16LE(Math.round(Math.tanh(v * gain) * 32000), 44 + i * 2));
    writeFileSync(new URL(`../assets/sound/${name}.wav`, import.meta.url), b);
  }
}
const make = (name: string, sec: number, f: (t: Track) => void): void => { const t = new Track(sec); f(t); t.save(name, 2.2); };

make('tick', 0.06, (t) => t.tone(900, 0, 0.04, 0.1, 'triangle'));
make('select', 0.08, (t) => { t.hiss(0, 0.05, 2600, 0.16); t.tone(520, 0, 0.05, 0.08, 'triangle'); });
make('deal', 0.12, (t) => t.hiss(0, 0.09, 2200, 0.3));
make('chips', 0.14, (t) => { t.tone(620, 0, 0.11, 0.16, 'triangle'); t.hiss(0, 0.03, 4200, 0.1); });
make('mult', 0.2, (t) => { t.tone(370, 0, 0.16, 0.18, 'triangle'); t.tone(740, 0, 0.1, 0.05, 'square'); });
make('times', 0.34, (t) => { t.tone(220, 0, 0.3, 0.22, 'sawtooth', 1.5); t.tone(660, 0.04, 0.24, 0.1); });
make('cash', 0.25, (t) => { t.tone(1320, 0, 0.09, 0.12); t.tone(1760, 0.06, 0.16, 0.12); });
make('buy', 0.26, (t) => { t.tone(660, 0, 0.1, 0.13); t.tone(990, 0.07, 0.16, 0.13); });
make('level', 0.46, (t) => [523, 659, 784, 1047].forEach((f, i) => t.tone(f, i * 0.07, 0.22, 0.12, 'triangle')));
make('total', 0.4, (t) => { t.tone(110, 0, 0.35, 0.3, 'sine', 0.6); t.hiss(0, 0.25, 900, 0.2); });
make('slam', 0.24, (t) => { t.tone(92, 0, 0.2, 0.3, 'sine', 0.55); t.hiss(0, 0.1, 700, 0.24); });
make('shutter', 0.4, (t) => { for (let i = 0; i < 6; i++) t.hiss(i * 0.035, 0.05, 1300 - i * 90, 0.16, 2); t.tone(70, 0.21, 0.16, 0.18, 'sine', 0.7); });
make('open', 1.05, (t) => { for (let i = 0; i < 5; i++) t.hiss(i * 0.07, 0.07, 2600 + i * 350, 0.2, 1.4); [784, 1047, 1319, 1568].forEach((f, i) => t.tone(f, 0.42 + i * 0.05, 0.4, 0.1, 'triangle')); });
make('boss', 1.4, (t) => { t.tone(55, 0, 1.3, 0.34, 'sawtooth', 0.8); t.tone(82.4, 0.38, 0.9, 0.2, 'sawtooth', 0.8); t.hiss(0.38, 0.5, 420, 0.4); });
make('win', 0.9, (t) => [523, 659, 784, 1047, 1319].forEach((f, i) => t.tone(f, i * 0.09, 0.45, 0.13, 'triangle')));
make('lose', 1.1, (t) => [330, 277, 220, 165].forEach((f, i) => t.tone(f, i * 0.17, 0.5, 0.14, 'triangle')));
make('shatter', 0.34, (t) => { t.hiss(0, 0.3, 5200, 0.4, 0.7); t.tone(2400, 0, 0.16, 0.08, 'triangle', 0.5); });
make('deny', 0.18, (t) => t.tone(160, 0, 0.14, 0.16, 'square', 0.8));
make('join', 0.32, (t) => { t.tone(587, 0, 0.12, 0.1); t.tone(880, 0.09, 0.2, 0.1); });

/** The slow four-chord loop with soft rain, one full turn of 32 beats. */
const CHORDS = [[110, 164.81, 196, 261.63], [87.31, 130.81, 174.61, 220], [98, 146.83, 196, 246.94], [82.41, 123.47, 164.81, 196]];
const HIGH = [440, 523.25, 587.33, 659.25, 783.99];
const loop = new Track(32 * 0.68);
for (let beat = 0; beat < 32; beat++) {
  const chord = CHORDS[beat >> 3]!;
  const at = beat * 0.68;
  if (beat % 8 === 0) for (const f of chord) { loop.tone(f, at, 5.4, 0.05, 'triangle'); loop.tone(f * 1.004, at, 5.4, 0.03); }
  if (beat % 4 === 0) loop.tone(chord[0]! / 2, at, 1.6, 0.11);
  if (Math.abs(noise()) < 0.3) loop.tone(HIGH[hash32(`h${beat}`) % 5]!, at, 1.8, 0.022);
}
let lo = 0; let lo2 = 0;
const wet = Array.from({ length: loop.d.length + RATE }, () => { lo += (noise() - lo) * 0.32; lo2 += (lo - lo2) * 0.08; return lo - lo2; });
for (let i = 0; i < loop.d.length; i++) {
  const mix = Math.min(1, i / RATE);
  loop.d[i]! += (i < RATE ? wet[i]! * Math.sqrt(mix) + wet[loop.d.length + i]! * Math.sqrt(1 - mix) : wet[i]!) * 0.05;
}
loop.save('music', 1.9);
