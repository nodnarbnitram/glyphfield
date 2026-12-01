/**
 * Shared GLSL ES 3.00 header injected into every WebGL2 scene shader.
 * Provides standard uniforms (resolution, time, reactive signals, orbiting nodes)
 * and procedural noise / starfield utilities.
 */
export const GLSL_COMMON = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform float uDpr;
uniform float uTime;
uniform float uIntensity;
uniform float uLoad;
uniform float uBurst;
uniform float uBurstAge;
uniform vec2 uBurstOrigin;
uniform vec3 uPointer;
uniform vec2 uFocus;
uniform int uNodeCount;
uniform vec4 uNodes[16]; // x=seed, y=presence, z=load, w=activity+pulse

const float PI = 3.14159265359;
const float TAU = 6.28318530718;

mat2 rot2(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float vnoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float n000 = hash13(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash13(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash13(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash13(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash13(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash13(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash13(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash13(i + vec3(1.0, 1.0, 1.0));
  float nx00 = mix(n000, n100, u.x);
  float nx10 = mix(n010, n110, u.x);
  float nx01 = mix(n001, n101, u.x);
  float nx11 = mix(n011, n111, u.x);
  float nxy0 = mix(nx00, nx10, u.y);
  float nxy1 = mix(nx01, nx11, u.y);
  return mix(nxy0, nxy1, u.z);
}

float fbm(vec2 p) {
  float sum = 0.0;
  float amp = 0.5;
  mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    sum += amp * vnoise(p);
    p = m * p * 2.04 + vec2(17.1, 31.7);
    amp *= 0.5;
  }
  return sum;
}

float fbm3(vec3 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += amp * vnoise3(p);
    p = p * 2.03 + vec3(13.7, 29.3, 41.1);
    amp *= 0.5;
  }
  return sum;
}

/** Crisp sparse twinkling starfield in aspect-corrected coords. */
float starfield(vec2 p, float t, float scale, float threshold) {
  vec2 g = floor(p * scale);
  vec2 f = fract(p * scale) - 0.5;
  vec2 rnd = hash22(g);
  if (rnd.x < threshold) return 0.0;
  vec2 offset = (rnd - 0.5) * 0.68;
  float d = length(f - offset);
  float radius = mix(0.04, 0.14, fract(rnd.y * 19.3));
  float twinkle = 0.55 + 0.45 * sin(t * (1.2 + rnd.y * 3.5) + rnd.x * 90.0);
  return smoothstep(radius, 0.0, d) * twinkle * mix(0.35, 1.0, fract(rnd.x * 73.1));
}
`;
