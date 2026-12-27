import { PALETTE, type MoodName } from '../theme.ts';
import { CARD_FRAG, CARD_NAMES, CARD_VERT, DeckScene, HALL, HALL_NAMES } from './deck.ts';
import { DOWN, FINAL, FLOW, SCENE, UP, VERT } from './shaders.ts';

export type Tier = 'off' | 'low' | 'medium' | 'high' | 'ultra';
export type TierChoice = 'auto' | Tier;
export const TIERS: Record<Exclude<Tier, 'off'>, { scale: number; bloom: number; fps: number; detail: number; maxH: number }> = {
  low: { scale: 0.4, bloom: 0, fps: 30, detail: 0, maxH: 480 },
  medium: { scale: 0.5, bloom: 4, fps: 30, detail: 1, maxH: 720 },
  high: { scale: 0.67, bloom: 5, fps: 60, detail: 1, maxH: 1080 },
  ultra: { scale: 1, bloom: 6, fps: 60, detail: 1, maxH: 1440 },
};
/** Phones and tablets: small sharp screens with a modest graphics chip that slows down when it gets warm. */
export const HANDHELD = matchMedia('(pointer: coarse) and (hover: none)').matches;
const ORDER: Tier[] = ['off', 'low', 'medium', 'high', 'ultra'];

export type View = 'street' | 'flow' | 'cards';
export type Mood = { rain: number; heat: number; accent: [number, number, number]; storm: boolean; dim: number; view: View; palette: MoodName };
export type Stats = { tier: Tier; width: number; height: number; fps: number; gpuMs: number | null; targetsMb: number };

type Target = { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number };
type Prog = { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };

/** Renders the street behind the game. If WebGL2 or HDR targets are missing it stays off and the CSS backdrop shows. */
export class Street {
  readonly mood: Mood = { rain: 0.6, heat: 0, accent: [1, 0.12, 0.1], storm: false, dim: 1, view: 'street', palette: 'calm' };
  /** Lightning is only drawn while this is true. */
  flashes = true;
  still = false;
  /** Speed of the flowing background, 0 to 1.5. */
  pace = 1;
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private progs: { scene: Prog; flow: Prog; down: Prog; up: Prog; final: Prog; hall: Prog; card: Prog } | null = null;
  private scene: Target | null = null;
  private chain: Target[] = [];
  private tier: Tier = 'off';
  private auto = false;
  private raf = 0;
  private last = 0;
  private time = 40;
  private now = { rain: 0.6, heat: 0, r: 1, g: 0.12, b: 0.1, dim: 1 };
  private flash = 0;
  private warm = 0;
  /** A window hides most of the scene: draw it at half rate and do not judge the machine by it. */
  covered = false;
  private view: View = 'street';
  private deck: DeckScene | null = null;
  private veil = 1;
  private flowTime = 20;
  private pal = new Float32Array(PALETTE.calm.flat());
  private nextBolt = 6;
  private onBolt: () => void;
  /** Size of the canvas on the page. Measured by an observer, because the window size wobbles on phones. */
  private boxW = 0;
  private boxH = 0;
  /** Last resort before turning off: the lowest tier at a smaller size. */
  private thin = false;
  // Rolling frame statistics, pre-sized so the loop allocates nothing.
  private gaps = new Float32Array(90);
  private gapAt = 0;
  private gapN = 0;
  private timer: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null = null;
  private query: WebGLQuery | null = null;
  private pending = false;
  private gpuMs: number | null = null;

  constructor(canvas: HTMLCanvasElement, onBolt: () => void) {
    this.canvas = canvas;
    this.onBolt = onBolt;
    new ResizeObserver(([e]) => {
      const r = e!.contentRect;
      if (!r.width || !r.height) return; // hidden
      this.boxW = r.width;
      this.boxH = r.height;
      if (this.still) this.wake();
    }).observe(canvas);
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.drop(); });
    canvas.addEventListener('webglcontextrestored', () => { this.gl = null; this.setTier(this.auto ? 'auto' : this.tier, true); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.wake(); });
  }

  setTier(choice: TierChoice, force = false): void {
    this.auto = choice === 'auto';
    const next = choice === 'auto' ? (HANDHELD ? 'medium' : 'high') : choice;
    if (next === this.tier && !force) return;
    this.thin = false;
    this.apply(next);
  }

  private apply(t: Tier): void {
    this.tier = t !== 'off' && !this.init() ? 'off' : t;
    this.gapN = 0;
    this.gapAt = 0;
    this.warm = 0;
    this.gpuMs = null;
    this.free();
    this.canvas.hidden = this.tier === 'off';
    this.wake();
  }

  wake(): void {
    cancelAnimationFrame(this.raf);
    this.last = 0;
    if (this.tier !== 'off') this.raf = requestAnimationFrame(this.frame);
  }

  stats(): Stats {
    let s = 0;
    for (let i = 0; i < this.gapN; i++) s += this.gaps[i]!;
    const bytes = [this.scene, ...this.chain].reduce((n, t) => n + (t ? t.w * t.h * 8 : 0), 0);
    return {
      tier: this.tier, width: this.scene?.w ?? 0, height: this.scene?.h ?? 0,
      fps: this.gapN ? (1000 * this.gapN) / s : 0, gpuMs: this.gpuMs, targetsMb: bytes / 1048576,
    };
  }

  private init(): boolean {
    if (this.gl && !this.gl.isContextLost()) return this.progs !== null;
    const gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    if (!gl || !(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))) return false;
    this.gl = gl;
    try {
      const probe = this.target(4, 4);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.deleteTexture(probe.tex);
      gl.deleteFramebuffer(probe.fbo);
      if (!ok && !gl.isContextLost()) throw new Error('HDR targets are not supported');
      this.progs = {
        scene: this.program(SCENE, ['uRes', 'uTime', 'uRain', 'uHeat', 'uFlash', 'uDetail', 'uAccent']),
        flow: this.program(FLOW, ['uRes', 'uTime', 'uHeat', 'uRain', 'uDetail', 'uA', 'uB', 'uC']),
        down: this.program(DOWN, ['uTex', 'uTexel', 'uFirst']),
        up: this.program(UP, ['uTex', 'uTexel', 'uMix']),
        final: this.program(FINAL, ['uTex', 'uBloom', 'uBloomMix', 'uExposure', 'uTime', 'uDim']),
        hall: this.program(HALL, HALL_NAMES),
        card: this.program(CARD_FRAG, CARD_NAMES, CARD_VERT),
      };
      this.deck = new DeckScene(gl, () => { if (this.still) this.wake(); });
    } catch (e) {
      console.error('Street renderer is off:', e);
      this.progs = null;
      return false;
    }
    gl.bindVertexArray(gl.createVertexArray());
    this.timer = gl.getExtension('EXT_disjoint_timer_query_webgl2') as typeof this.timer;
    this.query = this.timer ? gl.createQuery() : null;
    this.pending = false;
    return true;
  }

  private program(frag: string, names: readonly string[], vert = VERT): Prog {
    const gl = this.gl!;
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'compile failed');
      gl.attachShader(p, s);
      gl.deleteShader(s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) ?? 'link failed');
    return { p, u: Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(p, n)])) };
  }

  private target(w: number, h: number): Target {
    const gl = this.gl!;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fbo, w, h };
  }

  private free(): void {
    for (const t of [this.scene, ...this.chain]) {
      if (t && this.gl) { this.gl.deleteTexture(t.tex); this.gl.deleteFramebuffer(t.fbo); }
    }
    this.scene = null;
    this.chain = [];
    this.deck?.free();
  }

  private drop(): void {
    cancelAnimationFrame(this.raf);
    this.scene = null;
    this.chain = [];
    this.progs = null;
    this.deck = null;
    // A lost canvas is black; hiding it shows the page's own backdrop until the picture is back.
    this.canvas.hidden = true;
  }

  private resize(): void {
    const t = TIERS[this.tier as Exclude<Tier, 'off'>];
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round((this.boxW || innerWidth) * dpr));
    const h = Math.max(1, Math.round((this.boxH || innerHeight) * dpr));
    // Card faces carry small print, so the menu keeps a sharper picture than the soft backgrounds need.
    const sharp = this.view === 'cards' && this.tier !== 'low' ? 0.67 : 0;
    const k = Math.min(Math.max(t.scale, sharp), t.maxH / h) * (this.thin ? 0.6 : 1);
    const sw = Math.max(2, Math.round(w * k));
    const sh = Math.max(2, Math.round(h * k));
    if (this.scene?.w === sw && this.scene.h === sh && this.canvas.width === w && this.canvas.height === h) return;
    this.canvas.width = w;
    this.canvas.height = h;
    this.free();
    this.scene = this.target(sw, sh);
    for (let i = 1; i <= t.bloom && sh >> i >= 4; i++) this.chain.push(this.target(Math.max(1, sw >> i), Math.max(1, sh >> i)));
  }

  private use(p: Prog, to: Target | null, from: Target): void {
    const gl = this.gl!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.fbo : null);
    gl.viewport(0, 0, to ? to.w : this.canvas.width, to ? to.h : this.canvas.height);
    gl.useProgram(p.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, from.tex);
    gl.uniform1i(p.u['uTex']!, 0);
    if (p.u['uTexel']) gl.uniform2f(p.u['uTexel'], 1 / from.w, 1 / from.h);
  }

  private frame = (ms: number): void => {
    if (document.hidden) return;
    this.raf = requestAnimationFrame(this.frame);
    const cfg = TIERS[this.tier as Exclude<Tier, 'off'>];
    const gap = this.last ? ms - this.last : 16;
    // Skip ticks above the tier's rate; half a display frame of slack keeps the pace even.
    if (this.last && gap < 1000 / (this.covered ? 30 : cfg.fps) - 5) return;
    // Frames from the first seconds are late because the page is still loading, so they say nothing about the machine.
    this.warm = this.covered ? 1500 : this.last ? this.warm + gap : this.warm;
    if (this.last && gap < 250 && this.warm > 3000) {
      this.gaps[this.gapAt] = gap;
      this.gapAt = (this.gapAt + 1) % this.gaps.length;
      this.gapN = Math.min(this.gapN + 1, this.gaps.length);
    }
    this.last = ms;
    const dt = Math.min(gap / 1000, 0.1);
    this.time += dt;
    this.ease(dt);
    this.resize();
    this.draw();
    this.adapt(cfg.fps);
    if (this.still) cancelAnimationFrame(this.raf);
  };

  private ease(dt: number): void {
    const n = this.now;
    const m = this.mood;
    const k = this.still ? 1 : 1 - Math.exp(-dt * 1.4);
    n.rain += (m.rain - n.rain) * k;
    n.r += (m.accent[0] - n.r) * k;
    n.g += (m.accent[1] - n.g) * k;
    n.b += (m.accent[2] - n.b) * k;
    n.dim += (m.dim - n.dim) * k;
    n.heat += (m.heat - n.heat) * (this.still ? 1 : 1 - Math.exp(-dt * 6));
    m.heat *= Math.exp(-dt * 1.1);
    this.flowTime += dt * this.pace * (1 + n.heat * 2.2);
    const want = PALETTE[m.palette];
    const slow = this.still ? 1 : 1 - Math.exp(-dt * 2.2);
    for (let i = 0; i < 9; i++) this.pal[i]! += (want[Math.floor(i / 3)]![i % 3]! - this.pal[i]!) * slow;
    // Dip to dark before changing between the street and the water.
    if (this.view !== m.view) {
      this.veil = this.still ? 0 : Math.max(0, this.veil - dt * 5);
      if (this.veil === 0) { this.view = m.view; for (let i = 0; i < 9; i++) this.pal[i] = want[Math.floor(i / 3)]![i % 3]!; if (this.still) this.veil = 1; }
    } else this.veil = Math.min(1, this.veil + dt * 2.6);
    this.flash *= Math.exp(-dt * 7);
    this.nextBolt -= dt;
    if (m.storm && !this.still && this.nextBolt < 0) {
      this.nextBolt = 7 + Math.random() * 12;
      if (this.flashes) this.flash = 0.7 + Math.random() * 0.5;
      this.onBolt();
    }
  }

  private draw(): void {
    const gl = this.gl!;
    const P = this.progs;
    const scene = this.scene;
    if (!P || !scene) return;
    const timing = this.timer !== null && this.query !== null && !this.pending;
    if (timing) gl.beginQuery(this.timer!.TIME_ELAPSED_EXT, this.query!);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fbo);
    gl.viewport(0, 0, scene.w, scene.h);
    const flow = this.view === 'flow';
    if (this.view === 'cards') this.deck!.draw(P.hall, P.card, scene, this.tier === 'low' ? 0 : 4, this.last / 1000, this.still);
    else {
    const now = flow ? P.flow : P.scene;
    gl.useProgram(now.p);
    const u = now.u;
    gl.uniform2f(u['uRes']!, scene.w, scene.h);
    gl.uniform1f(u['uTime']!, flow ? this.flowTime : this.time);
    gl.uniform1f(u['uRain']!, this.now.rain);
    gl.uniform1f(u['uHeat']!, this.now.heat);
    gl.uniform1f(u['uDetail']!, TIERS[this.tier as Exclude<Tier, 'off'>].detail);
    if (flow) {
      const c = this.pal;
      gl.uniform3f(u['uA']!, c[0]!, c[1]!, c[2]!);
      gl.uniform3f(u['uB']!, c[3]!, c[4]!, c[5]!);
      gl.uniform3f(u['uC']!, c[6]!, c[7]!, c[8]!);
    } else {
      gl.uniform1f(u['uFlash']!, this.flash);
      gl.uniform3f(u['uAccent']!, this.now.r, this.now.g, this.now.b);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    let from = scene;
    for (let i = 0; i < this.chain.length; i++) {
      this.use(P.down, this.chain[i]!, from);
      gl.uniform1f(P.down.u['uFirst']!, i === 0 ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      from = this.chain[i]!;
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    for (let i = this.chain.length - 1; i > 0; i--) {
      this.use(P.up, this.chain[i - 1]!, this.chain[i]!);
      gl.uniform1f(P.up.u['uMix']!, 0.55);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);
    this.use(P.final, null, scene);
    const bloom = this.chain[0];
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, (bloom ?? scene).tex);
    const f = P.final.u;
    gl.uniform1i(f['uBloom']!, 1);
    gl.uniform1f(f['uBloomMix']!, bloom ? 0.16 : 0);
    gl.uniform1f(f['uExposure']!, 1.5);
    gl.uniform1f(f['uTime']!, this.still ? 0 : this.time);
    gl.uniform1f(f['uDim']!, (this.view === 'flow' ? 1 : this.now.dim) * this.veil * (1 + (this.view === 'flow' ? this.flash * 0.35 : 0)));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (timing) { gl.endQuery(this.timer!.TIME_ELAPSED_EXT); this.pending = true; }
    if (this.pending && gl.getQueryParameter(this.query!, gl.QUERY_RESULT_AVAILABLE)) {
      if (!gl.getParameter(this.timer!.GPU_DISJOINT_EXT)) {
        const v = (gl.getQueryParameter(this.query!, gl.QUERY_RESULT) as number) / 1e6;
        this.gpuMs = this.gpuMs === null ? v : this.gpuMs * 0.9 + v * 0.1;
      }
      this.pending = false;
    }
  }

  /** In auto mode, step down one tier when frames run clearly late. Never steps back up, so it cannot oscillate. */
  private adapt(fps: number): void {
    // Judge once each time the list of frame times has been filled.
    if (!this.auto || this.gapN < this.gaps.length || this.gapAt !== 0) return;
    // Leave out the longest tenth, so a few hitches while a table loads do not count as a slow machine.
    const most = [...this.gaps].sort((a, b) => a - b).slice(0, Math.ceil(this.gapN * 0.9));
    const usual = most.reduce((n, g) => n + g, 0) / most.length;
    // Leaving "low" turns the scene off, so only do that when it is truly unusable.
    if (usual <= (1000 / fps) * (this.tier === 'low' ? 2.5 : 1.35)) return;
    if (this.tier === 'low' && !this.thin) { this.thin = true; this.apply('low'); } else this.apply(ORDER[ORDER.indexOf(this.tier) - 1]!);
  }
}
