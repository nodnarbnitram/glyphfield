/**
 * Post-process ASCII / Crosshatch / Bayer / Halftone / Braille stylizer shader.
 *
 * Scene FBO channels:
 *   r = primary luminance / surface brightness (0..1)
 *   g = emissive bloom intensity (0..1)
 *   b = accent / warmth mix (0..1)
 *   a = crisp star / pinpoint pass-through (0..1)
 */
export const STYLIZER_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uScene;
uniform sampler2D uAsciiAtlas;
uniform float uAsciiCount;

uniform vec2 uResolution;
uniform float uDpr;
uniform int uStyleMode; // 0=crosshatch, 1=bayer, 2=ascii, 3=halftone, 4=braille, 5=raw
uniform float uCellSize;
uniform float uBloom;
uniform float uDim;
uniform float uContrast;
uniform float uVignette;

uniform vec3 uBg;
uniform vec3 uStop0;
uniform vec3 uStop1;
uniform vec3 uStop2;
uniform vec3 uStop3;
uniform vec3 uAccent;

// 4x4 Bayer ordered threshold matrix (0..15 / 16)
float bayer4(vec2 p) {
  int x = int(mod(floor(p.x), 4.0));
  int y = int(mod(floor(p.y), 4.0));
  int idx = y * 4 + x;
  const float m[16] = float[16](
     0.0,  8.0,  2.0, 10.0,
    12.0,  4.0, 14.0,  6.0,
     3.0, 11.0,  1.0,  9.0,
    15.0,  7.0, 13.0,  5.0
  );
  return (m[idx] + 0.5) / 16.0;
}

// 8x8 Bayer via recursive 4x4 + 2x2
float bayer8(vec2 p) {
  vec2 q = floor(p);
  float hi = bayer4(floor(q * 0.5));
  vec2 sub = mod(q, 2.0);
  float lo = (sub.y * 2.0 + sub.x);
  // 2x2 Bayer: 0, 2, 3, 1
  float b2 = (lo < 0.5) ? 0.0 : (lo < 1.5) ? 2.0 : (lo < 2.5) ? 3.0 : 1.0;
  return (hi * 16.0 + b2 * 0.25) / 16.0;
}

vec3 sampleRamp(float t, float accentMix) {
  float x = clamp(t, 0.0, 1.0) * 3.0;
  vec3 c;
  if (x < 1.0) c = mix(uStop0, uStop1, x);
  else if (x < 2.0) c = mix(uStop1, uStop2, x - 1.0);
  else c = mix(uStop2, uStop3, x - 2.0);
  return mix(c, mix(c, uAccent, 0.45), accentMix * clamp(t * 1.4, 0.0, 1.0));
}

/**
 * Procedural micro-glyph pattern inspired by crisp crosshatch/dither ASCII art:
 *   tier 0: empty
 *   tier 1: center dot (.)
 *   tier 2: diamond / colon (:)
 *   tier 3: diagonal cross (x)
 *   tier 4: plus + corner ticks (+)
 *   tier 5: dense weave (#)
 *   tier 6: luminous core block with micro-pores
 */
float crosshatchGlyph(float lum, vec2 localUv, vec2 cellId) {
  float b = bayer4(cellId);
  // Ordered dither jitter keeps gradients silky smooth across glyph tiers
  float v = clamp(lum * 1.08 + (b - 0.5) * 0.16, 0.0, 1.0);

  vec2 d = abs(localUv - 0.5) * 2.0; // 0 at center, 1 at edge
  float maxD = max(d.x, d.y);
  float manhattan = d.x + d.y;
  float diag = abs(d.x - d.y);

  if (v < 0.055) return 0.0;
  if (v < 0.16) {
    // Crisp center dot
    return step(maxD, 0.32) * (0.45 + 0.55 * smoothstep(0.055, 0.16, v));
  }
  if (v < 0.30) {
    // Small diamond / pixel pip
    return step(manhattan, 0.62) * (0.62 + 0.38 * smoothstep(0.16, 0.30, v));
  }
  if (v < 0.48) {
    // Diagonal X cross (classic Jacob_Treb Saturn/Horizon midtone!)
    float arm = step(diag, 0.34) * step(maxD, 0.88);
    return arm * (0.72 + 0.28 * smoothstep(0.30, 0.48, v));
  }
  if (v < 0.68) {
    // Plus + X star weave
    float plus = min(d.x, d.y) < 0.26 ? 1.0 : 0.0;
    float crossArm = (diag < 0.26 && maxD < 0.85) ? 1.0 : 0.0;
    return max(plus, crossArm) * (0.82 + 0.18 * smoothstep(0.48, 0.68, v));
  }
  if (v < 0.88) {
    // Dense # lattice with crisp micro-pores
    float pore = step(0.30, maxD) * step(maxD, 0.72) * step(0.30, min(d.x, d.y));
    return (1.0 - pore * 0.62) * (0.88 + 0.12 * smoothstep(0.68, 0.88, v));
  }
  // Peak core: bright textured weave (keeps micro-grid alive instead of flat clipping)
  float corner = step(1.52, manhattan);
  return 1.0 - corner * 0.32;
}

/** 2x4 Braille-style sub-cell dot matrix. */
float brailleGlyph(float lum, vec2 localUv, vec2 cellId) {
  vec2 sub = floor(localUv * vec2(2.0, 4.0));
  vec2 subF = fract(localUv * vec2(2.0, 4.0)) - 0.5;
  int idx = int(sub.y) * 2 + int(sub.x);
  // Ordered fill sequence across the 8 dots
  const float order[8] = float[8](0.08, 0.52, 0.30, 0.74, 0.19, 0.63, 0.41, 0.85);
  float threshold = order[clamp(idx, 0, 7)] + (bayer4(cellId) - 0.5) * 0.10;
  float dotMask = smoothstep(0.42, 0.24, length(subF));
  return step(threshold, lum) * dotMask;
}

vec3 sampleBloom(vec2 uv, vec2 px) {
  if (uBloom <= 0.001) return vec3(0.0);
  vec2 s = px * max(2.0, uCellSize * 1.15);
  vec3 acc = vec3(0.0);
  float wSum = 0.0;
  // 2-ring radial gather for soft luminous halo
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.78539816;
    vec2 dir = vec2(cos(a), sin(a));
    vec4 t1 = texture(uScene, uv + dir * s * 2.2);
    vec4 t2 = texture(uScene, uv + dir * s * 5.2);
    vec4 t3 = texture(uScene, uv + dir * s * 9.5);
    float g1 = max(t1.g * 0.75, max(0.0, t1.r - 0.65) * 1.1);
    float g2 = max(t2.g * 0.65, max(0.0, t2.r - 0.70) * 1.0);
    float g3 = max(t3.g * 0.55, max(0.0, t3.r - 0.75) * 0.9);
    acc += sampleRamp(0.72 + g1 * 0.28, t1.b) * g1 * 0.45;
    acc += sampleRamp(0.65 + g2 * 0.35, t2.b) * g2 * 0.24;
    acc += sampleRamp(0.55 + g3 * 0.45, t3.b) * g3 * 0.10;
    wSum += 1.02;
  }
  return (acc / wSum) * uBloom * 0.55;
}

void main() {
  vec2 px = 1.0 / uResolution;
  float cellPx = max(2.0, uCellSize * uDpr);
  vec2 cellCoord = gl_FragCoord.xy / cellPx;
  vec2 cellId = floor(cellCoord);
  vec2 localUv = fract(cellCoord);
  vec2 cellCenterUv = (cellId + 0.5) * cellPx * px;

  vec4 raw = texture(uScene, vUv);
  vec4 cell = texture(uScene, clamp(cellCenterUv, vec2(0.001), vec2(0.999)));

  float lum = pow(clamp(cell.r * uContrast, 0.0, 1.0), 0.96);
  float rawLum = pow(clamp(raw.r * uContrast, 0.0, 1.0), 0.96);
  float accentMix = cell.b;

  vec3 col = uBg;

  if (uStyleMode == 5) {
    // Raw continuous field
    col = mix(uBg, sampleRamp(rawLum, raw.b), smoothstep(0.01, 0.12, rawLum));
  } else if (uStyleMode == 0) {
    // Signature Crosshatch + Bayer micro-glyphs
    float mask = crosshatchGlyph(lum, localUv, cellId);
    vec3 ink = sampleRamp(clamp(lum * 1.12, 0.0, 1.0), accentMix);
    // Slight dark-tone fill underneath very bright areas so highlights feel rich
    vec3 under = mix(uBg, sampleRamp(lum * 0.45, accentMix), smoothstep(0.58, 0.95, lum) * 0.45);
    col = mix(under, ink, mask);
  } else if (uStyleMode == 1) {
    // Pure ordered 8x8 Bayer dithering onto 5 quantized ramp levels
    float b = bayer8(cellId);
    float q = floor(lum * 4.0 + b) / 4.0;
    col = q <= 0.02 ? uBg : sampleRamp(clamp(q, 0.0, 1.0), accentMix);
  } else if (uStyleMode == 2) {
    // Monospace ASCII glyph atlas
    float b = bayer4(cellId);
    float idx = floor(clamp(lum + (b - 0.5) * 0.08, 0.0, 0.999) * uAsciiCount);
    vec2 atlasUv = vec2((idx + localUv.x) / uAsciiCount, localUv.y);
    float glyphAlpha = texture(uAsciiAtlas, atlasUv).r;
    vec3 ink = sampleRamp(clamp(lum * 1.1 + 0.08, 0.0, 1.0), accentMix);
    col = mix(uBg, ink, glyphAlpha * smoothstep(0.02, 0.1, lum));
  } else if (uStyleMode == 3) {
    // Halftone circular dot-matrix
    float radius = sqrt(lum) * 0.62;
    float d = length(localUv - 0.5);
    float dotMask = smoothstep(radius + 0.06, radius - 0.06, d);
    vec3 ink = sampleRamp(clamp(lum * 1.12, 0.0, 1.0), accentMix);
    col = mix(uBg, ink, dotMask * smoothstep(0.015, 0.07, lum));
  } else if (uStyleMode == 4) {
    // 2x4 Braille sub-cell dot matrix
    float mask = brailleGlyph(lum, localUv, cellId);
    vec3 ink = sampleRamp(clamp(lum * 1.15, 0.0, 1.0), accentMix);
    col = mix(uBg, ink, mask);
  }

  // Crisp pinpoint star pass-through so distant stars stay razor sharp
  if (raw.a > 0.05) {
    vec3 starCol = sampleRamp(0.75 + raw.a * 0.25, 0.0);
    col = mix(col, starCol, raw.a * 0.85);
  }

  // Soft luminous bloom halo (respects dark vs light mode polarity)
  vec3 bloom = sampleBloom(vUv, px);
  float isLight = step(0.5, dot(uBg, vec3(0.299, 0.587, 0.114)));
  col = mix(col + bloom, col - bloom * 0.18, isLight);

  // Subtle edge vignette
  vec2 vig = vUv * 2.0 - 1.0;
  float vFactor = 1.0 - dot(vig, vig) * 0.22 * uVignette;
  col = mix(uBg, col, clamp(vFactor, 0.0, 1.0));

  // Readability dim overlay toward background color
  col = mix(col, uBg, clamp(uDim, 0.0, 1.0));

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;
