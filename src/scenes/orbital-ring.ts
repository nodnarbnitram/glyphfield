import { createShaderScene } from "../webgl/shader-scene.js";
import type { Scene } from "../core/types.js";

const FRAGMENT = /* glsl */ `
vec4 shade(vec2 uv) {
  float aspect = uResolution.x / max(1.0, uResolution.y);
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

  vec2 pShift = (uPointer.xy - 0.5) * 0.06 * uPointer.z;

  // Close-up oblique camera skimming above the vast curved orbital rim
  // Matches reference video 1: dark hollow center upper-right, wide sweeping dust band across right/bottom-right
  vec3 ro = vec3(-1.45 + pShift.x * 0.4, 0.52 + pShift.y * 0.3, 1.58);
  vec3 ta = vec3(0.45, -0.14, -0.15);
  vec3 cw = normalize(ta - ro);
  vec3 cu = normalize(cross(cw, vec3(-0.34, 0.94, 0.0)));
  vec3 cv = cross(cu, cw);
  vec3 rd = normalize(p.x * cu + p.y * cv + 1.48 * cw);

  // Sparse crisp deep-space starfield
  float stars = starfield(p + pShift * 0.12, uTime, 24.0, 0.968);
  stars += starfield(p * 1.8 + vec2(4.2, 1.9), uTime * 0.7, 38.0, 0.984) * 0.6;

  float lum = 0.0;
  float bloom = 0.0;
  float accent = 0.0;
  float occlude = 0.0;

  if (abs(rd.y) > 0.0005) {
    float tHit = -ro.y / rd.y;
    if (tHit > 0.0 && tHit < 22.0) {
      vec3 hit = ro + rd * tHit;
      // Ring center placed off toward the upper-right so its sweeping arc fills the right side
      vec2 q = hit.xz - vec2(1.42, -0.45);
      float r = length(q);
      float ang = atan(q.y, q.x);

      float rInner = 1.22 - uLoad * 0.05;
      float rOuter = 2.95 + uLoad * 0.55;

      // Dark hollow interior occludes distant stars cleanly
      occlude = smoothstep(rInner + 0.04, rInner - 0.02, r);

      if (r >= rInner * 0.90 && r <= rOuter * 1.18) {
        float radial = clamp((r - rInner) / max(0.001, rOuter - rInner), 0.0, 1.0);
        float speed = 0.16 + uIntensity * 0.48;
        float omega = speed / pow(max(0.6, r), 0.75);
        float flowAng = ang - uTime * omega;

        // Smooth flowing laminar dust lanes + fine granular orbital texture
        float n1 = fbm(vec2(flowAng * 3.5 + r * 2.4, r * 4.2));
        float n2 = fbm(vec2(flowAng * 8.0 - r * 3.2, r * 10.5));
        float grain = vnoise(vec2(flowAng * 42.0, r * 58.0));
        float lanes = 0.68 + 0.32 * sin(r * 22.0 + n1 * 3.2);

        float sheet = (0.38 + 0.62 * (n1 * 0.62 + n2 * 0.38)) * lanes * (0.78 + 0.22 * grain);

        // Crisp inner edge with bright glowing rim that tapers smoothly outward
        float innerCut = smoothstep(rInner - 0.012, rInner + 0.016, r);
        float outerFade = pow(1.0 - smoothstep(0.0, 1.0, radial), 1.35);
        float rimGlow = exp(-abs(r - rInner - 0.015) * (32.0 - uLoad * 8.0)) * (0.85 + uIntensity * 0.28);

        // Subtle inner rim shadow shelf just inside the bright edge
        float innerLip = smoothstep(rInner, rInner - 0.24, r) * smoothstep(rInner - 0.30, rInner - 0.03, r);

        // Outer spray dust dissolving organically into black space
        float sprayMask = smoothstep(0.70, 0.96, vnoise(vec2(flowAng * 56.0, r * 34.0)));
        float spray = sprayMask * smoothstep(0.12, 0.72, radial) * (1.0 - smoothstep(0.75, 1.15, radial)) * 0.38;

        // Subtle directional falloff so the near curve shines strongest
        float curveLit = 0.55 + 0.45 * smoothstep(-1.2, 0.9, -q.x * 0.5 + q.y * 0.5);

        float disk = innerCut * (
          sheet * outerFade * (0.68 + uLoad * 0.30) * curveLit
          + rimGlow * (0.82 + 0.25 * n2)
          + spray
        ) + innerLip * (0.10 + 0.08 * n2);

        // Delicate orbiting shepherd glints driven by BackgroundSignals.nodes
        for (int i = 0; i < 16; i++) {
          if (i >= uNodeCount) break;
          vec4 nd = uNodes[i];
          float nR = mix(rInner + 0.08, rInner + (rOuter - rInner) * 0.58, nd.x);
          float nAng = nd.x * TAU + uTime * (0.22 + uIntensity * 0.45) / max(0.7, nR);
          float dAng = atan(sin(ang - nAng), cos(ang - nAng));
          float dRad = r - nR;
          float arcDist = length(vec2(dAng * nR * 0.75, dRad * 5.0));
          float glint = exp(-arcDist * 22.0) * nd.y * (0.35 + nd.w * 0.35);
          disk += glint;
          bloom += glint * 0.45;
          accent += glint * 0.4;
        }

        // Radial shockwave sweeping outward on trigger("burst")
        if (uBurst > 0.005) {
          float waveR = rInner + uBurstAge * 1.1;
          float wave = exp(-abs(r - waveR) * 14.0) * uBurst * innerCut * (1.0 - radial * 0.55);
          disk += wave * 0.65;
          bloom += wave * 0.7;
          accent += wave * 0.45;
        }

        float distFade = exp(-max(0.0, tHit - 1.8) * 0.14);
        lum += disk * distFade;
        bloom += (rimGlow * 0.68 + max(0.0, disk - 0.68) * 0.4) * distFade;
      }
    }
  }

  // Smooth filmic tone compression so crosshatch weave never blows out
  lum = 1.0 - exp(-lum * 1.15);
  stars *= (1.0 - clamp(lum * 3.0 + occlude * 0.92, 0.0, 1.0));

  return vec4(
    clamp(lum, 0.0, 1.0),
    clamp(bloom, 0.0, 1.0),
    clamp(accent, 0.0, 1.0),
    clamp(stars, 0.0, 1.0)
  );
}
`;

export function orbitalRing(): Scene {
  return createShaderScene({
    descriptor: {
      id: "orbital-ring",
      name: "Orbital Ring",
      description: "Oblique tilted accretion rim with sweeping particle bands and luminous inner edge.",
      defaults: {
        style: "crosshatch",
        cellSize: 4,
        bloom: 0.32,
        contrast: 1.06,
        palette: "emerald",
      },
      signalMap: {
        intensity: "Orbital flow velocity and inner-rim incandescence",
        load: "Ring band width and dust density",
        nodes: "Glowing shepherd arcs orbiting inside the ring plane",
        burst: "Luminous radial shockwave sweeping outward from the inner edge",
      },
    },
    fragment: FRAGMENT,
  });
}
