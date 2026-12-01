import { createShaderScene } from "../webgl/shader-scene.js";
import type { Scene } from "../core/types.js";

const FRAGMENT = /* glsl */ `
vec4 shade(vec2 uv) {
  float aspect = uResolution.x / max(1.0, uResolution.y);
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

  float sunX = (uFocus.x - 0.5) * 0.35 + (uPointer.x - 0.5) * 0.18 * uPointer.z;

  // Massive curved planet limb rising across the lower half (matches ref video 3)
  float planetR = 1.48;
  vec2 planetCenter = vec2(0.0, -planetR - 0.04);
  vec2 rel = p - planetCenter;
  float dist = length(rel);
  float alt = dist - planetR;
  float ang = atan(rel.x, rel.y);

  // Crisp twinkling starfield occluded cleanly by the dark planet body
  float skyMask = smoothstep(-0.002, 0.005, alt);
  float stars = starfield(p + vec2(uTime * 0.0025, 0.0), uTime, 24.0, 0.964) * skyMask;
  stars += starfield(p * 1.7 + vec2(5.1, 2.3), uTime * 0.7, 38.0, 0.982) * 0.55 * skyMask;

  float rawLum = 0.0;
  float bloom = 0.0;
  float accent = 0.0;

  if (alt > -0.012) {
    float t = uTime * (0.42 + uIntensity * 0.95);
    float apexDelta = ang - sunX * 0.5;
    float apexFocus = exp(-apexDelta * apexDelta * (7.5 - uLoad * 2.5));

    // Delicate vertical atmospheric shimmer along the limb (no chunky cloud blobs!)
    float shimmer = vnoise(vec2(ang * 64.0 + sin(t * 0.35) * 1.2, alt * 3.5 - t * 0.45));
    float fineRays = 0.72 + 0.28 * shimmer;

    // Classic eclipse atmospheric tent profile: thin arc along flanks, graceful peak at top center
    float baseH = 0.022 + 0.016 * uLoad;
    float peakH = (0.095 + 0.065 * uLoad + 0.04 * uIntensity) * apexFocus;
    float h = baseH + peakH;

    float safeAlt = max(0.0, alt);
    float limbSharp = smoothstep(-0.005, 0.003, alt);

    // Thin razor-bright limb glow right along the planet's horizon
    float limbLine = exp(-safeAlt * (72.0 - uLoad * 18.0)) * (0.34 + 0.58 * apexFocus);
    // Smooth atmospheric scattering halo that reveals the crisp crosshatch ramp cleanly
    float corona = exp(-safeAlt / max(0.015, h)) * (0.24 + 0.56 * apexFocus) * fineRays;
    // Focused solar eclipse bead at the very apex
    float crest = exp(-safeAlt * 38.0) * exp(-apexDelta * apexDelta * 68.0)
      * (0.62 + 0.26 * sin(t * 1.9 + shimmer * 3.0)) * (0.78 + uIntensity * 0.32);

    rawLum = limbSharp * (limbLine * 0.72 + corona * 0.62 + crest * 0.68);
    bloom = limbSharp * (limbLine * 0.55 + crest * 0.85 + corona * 0.22);
    accent = limbSharp * (crest * 0.45 + limbLine * 0.2);

    // Tiny crisp orbital satellites high above the horizon from BackgroundSignals.nodes
    for (int i = 0; i < 16; i++) {
      if (i >= uNodeCount) break;
      vec4 nd = uNodes[i];
      float orbitAlt = 0.14 + nd.x * 0.30;
      float orbitAng = mod(nd.x * 1.6 - 0.8 + uTime * (0.03 + 0.05 * uIntensity) * (0.65 + nd.x), 1.5) - 0.75;
      vec2 satPos = planetCenter + vec2(sin(orbitAng), cos(orbitAng)) * (planetR + orbitAlt);
      float d = length(p - satPos);
      float beacon = exp(-d * 145.0) * nd.y * (0.48 + nd.w * 0.35);
      float trail = exp(-abs(alt - orbitAlt) * 160.0)
        * smoothstep(orbitAng - 0.09, orbitAng, ang) * smoothstep(orbitAng + 0.006, orbitAng, ang)
        * nd.y * 0.22;
      rawLum += beacon + trail;
      bloom += beacon * 0.55;
      accent += beacon * 0.5;
    }

    // Coronal mass ejection wave sweeping across the limb on trigger("burst")
    if (uBurst > 0.005) {
      float waveAngle = uBurstAge * 0.72;
      float cme = exp(-abs(abs(apexDelta) - waveAngle) * 18.0)
        * exp(-safeAlt * 16.0) * limbSharp * uBurst;
      float apexFlash = exp(-safeAlt * 24.0) * apexFocus * uBurst * 0.55;
      rawLum += cme * 0.72 + apexFlash;
      bloom += cme * 0.85 + apexFlash * 0.8;
      accent += (cme + apexFlash) * 0.5;
    }
  }

  float lum = 1.0 - exp(-rawLum * 1.05);
  stars *= (1.0 - clamp(lum * 2.6, 0.0, 1.0));

  return vec4(
    clamp(lum, 0.0, 1.0),
    clamp(bloom, 0.0, 1.0),
    clamp(accent, 0.0, 1.0),
    clamp(stars, 0.0, 1.0)
  );
}
`;

export function planetHorizon(): Scene {
  return createShaderScene({
    descriptor: {
      id: "planet-horizon",
      name: "Planetary Horizon",
      description: "Curved dark planet limb with pulsing eclipse corona, aurora rays, and twinkling starfield.",
      defaults: {
        style: "crosshatch",
        cellSize: 4,
        bloom: 0.34,
        contrast: 1.06,
        palette: "emerald",
      },
      signalMap: {
        intensity: "Aurora ray shimmer rate and solar prominence height",
        load: "Atmospheric arc thickness and corona spread",
        nodes: "Orbital satellites gliding across the high sky",
        burst: "Coronal mass ejection wave sweeping across the planetary limb",
      },
    },
    fragment: FRAGMENT,
  });
}
