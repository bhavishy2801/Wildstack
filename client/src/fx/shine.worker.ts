import { MATERIAL, MATERIAL_VERT, type MaterialName } from './materials.ts';

/**
 * Draws the card materials away from the page, so waiting for the graphics card never delays a click.
 * All cards are drawn into one tall picture and copied from there into each card's own canvas.
 */
export type ShineMsg =
  | { t: 'add'; id: number; cv: OffscreenCanvas; kind: MaterialName; seed: number }
  | { t: 'set'; id: number; kind: MaterialName; seed: number }
  | { t: 'drop'; id: number }
  | { t: 'fps'; fps: number }
  /** Groups of four: id, tilt x, tilt y, on screen. */
  | { t: 'tilt'; v: Float32Array };
type Item = { ctx: OffscreenCanvasRenderingContext2D; kind: MaterialName; seed: number; x: number; y: number; seen: boolean; fresh: boolean };
type Prog = { p: WebGLProgram; t: WebGLUniformLocation | null; tilt: WebGLUniformLocation | null; seed: WebGLUniformLocation | null };
const W = 120;
const H = 168;
const MAX = 40;
const BYTES = W * H * 4;
const items = new Map<number, Item>();
const progs = new Map<MaterialName, Prog>();
const pixels = new Uint8ClampedArray(BYTES * MAX);
let gl: WebGL2RenderingContext | null = null;
let dead = false;
let fps = 30;
let timer: ReturnType<typeof setTimeout> | undefined;

function setup(): boolean {
  if (dead || gl) return !dead && !gl!.isContextLost();
  const cv = new OffscreenCanvas(1, 1);
  gl = cv.getContext('webgl2', { antialias: false, depth: false });
  if (!gl) { dead = true; return false; }
  cv.addEventListener('webglcontextlost', () => { gl = null; progs.clear(); });
  gl.bindVertexArray(gl.createVertexArray());
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, W, H * MAX);
  gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  return true;
}
function program(g: WebGL2RenderingContext, kind: MaterialName): Prog | null {
  const old = progs.get(kind);
  if (old) return old;
  const p = g.createProgram();
  for (const [type, src] of [[g.VERTEX_SHADER, MATERIAL_VERT], [g.FRAGMENT_SHADER, MATERIAL[kind]]] as const) {
    const s = g.createShader(type)!;
    g.shaderSource(s, src);
    g.compileShader(s);
    if (!g.getShaderParameter(s, g.COMPILE_STATUS) && !g.isContextLost()) { console.error(`Card material "${kind}":`, g.getShaderInfoLog(s)); dead = true; return null; }
    g.attachShader(p, s);
    g.deleteShader(s);
  }
  g.linkProgram(p);
  const made = { p, t: g.getUniformLocation(p, 'uTime'), tilt: g.getUniformLocation(p, 'uTilt'), seed: g.getUniformLocation(p, 'uSeed') };
  progs.set(kind, made);
  return made;
}
function draw(): void {
  const list = [...items.values()].filter((it) => it.seen && (fps > 0 || it.fresh)).slice(0, MAX);
  if (!list.length || !setup()) return;
  const g = gl!;
  // One program at a time keeps state changes low.
  list.sort((a, b) => (a.kind < b.kind ? -1 : 1));
  const now = (performance.now() / 1000) % 1000;
  let kind: MaterialName | null = null;
  let p: Prog | null = null;
  list.forEach((it, i) => {
    it.fresh = false;
    if (it.kind !== kind) { kind = it.kind; p = program(g, kind); if (p) { g.useProgram(p.p); g.uniform1f(p.t, now); } }
    if (!p) return;
    g.viewport(0, i * H, W, H);
    g.uniform2f(p.tilt, it.x, it.y);
    g.uniform1f(p.seed, it.seed);
    g.drawArrays(g.TRIANGLES, 0, 3);
  });
  if (dead) return;
  g.readPixels(0, 0, W, list.length * H, g.RGBA, g.UNSIGNED_BYTE, pixels);
  if (g.isContextLost()) return;
  list.forEach((it, i) => it.ctx.putImageData(new ImageData(pixels.subarray(i * BYTES, (i + 1) * BYTES), W, H), 0, 0));
}
/** Keep drawing while there is something to show, and rest otherwise. */
function run(): void {
  if (timer !== undefined) return;
  const loop = (): void => {
    const t = performance.now();
    draw();
    const more = fps > 0 && [...items.values()].some((it) => it.seen);
    timer = more ? setTimeout(loop, Math.max(4, 1000 / fps - (performance.now() - t))) : undefined;
  };
  timer = setTimeout(loop, 0);
}

onmessage = (e: MessageEvent<ShineMsg>) => {
  const m = e.data;
  if (m.t === 'add') {
    m.cv.width = W;
    m.cv.height = H;
    items.set(m.id, { ctx: m.cv.getContext('2d', { willReadFrequently: true })!, kind: m.kind, seed: m.seed, x: 0, y: 0, seen: true, fresh: true });
  } else if (m.t === 'set') {
    const it = items.get(m.id);
    if (it) Object.assign(it, { kind: m.kind, seed: m.seed, fresh: true });
  } else if (m.t === 'drop') items.delete(m.id);
  else if (m.t === 'fps') { fps = m.fps; for (const it of items.values()) it.fresh = true; }
  else for (let i = 0; i < m.v.length; i += 4) {
    const it = items.get(m.v[i]!);
    if (!it) continue;
    it.x = m.v[i + 1]!;
    it.y = m.v[i + 2]!;
    if (!it.seen && m.v[i + 3]) it.fresh = true;
    it.seen = m.v[i + 3] === 1;
  }
  run();
};
