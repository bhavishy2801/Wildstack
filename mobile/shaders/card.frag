#version 460 core
#include <flutter/runtime_effect.glsl>
precision highp float;

// Every card finish and edition, one at a time. Adapted from the web game's fx/materials.ts.
uniform vec2 uSize;
uniform float uTime;
uniform float uSeed;
uniform vec2 uTilt;
uniform float uKind;
out vec4 fragColor;

float h1(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h1(i), h1(i + vec2(1.0, 0.0)), f.x), mix(h1(i + vec2(0.0, 1.0)), h1(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec2 turn(vec2 p) { return vec2(1.6 * p.x - 1.2 * p.y, 1.2 * p.x + 1.6 * p.y); }
float fbm(vec2 p) {
  float s = 0.5 * vn(p);
  p = turn(p); s += 0.25 * vn(p);
  p = turn(p); s += 0.125 * vn(p);
  p = turn(p); s += 0.0625 * vn(p);
  return s;
}
vec3 hue(float t) { return 0.5 + 0.5 * cos(6.28318 * (t + vec3(0.0, 0.33, 0.67))); }
float sq(float x) { return x * x; }

void main() {
  vec2 uv = FlutterFragCoord().xy / uSize;
  vec2 p = vec2(uv.x, uv.y * 1.4);
  float t = uTime + uSeed * 7.0;
  vec2 e2 = min(uv, 1.0 - uv) * vec2(1.0, 1.4);
  float rim = min(e2.x, e2.y);
  vec3 c = vec3(1.0);
  float a = 1.0;
  if (uKind < 0.5) { // chrome
    float d = p.x * 0.85 + p.y * 0.55 + uTilt.x * 0.55 - uTilt.y * 0.35 + t * 0.03;
    float grain = vn(vec2(p.x * 9.0, p.y * 200.0)) * 0.5 + vn(vec2(p.x * 24.0, p.y * 300.0)) * 0.5;
    float band = 0.5 + 0.5 * sin(d * 8.0 + sin(d * 3.0 + p.y * 2.0) * 1.4);
    c = mix(vec3(0.60, 0.68, 0.77), vec3(0.95, 0.98, 1.0), smoothstep(0.12, 0.85, band));
    c += (grain - 0.5) * 0.10;
    c += vec3(0.5, 0.55, 0.6) * exp(-sq((fract(d * 0.62) - 0.5) * 16.0));
    c = mix(c, c * vec3(0.88, 0.96, 1.08), 1.0 - smoothstep(0.0, 0.12, rim));
  } else if (uKind < 1.5) { // live
    c = mix(vec3(1.0, 0.83, 0.34), vec3(1.0, 0.96, 0.76), smoothstep(0.0, 0.9, uv.y + uTilt.y * 0.25));
    float edge = 1.0 - smoothstep(0.02, 0.24, rim);
    float n = abs(fbm(p * 5.0 + vec2(t * 0.9, -t * 0.7)) - 0.47) * 2.0;
    float n2 = abs(fbm(p * 8.0 - vec2(t * 1.3, t * 0.5) + 9.0) - 0.47) * 2.0;
    float arc = (exp(-n * 34.0) + exp(-n2 * 44.0) * 0.7) * edge;
    float beat = 0.75 + 0.25 * sin(t * 6.0 + vn(vec2(t * 3.0, 0.0)) * 6.0);
    c = mix(c, vec3(1.0, 0.52, 0.05), edge * 0.55);
    c += vec3(1.0, 0.95, 0.8) * arc * beat * 1.6;
  } else if (uKind < 2.5) { // prism
    vec2 q = p * 3.2;
    float fl = floor(q.x + q.y) + floor(q.x - q.y + 40.0) * 1.7;
    float facet = h1(vec2(fl, uSeed)) * 0.22;
    float d = p.x * 0.55 + p.y * 0.45 + facet + uTilt.x * 0.45 - uTilt.y * 0.35 + t * 0.03;
    c = mix(vec3(1.0), hue(d), 0.46);
    float l1 = abs(fract(q.x + q.y) - 0.5);
    float l2 = abs(fract(q.x - q.y + 40.0) - 0.5);
    c += smoothstep(0.47, 0.5, max(l1, l2)) * 0.22;
    c += pow(0.5 + 0.5 * sin(fl * 9.0 + uTilt.x * 8.0 + t), 12.0) * 0.18 * (0.5 + min(l1, l2));
  } else if (uKind < 3.5) { // glass
    float d = p.x + p.y * 0.55 + uTilt.x * 0.7 - uTilt.y * 0.4;
    float s = (1.0 - smoothstep(0.0, 0.10, abs(fract(d * 0.8 + 0.1) - 0.5))) * 0.55 + (1.0 - smoothstep(0.0, 0.03, abs(fract(d * 0.8 + 0.28) - 0.5))) * 0.5;
    float bevel = 1.0 - smoothstep(0.0, 0.07, abs(rim - 0.045));
    c = mix(vec3(0.66, 0.87, 0.95), vec3(0.92, 0.99, 1.0), fbm(p * 3.0 + uTilt * 0.6));
    c += s * 0.6 + bevel * 0.45;
    c = mix(c, hue(rim * 4.0 + uTilt.x * 0.4), bevel * 0.22);
    a = clamp(0.72 + s * 0.3 + bevel * 0.4, 0.0, 1.0);
  } else if (uKind < 4.5) { // gilt
    float d = p.x * 0.7 - p.y * 0.6 + uTilt.x * 0.5 + uTilt.y * 0.4;
    float band = 0.5 + 0.5 * sin(d * 6.0 + fbm(p * 5.0 + uSeed) * 3.5 + t * 0.12);
    c = mix(vec3(0.84, 0.60, 0.20), vec3(1.0, 0.92, 0.62), smoothstep(0.1, 0.9, band));
    float f = h1(floor(p * 34.0) + uSeed);
    c += vec3(1.0, 0.85, 0.5) * step(0.93, f) * sq(0.5 + 0.5 * sin(f * 60.0 + uTilt.x * 9.0 + uTilt.y * 7.0 + t * 0.8)) * 0.7;
    c += vec3(0.5, 0.42, 0.2) * exp(-sq((fract(d * 0.55 + t * 0.02) - 0.5) * 14.0));
  } else if (uKind < 5.5) { // ballast
    float n = fbm(p * 6.0 + uSeed * 3.0);
    float n2 = fbm(p * 6.0 + uSeed * 3.0 + vec2(0.03, -0.03) + uTilt * 0.02);
    c = mix(vec3(0.50, 0.52, 0.56), vec3(0.76, 0.77, 0.79), n) + (n - n2) * 3.2;
    c -= exp(-abs(fbm(p * 2.6 + uSeed * 5.0) - 0.5) * 90.0) * 0.20;
    float sp = h1(floor(p * 90.0));
    c += (step(0.94, sp) - step(sp, 0.05)) * 0.14;
    c *= 0.94 + 0.16 * (uv.y + uTilt.y * 0.4 + uTilt.x * (uv.x - 0.5));
  } else if (uKind < 6.5) { // echo
    vec2 q1 = p - vec2(0.5 + uTilt.x * 0.10, 0.7 - uTilt.y * 0.12);
    vec2 q2 = p - vec2(0.5 - uTilt.x * 0.10, 0.7 + uTilt.y * 0.12);
    float w = sin(length(q1) * 34.0 - t * 2.2) + sin(length(q2) * 31.0 - t * 1.7);
    c = mix(vec3(0.95, 0.80, 0.87), vec3(1.0, 0.97, 0.95), smoothstep(-1.6, 1.9, w));
    c -= vec3(0.02, 0.14, 0.08) * smoothstep(1.35, 1.9, w) * 0.9;
    c = mix(c, vec3(0.88, 0.62, 0.86), (1.0 - smoothstep(0.0, 0.16, rim)) * 0.5);
  } else if (uKind < 7.5) { // neon edition
    float tube = exp(-sq((rim - 0.055) * 60.0));
    float glow = exp(-abs(rim - 0.055) * 14.0);
    float ang = atan(p.y - 0.7, p.x - 0.5) / 6.28318;
    float run = pow(0.5 + 0.5 * cos(6.28318 * (ang - t * 0.35)), 10.0);
    c = vec3(0.16, 0.82, 1.0) * glow * (0.7 + run) + vec3(0.9, 1.0, 1.0) * tube * (0.6 + run * 0.6);
    c += vec3(0.1, 0.45, 0.6) * exp(-sq((fract(p.x * 0.7 + p.y * 0.4 + uTilt.x * 0.6) - 0.5) * 7.0)) * 0.5;
    a = clamp(max(c.r, max(c.g, c.b)), 0.0, 1.0);
  } else if (uKind < 8.5) { // aurora edition
    float wave = fbm(vec2(p.x * 2.4 + uTilt.x * 0.9, p.y * 0.7 - t * 0.10));
    float curtain = sq(0.5 + 0.5 * sin((p.x + wave * 1.1) * 9.0 + t * 0.4)) * smoothstep(0.0, 0.5, uv.y + 0.15);
    c = mix(vec3(1.0, 0.30, 0.66), vec3(0.22, 1.0, 0.72), clamp(wave * 1.7 - 0.35 + uTilt.y * 0.4, 0.0, 1.0));
    float dots = 1.0 - smoothstep(0.10, 0.34, length(fract(p * 22.0) - 0.5));
    float shine = 0.5 + 0.5 * sin((floor(p.x * 22.0) + floor(p.y * 22.0)) * 0.8 + uTilt.x * 11.0 - uTilt.y * 8.0 + t);
    c = c * (0.25 + curtain) + hue(p.x + p.y + uTilt.x) * dots * shine * shine * 0.55;
    a = clamp(0.18 + curtain * 0.45 + dots * shine * 0.3, 0.0, 0.8);
  } else { // spectrum edition
    float d = p.x * 0.8 + p.y * 0.6 + uTilt.x * 0.55 - uTilt.y * 0.4 + t * 0.05 + fbm(p * 2.5) * 0.35;
    float sheet = 0.55 + 0.45 * sin(d * 22.0);
    float f = h1(floor(p * 26.0) + uSeed);
    float sp = step(0.95, f) * pow(0.5 + 0.5 * sin(f * 90.0 + t * 2.0 + uTilt.x * 10.0), 6.0);
    c = hue(d) * (0.55 + 0.45 * sheet) + sp;
    c += exp(-sq((fract(d * 0.5) - 0.5) * 12.0)) * 0.55;
    a = clamp(0.42 + 0.18 * sheet + sp, 0.0, 0.85);
  }
  fragColor = vec4(clamp(c, 0.0, 1.0) * a, a);
}
