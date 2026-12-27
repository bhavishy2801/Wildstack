import { ACE_RAYS, FIGURE, PIPS, SUIT_PATH } from '../cardart.ts';
import { RANK_LABEL, type Card } from '../../../shared/hands.ts';

/**
 * The menu scene: a tower of cards winding up from a wet table in front of a neon sign, with loose cards falling past.
 * Every card's position comes from its number and the time, so nothing is uploaded per frame.
 */
type Prog = { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };
type Target = { fbo: WebGLFramebuffer; w: number; h: number };
const TOWER = 64;
const LOOSE = 54;
const FACE_W = 160;
const FACE_H = 224;
const BACK = 52;

const CAMERA = `
uniform vec3 uEye, uRight, uUp, uFront;
/** Lens: half height, aspect, and how far the picture is shifted sideways and up. */
uniform vec4 uLens;
uniform float uTime;`;
export const HALL_NAMES = ['uEye', 'uRight', 'uUp', 'uFront', 'uLens', 'uTime'] as const;
export const CARD_NAMES = [...HALL_NAMES, 'uMirror', 'uIn', 'uFaces'] as const;

/** Everything that is not a card: the hall, the sign, the table and what the table reflects. */
export const HALL = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
${CAMERA}
float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
float d2(vec2 p) { return dot(p, p); }
float heart(vec2 p) {
  p.x = abs(p.x); p.y += 0.56;
  if (p.y + p.x > 1.0) return sqrt(d2(p - vec2(0.25, 0.75))) - 0.35355;
  return sqrt(min(d2(p - vec2(0.0, 1.0)), d2(p - 0.5 * max(p.x + p.y, 0.0)))) * sign(p.x - p.y);
}
float stem(vec2 p) { return max(max(abs(p.x) - 0.07 - max(0.0, -p.y - 0.2) * 0.42, p.y), -p.y - 0.62); }
/** Distance to the outline of a suit about one unit tall: spade, heart, club, diamond. */
float suit(int k, vec2 p) {
  if (k == 0) return min(heart(vec2(p.x, -p.y + 0.08)), stem(p));
  if (k == 1) return heart(p);
  if (k == 2) return min(min(length(p - vec2(0.0, 0.27)) - 0.25, length(vec2(abs(p.x) - 0.27, p.y + 0.12)) - 0.25), stem(p));
  return (abs(p.x) * 1.3 + abs(p.y) - 0.62) * 0.62;
}
vec3 tube(float d, float w, vec3 c, float power) {
  d = abs(d);
  return c * power * (exp(-d * d / (w * w)) * 2.2 + 0.05 / (0.04 + d * d * 9.0) * 0.18);
}
const vec3 AMBER = vec3(1.0, 0.42, 0.06), RED = vec3(1.0, 0.07, 0.05), BLUE = vec3(0.05, 0.34, 1.0), MINT = vec3(0.05, 0.9, 0.4);
/** The far wall and the sign hanging in front of it. */
vec3 wall(vec3 ro, vec3 rd) {
  vec3 c = mix(vec3(0.012, 0.008, 0.028), vec3(0.03, 0.008, 0.03), smoothstep(0.35, -0.1, rd.y));
  if (rd.z > -0.05) return c;
  // Wallpaper of small suits, lit by a slow wave.
  vec2 w = (ro + rd * ((-9.0 - ro.z) / rd.z)).xy;
  vec2 g = w / 1.25; g.x += 0.5 * mod(floor(g.y), 2.0);
  vec2 id = floor(g);
  float s = suit(int(mod(id.x + id.y * 2.0, 4.0)), (fract(g) - 0.5) * 2.1);
  float wave = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(id.x * 0.5 + id.y * 0.7 - uTime * 0.7), 3.0);
  float lit = exp(-length(w - vec2(0.0, 4.2)) * 0.16);
  c += vec3(0.32, 0.06, 0.10) * smoothstep(0.03, -0.03, s) * wave * lit * 0.42 + vec3(0.060, 0.012, 0.034) * lit;
  // The sign: two rings with the four suits turning between them.
  vec2 p = (ro + rd * ((-4.6 - ro.z) / rd.z)).xy / 1.32 - vec2(0.0, 3.0);
  float r = length(p);
  c += tube(r - 4.25, 0.045, AMBER, 1.5) + tube(r - 2.75, 0.03, RED, 1.0);
  float a = atan(p.y, p.x) + uTime * 0.06, k = floor(a / 1.5707963 + 0.5);
  float b = a - k * 1.5707963;
  vec2 q = vec2(sin(-b), cos(b)) * r - vec2(0.0, 3.5);
  int n = int(mod(k + 8.0, 4.0));
  vec3 sc = n == 0 ? BLUE : n == 1 ? RED : n == 2 ? MINT : AMBER;
  float buzz = n == 2 ? 0.75 + 0.25 * step(0.2, noise(vec2(uTime * 6.0, 1.0))) : 1.0;
  c += tube(suit(n, q / 1.02) * 1.02, 0.035, sc, 1.35 * buzz);
  // Ticks between the suits, chasing round like a wheel.
  float t = a / 6.2831853 * 48.0, tick = smoothstep(0.16, 0.08, abs(fract(t) - 0.5)) * smoothstep(0.10, 0.05, abs(r - 3.5)) * step(0.32, abs(b));
  c += AMBER * tick * (0.35 + 2.2 * pow(0.5 + 0.5 * cos((floor(t) / 48.0) * 12.566 - uTime * 2.4), 8.0));
  c += (AMBER * 0.05 + RED * 0.05) * exp(-r * r * 0.05);
  return c;
}
void main() {
  vec2 s = (uv * 2.0 - 1.0 - uLens.zw) * vec2(uLens.x * uLens.y, uLens.x);
  vec3 rd = normalize(uFront + uRight * s.x + uUp * s.y);
  vec3 c;
  if (rd.y < -0.002) {
    float far = -uEye.y / rd.y;
    vec2 p = (uEye + rd * far).xz;
    // Water on the table: slow swell and fine ripples bend the reflection.
    vec2 e = vec2(0.05, 0.0), k = p * 1.7 + vec2(uTime * 0.12, -uTime * 0.09);
    float n0 = noise(k) + noise(k * 3.1 + uTime * 0.25) * 0.35;
    vec2 g = vec2(noise(k + e) + noise((k + e) * 3.1 + uTime * 0.25) * 0.35 - n0, noise(k + e.yx) + noise((k + e.yx) * 3.1 + uTime * 0.25) * 0.35 - n0) / e.x;
    vec3 nrm = normalize(vec3(-g.x * 0.035, 1.0, -g.y * 0.035));
    vec3 ref = reflect(rd, nrm);
    ref.y = abs(ref.y);
    float fres = 0.16 + 0.84 * pow(1.0 - max(dot(-rd, nrm), 0.0), 4.0);
    c = wall(vec3(p.x, 0.0, p.y), ref) * fres * 0.9;
    // Printed lines of a card table, glowing under the water.
    float r = length(p + g * 0.02), a = atan(p.y, p.x) - uTime * 0.05;
    float line = smoothstep(0.03, 0.0, abs(r - 3.3)) + smoothstep(0.02, 0.0, abs(r - 3.5)) * 0.6 + smoothstep(0.035, 0.0, abs(r - 6.2)) * 0.8;
    float seg = a / 6.2831853 * 16.0, m = floor(seg);
    vec2 q = vec2((fract(seg) - 0.5) * 6.2831853 / 16.0 * r, r - 4.8) * vec2(-1.0, -1.0);
    line += smoothstep(0.03, 0.0, suit(int(mod(m, 4.0)), q / 0.9)) * 0.55;
    c += vec3(0.9, 0.34, 0.07) * line * 0.22 * exp(-r * 0.09);
    c += vec3(0.010, 0.030, 0.060) * exp(-r * 0.12);
    c += vec3(1.0, 0.45, 0.14) * 0.10 * exp(-r * r * 0.12);
    c = mix(vec3(0.014, 0.007, 0.020), c, exp(-far * 0.022));
  } else c = wall(uEye, rd);
  // Dust in the light.
  for (int i = 0; i < 2; i++) {
    float f = 9.0 + float(i) * 8.0;
    vec2 q = s * f + vec2(uTime * 0.05 * (1.0 + float(i)), -uTime * 0.16), id = floor(q);
    vec2 o = fract(q) - 0.5 - (vec2(h21(id), h21(id + 7.0)) - 0.5) * 0.8;
    c += vec3(1.0, 0.55, 0.25) * smoothstep(0.045, 0.0, length(o)) * step(0.72, h21(id + 3.0)) * (0.4 + 0.6 * sin(uTime * 1.5 + h21(id) * 40.0)) * 0.35;
  }
  color = vec4(max(c, 0.0), 1.0);
}`;

export const CARD_VERT = `#version 300 es
precision highp float;
${CAMERA}
uniform float uMirror, uIn;
out vec2 vUv; out vec3 vPos, vNrm, vTan; flat out vec2 vCard; out float vFade;
float h1(float n) { return fract(sin(n * 127.1 + 11.7) * 43758.5453); }
mat3 spin(vec3 a, float t) {
  float c = cos(t), s = sin(t), k = 1.0 - c;
  return mat3(c + a.x * a.x * k, a.y * a.x * k + a.z * s, a.z * a.x * k - a.y * s, a.x * a.y * k - a.z * s, c + a.y * a.y * k, a.z * a.y * k + a.x * s, a.x * a.z * k + a.y * s, a.y * a.z * k - a.x * s, c + a.z * a.z * k);
}
void main() {
  float id = float(gl_InstanceID), a = h1(id), b = h1(id + 300.0), e = h1(id + 700.0);
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vUv = vec2(q.x, 1.0 - q.y);
  vec3 at; mat3 m; float size = 1.0;
  if (gl_InstanceID < ${TOWER}) {
    // A ribbon of cards climbing a widening spiral. It rises for ever: the top fades as the foot refills.
    float s = fract(id / ${TOWER}.0 + uTime * 0.006), y = s * 11.6;
    float th = s * ${TOWER}.0 * 6.2831853 / 10.0 + uTime * 0.22;
    float r = 1.42 + 0.016 * y * y;
    // A wave of flips runs up the tower.
    float w = clamp((fract(uTime * 0.055) * 1.7 - 0.2 - s) / 0.2, 0.0, 1.0);
    float turn = 6.2831853 * w * w * (3.0 - 2.0 * w);
    r += sin(w * 3.14159) * 0.55;
    vec3 out_ = vec3(cos(th), 0.0, sin(th)), side = vec3(-sin(th), 0.0, cos(th));
    at = out_ * r + vec3(0.0, y - 0.1, 0.0);
    m = mat3(-side, vec3(0, 1, 0), out_);
    m = m * spin(vec3(1, 0, 0), -0.24) * spin(vec3(0, 0, 1), -0.15) * spin(vec3(0, 1, 0), turn);
    size = smoothstep(0.0, 0.05, s) * smoothstep(1.0, 0.92, s) * 1.02;
  } else {
    float y = mod(b * 13.0 - uTime * (0.22 + 0.3 * e), 13.0) - 1.0;
    float th = a * 6.2831853, r = 4.2 + 7.0 * sqrt(e);
    at = vec3(cos(th) * r * 1.25 + sin(uTime * 0.4 + id) * 0.4, y, sin(th) * r * 0.75 - 2.2);
    m = spin(normalize(vec3(a - 0.5, b - 0.5, e - 0.5) + 0.01), uTime * (0.35 + 0.6 * e) + id);
    size = smoothstep(-0.9, 0.2, y) * 0.95;
  }
  // Opening: the whole deck is thrown in and settles into place.
  float k = clamp(uIn * 1.7 - a * 0.7, 0.0, 1.0); k = 1.0 - pow(1.0 - k, 4.0);
  vec3 from = vec3((a - 0.5) * 26.0, 14.0 * b - 1.0, 5.0 + e * 4.0);
  at = mix(from, at, k);
  m = spin(normalize(vec3(b, a, e) - 0.35), (1.0 - k) * 9.0) * m;
  vec3 p = at + m * vec3((q - 0.5) * vec2(1.0, 1.4) * size, 0.0);
  vNrm = m[2]; vTan = m[0];
  vPos = p;
  p.y *= uMirror;
  if (uMirror < 0.0) p.x += sin(p.y * 7.0 + uTime * 1.7) * 0.05;
  vFade = 1.0;
  vCard = vec2(floor(h1(id + 50.0) * 52.0), h1(id + 90.0));
  vec3 v = p - uEye;
  float z = dot(v, uFront);
  gl_Position = vec4(dot(v, uRight) / (uLens.x * uLens.y) + uLens.z * z, dot(v, uUp) / uLens.x + uLens.w * z, (z - 1.0) / 39.0 * 2.0 * z - z, z);
  if (z < 1.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

export const CARD_FRAG = `#version 300 es
precision highp float;
precision highp sampler2DArray;
in vec2 vUv; in vec3 vPos, vNrm, vTan; flat in vec2 vCard; in float vFade;
out vec4 color;
${CAMERA}
uniform float uMirror;
uniform sampler2DArray uFaces;
vec3 hue(float t) { return 0.5 + 0.5 * cos(6.28318 * (t + vec3(0.0, 0.33, 0.67))); }
void lamp(vec3 at, vec3 c, vec3 n, vec3 v, float gloss, inout vec3 dif, inout vec3 spe) {
  vec3 l = at - vPos; float d = dot(l, l); l *= inversesqrt(d);
  float f = 1.0 / (1.0 + d * 0.03);
  dif += c * f * max(dot(n, l) * 0.8 + 0.2, 0.0);
  spe += c * f * pow(max(dot(n, normalize(l + v)), 0.0), gloss);
}
void main() {
  vec2 q = abs(vUv - 0.5) * vec2(1.0, 1.4) - vec2(0.5, 0.7) + 0.085;
  float edge = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.085, px = fwidth(edge);
  float cover = clamp(0.5 - edge / max(px, 1e-4), 0.0, 1.0);
  if (cover < 0.02 || vPos.y < 0.0) discard;
  vec3 n = normalize(vNrm), v = normalize(uEye - vPos);
  bool face = dot(n, v) > 0.0;
  if (!face) n = -n;
  vec2 t = vUv; if (!face) t.x = 1.0 - t.x;
  vec3 base = texture(uFaces, vec3(t, face ? vCard.x : ${BACK}.0)).rgb;
  float paper = smoothstep(0.35, 0.75, min(base.r, min(base.g, base.b))), gloss = 40.0, shine = 0.10;
  float lean = dot(v, vTan) * 1.6 + vUv.x * 0.5 + vUv.y * 0.4;
  if (face && vCard.y < 0.13) { base = mix(base, vec3(1.0, 0.66, 0.20) * (0.55 + 0.5 * sin(lean * 7.0)), paper * 0.85); shine = 1.6; gloss = 26.0; }
  else if (face && vCard.y < 0.27) { base = mix(base, mix(vec3(0.9), hue(lean * 0.8), 0.62), paper); shine = 1.1; }
  else if (face && vCard.y < 0.37) { base = mix(base, vec3(0.62, 0.74, 0.88) * (0.6 + 0.5 * sin(lean * 9.0)), paper * 0.9); shine = 1.8; gloss = 60.0; }
  vec3 dif = vec3(0.055, 0.05, 0.075), spe = vec3(0.0);
  lamp(vec3(-7.0, 5.0, 6.5), vec3(1.0, 0.36, 0.20) * 0.85, n, v, gloss, dif, spe);
  lamp(vec3(7.5, 7.0, 6.0), vec3(0.34, 0.56, 1.0) * 0.9, n, v, gloss, dif, spe);
  lamp(vec3(0.0, 4.2, -4.0), vec3(1.0, 0.46, 0.12) * 1.5, n, v, gloss, dif, spe);
  lamp(vec3(0.5, 3.0, 9.0), vec3(1.0, 0.93, 0.84) * 1.15, n, v, gloss * 1.5, dif, spe);
  vec3 c = base * dif + spe * shine * (0.4 + 0.6 * paper);
  float rim = pow(1.0 - abs(dot(n, v)), 3.0);
  c += vec3(1.0, 0.42, 0.12) * rim * 0.22;
  // Inside the tower less light arrives; far cards sink into the haze.
  float far = length(uEye - vPos);
  if (!face) c *= 0.75;
  c = mix(vec3(0.02, 0.009, 0.026), c, exp(-max(far - 11.0, 0.0) * 0.11));
  if (uMirror < 0.0) color = vec4(c, cover * 0.42 * exp(-vPos.y * 0.42));
  else color = vec4(c, cover);
}`;

const INK = ['#1f3f8f', '#c5211b', '#12703f', '#b05a00'] as const;

/** Draw one card face, or the back, at texture size. */
function paint(c: CanvasRenderingContext2D, n: number): void {
  const W = FACE_W;
  const H = FACE_H;
  c.setTransform(1, 0, 0, 1, 0, 0);
  if (n === BACK) {
    c.fillStyle = '#ece5d6';
    c.fillRect(0, 0, W, H);
    c.save();
    c.beginPath();
    c.roundRect(9, 9, W - 18, H - 18, 8);
    c.clip();
    c.fillStyle = '#14213f';
    c.fillRect(0, 0, W, H);
    c.strokeStyle = '#2b4c94';
    c.lineWidth = 3;
    for (let x = -H; x < W + H; x += 13) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x + H * 0.33, H); c.stroke(); }
    c.restore();
    c.strokeStyle = c.fillStyle = '#ffb43a';
    c.lineWidth = 4;
    c.beginPath();
    c.arc(W / 2, H / 2, 25, 0, 7);
    c.stroke();
    c.beginPath();
    c.arc(W / 2, H / 2, 11, 0, 7);
    c.fill();
    return;
  }
  const suit = Math.floor(n / 13);
  const rank = ((n % 13) + 2) as Card['r'];
  const ink = INK[suit]!;
  const mark = new Path2D(SUIT_PATH[suit]);
  const stamp = (x: number, y: number, size: number, over = false): void => {
    c.save();
    c.translate(x, y);
    if (over) c.rotate(Math.PI);
    c.scale(size / 24, size / 24);
    c.translate(-12, -12);
    c.fill(mark);
    c.restore();
  };
  const paper = c.createLinearGradient(0, 0, W * 0.4, H);
  paper.addColorStop(0, '#fbf8f1');
  paper.addColorStop(1, '#e4dccb');
  c.fillStyle = paper;
  c.fillRect(0, 0, W, H);
  c.fillStyle = ink;
  c.font = "700 44px 'Barlow Condensed', sans-serif";
  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  for (let k = 0; k < 2; k++) {
    c.save();
    if (k) { c.translate(W, H); c.rotate(Math.PI); }
    c.fillText(RANK_LABEL[rank], 23, 42);
    stamp(23, 60, 25);
    c.restore();
  }
  const pips = PIPS[rank];
  if (pips) {
    for (const [x, y] of pips) stamp(38 + ((x - 27) / 46) * 84, 13 + (y / 100) * (H - 26), 31, y > 50);
  } else if (rank === 14) {
    c.save();
    c.translate(W / 2 - 46, H / 2 - 46);
    c.scale(92 / 60, 92 / 60);
    c.strokeStyle = '#b4842a';
    c.lineWidth = 1.6;
    c.lineCap = 'round';
    c.stroke(new Path2D(ACE_RAYS));
    for (const r of [21, 24.5]) { c.beginPath(); c.arc(30, 30, r, 0, 7); c.stroke(); }
    c.restore();
    stamp(W / 2, H / 2, 48);
  } else {
    const x = 41;
    const y = 19;
    const k = (W - 82) / 60;
    c.fillStyle = '#fffaf0';
    c.strokeStyle = ink;
    c.lineWidth = 2;
    c.fillRect(x, y, W - 82, H - 38);
    c.strokeRect(x, y, W - 82, H - 38);
    for (let turn = 0; turn < 2; turn++) {
      c.save();
      c.translate(W / 2, H / 2);
      if (turn) c.rotate(Math.PI);
      c.scale(k, (H - 38) / 90);
      c.translate(-30, -45);
      c.lineJoin = c.lineCap = 'round';
      for (const [part, d] of FIGURE[rank]!) {
        const path = new Path2D(d);
        if (part !== 'trim') { c.fillStyle = part === 'ink' ? ink : '#e9c39c'; c.fill(path); }
        c.strokeStyle = part === 'trim' ? '#e2a42e' : '#15182a';
        c.lineWidth = part === 'trim' ? 2 : 1;
        c.stroke(path);
      }
      c.restore();
    }
  }
}

export class DeckScene {
  private gl: WebGL2RenderingContext;
  private faces: WebGLTexture | null = null;
  private ms: { fbo: WebGLFramebuffer; color: WebGLRenderbuffer; depth: WebGLRenderbuffer; w: number; h: number; n: number } | null = null;
  private born = -1;
  private last = 0;
  private time = 12;
  private px = 0;
  private py = 0;
  private cx = 0;
  private cy = 0;

  constructor(gl: WebGL2RenderingContext, ready: () => void) {
    this.gl = gl;
    addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { this.px = (e.clientX / innerWidth) * 2 - 1; this.py = (e.clientY / innerHeight) * 2 - 1; } }, { passive: true });
    // The faces need the game's own lettering, so wait for it.
    void document.fonts.load("700 44px 'Barlow Condensed'", 'A10').catch(() => []).then(() => { if (!gl.isContextLost()) { this.print(); ready(); } });
  }

  private print(): void {
    const gl = this.gl;
    const cv = document.createElement('canvas');
    cv.width = FACE_W;
    cv.height = FACE_H;
    const c = cv.getContext('2d', { willReadFrequently: true })!;
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 6, gl.SRGB8_ALPHA8, FACE_W, FACE_H, BACK + 1);
    for (let i = 0; i <= BACK; i++) {
      paint(c, i);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, FACE_W, FACE_H, 1, gl.RGBA, gl.UNSIGNED_BYTE, cv);
    }
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const af = gl.getExtension('EXT_texture_filter_anisotropic');
    if (af) gl.texParameterf(gl.TEXTURE_2D_ARRAY, af.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    gl.activeTexture(gl.TEXTURE0);
    this.faces = tex;
  }

  free(): void {
    if (!this.ms) return;
    this.gl.deleteFramebuffer(this.ms.fbo);
    this.gl.deleteRenderbuffer(this.ms.color);
    this.gl.deleteRenderbuffer(this.ms.depth);
    this.ms = null;
  }
  private buffers(w: number, h: number, want: number): NonNullable<DeckScene['ms']> {
    if (this.ms?.w === w && this.ms.h === h) return this.ms;
    this.free();
    const gl = this.gl;
    const most = (gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) as Int32Array | null)?.[0] ?? 0;
    const n = Math.min(want, most);
    const fbo = gl.createFramebuffer();
    const color = gl.createRenderbuffer();
    const depth = gl.createRenderbuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.bindRenderbuffer(gl.RENDERBUFFER, color);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, gl.RGBA16F, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, gl.DEPTH_COMPONENT24, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    // Some phone chips list smoothing for HDR pictures but cannot do it; draw without it there.
    if (n && gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) {
      gl.deleteFramebuffer(fbo);
      gl.deleteRenderbuffer(color);
      gl.deleteRenderbuffer(depth);
      return this.buffers(w, h, 0);
    }
    return (this.ms = { fbo, color, depth, w, h, n });
  }

  draw(hall: Prog, card: Prog, to: Target, samples: number, now: number, still: boolean): void {
    const gl = this.gl;
    const dt = Math.min(0.1, Math.max(0, now - this.last));
    // Coming back to the menu throws the cards in again.
    if (this.faces && (this.born < 0 || now - this.last > 1.5)) this.born = now;
    this.last = now;
    if (!still) this.time += dt;
    const ease = still ? 1 : 1 - Math.exp(-dt * 3);
    this.cx += ((still ? 0 : this.px) - this.cx) * ease;
    this.cy += ((still ? 0 : this.py) - this.cy) * ease;
    const tall = to.w / to.h < 0.85;
    const yaw = this.cx * 0.2 + Math.sin(this.time * 0.11) * 0.06;
    const far = tall ? 19 : 11.4;
    const eye = [Math.sin(yaw) * far, 2.5 - this.cy * 0.9, Math.cos(yaw) * far] as const;
    const aim = [0, 3.7, 0] as const;
    const f = unit([aim[0] - eye[0], aim[1] - eye[1], aim[2] - eye[2]]);
    const r = unit([-f[2], 0, f[0]]);
    const up = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]] as const;
    const camera = (p: Prog): void => {
      gl.useProgram(p.p);
      gl.uniform3f(p.u['uEye']!, ...eye);
      gl.uniform3f(p.u['uRight']!, ...r);
      gl.uniform3f(p.u['uUp']!, ...up);
      gl.uniform3f(p.u['uFront']!, ...f);
      gl.uniform4f(p.u['uLens']!, 0.4, to.w / to.h, tall ? 0 : 0.42, tall ? 0.5 : 0);
      gl.uniform1f(p.u['uTime']!, this.time);
    };
    const ms = this.buffers(to.w, to.h, samples);
    gl.bindFramebuffer(gl.FRAMEBUFFER, ms.fbo);
    gl.viewport(0, 0, to.w, to.h);
    camera(hall);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (this.faces) {
      gl.enable(gl.DEPTH_TEST);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      camera(card);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.faces);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(card.u['uFaces']!, 2);
      gl.uniform1f(card.u['uIn']!, still ? 1 : Math.min(1, (now - this.born) / 2.6));
      // Reflections first, blended into the table, then the cards themselves.
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1f(card.u['uMirror']!, -1);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, TOWER + LOOSE);
      gl.disable(gl.BLEND);
      if (ms.n) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      gl.uniform1f(card.u['uMirror']!, 1);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, TOWER + LOOSE);
      gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      gl.disable(gl.DEPTH_TEST);
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, ms.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.fbo);
    gl.blitFramebuffer(0, 0, to.w, to.h, 0, 0, to.w, to.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }
}
function unit(v: [number, number, number]): [number, number, number] {
  const n = Math.hypot(...v);
  return [v[0] / n, v[1] / n, v[2] / n];
}
