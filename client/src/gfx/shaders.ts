/** Full-screen triangle; no vertex buffer needed. */
export const VERT = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

/**
 * The street, traced analytically: two rows of buildings, ten neon signs and wet asphalt.
 * World units are meters. Output is linear HDR.
 */
export const SCENE = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform vec2 uRes;
uniform float uTime, uRain, uHeat, uFlash, uDetail;
uniform vec3 uAccent;

const float PI = 3.14159265;
const int N = 10;
const float WALL = 6.5;
// center x, center y, distance z, seed
const vec4 S[N] = vec4[N](
  vec4(-4.9, 5.4, 11.0, 1.0), vec4(5.0, 6.6, 13.5, 2.0), vec4(-5.4, 9.6, 17.0, 3.0), vec4(5.2, 3.6, 19.0, 4.0),
  vec4(-4.7, 4.0, 24.0, 5.0), vec4(4.6, 8.2, 28.0, 6.0), vec4(-5.0, 7.4, 34.0, 7.0), vec4(5.1, 4.4, 41.0, 8.0),
  vec4(-4.6, 5.0, 50.0, 9.0), vec4(4.7, 7.0, 60.0, 10.0));
// half width, half height
const vec2 H[N] = vec2[N](
  vec2(0.62, 1.9), vec2(0.75, 2.4), vec2(0.55, 1.5), vec2(1.0, 0.55), vec2(1.15, 0.6),
  vec2(0.8, 2.2), vec2(0.7, 2.0), vec2(1.1, 0.7), vec2(1.2, 0.8), vec2(1.0, 2.2));

float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 h22(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; }
  return s;
}

vec3 signColor(int i) {
  int k = i % 5;
  vec3 c = k == 0 ? vec3(1.0, 0.10, 0.09) : k == 1 ? vec3(0.09, 0.42, 1.0) : k == 2 ? vec3(1.0, 0.48, 0.08)
         : k == 3 ? vec3(0.07, 0.95, 0.42) : vec3(1.0, 0.20, 0.42);
  return mix(c, uAccent, i < 2 ? 0.75 : 0.0);
}
float signPower(int i) {
  float s = S[i].w;
  float t = uTime * (0.6 + 0.13 * s);
  // Mostly steady, with one tired tube that stutters.
  float buzz = i == 4 ? step(0.12, noise(vec2(t * 7.0, s))) * (0.7 + 0.3 * noise(vec2(t * 30.0, s))) : 1.0;
  return buzz * (0.94 + 0.06 * sin(t * 2.0 + s)) * (1.0 + 1.6 * uHeat);
}

float box(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
/** A glowing tube of radius w seen through a blur of radius s; energy spreads as it widens. */
float tube(float d, float w, float s) { float v = w * w + s * s; return w / sqrt(v) * exp(-d * d / v); }

/** Radiance and coverage of sign i at local position q, blurred by b. */
vec4 neon(int i, vec2 q, vec2 b) {
  vec2 h = H[i];
  float s = max(b.x, b.y);
  float d = box(q, h - 0.12) - 0.12;
  vec2 cov2 = smoothstep(h + b + 0.01, h - b - 0.01, abs(q));
  float cov = cov2.x * cov2.y;
  if (cov < 0.002) return vec4(0.0);
  vec3 c = signColor(i);
  float glow = tube(d + 0.13, 0.035, s);
  // Letter-like strokes in square cells along the long side.
  bool tall = h.y > h.x;
  float cell = (tall ? h.x : h.y) * 1.7;
  float along = (tall ? q.y : q.x) / cell;
  float lim = floor((tall ? h.y : h.x) * 2.0 / cell - 0.15) * 0.5;
  float id = floor(along + lim);
  float ink = 0.0;
  if (abs(along) < lim) {
    vec2 g = vec2(tall ? q.x : (fract(along + lim) - 0.5) * cell, tall ? (fract(along + lim) - 0.5) * cell : q.y) / (cell * 0.5);
    float k = S[i].w * 17.0 + id * 5.0;
    float m = 9.0;
    for (int j = 0; j < 3; j++) {
      float r = h21(vec2(k, float(j)));
      float y = (float(j) - 1.0) * 0.55;
      if (r > 0.3) m = min(m, box(g - vec2((r - 0.65) * 0.5, y), vec2(0.5 * r, 0.0)));
      float r2 = h21(vec2(k + 1.7, float(j)));
      if (r2 > 0.45) m = min(m, box(g - vec2(y, (r2 - 0.72) * 0.6), vec2(0.0, 0.62 * r2)));
    }
    ink = tube(m * cell * 0.5, 0.045, s);
  }
  // Tubes burn toward white in the middle.
  vec3 hot = mix(c, vec3(1.0), 0.35);
  vec3 L = c * 0.35 + hot * glow * 9.0 + hot * ink * 11.0;
  return vec4(L * signPower(i), cov);
}

vec3 sky(vec3 rd) {
  float up = max(rd.y, 0.0);
  float cl = fbm(rd.xz / (up + 0.22) * 1.3 + uTime * 0.012);
  vec3 c = mix(vec3(0.030, 0.034, 0.060), vec3(0.006, 0.009, 0.020), smoothstep(0.0, 0.6, up));
  c += vec3(0.05, 0.028, 0.030) * cl * exp(-up * 3.0);
  return c + uFlash * vec3(0.75, 0.85, 1.2) * (0.25 + cl * cl * 1.6);
}

/** Windows, storefronts and wet brick on a building front. p.x = along the street, p.y = height. */
vec3 facade(vec2 p, float side, float b, vec3 rd) {
  float block = floor(p.x / 11.0);
  vec2 size = vec2(1.45 + 0.5 * h21(vec2(block, side)), 2.9);
  vec2 g = vec2(p.x, p.y - 3.4) / size;
  vec2 id = floor(g), f = fract(g) - 0.5;
  float soft = clamp(b / size.x, 0.012, 0.5);
  float pane = smoothstep(0.31 + soft, 0.31 - soft, abs(f.x)) * smoothstep(0.30 + soft, 0.30 - soft, abs(f.y + 0.04));
  float r = h21(id + vec2(block * 7.0, side * 31.0));
  vec3 tint = r > 0.93 ? vec3(0.35, 0.65, 1.0) : r > 0.88 ? vec3(1.0, 0.45, 0.55) : vec3(1.0, 0.62, 0.28);
  float lit = step(0.76, r) * (0.35 + 0.9 * h21(id + 5.5));
  // A blind or curtain covers part of each lit window.
  lit *= mix(1.0, 0.35, smoothstep(-soft, soft, f.y - (h21(id + 9.1) - 0.45) * 0.6));
  vec3 win = tint * lit * pane * 0.85;
  vec3 avg = vec3(0.10, 0.06, 0.03);
  win = mix(win, avg * 0.6, smoothstep(0.25, 1.4, b / size.x));
  vec3 col = vec3(0.010, 0.011, 0.014) * (0.6 + 0.8 * noise(p * vec2(1.1, 3.0)));
  if (p.y > 3.4) return col + win;
  // Street level: rolled-down shutters, and shops with a real room behind the glass (interior mapping).
  const float W = 4.6;
  float shop = floor(p.x / W), u = p.x - shop * W;
  float sr = h21(vec2(shop, side + 3.0));
  float edge = b + 0.02;
  float open = smoothstep(0.35, 0.35 + edge, u) * smoothstep(W - 0.35, W - 0.35 - edge, u) * smoothstep(2.75, 2.75 - edge, p.y) * smoothstep(0.55 - edge, 0.55, p.y);
  if (sr < 0.45) {
    float slat = 0.5 + 0.5 * cos(p.y * 42.0);
    return col + vec3(0.016, 0.017, 0.020) * open * mix(slat, 0.5, smoothstep(0.02, 0.10, b));
  }
  vec3 tone = sr > 0.86 ? vec3(0.62, 0.86, 1.0) : sr > 0.74 ? vec3(1.0, 0.42, 0.34) : vec3(1.0, 0.74, 0.46);
  vec3 dir = vec3(rd.z, rd.y, abs(rd.x) + 1e-3);
  float tb = 3.2 / dir.z;
  float tu = ((dir.x > 0.0 ? W : 0.0) - u) / (abs(dir.x) < 1e-3 ? 1e-3 : dir.x);
  float tv = ((dir.y > 0.0 ? 3.0 : 0.1) - p.y) / (abs(dir.y) < 1e-3 ? 1e-3 : dir.y);
  float ti = min(tb, min(tu, tv));
  vec3 q = vec3(u, p.y, 0.0) + dir * ti;
  vec3 room;
  if (ti == tv && dir.y > 0.0) {
    room = tone * (0.25 + 3.2 * smoothstep(0.16 + b, 0.10 - b * 0.3, abs(fract(q.x / 1.5) - 0.5) * 1.5) * smoothstep(0.4, 0.5, q.z) * smoothstep(2.9, 2.7, q.z));
  } else if (ti == tv) {
    room = tone * 0.10;
  } else {
    // Stocked shelves along the back and side walls.
    vec2 s = vec2(ti == tb ? q.x : q.z + 7.0, q.y) * vec2(4.5, 2.1);
    float r1 = h21(floor(s) + shop * 9.0);
    vec3 goods = mix(vec3(0.75, 0.70, 0.62), 0.55 + 0.45 * cos(6.28 * (r1 + vec3(0.0, 0.33, 0.67))), 0.55) * (0.35 + 0.65 * h21(floor(s) + 3.1));
    vec2 fs = fract(s);
    float item = smoothstep(0.05, 0.12, fs.x) * smoothstep(0.98, 0.9, fs.x) * step(0.10, fs.y) * step(fs.y, 0.35 + 0.5 * r1);
    room = tone * mix(vec3(0.07), goods * 0.62, mix(item, 0.4, smoothstep(0.05, 0.4, b))) * (0.45 + 0.35 * q.y / 3.0);
  }
  // Window frame and a customer-height poster strip break up the glass.
  float bar = smoothstep(0.05 + b, 0.035, abs(mod(u - 0.35, 1.3) - 1.27));
  float awn = smoothstep(2.35, 2.35 + edge, p.y);
  vec3 sign = tone * (0.35 + 0.25 * step(0.4, h21(floor(vec2(u * 5.0, p.y * 3.0)) + shop)));
  room = mix(room, vec3(0.012), bar * 0.85);
  room = mix(room, sign * 0.8, awn);
  return col + room * open * 0.62;
}

/** Everything above the ground, seen along a ray, blurred by a cone of half-angle tangents "cone". */
vec3 world(vec3 ro, vec3 rd, vec2 cone) {
  float side = rd.x > 0.0 ? 1.0 : -1.0;
  float t = (side * WALL - ro.x) / (abs(rd.x) < 1e-4 ? 1e-4 * side : rd.x);
  vec3 p = ro + rd * t;
  float top = 13.0 + 17.0 * h21(vec2(floor(p.z / 11.0), side));
  bool wall = p.z < 95.0 && p.y < top;
  vec3 c = wall ? facade(p.zy, side, t * max(cone.x, 0.0015), rd) : sky(rd);
  if (!wall) t = 95.0;
  // Haze thickens with distance and hides the far end of the street.
  c = mix(vec3(0.018, 0.019, 0.030) + uFlash * 0.12, c, exp(-t * (0.012 + 0.010 * uRain)));
  if (rd.z > 0.01) {
    for (int i = N - 1; i >= 0; i--) {
      float ts = (S[i].z - ro.z) / rd.z;
      if (ts <= 0.0 || ts > t) continue;
      vec2 q = ro.xy + rd.xy * ts - S[i].xy;
      vec2 b = ts * cone + 0.004;
      if (abs(q.x) > H[i].x + b.x + 0.1 || abs(q.y) > H[i].y + b.y + 0.1) continue;
      vec4 s = neon(i, q, b);
      c = mix(c, s.rgb * exp(-ts * 0.012), s.a);
    }
  }
  return c;
}

/** Rings from raindrops landing in puddles: returns a slope. */
vec2 ripples(vec2 p) {
  vec2 n = vec2(0.0);
  for (int k = 0; k < 2; k++) {
    vec2 g = p * (2.2 + float(k) * 1.3) + float(k) * 17.3;
    vec2 id = floor(g);
    vec2 r = h22(id);
    float ph = fract(uTime * (0.8 + 0.5 * r.x) + r.y);
    vec2 d = fract(g) - 0.5 - (r - 0.5) * 0.4;
    float l = length(d);
    float w = (l - ph * 0.42) * 34.0;
    n += d / max(l, 1e-3) * sin(w) * exp(-w * w * 0.10) * (1.0 - ph) * smoothstep(0.5, 0.35, l);
  }
  return n * uRain;
}

vec3 ground(vec3 ro, vec3 rd, float t) {
  vec3 p = ro + rd * t;
  float fade = exp(-t * 0.05);
  // Water collects where the road is low.
  float low = fbm(p.xz * vec2(0.42, 0.20) + 3.7);
  float wet = mix(0.45, 1.0, uRain);
  bool walk = abs(p.x) > 4.3;
  float film = smoothstep(0.52, 0.42 - 0.05 * uRain, low) * wet * (walk ? 0.45 : 1.0);
  float e = 0.012 + t * 0.0025;
  vec2 q = p.xz * 9.0;
  float g0 = noise(q) + 0.5 * noise(q * 2.7);
  vec2 grit = vec2(noise(q + vec2(e * 9.0, 0.0)) - noise(q - vec2(e * 9.0, 0.0)), noise(q + vec2(0.0, e * 9.0)) - noise(q - vec2(0.0, e * 9.0)));
  vec2 slope = grit * 0.085 * (1.0 - film) * fade;
  slope += ripples(p.xz) * 0.11 * mix(0.15, 1.0, film) * fade * uDetail;
  slope += (vec2(noise(p.xz * 1.3 + uTime * 0.35), noise(p.xz * 1.3 - uTime * 0.31 + 9.0)) - 0.5) * 0.022 * film;
  vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
  float rough = mix(0.34 + 0.16 * g0, 0.045, film);
  float a = rough * rough;
  float nv = clamp(dot(n, -rd), 0.02, 1.0);
  vec3 r = reflect(rd, n);
  r.y = abs(r.y) + 0.001;
  // Schlick Fresnel for water (F0 = 0.02) with the usual roughness limit at grazing angles.
  float F = 0.02 + (max(1.0 - rough, 0.02) - 0.02) * pow(1.0 - nv, 5.0);
  F = mix(F, F * 1.25 + 0.03, 1.0 - film);
  // The GGX lobe is long and thin near grazing, which draws reflections out vertically.
  vec2 cone = vec2(0.55, min(0.55 / nv, 3.2)) * a * 1.6 + 0.0015;
  vec3 spec = world(p + vec3(0.0, 0.002, 0.0), r, cone) * F * 1.25;
  vec3 alb = vec3(0.045, 0.046, 0.050) * (0.55 + 0.6 * g0) * mix(1.0, 0.35, film);
  // Worn lane line down the middle of the road.
  float line = smoothstep(0.09, 0.06, abs(p.x + 0.25)) * step(0.45, fract(p.z * 0.16)) * smoothstep(0.35, 0.7, noise(p.xz * 5.0));
  alb = mix(alb, vec3(0.32, 0.30, 0.24), line * 0.6 * (1.0 - film * 0.7));
  // Paving slabs either side, with a pale kerb and dark joints.
  if (walk) {
    vec2 slab = abs(fract(p.xz * vec2(1.1, 0.8)) - 0.5);
    float joint = smoothstep(0.47, 0.49, max(slab.x, slab.y)) * exp(-t * 0.06);
    alb = alb * 1.7 * (1.0 - 0.7 * joint);
  }
  float kerb = smoothstep(0.10, 0.07, abs(abs(p.x) - 4.3));
  alb = mix(alb, vec3(0.13), kerb * 0.8);
  vec3 E = vec3(0.020, 0.022, 0.034) + uFlash * vec3(0.8, 0.9, 1.2);
  for (int i = 0; i < N; i++) {
    vec3 L = vec3(S[i].xy, S[i].z) - p;
    float d2 = dot(L, L);
    float inv = inversesqrt(d2);
    float area = 4.0 * H[i].x * H[i].y;
    // Rectangle light approximated as a point with cosine falloff at both ends.
    E += signColor(i) * signPower(i) * 2.6 * area * max(L.y * inv, 0.0) * (0.25 + 0.75 * abs(L.z * inv)) / (d2 + area);
  }
  return alb * E / PI * 2.4 + spec;
}

/** Light scattered toward the eye by fog around each sign (closed-form integral along the ray). */
vec3 airlight(vec3 ro, vec3 rd, float t) {
  vec3 c = vec3(0.0);
  for (int i = 0; i < N; i++) {
    vec3 q = ro - S[i].xyz;
    float b = dot(rd, q);
    float s = inversesqrt(dot(q, q) - b * b + 0.35);
    c += signColor(i) * signPower(i) * H[i].x * H[i].y * s * (atan((t + b) * s) - atan(b * s));
  }
  return c * (0.0026 + 0.0036 * uRain);
}

float streaks(vec2 p, float z) {
  p.x += p.y * 0.07;
  vec2 g = vec2(p.x * 26.0 * z, p.y * 1.25 * z + uTime * (2.9 + 0.6 * z));
  float col = floor(g.x);
  g.y += h21(vec2(col, z)) * 9.0;
  float r = h21(vec2(col, floor(g.y)) + z * 13.0);
  vec2 f = fract(g);
  return step(0.62, r) * smoothstep(0.5, 0.0, abs(f.x - 0.5)) * smoothstep(0.0, 0.5, f.y) * smoothstep(1.0, 0.72, f.y);
}

void main() {
  vec2 p = (uv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  vec3 ro = vec3(0.35 * sin(uTime * 0.07), 1.55 + 0.03 * sin(uTime * 0.23), 0.0);
  float tilt = -0.13;
  vec3 rd = normalize(vec3(p.x, p.y * cos(tilt) + sin(tilt) * 1.05, cos(tilt) * 1.05 - p.y * sin(tilt)));
  float px = 0.7 / uRes.y;
  float tg = rd.y < -1e-4 ? -ro.y / rd.y : 1e5;
  float side = rd.x < 0.0 ? -1.0 : 1.0; // sign() is 0 dead ahead, which would leave a seam
  float tw = (WALL * side - ro.x) / (abs(rd.x) < 1e-4 ? 1e-4 * side : rd.x);
  vec3 c;
  float t;
  if (tg < tw && tg < 95.0) {
    t = tg;
    c = mix(vec3(0.018, 0.019, 0.030) + uFlash * 0.12, ground(ro, rd, tg), exp(-tg * 0.018));
  } else {
    t = min(tw, 95.0);
    c = world(ro, rd, vec2(px));
  }
  vec3 air = airlight(ro, rd, t);
  c += air;
  if (uRain > 0.01) {
    float s = streaks(p, 1.0) + 0.7 * streaks(p + 0.31, 1.7);
    if (uDetail > 0.5) s += 0.45 * streaks(p + 0.77, 2.6);
    c += s * uRain * (air * 0.55 + vec3(0.007, 0.009, 0.014) + uFlash * 0.12);
  }
  color = vec4(min(max(c, 0.0), 200.0), 1.0);
}`;

/**
 * The table background: neon light seen through moving rainwater, looking straight down at the street.
 * Noise is bent by noise, wound round the middle, and crossed by ripples from falling drops.
 */
export const FLOW = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform vec2 uRes;
uniform float uTime, uHeat, uRain, uDetail;
uniform vec3 uA, uB, uC;
float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 h22(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  int n = uDetail > 0.5 ? 4 : 2;
  for (int i = 0; i < n; i++) { s += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; }
  return s;
}
/** Slope of the ring spreading from one drop per grid cell. */
vec2 drops(vec2 p, float t, float seed) {
  vec2 g = floor(p), sum = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = g + vec2(x, y);
    float k = h21(c + seed), life = fract(t * 0.42 + k), n = floor(t * 0.42 + k);
    if (h21(c + n * 7.3 + seed) > uRain) continue;
    vec2 d = p - c - 0.2 - 0.6 * h22(c + n * 3.1 + seed);
    float r = length(d), w = r - life * 1.15;
    sum += d / max(r, 0.05) * sin(w * 34.0) * exp(-w * w * 90.0) * (1.0 - life) * (1.0 - life);
  }
  return sum;
}
void main() {
  vec2 p = (uv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  float t = uTime * 0.16;
  vec2 rip = drops(p * 3.6, uTime, 1.0);
  if (uDetail > 0.5) rip += drops(p * 6.1 + 4.0, uTime * 1.2, 9.0) * 0.6;
  vec2 q = p + rip * 0.035;
  float r = length(q);
  float a = 2.3 * exp(-r * 1.9) + t * 0.55 + uHeat * 0.35 * exp(-r * 3.0);
  q = mat2(cos(a), sin(a), -sin(a), cos(a)) * q;
  q.x *= 0.8;
  vec2 w = vec2(fbm(q * 2.1 + vec2(t, -t * 0.6)), fbm(q * 2.1 + vec2(5.2 - t * 0.7, 1.3 + t * 0.4)));
  vec2 z = q * 1.7 + 2.4 * w + rip * 0.05;
  float f = fbm(z + vec2(-t * 0.5, t * 0.8));
  // Thin bright lines where the bent noise crosses fixed heights, like light caught in the folds of the water.
  float e = abs(fract(f * 4.2 + w.x * 1.1) - 0.5) * 2.0;
  float line = pow(e, 9.0), soft = pow(e, 2.5);
  vec3 tube = mix(uC, uC.zxy * vec3(0.9, 0.7, 0.8), smoothstep(0.42, 0.72, w.y) * 0.55);
  vec3 c = uA + uB * smoothstep(0.22, 0.78, f) + uB * soft * 0.7 + tube * line * (0.42 + 0.7 * smoothstep(0.35, 0.7, w.x)) * (1.0 + 1.5 * uHeat);
  c += tube * abs(rip.x + rip.y) * 0.16;
  // Quiet in the middle, where the cards and numbers are.
  float edge = length(p * vec2(0.72, 1.0));
  c *= mix(0.34, 1.05, smoothstep(0.08, 0.72, edge)) * (1.0 + 0.45 * uHeat);
  color = vec4(c, 1.0);
}`;

/** 13-tap downsample. The first pass weights by brightness (Karis) so single hot pixels do not flicker. */
export const DOWN = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uFirst;
vec3 T(float x, float y) { return texture(uTex, uv + vec2(x, y) * uTexel).rgb; }
float K(vec3 c) { return 1.0 / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722))); }
void main() {
  vec3 a = T(-2., 2.), b = T(0., 2.), c = T(2., 2.), d = T(-2., 0.), e = T(0., 0.), f = T(2., 0.), g = T(-2., -2.), h = T(0., -2.), i = T(2., -2.);
  vec3 j = T(-1., 1.), k = T(1., 1.), l = T(-1., -1.), m = T(1., -1.);
  if (uFirst > 0.5) {
    vec3 q0 = (a + b + d + e) * 0.25, q1 = (b + c + e + f) * 0.25, q2 = (d + e + g + h) * 0.25, q3 = (e + f + h + i) * 0.25, q4 = (j + k + l + m) * 0.25;
    float w0 = K(q0) * 0.125, w1 = K(q1) * 0.125, w2 = K(q2) * 0.125, w3 = K(q3) * 0.125, w4 = K(q4) * 0.5;
    color = vec4((q0 * w0 + q1 * w1 + q2 * w2 + q3 * w3 + q4 * w4) / (w0 + w1 + w2 + w3 + w4), 1.0);
  } else {
    color = vec4(e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125, 1.0);
  }
}`;

/** 9-tap tent upsample. Blended over the next larger level with a fixed alpha, which conserves energy. */
export const UP = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uMix;
vec3 T(float x, float y) { return texture(uTex, uv + vec2(x, y) * uTexel).rgb; }
void main() {
  vec3 s = T(0., 0.) * 4.0 + (T(-1., 0.) + T(1., 0.) + T(0., 1.) + T(0., -1.)) * 2.0 + T(-1., 1.) + T(1., 1.) + T(-1., -1.) + T(1., -1.);
  color = vec4(s / 16.0, uMix);
}`;

/** Bloom, AgX tone mapping, vignette, grain and dither. */
export const FINAL = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D uTex, uBloom;
uniform float uBloomMix, uExposure, uTime, uDim;
float h(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 agx(vec3 v) {
  v = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336,
           0.0792237451477643, 0.0791661274605434, 0.879142973793104) * v;
  v = clamp((log2(max(v, 1e-10)) + 12.47393) / (4.026069 + 12.47393), 0.0, 1.0);
  vec3 x2 = v * v, x4 = x2 * x2;
  v = 15.5 * x4 * x2 - 40.14 * x4 * v + 31.96 * x4 - 6.868 * x2 * v + 0.4298 * x2 + 0.1191 * v - 0.00232;
  v = pow(max(v, 0.0), vec3(1.22));
  float l = dot(v, vec3(0.2126, 0.7152, 0.0722));
  v = max(l + (v - l) * 1.38, 0.0);
  return mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
              -0.0990297440797205, -0.0989611768448433, 1.15107367264116) * v;
}
void main() {
  vec3 c = mix(texture(uTex, uv).rgb, texture(uBloom, uv).rgb, uBloomMix);
  vec2 v = uv - 0.5;
  c *= 1.0 - dot(v, v) * 0.9;
  c = agx(c * uExposure);
  float n = h(gl_FragCoord.xy + fract(uTime) * 317.0);
  c += (n - 0.5) * 0.022 * (1.0 - c);
  c *= uDim;
  c += (h(gl_FragCoord.xy + 91.7) - 0.5) / 255.0;
  color = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;
