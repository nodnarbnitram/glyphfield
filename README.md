# glyphfield

A zero-dependency, hybrid **WebGL2 + 2D Grid** engine for animated ASCII, crosshatch, and Bayer-dithered backgrounds — with a unified **reactive signal bus** and first-class **`@ui-sdk/core`** primitive + WebMCP agent bridge.

## Features

- **Hybrid rendering engine**:
  - **WebGL2 multi-pass pipeline** for dense 60fps 3D raymarched, lensed, and procedural shader worlds quantized through a unified stylizer (`crosshatch`, `bayer`, `ascii`, `halftone`, `braille`, `raw`) with bloom, palettes, light/dark modes, and UI-readability `dim`.
  - **2D Cell-Grid pipeline** with palette-indexed counting-sort batching for discrete entity-driven ASCII worlds like **Night Meadow** (lampposts, moths, clouds, rain, lightning).
- **Dynamic reactive signals (`BackgroundSignals`)**: Drive *any* scene from the same app telemetry (`intensity`, `load`, `nodes`, `focus`, `trigger("burst")`). Includes `laneToSignals()` so a `qip` Lane (tickets, agents, context window, compactions) seamlessly drives Meadow *or* any cosmic preset.
- **`@ui-sdk/core` primitive & agent bridge (`glyphfield/ui-sdk`)**: Built on `definePrimitive` + `createAgent` / `registerTools` (optional peer dep so core `glyphfield` remains zero-dependency). Works with `@ui-sdk/react`, `@ui-sdk/vue`, `@ui-sdk/svelte`, `@ui-sdk/solid`, and Web Components, and exposes live `snapshot` / `act` / `query` control for AI agents.
- **Built-in scenes**: `orbital-ring`, `black-hole`, `planet-horizon`, `ringed-planet`, `meadow`.

## Install

```bash
pnpm add glyphfield
# Optional: for multi-framework createParts & WebMCP agent bridge
pnpm add @ui-sdk/core @ui-sdk/react
```

## Usage

### React (`glyphfield/react`)

```tsx
import { Glyphfield, useGlyphfield } from "glyphfield/react";
import { laneToSignals } from "glyphfield";

export function AppBackdrop({ lane }) {
  const { engineRef, onReady } = useGlyphfield();

  return (
    <Glyphfield
      scene="ringed-planet"
      palette="emerald"
      stylizer={{ style: "crosshatch", cellSize: 4, bloom: 0.34 }}
      dim={0.2}
      signals={laneToSignals(lane)}
      onReady={onReady}
    />
  );
}
```

### Vercel UI SDK (`glyphfield/ui-sdk`)

```tsx
import { createParts } from "@ui-sdk/react";
import { glyphfieldPrimitive, createGlyphfieldAgent } from "glyphfield/ui-sdk";
import { laneToSignals } from "glyphfield";

const { agent } = createGlyphfieldAgent({ registerWebMCP: true });
const Glyphfield = createParts(glyphfieldPrimitive, { root: "div", overlay: "div" });

export function Background({ lane }) {
  return (
    <Glyphfield.Root
      aria-label="Background"
      defaultScene="black-hole"
      defaultPalette="emerald"
      defaultStyle="crosshatch"
      signals={laneToSignals(lane)}
    />
  );
}
```

### Vanilla TypeScript (`glyphfield`)

```ts
import { createGlyphfield, laneToSignals } from "glyphfield";
import { blackHole, meadow } from "glyphfield/scenes";

const engine = createGlyphfield(document.getElementById("bg")!, {
  scene: blackHole(),
  palette: "emerald",
  style: { style: "crosshatch", cellSize: 4, bloom: 0.34, dim: 0.15 },
});

engine.setSignals(laneToSignals(lane));
engine.trigger("burst", { strength: 1 });
engine.setScene(meadow());
```

## Self-Hosting the Studio Site

`pnpm build:site` produces a completely static, self-contained bundle in `dist-site/` (including `/favicon.svg` and `/llms.txt`) ready to deploy to Cloudflare Pages, Vercel, Netlify, or any static host on your custom domain:

```bash
pnpm install
pnpm build:site     # outputs static site to dist-site/
pnpm preview        # preview dist-site/ locally
```

### Studio Keyboard Shortcuts (via `@ui-sdk/core/shortcuts`)

- `1`–`5`: Switch between all 5 scenes
- `Space`: Trigger a burst / shockwave / lightning flash
- `H`: Show/hide Studio controls
- `M`: Toggle Mock UI legibility preview
- `D`: Toggle dark / light mode
