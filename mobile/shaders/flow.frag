#version 460 core
#include <flutter/runtime_effect.glsl>
precision highp float;

// The table background: neon light caught in slowly folding water. Drawn small and scaled up, so it stays cheap.
uniform vec2 uSize;
uniform float uTime;
uniform float uHeat;
uniform float uRain;
uniform vec3 uA;
uniform vec3 uB;
uniform vec3 uC;
out vec4 fragColor;

float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 h22(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec2 turn(vec2 p) { return vec2(1.6 * p.x - 1.2 * p.y, 1.2 * p.x + 1.6 * p.y); }
float fbm(vec2 p) {
  float s = 0.5 * noise(p);
  p = turn(p); s += 0.25 * noise(p);
  p = turn(p); s += 0.125 * noise(p);
  return s + 0.03;
}
vec2 ring(vec2 p, vec2 c, float t) {
  float k = h21(c + 1.0);
  float life = fract(t * 0.42 + k);
  float n = floor(t * 0.42 + k);
  float on = step(h21(c + n * 7.3 + 1.0), uRain);
  vec2 d = p - c - 0.2 - 0.6 * h22(c + n * 3.1 + 1.0);
  float r = length(d);
  float w = r - life * 1.15;
  return on * d / max(r, 0.05) * sin(w * 34.0) * exp(-w * w * 90.0) * (1.0 - life) * (1.0 - life);
}
void main() {
  vec2 uv = FlutterFragCoord().xy / uSize;
  vec2 p = (uv - 0.5) * vec2(uSize.x / uSize.y, 1.0);
  float t = uTime * 0.16;
  vec2 g = p * 3.6;
  vec2 cell = floor(g);
  vec2 rip = vec2(0.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      rip += ring(g, cell + vec2(float(x), float(y)), uTime);
    }
  }
  vec2 q = p + rip * 0.035;
  float r = length(q);
  float a = 2.3 * exp(-r * 1.9) + t * 0.55 + uHeat * 0.35 * exp(-r * 3.0);
  q = vec2(cos(a) * q.x - sin(a) * q.y, sin(a) * q.x + cos(a) * q.y);
  q.x *= 0.8;
  vec2 w = vec2(fbm(q * 2.1 + vec2(t, -t * 0.6)), fbm(q * 2.1 + vec2(5.2 - t * 0.7, 1.3 + t * 0.4)));
  float f = fbm(q * 1.7 + 2.4 * w + rip * 0.05 + vec2(-t * 0.5, t * 0.8));
  float e = abs(fract(f * 4.2 + w.x * 1.1) - 0.5) * 2.0;
  float line = pow(e, 7.0);
  float soft = pow(e, 2.5);
  vec3 tube = mix(uC, uC.zxy * vec3(0.9, 0.7, 0.8), smoothstep(0.42, 0.72, w.y) * 0.55);
  vec3 c = uA + uB * smoothstep(0.22, 0.78, f) + uB * soft * 0.7 + tube * line * (0.34 + 0.6 * smoothstep(0.35, 0.7, w.x)) * (1.0 + 1.5 * uHeat);
  c += tube * abs(rip.x + rip.y) * 0.16;
  // Quiet in the middle, where the cards and numbers are.
  float edge = length(p * vec2(1.25, 1.0));
  c *= mix(0.30, 1.0, smoothstep(0.10, 0.70, edge)) * (1.0 + 0.45 * uHeat);
  c = c / (1.0 + c * 0.55);
  fragColor = vec4(pow(clamp(c, 0.0, 1.0), vec3(0.60)) * 1.12, 1.0);
}
