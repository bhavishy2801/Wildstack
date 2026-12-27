import { EFFECTS, look, type RGB } from '../theme.ts';
import { onFrame } from './spring.ts';

/** Shape drawn by the particle shader. */
export const P = { spark: 0, ember: 1, coin: 2, confetti: 3, smoke: 4, shard: 5, ring: 6, rays: 7, spade: 8, heart: 9, club: 10, diamond: 11 } as const;
export type Kind = (typeof P)[keyof typeof P];
const MAX = 500;
const F = 10; // floats per instance: x y size rot | r g b a | kind life

const VERT = `#version 300 es
layout(location=0) in vec4 aPos; layout(location=1) in vec4 aCol; layout(location=2) in vec2 aKind;
uniform vec2 uRes;
out vec2 q; out vec4 col; flat out vec2 kind;
void main() {
  q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  float c = cos(aPos.w), s = sin(aPos.w);
  vec2 sc = aKind.x < 0.5 ? vec2(2.6, 0.55) : aKind.x > 1.5 && aKind.x < 3.5 ? vec2(abs(cos(aPos.w * 1.7 + aKind.y * 9.0)) * 0.85 + 0.15, 1.0) : vec2(1.0);
  vec2 p = aPos.xy + mat2(c, s, -s, c) * (q * sc * aPos.z);
  gl_Position = vec4(p / uRes * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
  col = aCol; kind = aKind;
}`;
const FRAG = `#version 300 es
precision highp float;
in vec2 q; in vec4 col; flat in vec2 kind; out vec4 o;
float seg(vec2 p, float r) { return smoothstep(r + 0.08, r - 0.04, length(p)); }
float suit(int k, vec2 p) {
  p.y = -p.y;
  if (k == 11) return smoothstep(0.06, -0.04, abs(p.x) * 1.25 + abs(p.y) - 0.86);
  float stem = smoothstep(0.05, -0.03, max(abs(p.x) - 0.10 - max(0.0, -p.y - 0.45) * 0.5, max(-p.y - 0.85, p.y)));
  if (k == 10) return max(max(seg(p - vec2(0.0, 0.42), 0.36), max(seg(p - vec2(0.36, -0.10), 0.36), seg(p + vec2(0.36, 0.10), 0.36))), stem);
  if (k == 8) p.y = -p.y + 0.12;
  vec2 h = vec2(abs(p.x) * 1.12, p.y * 1.1 + 0.18 - sqrt(abs(p.x)) * 0.55);
  float hs = smoothstep(0.80, 0.70, length(h));
  if (k == 8) { p.y = -(p.y - 0.12); return max(hs, stem); }
  return hs;
}
void main() {
  int k = int(kind.x + 0.5);
  float d = length(q), a = 0.0, solid = 0.0; vec3 c = col.rgb;
  if (k == 0) { a = exp(-dot(q * vec2(1.6, 3.0), q * vec2(1.6, 3.0)) * 2.0); c = mix(c, vec3(1.0), exp(-abs(q.y) * 9.0) * 0.7); }
  else if (k == 1) { a = exp(-d * d * 5.0); c = mix(c, vec3(1.0, 0.95, 0.8), exp(-d * d * 26.0)); }
  else if (k == 2) { a = smoothstep(1.0, 0.9, d); solid = 1.0; c *= 0.72 + 0.38 * smoothstep(0.2, -0.8, q.x + q.y) + 0.25 * smoothstep(0.1, 0.0, abs(d - 0.72)); }
  else if (k == 3) { a = step(max(abs(q.x), abs(q.y) * 1.6), 0.95); solid = 1.0; }
  else if (k == 4) { a = exp(-d * d * 3.0) * 0.5; solid = 0.6; }
  else if (k == 5) { a = smoothstep(0.02, -0.02, max(q.x * 0.9 + q.y * 0.5, max(-q.x + q.y * 0.35, -q.y)) - 0.62); solid = 0.75; c += smoothstep(0.1, 0.6, q.x) * 0.4; }
  else if (k == 6) { a = exp(-pow((d - 0.86) * 15.0, 2.0)) + 0.25 * smoothstep(1.0, 0.86, d) * smoothstep(0.35, 0.86, d); a *= step(d, 1.0); }
  else if (k == 7) { float g = atan(q.y, q.x); a = pow(0.5 + 0.5 * sin(g * 9.0 + kind.y * 2.0) * sin(g * 5.0 - kind.y), 2.0) * smoothstep(1.0, 0.1, d) * smoothstep(0.05, 0.3, d); }
  else { a = suit(k, q); solid = 0.9; c += 0.25 * smoothstep(0.4, -0.6, q.y); }
  a *= col.a;
  o = vec4(c * a, a * solid);
}`;
const FLAME_VERT = `#version 300 es
uniform vec4 uBox; uniform vec2 uRes; out vec2 uv;
void main() {
  uv = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 p = uBox.xy + vec2(uv.x, 1.0 - uv.y) * uBox.zw;
  gl_Position = vec4(p / uRes * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
}`;
/** Flames that lick upwards from the top edge of a counter, never over its digits. */
const FLAME = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o; uniform float uTime, uAmt; uniform vec3 uCol; uniform vec4 uBox;
float h(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec2 p = vec2(uv.x * uBox.z / 46.0, uv.y * uBox.w / 46.0);
  float w = n(p * 1.3 - vec2(0.0, uTime * 2.4)) * 0.62 + n(p * 3.1 - vec2(uTime * 0.4, uTime * 4.2)) * 0.38;
  float side = smoothstep(0.0, 0.16, uv.x) * smoothstep(1.0, 0.84, uv.x);
  float f = (w * 1.25 + 0.12) * side * uAmt - uv.y * 1.05;
  float a = smoothstep(0.0, 0.32, f);
  vec3 c = mix(uCol, vec3(1.0, 0.97, 0.86), smoothstep(0.22, 0.62, f));
  o = vec4(c * a, a * 0.35);
}`;

const pos = new Float32Array(MAX * F);
const vx = new Float32Array(MAX);
const vy = new Float32Array(MAX);
const spin = new Float32Array(MAX);
const grav = new Float32Array(MAX);
const drag = new Float32Array(MAX);
const grow = new Float32Array(MAX);
const age = new Float32Array(MAX);
const span = new Float32Array(MAX);
const alpha = new Float32Array(MAX);
let live = 0;

let cv: HTMLCanvasElement;
let gl: WebGL2RenderingContext | null = null;
let dots: WebGLProgram | null = null;
let fire: WebGLProgram | null = null;
let buf: WebGLBuffer | null = null;
let vao: WebGLVertexArrayObject | null = null;
let bare: WebGLVertexArrayObject | null = null;
let stop: (() => void) | null = null;
let time = 0;
let trauma = 0;
let dirty = false;
const heat = { want: 0, now: 0 };
const trails = new Set<{ ax: number; ay: number; mx: number; my: number; bx: number; by: number; t: number; ms: number; col: RGB; done: (() => void) | undefined }>();

function build(v: string, f: string): WebGLProgram {
  const p = gl!.createProgram();
  for (const [type, src] of [[gl!.VERTEX_SHADER, v], [gl!.FRAGMENT_SHADER, f]] as const) {
    const s = gl!.createShader(type)!;
    gl!.shaderSource(s, src);
    gl!.compileShader(s);
    if (!gl!.getShaderParameter(s, gl!.COMPILE_STATUS) && !gl!.isContextLost()) throw new Error(gl!.getShaderInfoLog(s) ?? 'compile failed');
    gl!.attachShader(p, s);
    gl!.deleteShader(s);
  }
  gl!.linkProgram(p);
  return p;
}
function setup(): void {
  gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false });
  if (!gl) return;
  try { dots = build(VERT, FRAG); fire = build(FLAME_VERT, FLAME); } catch (e) { console.error('Effects are off:', e); gl = null; return; }
  bare = gl.createVertexArray();
  vao = gl.createVertexArray();
  buf = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, pos.byteLength, gl.DYNAMIC_DRAW);
  [[0, 4, 0], [1, 4, 16], [2, 2, 32]].forEach(([at, n, off]) => {
    gl!.enableVertexAttribArray(at!);
    gl!.vertexAttribPointer(at!, n!, gl!.FLOAT, false, F * 4, off!);
    gl!.vertexAttribDivisor(at!, 1);
  });
}
export function initParticles(canvas: HTMLCanvasElement): void {
  cv = canvas;
  setup();
  cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); gl = null; live = 0; });
  cv.addEventListener('webglcontextrestored', setup);
}

const wakeUp = (): void => { if (gl || trauma > 0 || trails.size) stop ??= onFrame(frame); };

export type Burst = {
  kind: Kind | readonly Kind[]; n: number; color: RGB | readonly RGB[]; speed?: number; size?: number; life?: number; gravity?: number; drag?: number;
  /** Direction in radians and how widely it spreads. Without them, particles fly everywhere. */
  dir?: number; arc?: number; spin?: number; alpha?: number; w?: number; h?: number; grow?: number;
};
const pickOne = <T>(v: T | readonly T[], isOne: (x: T | readonly T[]) => x is T): T => (isOne(v) ? v : v[Math.floor(Math.random() * v.length)]!);
const oneKind = (v: Kind | readonly Kind[]): v is Kind => typeof v === 'number';
const oneColor = (v: RGB | readonly RGB[]): v is RGB => typeof v[0] === 'number';

export function burst(x: number, y: number, b: Burst): void {
  if (!gl || !look.motion) return;
  const cap = EFFECTS[look.effects].particles;
  const n = Math.min(Math.ceil(b.n * (cap / MAX) ** 0.7), cap - live);
  for (let i = 0; i < n; i++) {
    const k = live++;
    const a = b.dir === undefined ? Math.random() * 6.283 : b.dir + (Math.random() - 0.5) * (b.arc ?? 1);
    const v = (b.speed ?? 200) * (0.35 + Math.random() * 0.85);
    const c = pickOne<RGB>(b.color, oneColor);
    vx[k] = Math.cos(a) * v;
    vy[k] = Math.sin(a) * v;
    spin[k] = (Math.random() - 0.5) * (b.spin ?? 0);
    grav[k] = b.gravity ?? 0;
    drag[k] = b.drag ?? 1.6;
    grow[k] = b.grow ?? 0;
    age[k] = 0;
    span[k] = (b.life ?? 0.6) * (0.65 + Math.random() * 0.6);
    alpha[k] = b.alpha ?? 1;
    pos.set([x + (Math.random() - 0.5) * (b.w ?? 0), y + (Math.random() - 0.5) * (b.h ?? 0), (b.size ?? 5) * (0.6 + Math.random() * 0.8), b.spin ? Math.random() * 6.283 : a, c[0], c[1], c[2], 0, pickOne<Kind>(b.kind, oneKind), Math.random()], k * F);
  }
  if (n > 0) wakeUp();
}
export function ring(x: number, y: number, size: number, color: RGB, life = 0.55): void {
  burst(x, y, { kind: P.ring, n: 1, color, speed: 0, size: size * 0.12, grow: size / life, life, alpha: 0.9 });
}
/** A comet that curves from one point to another, then calls back. */
export function trail(ax: number, ay: number, bx: number, by: number, col: RGB, ms: number, done?: () => void): void {
  if (!look.motion || !gl) { done?.(); return; }
  const len = Math.hypot(bx - ax, by - ay);
  trails.add({ ax, ay, mx: (ax + bx) / 2 + (by - ay) * 0.18, my: Math.min(ay, by) + Math.abs(by - ay) * 0.5 - len * 0.16, bx, by, t: 0, ms, col, done });
  wakeUp();
}
/** Wanted flame strength on the score counters, 0 to 1. */
export function flames(v: number): void { heat.want = EFFECTS[look.effects].flames && look.motion ? v : 0; if (v > 0) wakeUp(); }
export function shake(v: number): void { if (look.motion && look.shake > 0) { trauma = Math.min(1, trauma + v); wakeUp(); } }

let flashes: number[] = [];
/** A brief wash of light. At most three in any second, whatever the game asks for. */
export function flash(strength: number, color = '#fff3da'): void {
  if (!look.flashes || !look.motion || strength <= 0) return;
  const now = performance.now();
  flashes = flashes.filter((t) => now - t < 1000);
  if (flashes.length >= 3) return;
  flashes.push(now);
  const el = document.querySelector<HTMLElement>('#flash');
  if (!el) return;
  el.style.background = color;
  el.animate([{ opacity: strength }, { opacity: 0 }], { duration: 340, easing: 'ease-out' });
}
export function clearFx(): void { live = 0; trails.clear(); trauma = 0; heat.want = 0; }

const wob = (s: number): number => Math.sin(time * 41 + s) * 0.55 + Math.sin(time * 67 + s * 2.3) * 0.45;

function frame(dt: number): void {
  time += dt;
  if (trauma > 0 || dirty) {
    trauma = Math.max(0, trauma - dt * 1.7);
    const k = trauma * trauma * look.shake;
    // The whole page moves, so layers keep their order. The slight zoom keeps the edges covered.
    document.body.style.transform = k > 0.0005 ? `scale(${(1 + k * 0.045).toFixed(4)}) translate(${(wob(1) * k * 26).toFixed(1)}px,${(wob(5) * k * 20).toFixed(1)}px) rotate(${(wob(9) * k * 1.3).toFixed(3)}deg)` : '';
    dirty = trauma > 0;
  }
  for (const t of trails) {
    const from = t.t;
    t.t = Math.min(1, t.t + (dt * 1000 * look.speed) / t.ms);
    for (let i = 1; i <= 5; i++) {
      const u = from + ((t.t - from) * i) / 5;
      const e = u * u * (3 - 2 * u);
      const x = (1 - e) ** 2 * t.ax + 2 * e * (1 - e) * t.mx + e * e * t.bx;
      const y = (1 - e) ** 2 * t.ay + 2 * e * (1 - e) * t.my + e * e * t.by;
      burst(x, y, { kind: P.ember, n: 1, color: t.col, speed: 26, size: 9, life: 0.3, w: 3, h: 3 });
    }
    if (t.t >= 1) { trails.delete(t); t.done?.(); }
  }
  for (let i = 0; i < live; i++) {
    age[i]! += dt;
    const o = i * F;
    if (age[i]! >= span[i]!) {
      const l = --live;
      if (l !== i) {
        pos.copyWithin(o, l * F, l * F + F);
        for (const a of [vx, vy, spin, grav, drag, grow, age, span, alpha]) a[i] = a[l]!;
      }
      i--;
      continue;
    }
    const f = Math.exp(-drag[i]! * dt);
    vx[i]! *= f;
    vy[i] = vy[i]! * f + grav[i]! * dt;
    pos[o]! += vx[i]! * dt;
    pos[o + 1]! += vy[i]! * dt;
    pos[o + 2]! += grow[i]! * dt;
    if (spin[i]) pos[o + 3]! += spin[i]! * dt; else if (pos[o + 8] === P.spark) pos[o + 3] = Math.atan2(vy[i]!, vx[i]!);
    const u = age[i]! / span[i]!;
    pos[o + 7] = alpha[i]! * Math.min(1, u * 12) * (1 - u * u);
  }
  heat.now += (heat.want - heat.now) * Math.min(1, dt * 7);
  const burning = heat.now > 0.02;
  paint(burning);
  if (!live && !trails.size && !burning && trauma <= 0 && !dirty && heat.want === 0) { stop?.(); stop = null; }
}

const FIRES: [string, RGB][] = [['chips', [1, 0.5, 0.08]], ['mult', [0.16, 0.5, 1]]];
function paint(burning: boolean): void {
  if (!gl || !dots || !fire) return;
  // The canvas's own size: the window's can differ on phones while the address bar moves.
  const w = cv.clientWidth || innerWidth;
  const h = cv.clientHeight || innerHeight;
  const dpr = Math.min(devicePixelRatio || 1, look.effects === 'high' ? 1.5 : 1);
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  gl.viewport(0, 0, cv.width, cv.height);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  if (burning) {
    gl.useProgram(fire);
    gl.bindVertexArray(bare);
    gl.uniform2f(gl.getUniformLocation(fire, 'uRes'), w, h);
    gl.uniform1f(gl.getUniformLocation(fire, 'uTime'), time % 1000);
    for (const [name, c] of FIRES) {
      const r = document.querySelector(`[data-fx="${name}"]`)?.getBoundingClientRect();
      if (!r?.width) continue;
      const tall = r.height * 1.15;
      gl.uniform4f(gl.getUniformLocation(fire, 'uBox'), r.left - 6, r.top + 5 - tall, r.width + 12, tall);
      gl.uniform1f(gl.getUniformLocation(fire, 'uAmt'), heat.now);
      gl.uniform3f(gl.getUniformLocation(fire, 'uCol'), c[0], c[1], c[2]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }
  if (live) {
    gl.useProgram(dots);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, pos, 0, live * F);
    gl.uniform2f(gl.getUniformLocation(dots, 'uRes'), w, h);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, live);
  }
}
export const particleCount = (): number => live;
