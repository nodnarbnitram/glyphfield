import { createShaderScene } from "../webgl/shader-scene.js";
import type { Scene } from "../core/types.js";

const FRAGMENT = /* glsl */ `
vec4 shade(vec2 uv) {
  float aspect = uResolution.x / max(1.0, uResolution.y);
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

  vec2 pOff = (uPointer.xy - 0.5) * 0.14 * uPointer.z;

  // Frame the entire tilted ringed gas giant cleanly inside 16:9 (matches ref video 4)
  vec3 ro = vec3(pOff.x, 0.42 + pOff.y * 0.4, 3.85);
  vec3 ta = vec3(0.0, 0.0, 0.0);
  vec3 cw = normalize(ta - ro);
  vec3 cu = normalize(cross(cw, vec3(0.0, 1.0, 0.0)));
  vec3 cv = cross(cu, cw);
  vec3 rd = normalize(p.x * cu + p.y * cv + 1.88 * cw);

  // Classic lower-left to upper-right Saturn axial tilt (~22 deg roll, ~20 deg pitch)
  mat2 rollM = rot2(0.36);
  mat2 pitchM = rot2(0.28);

  vec3 rRo = ro;
  vec3 rRd = rd;
  rRo.xy = rollM * rRo.xy;
  rRd.xy = rollM * rRd.xy;
  rRo.yz = pitchM * rRo.yz;
  rRd.yz = pitchM * rRd.yz;

  float stars = starfield(p + pOff * 0.08, uTime, 24.0, 0.966);
  stars += starfield(p * 1.7 + vec2(2.7, 8.1), uTime * 0.6, 36.0, 0.984) * 0.55;

  // Sunlight from upper-left front, giving a sculpted crescent terminator shadow
  vec3 sunDir = normalize(vec3(-0.76, 0.28, 0.58));
  sunDir.xy = rollM * sunDir.xy;
  sunDir.yz = pitchM * sunDir.yz;

  float R = 0.56;
  float rInner = R * 1.26;
  float rOuter = R * (2.28 + uLoad * 0.14);

  // Ray-sphere intersection
  float bS = dot(rRo, rRd);
  float cS = dot(rRo, rRo) - R * R;
  float disc = bS * bS - cS;
  float tSphere = 1e9;
  if (disc > 0.0) {
    float t0 = -bS - sqrt(disc);
    if (t0 > 0.0) tSphere = t0;
  }

  // Ray-ring-plane intersection (local y = 0)
  float tRing = 1e9;
  vec3 ringHit = vec3(0.0);
  float ringR = 0.0;
  if (abs(rRd.y) > 0.0005) {
    float tr = -rRo.y / rRd.y;
    if (tr > 0.0) {
      vec3 hp = rRo + rRd * tr;
      float rr = length(hp.xz);
      if (rr >= rInner && rr <= rOuter) {
        tRing = tr;
        ringHit = hp;
        ringR = rr;
      }
    }
  }

  float lum = 0.0;
  float bloom = 0.0;
  float accent = 0.0;
  float occlude = 0.0;

  float spinSpeed = 0.16 + uIntensity * 0.45;

  float ringLum = 0.0;
  float ringAlpha = 0.0;
  float ringBloom = 0.0;
  float ringAccent = 0.0;

  if (tRing < 1e8) {
    float u = (ringR - rInner) / max(0.001, rOuter - rInner);
    float ang = atan(ringHit.z, ringHit.x);
    float orbitAng = ang - uTime * (spinSpeed * 1.35) / pow(max(0.5, ringR), 0.75);

    // Dense icy dust sheets (C ring, bright wide B ring, Cassini division, A ring, Encke gap)
    float cRing = smoothstep(0.0, 0.10, u) * (1.0 - smoothstep(0.16, 0.22, u)) * 0.36;
    float bRing = smoothstep(0.16, 0.24, u) * (1.0 - smoothstep(0.54, 0.59, u)) * 0.78;
    float cassini = 1.0 - smoothstep(0.54, 0.57, u) * (1.0 - smoothstep(0.64, 0.67, u)) * 0.88;
    float aRing = smoothstep(0.63, 0.68, u) * (1.0 - smoothstep(0.94, 1.0, u)) * 0.68;
    float encke = 1.0 - exp(-pow((u - 0.84) * 55.0, 2.0)) * 0.72;

    // Gentle concentric ringlets + fine icy particle sparkle (not harsh separated lines)
    float fineBands = 0.78 + 0.22 * sin(u * 82.0 + vnoise(vec2(u * 22.0, orbitAng * 2.0)) * 1.8);
    float granular = 0.68 + 0.32 * vnoise(vec2(orbitAng * 44.0, u * 72.0));
    float sparkle = smoothstep(0.84, 0.99, vnoise(vec2(orbitAng * 92.0, u * 110.0))) * 0.24;

    float density = ((cRing + bRing + aRing) * cassini * encke * fineBands * granular + sparkle * (bRing + aRing));
    density *= (0.76 + uLoad * 0.34);

    // Crisp planet shadow cast across the back half of the rings
    float sunProj = dot(ringHit, sunDir);
    float shadow = 1.0;
    if (sunProj < 0.0) {
      vec3 perp = ringHit - sunDir * sunProj;
      shadow = smoothstep(R * 0.96, R * 1.06, length(perp));
    }

    ringAlpha = clamp(density * 1.35, 0.0, 0.95);
    ringLum = density * (0.08 + 0.92 * shadow);

    // Subtle shepherd moons orbiting in the ring plane from BackgroundSignals.nodes
    for (int i = 0; i < 16; i++) {
      if (i >= uNodeCount) break;
      vec4 nd = uNodes[i];
      float mR = mix(rInner + 0.05, rOuter - 0.04, nd.x);
      float mAng = nd.x * TAU + uTime * (spinSpeed * 1.6) / max(0.5, mR);
      vec2 mPos = vec2(cos(mAng), sin(mAng)) * mR;
      float md = length(ringHit.xz - mPos);
      float moon = exp(-md * 48.0) * nd.y * (0.42 + nd.w * 0.42);
      ringLum += moon * (0.2 + 0.8 * shadow);
      ringAlpha = max(ringAlpha, clamp(moon, 0.0, 1.0));
      ringBloom += moon * 0.55;
      ringAccent += moon * 0.5;
    }

    if (uBurst > 0.005) {
      float waveU = fract(uBurstAge * 0.72);
      float rWave = exp(-abs(u - waveU) * 20.0) * uBurst * (1.0 - smoothstep(0.8, 1.6, uBurstAge));
      ringLum += rWave * 0.65;
      ringBloom += rWave * 0.7;
      ringAccent += rWave * 0.5;
    }
  }

  float sphereLum = 0.0;
  float sphereBloom = 0.0;
  float sphereAccent = 0.0;

  if (tSphere < 1e8) {
    occlude = 1.0;
    vec3 hit = rRo + rRd * tSphere;
    vec3 n = normalize(hit);

    float lat = asin(clamp(n.y, -1.0, 1.0));
    float lon = atan(n.z, n.x) - uTime * spinSpeed;

    vec3 rotPos = vec3(cos(lon) * cos(lat), sin(lat), sin(lon) * cos(lat));
    float turb = fbm3(rotPos * vec3(2.2, 5.2, 2.2) + vec3(0.0, 0.0, uTime * 0.05 * (1.0 + uIntensity)));
    float swirl = fbm3(rotPos * vec3(4.8, 8.8, 4.8) + vec3(turb * 1.2));

    float latWarped = lat + (turb - 0.5) * (0.24 + uIntensity * 0.12);
    float bands = 0.5 + 0.5 * sin(latWarped * 14.0 + swirl * 1.9);
    float fineStreaks = 0.5 + 0.5 * sin(latWarped * 32.0 - turb * 3.0);
    float polarCap = smoothstep(0.82, 1.38, abs(lat)) * (0.45 + 0.55 * swirl);
    float albedo = clamp(0.26 + bands * 0.48 + fineStreaks * 0.14 + polarCap * 0.22, 0.12, 0.95);

    float ndl = dot(n, sunDir);
    float diff = smoothstep(-0.18, 0.88, ndl);
    float limb = pow(max(0.0, dot(n, -rRd)), 0.32);
    float rim = pow(1.0 - max(0.0, dot(n, -rRd)), 3.5) * smoothstep(-0.18, 0.5, ndl);

    float ringShadow = 1.0;
    if (abs(sunDir.y) > 0.001) {
      float ts = -hit.y / sunDir.y;
      if (ts > 0.0) {
        vec3 sp = hit + sunDir * ts;
        float sr = length(sp.xz);
        if (sr > rInner && sr < rOuter) {
          float su = (sr - rInner) / (rOuter - rInner);
          float gap = smoothstep(0.54, 0.58, su) * (1.0 - smoothstep(0.63, 0.67, su));
          ringShadow = mix(0.45, 0.92, gap);
        }
      }
    }

    sphereLum = albedo * (0.025 + 0.88 * diff * ringShadow) * limb + rim * 0.24;
    sphereBloom = rim * 0.45 + max(0.0, sphereLum - 0.76) * 0.38;

    float aurora = exp(-pow((abs(lat) - 1.18) * 9.0, 2.0))
      * (0.45 + 0.55 * sin(lon * 4.0 + uTime * 2.5))
      * (uBurst * 0.82 + max(0.0, uIntensity - 0.6) * 0.38);
    sphereLum += aurora;
    sphereBloom += aurora * 0.85;
    sphereAccent += aurora * 0.65;
  }

  if (tRing < tSphere) {
    lum = mix(sphereLum, ringLum, ringAlpha);
    bloom = mix(sphereBloom, ringBloom, ringAlpha) + ringBloom * 0.28;
    accent = mix(sphereAccent, ringAccent, ringAlpha);
    occlude = max(occlude, ringAlpha);
  } else if (tSphere < 1e8) {
    lum = sphereLum;
    bloom = sphereBloom;
    accent = sphereAccent;
  } else {
    lum = ringLum;
    bloom = ringBloom;
    accent = ringAccent;
    occlude = ringAlpha;
  }

  lum = 1.0 - exp(-lum * 1.15);
  stars *= (1.0 - clamp(occlude * 1.1 + lum * 2.4, 0.0, 1.0));

  return vec4(
    clamp(lum, 0.0, 1.0),
    clamp(bloom, 0.0, 1.0),
    clamp(accent, 0.0, 1.0),
    clamp(stars, 0.0, 1.0)
  );
}
`;

export function ringedPlanet(): Scene {
  return createShaderScene({
    descriptor: {
      id: "ringed-planet",
      name: "Ringed Planet",
      description: "3D rotating banded gas giant with tilted concentric rings, cast shadows, and shepherd moons.",
      defaults: {
        style: "crosshatch",
        cellSize: 4,
        bloom: 0.28,
        contrast: 1.06,
        palette: "emerald",
      },
      signalMap: {
        intensity: "Planetary rotation speed and atmospheric storm turbulence",
        load: "Ring dust density and outer ring span",
        nodes: "Shepherd moons orbiting within the ring plane",
        burst: "Polar aurora surge and radial density wave across the rings",
      },
    },
    fragment: FRAGMENT,
  });
}
