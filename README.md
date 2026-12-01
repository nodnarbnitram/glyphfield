# glyphfield

A zero-dependency, hybrid **WebGL2 + 2D Grid** engine for animated ASCII, crosshatch, and Bayer-dithered backgrounds — with a unified **reactive signal bus** so any background responds dynamically to live application state.

## Features

- **Hybrid rendering engine**:
  - **WebGL2 multi-pass pipeline** for dense 60fps 3D raymarched, lensed, and procedural shader worlds quantized through a unified stylizer (`crosshatch`, `bayer`, `ascii`, `halftone`, `braille`, `raw`) with bloom, palettes, light/dark modes, and UI-readability `dim`.
  - **2D Cell-Grid pipeline** with palette-indexed counting-sort batching for discrete entity-driven ASCII worlds like **Night Meadow** (lampposts, moths, clouds, rain, lightning).
- **Dynamic reactive signals (`BackgroundSignals`)**: Drive *any* scene from the same app telemetry (`intensity`, `load`, `nodes`, `focus`, `trigger("burst")`). Includes `laneToSignals()` so a multi-agent Lane (tickets, agents, context window, compactions) seamlessly drives Meadow *or* any cosmic preset.
- **Built-in scenes**:
  - `orbital-ring` — Oblique tilted accretion rim with sweeping dust bands & shepherd arcs
  - `black-hole` — Gravitationally lensed spinning black hole with swirling vortex & photon ring
  - `planet-horizon` — Curved planetary limb with pulsing eclipse/aurora corona & satellites
  - `ringed-planet` — 3D rotating banded gas giant with tilted multi-band rings & shepherd moons
  - `meadow` — Ported Night/Dusk Meadow with Victorian lampposts, moths, clouds & weather
- **Production-ready ergonomics**: Zero runtime dependencies, `ResizeObserver`, `IntersectionObserver` (auto-pauses off-screen), `prefers-reduced-motion`, React bindings (`glyphfield/react`), agent-readable `llms.txt` & `engine.snapshot()`.

## Install

```bash
pnpm add glyphfield
```

## Usage

### Vanilla TypeScript

```ts
import { createGlyphfield, laneToSignals } from "glyphfield";
import { blackHole, meadow } from "glyphfield/scenes";

const engine = createGlyphfield(document.getElementById("bg")!, {
  scene: blackHole(),
  palette: "emerald",
  style: { style: "crosshatch", cellSize: 4, bloom: 0.55, dim: 0.15 },
});

// Drive dynamically from live telemetry
engine.setSignals({ intensity: 0.7, load: 0.85, nodes: [{ id: "agent-1", activity: 0.9 }] });

// Or drive directly from a qip Lane state
engine.setSignals(laneToSignals(lane));

// Fire an imperative shockwave / compaction flare
engine.trigger("burst", { strength: 1 });

// Swap seamlessly between WebGL2 cosmic scenes and 2D Grid scenes
engine.setScene(meadow());
```

### React

```tsx
import { Glyphfield, useGlyphfield } from "glyphfield/react";
import { laneToSignals } from "glyphfield";

export function AppBackdrop({ lane }) {
  const { engineRef, onReady } = useGlyphfield();

  return (
    <Glyphfield
      scene="ringed-planet"
      palette="emerald"
      stylizer={{ style: "crosshatch", cellSize: 4, bloom: 0.45 }}
      dim={0.2}
      signals={laneToSignals(lane)}
      onReady={onReady}
    />
  );
}
```

### Author a Custom WebGL2 ASCII Scene

```ts
import { createShaderScene } from "glyphfield/webgl";

export const customNebula = () =>
  createShaderScene({
    descriptor: {
      id: "custom-nebula",
      name: "Custom Nebula",
      description: "Domain-warped FBM nebula",
      signalMap: {
        intensity: "Drift speed",
        load: "Cloud density",
        nodes: "Unused",
        burst: "Flash pulse",
      },
    },
    fragment: `
      vec4 shade(vec2 uv) {
        float n = fbm(uv * 4.0 + vec2(uTime * (0.1 + uIntensity * 0.3), 0.0));
        float lum = smoothstep(0.55 - uLoad * 0.3, 0.9, n) + uBurst * 0.35;
        return vec4(lum, lum * 0.6, uBurst * 0.5, 0.0);
      }
    `,
  });
```

## Playground

```bash
pnpm install
pnpm dev
```

Open `http://localhost:5179` to explore all 5 scenes, switch stylizer modes (`crosshatch`, `bayer`, `ascii`, `halftone`, `braille`, `raw`), test palettes, simulate a live Lane (tickets, agents, context, compaction bursts), preview mock foreground UI readability, and copy ready-to-use React/Vanilla code.
