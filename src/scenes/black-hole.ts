import { createShaderScene } from "../webgl/shader-scene.js";
import type { Scene } from "../core/types.js";

const FRAGMENT = /* glsl */ `
vec4 shade(vec2 uv) {
  float aspect = uResolution.x / max(1.0, uResolution.y);
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

  vec2 shift = (uPointer.xy - 0.5) * 0.04 * uPointer.z;
  p -= shift;

  float t = uTime * (0.42 + uIntensity * 0.95);
  float r = length(p);
  float ang = atan(p.y, p.x);

  // Event horizon & photon sphere proportions matching reference video 2
  float rShadow = 0.132 + uLoad * 0.012;
  float rPhoton = rShadow * 1.72;

  // Lensed deep-space starfield + subtle occasional shooting streaks
  vec2 lensedUv = p * (1.0 - (rShadow * rShadow) / max(0.018, r * r + 0.012));
  float stars = starfield(lensedUv, uTime, 22.0, 0.968);
  stars += starfield(lensedUv * 1.8 + vec2(3.1, 7.4), uTime * 0.8, 34.0, 0.984) * 0.55;

  float streakSlot = floor(uTime * 0.45);
  float streakPhase = fract(uTime * 0.45);
  vec2 sRnd = hash22(vec2(streakSlot, 19.7));
  vec2 sOrigin = (sRnd - 0.5) * vec2(aspect * 1.3, 0.85);
  vec2 sDir = normalize(vec2(0.78, -0.52));
  vec2 sPos = sOrigin + sDir * (streakPhase * 0.55 - 0.25);
  vec2 dS = p - sPos;
  float along = dot(dS, sDir);
  float perp = abs(dot(dS, vec2(-sDir.y, sDir.x)));
  float streak = smoothstep(0.0028, 0.0, perp)
    * smoothstep(-0.075, 0.0, along) * smoothstep(0.015, -0.004, along)
    * sin(streakPhase * PI) * step(0.55, sRnd.x);
  stars += streak * 0.55;

  // ── 1. Swirling turbulent plasma vortex wrapping the pitch-black shadow ─
  float spiralAng = ang + 3.1 * log(max(0.02, r)) - t * 1.15;
  float v1 = fbm(vec2(spiralAng * 3.2, r * 22.0 - t * 0.5));
  float v2 = fbm(vec2(spiralAng * 7.0 - t * 0.4, r * 38.0));
  float tendrils = smoothstep(0.28, 0.82, v1 * 0.6 + v2 * 0.4);

  // Ragged organic inward wisps falling into the dark core
  float wispEdge = fbm(vec2(ang * 6.0 - t * 0.75, r * 18.0));
  float coreCut = smoothstep(rShadow * (0.76 + 0.34 * wispEdge), rShadow * (1.06 + 0.18 * wispEdge), r);
  float vortexBand = smoothstep(rShadow * 0.78, rShadow * 1.12, r)
    * (1.0 - smoothstep(rPhoton * 0.88, rPhoton * 1.25, r));

  // Fine concentric radial striations inside the vortex sphere
  float vRings = 0.62 + 0.38 * sin(r * 135.0 + v1 * 5.0);
  float innerVortex = vortexBand * coreCut * tendrils * vRings * 0.72;

  // Razor-thin bright inner photon ring
  float photonRing = exp(-abs(r - rPhoton * 0.94) * (46.0 - uLoad * 10.0))
    * (0.55 + 0.45 * sin(ang * 2.0 + 1.4 - t * 0.4)) * (0.72 + 0.28 * v2) * 0.72;

  // ── 2. Wide sweeping horizontal accretion disk (left & right wings) ───
  // Asymmetric warp bends the equatorial plane smoothly around the photon sphere
  float diskWarp = exp(-r * 3.8) * 0.14;
  vec2 diskP = vec2(p.x * 0.82, (p.y + diskWarp * 0.55 + 0.03) * 4.9);
  float rDisk = length(diskP);
  float aDisk = atan(diskP.y, diskP.x);

  float diskInner = rShadow * 1.05;
  float diskOuter = 0.64 + uLoad * 0.14;
  float diskMask = smoothstep(diskInner, diskInner + 0.06, rDisk)
    * pow(1.0 - smoothstep(diskInner, diskOuter, rDisk), 1.45);

  float dN1 = fbm(vec2(aDisk * 2.8 - t * 0.75 + rDisk * 8.0, rDisk * 14.0));
  float dN2 = fbm(vec2(aDisk * 6.0 - t * 1.1 - rDisk * 10.0, rDisk * 26.0));
  float dGrooves = 0.42 + 0.58 * sin(rDisk * 58.0 + dN1 * 4.5);
  float doppler = 0.76 + 0.28 * smoothstep(0.5, -0.5, p.x);

  float wideDisk = diskMask * (0.30 + 0.70 * dN1) * dGrooves * doppler * (0.72 + uLoad * 0.28);

  // ── 3. Signature lensed lower crescent bowl & upper concentric arches ─
  // Lower crescent lip hugging beneath the event horizon
  float bowlY = p.y + 0.195 - 0.055 * (1.0 - cos(clamp(p.x * 5.6, -PI, PI)));
  float bowlWidth = smoothstep(0.30, 0.06, abs(p.x)) * smoothstep(-0.04, -0.13, p.y);
  float lowerLip = exp(-abs(bowlY) * 34.0) * bowlWidth * (0.62 + 0.38 * dN2) * (0.78 + uIntensity * 0.25);
  float lowerFill = smoothstep(0.075, 0.0, abs(bowlY - 0.015)) * bowlWidth * (0.32 + 0.45 * dN1) * 0.48;

  // Delicate concentric gravitational lensing rings arching over the top
  float rArch = length(vec2(p.x * 0.94, p.y - 0.015));
  float upperArch = smoothstep(rPhoton * 0.95, rPhoton * 1.12, rArch)
    * (1.0 - smoothstep(rPhoton * 1.12, rPhoton * 1.72, rArch))
    * smoothstep(-0.08, 0.14, p.y)
    * (0.38 + 0.62 * sin(rArch * 92.0 + dN1 * 2.5)) * (0.34 + 0.24 * uLoad);

  float rawLum = innerVortex + photonRing + wideDisk + lowerLip + lowerFill + upperArch;
  float bloom = photonRing * 0.65 + lowerLip * 0.75 + max(0.0, rawLum - 0.72) * 0.45;
  float accent = lowerLip * 0.3 + photonRing * 0.22;

  // ── 4. Delicate orbiting plasma motes from BackgroundSignals.nodes ────
  for (int i = 0; i < 16; i++) {
    if (i >= uNodeCount) break;
    vec4 nd = uNodes[i];
    float orbitR = mix(rPhoton * 1.15, diskOuter * 0.95, nd.x);
    float orbitAng = nd.x * TAU + uTime * (0.48 + uIntensity * 0.75) / max(0.3, orbitR);
    vec2 knotPos = vec2(cos(orbitAng) * orbitR / 0.82, sin(orbitAng) * orbitR / 4.9 - 0.03);
    float d = length(p - knotPos);
    float mote = exp(-d * 95.0) * nd.y * (0.38 + nd.w * 0.42);
    rawLum += mote;
    bloom += mote * 0.55;
    accent += mote * 0.5;
  }

  // ── 5. Relativistic shockwave flare on trigger("burst") ───────────────
  if (uBurst > 0.005) {
    float shockR = rPhoton + uBurstAge * 0.55;
    float shock = exp(-abs(r - shockR) * 24.0) * uBurst * (1.0 - smoothstep(0.38, 0.92, shockR));
    rawLum += shock * 0.75 + photonRing * uBurst * 0.45;
    bloom += shock * 0.85 + photonRing * uBurst * 0.65;
    accent += shock * 0.55;
  }

  // Smooth filmic compression preserves crisp crosshatch texture across highlights
  float lum = 1.0 - exp(-rawLum * 1.05);

  // Keep event horizon pitch black except where the lensed front bowl crosses in front
  float horizonMask = smoothstep(rShadow * 0.95, rShadow * 0.62, r) * (1.0 - smoothstep(0.15, 0.45, lowerLip));
  lum *= (1.0 - horizonMask * 0.98);
  bloom *= (1.0 - horizonMask * 0.9);
  stars *= (1.0 - clamp(lum * 3.0 + smoothstep(rShadow * 1.25, rShadow * 0.88, r), 0.0, 1.0));

  return vec4(
    clamp(lum, 0.0, 1.0),
    clamp(bloom, 0.0, 1.0),
    clamp(accent, 0.0, 1.0),
    clamp(stars, 0.0, 1.0)
  );
}
`;

export function blackHole(): Scene {
  return createShaderScene({
    descriptor: {
      id: "black-hole",
      name: "Black Hole",
      description: "Gravitationally lensed spinning black hole with swirling vortex filaments and photon ring.",
      defaults: {
        style: "crosshatch",
        cellSize: 4,
        bloom: 0.34,
        contrast: 1.08,
        palette: "emerald",
      },
      signalMap: {
        intensity: "Accretion spin speed and inner vortex turbulence",
        load: "Disk mass, outer reach, and lensed halo density",
        nodes: "Orbiting plasma motes circling the equatorial accretion plane",
        burst: "Relativistic photon-ring flare and expanding gravitational shockwave",
      },
    },
    fragment: FRAGMENT,
  });
}
