import type { Edition } from '../../../shared/content.ts';
import type { Enh } from '../../../shared/hands.ts';

export type MaterialName = Enh | Edition;
export const MATERIAL_VERT = `#version 300 es
out vec2 uv;
void main() { uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0); uv.y = 1.0 - uv.y; }`;

/** Shared by all materials. `uTilt` is the card's lean, so highlights slide as it moves. Rows run from the top, ready to copy into a page canvas. */
const HEAD = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform float uTime, uSeed;
uniform vec2 uTilt;
float h1(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vn(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; } return s; }
vec3 hue(float t) { return 0.5 + 0.5 * cos(6.28318 * (t + vec3(0.0, 0.33, 0.67))); }
float rim() { vec2 e = min(uv, 1.0 - uv) * vec2(1.0, 1.4); return min(e.x, e.y); }
/** Cuts round corners to match the card. */
void put(vec3 c, float a) {
  vec2 q = abs((uv - 0.5) * vec2(120.0, 168.0)) - vec2(60.0, 84.0) + 11.0;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 11.0;
  color = vec4(clamp(c, 0.0, 1.0), a * clamp(0.5 - d, 0.0, 1.0));
}
`;
const m = (body: string): string => `${HEAD}void main() {
  vec2 p = vec2(uv.x, uv.y * 1.4);
  float t = uTime + uSeed * 7.0;
${body}
}`;

export const MATERIAL: Record<MaterialName, string> = {
  /** Foil: sliding metal bands with fine brushed noise. */
  chrome: m(`
  float d = p.x * 0.85 + p.y * 0.55 + uTilt.x * 0.55 - uTilt.y * 0.35 + t * 0.03;
  float grain = vn(vec2(p.x * 9.0, p.y * 260.0)) * 0.5 + vn(vec2(p.x * 24.0, p.y * 420.0)) * 0.5;
  float band = 0.5 + 0.5 * sin(d * 8.0 + sin(d * 3.0 + p.y * 2.0) * 1.4);
  vec3 c = mix(vec3(0.60, 0.68, 0.77), vec3(0.95, 0.98, 1.0), smoothstep(0.12, 0.85, band));
  c += (grain - 0.5) * 0.10;
  float g = fract(d * 0.62); c += vec3(0.5, 0.55, 0.6) * exp(-pow((g - 0.5) * 16.0, 2.0));
  c = mix(c, c * vec3(0.88, 0.96, 1.08), smoothstep(0.12, 0.0, rim()));
  put(c, 1.0);`),
  /** Gold leaf with crushed flecks that catch the light. */
  gilt: m(`
  float d = p.x * 0.7 - p.y * 0.6 + uTilt.x * 0.5 + uTilt.y * 0.4;
  float n = fbm(p * 5.0 + uSeed);
  float band = 0.5 + 0.5 * sin(d * 6.0 + n * 3.5 + t * 0.12);
  vec3 c = mix(vec3(0.84, 0.60, 0.20), vec3(1.0, 0.92, 0.62), smoothstep(0.1, 0.9, band));
  vec2 cell = floor(p * 34.0); float f = h1(cell + uSeed);
  float tw = 0.5 + 0.5 * sin(f * 60.0 + uTilt.x * 9.0 + uTilt.y * 7.0 + t * 0.8);
  c += vec3(1.0, 0.85, 0.5) * step(0.93, f) * tw * tw * 0.7;
  c += vec3(0.5, 0.42, 0.2) * exp(-pow((fract(d * 0.55 + t * 0.02) - 0.5) * 14.0, 2.0));
  put(c, 1.0);`),
  /** A live wire: warm card with arcs crawling round its edge. */
  live: m(`
  vec3 c = mix(vec3(1.0, 0.83, 0.34), vec3(1.0, 0.96, 0.76), smoothstep(0.0, 0.9, uv.y + uTilt.y * 0.25));
  float edge = 1.0 - smoothstep(0.02, 0.24, rim());
  float n = abs(fbm(p * 5.0 + vec2(t * 0.9, -t * 0.7)) - 0.47) * 2.0;
  float n2 = abs(fbm(p * 8.0 - vec2(t * 1.3, t * 0.5) + 9.0) - 0.47) * 2.0;
  float arc = (exp(-n * 34.0) + exp(-n2 * 44.0) * 0.7) * edge;
  float beat = 0.65 + 0.35 * sin(t * 9.0 + vn(vec2(t * 4.0, 0.0)) * 6.0);
  c = mix(c, vec3(1.0, 0.52, 0.05), edge * 0.55);
  c += vec3(1.0, 0.95, 0.8) * arc * beat * 1.6;
  put(c, 1.0);`),
  /** Rainbow: a full spectrum through cut facets, kept pale so dark ink reads. */
  prism: m(`
  vec2 q = p * 3.2; float fl = floor(q.x + q.y) + floor(q.x - q.y + 40.0) * 1.7;
  float facet = h1(vec2(fl, uSeed)) * 0.22;
  float d = p.x * 0.55 + p.y * 0.45 + facet + uTilt.x * 0.45 - uTilt.y * 0.35 + t * 0.03;
  vec3 c = mix(vec3(1.0), hue(d), 0.46);
  float line = min(abs(fract(q.x + q.y) - 0.5), abs(fract(q.x - q.y) - 0.5));
  c += smoothstep(0.47, 0.5, max(abs(fract(q.x + q.y) - 0.5), abs(fract(q.x - q.y) - 0.5))) * 0.22;
  c += pow(0.5 + 0.5 * sin(fl * 9.0 + uTilt.x * 8.0 + t), 12.0) * 0.18 * (0.5 + line);
  put(c, 1.0);`),
  /** Clear glass: light pools at the bevel and two streaks slide across. */
  glass: m(`
  float r = rim();
  float d = p.x + p.y * 0.55 + uTilt.x * 0.7 - uTilt.y * 0.4;
  float s = smoothstep(0.10, 0.0, abs(fract(d * 0.8 + 0.1) - 0.5)) * 0.55 + smoothstep(0.03, 0.0, abs(fract(d * 0.8 + 0.28) - 0.5)) * 0.5;
  float bevel = smoothstep(0.07, 0.0, abs(r - 0.045));
  float wob = fbm(p * 3.0 + uTilt * 0.6);
  vec3 c = mix(vec3(0.66, 0.87, 0.95), vec3(0.92, 0.99, 1.0), wob);
  c += vec3(1.0) * (s * 0.6 + bevel * 0.45);
  c = mix(c, hue(r * 4.0 + uTilt.x * 0.4) , bevel * 0.22);
  put(c, clamp(0.66 + s * 0.3 + bevel * 0.4, 0.0, 1.0));`),
  /** Poured stone: speckle, veins and a raking light. */
  ballast: m(`
  float n = fbm(p * 6.0 + uSeed * 3.0), n2 = fbm(p * 6.0 + uSeed * 3.0 + vec2(0.03, -0.03) + uTilt * 0.02);
  vec3 c = mix(vec3(0.50, 0.52, 0.56), vec3(0.76, 0.77, 0.79), n);
  c += (n - n2) * 3.2;
  float vein = abs(fbm(p * 2.6 + uSeed * 5.0) - 0.5); c -= exp(-vein * 90.0) * 0.20;
  float sp = h1(floor(p * 90.0)); c += (step(0.94, sp) - step(sp, 0.05)) * 0.14;
  c *= 0.94 + 0.16 * (uv.y + uTilt.y * 0.4 + uTilt.x * (uv.x - 0.5));
  put(c, 1.0);`),
  /** Echo: ghostly rings spreading from the middle and crossing each other. */
  echo: m(`
  vec2 a = p - vec2(0.5 + uTilt.x * 0.10, 0.7 - uTilt.y * 0.12), b = p - vec2(0.5 - uTilt.x * 0.10, 0.7 + uTilt.y * 0.12);
  float w = sin(length(a) * 34.0 - t * 2.2) + sin(length(b) * 31.0 - t * 1.7);
  float k = smoothstep(-1.6, 1.9, w);
  vec3 c = mix(vec3(0.95, 0.80, 0.87), vec3(1.0, 0.97, 0.95), k);
  c -= vec3(0.02, 0.14, 0.08) * smoothstep(1.35, 1.9, w) * 0.9;
  c = mix(c, vec3(0.88, 0.62, 0.86), smoothstep(0.16, 0.0, rim()) * 0.5);
  put(c, 1.0);`),
  /** Neon edition: a glass tube round the rim with a pulse running through it. */
  neon: m(`
  float r = rim();
  float tube = exp(-pow((r - 0.055) * 60.0, 2.0)), glow = exp(-abs(r - 0.055) * 14.0);
  float ang = atan(p.y - 0.7, p.x - 0.5) / 6.28318;
  float run = pow(0.5 + 0.5 * cos(6.28318 * (ang * 1.0 - t * 0.35)), 10.0);
  float buzz = 0.88 + 0.12 * sin(t * 40.0) * step(0.86, vn(vec2(t * 1.5, uSeed)));
  vec3 c = vec3(0.16, 0.82, 1.0) * glow * (0.7 + run) * buzz + vec3(0.9, 1.0, 1.0) * tube * (0.6 + run * 0.6);
  c += vec3(0.1, 0.45, 0.6) * exp(-pow((fract(p.x * 0.7 + p.y * 0.4 + uTilt.x * 0.6) - 0.5) * 7.0, 2.0)) * 0.5;
  put(c, clamp(max(c.r, max(c.g, c.b)), 0.0, 1.0));`),
  /** Aurora edition: holographic curtains over a fine diffraction grid. */
  aurora: m(`
  float wave = fbm(vec2(p.x * 2.4 + uTilt.x * 0.9, p.y * 0.7 - t * 0.10));
  float curtain = pow(0.5 + 0.5 * sin((p.x + wave * 1.1) * 9.0 + t * 0.4), 2.0) * smoothstep(0.0, 0.5, uv.y + 0.15);
  vec3 c = mix(vec3(1.0, 0.30, 0.66), vec3(0.22, 1.0, 0.72), clamp(wave * 1.7 - 0.35 + uTilt.y * 0.4, 0.0, 1.0));
  vec2 g = fract(p * 22.0) - 0.5; float dot_ = smoothstep(0.34, 0.10, length(g));
  float shine = 0.5 + 0.5 * sin((floor(p.x * 22.0) + floor(p.y * 22.0)) * 0.8 + uTilt.x * 11.0 - uTilt.y * 8.0 + t);
  c = c * (0.25 + curtain) + hue(p.x + p.y + uTilt.x) * dot_ * shine * shine * 0.55;
  put(c, clamp(0.18 + curtain * 0.45 + dot_ * shine * 0.3, 0.0, 0.8));`),
  /** Spectrum edition: the whole rainbow in soft diagonal sheets, with sparks of white. */
  spectrum: m(`
  float d = p.x * 0.8 + p.y * 0.6 + uTilt.x * 0.55 - uTilt.y * 0.4 + t * 0.05 + fbm(p * 2.5) * 0.35;
  vec3 c = hue(d);
  float sheet = 0.55 + 0.45 * sin(d * 22.0);
  vec2 cell = floor(p * 26.0); float f = h1(cell + uSeed);
  float sp = step(0.95, f) * pow(0.5 + 0.5 * sin(f * 90.0 + t * 2.0 + uTilt.x * 10.0), 6.0);
  c = c * (0.55 + 0.45 * sheet) + sp;
  c += exp(-pow((fract(d * 0.5) - 0.5) * 12.0, 2.0)) * 0.55;
  put(c, clamp(0.42 + 0.18 * sheet + sp, 0.0, 0.85));`),
};
