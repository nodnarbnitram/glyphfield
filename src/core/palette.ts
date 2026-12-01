import { hexToRgbNorm, sampleRgbRamp } from "./math.js";

export type ColorMode = "dark" | "light";

export interface Palette {
  name: string;
  mode: ColorMode;
  /** Canvas background hex color. */
  bg: string;
  /** Ordered luminance stops from shadow -> highlight (4+ hex colors). */
  stops: [string, string, string, string] | string[];
  /** Optional accent/glow tint hex color. */
  accent?: string;
}

export type PaletteName =
  | "emerald"
  | "violet"
  | "amber"
  | "ice"
  | "crimson"
  | "mono"
  | "dusk"
  | "paper";

export type PaletteInput = PaletteName | Palette;

export const PALETTES: Record<PaletteName, Palette> = {
  /** Signature Jacob_Treb cosmic emerald-mint on pitch black. */
  emerald: {
    name: "emerald",
    mode: "dark",
    bg: "#020504",
    stops: ["#03130f", "#094235", "#1ba87e", "#9fffe0"],
    accent: "#46f5bc",
  },
  /** Deep twilight violet & warm starlight (Meadow night companion). */
  violet: {
    name: "violet",
    mode: "dark",
    bg: "#070514",
    stops: ["#130e2b", "#392c70", "#826fc4", "#efe8ff"],
    accent: "#f5d39a",
  },
  /** Solar gold & phosphor amber. */
  amber: {
    name: "amber",
    mode: "dark",
    bg: "#070402",
    stops: ["#1e1005", "#69380b", "#d9821e", "#fff0c4"],
    accent: "#ffbb55",
  },
  /** Glacial cyan & arctic blue. */
  ice: {
    name: "ice",
    mode: "dark",
    bg: "#02060a",
    stops: ["#071826", "#124b6e", "#38a3d8", "#dff7ff"],
    accent: "#72e6ff",
  },
  /** Infrared plasma crimson. */
  crimson: {
    name: "crimson",
    mode: "dark",
    bg: "#080204",
    stops: ["#24070e", "#6e1326", "#d93852", "#ffd6de"],
    accent: "#ff5c77",
  },
  /** Pure phosphor monochrome terminal. */
  mono: {
    name: "mono",
    mode: "dark",
    bg: "#050506",
    stops: ["#18181c", "#4c4d57", "#a5a7b5", "#f4f5fa"],
    accent: "#ffffff",
  },
  /** Light-mode twilight dusk (Meadow dusk companion). */
  dusk: {
    name: "dusk",
    mode: "light",
    bg: "#ebe5f5",
    stops: ["#d6cce8", "#8b7eb5", "#4c3e7d", "#1e163d"],
    accent: "#b98262",
  },
  /** High-contrast editorial ink on warm paper. */
  paper: {
    name: "paper",
    mode: "light",
    bg: "#f5f3ee",
    stops: ["#dedad0", "#8f9690", "#225c4b", "#091e19"],
    accent: "#0e7a5c",
  },
};

export interface ResolvedPalette {
  name: string;
  mode: ColorMode;
  bgHex: string;
  bg: [number, number, number];
  /** Always 4 normalized RGB stops for GPU uniforms. */
  stops: [
    [number, number, number],
    [number, number, number],
    [number, number, number],
    [number, number, number],
  ];
  accent: [number, number, number];
}

export function resolvePalette(input: PaletteInput = "emerald", modeOverride?: ColorMode): ResolvedPalette {
  const base: Palette = typeof input === "string" ? (PALETTES[input] ?? PALETTES.emerald) : input;

  // If caller asks for light mode while keeping a dark palette name, adapt cleanly.
  if (modeOverride && modeOverride !== base.mode) {
    if (modeOverride === "light") {
      if (base.name === "violet") return resolvePalette(PALETTES.dusk);
      if (base.name === "emerald") return resolvePalette(PALETTES.paper);
      // Generic light inversion: pale tint bg, reversed stops darkened for ink contrast.
      const rgbStops = base.stops.map(hexToRgbNorm);
      const highlight = rgbStops[rgbStops.length - 1];
      const bg: [number, number, number] = [
        0.93 + highlight[0] * 0.05,
        0.93 + highlight[1] * 0.05,
        0.93 + highlight[2] * 0.05,
      ];
      const s0 = sampleRgbRamp(rgbStops, 0.85);
      const s1 = sampleRgbRamp(rgbStops, 0.6);
      const s2 = sampleRgbRamp(rgbStops, 0.35);
      const s3 = sampleRgbRamp(rgbStops, 0.08);
      return {
        name: `${base.name}-light`,
        mode: "light",
        bgHex: rgbNormToHex(bg),
        bg,
        stops: [
          [bg[0] * 0.92, bg[1] * 0.92, bg[2] * 0.92],
          [s1[0] * 0.72, s1[1] * 0.72, s1[2] * 0.72],
          [s2[0] * 0.85, s2[1] * 0.85, s2[2] * 0.85],
          [s3[0] * 0.7 + s0[0] * 0.08, s3[1] * 0.7 + s0[1] * 0.08, s3[2] * 0.7 + s0[2] * 0.08],
        ],
        accent: hexToRgbNorm(base.accent ?? base.stops[base.stops.length - 1]),
      };
    } else {
      if (base.name === "dusk") return resolvePalette(PALETTES.violet);
      if (base.name === "paper") return resolvePalette(PALETTES.emerald);
    }
  }

  const rgbStops = base.stops.map(hexToRgbNorm);
  return {
    name: base.name,
    mode: base.mode,
    bgHex: base.bg,
    bg: hexToRgbNorm(base.bg),
    stops: [
      sampleRgbRamp(rgbStops, 0),
      sampleRgbRamp(rgbStops, 1 / 3),
      sampleRgbRamp(rgbStops, 2 / 3),
      sampleRgbRamp(rgbStops, 1),
    ],
    accent: hexToRgbNorm(base.accent ?? base.stops[base.stops.length - 1]),
  };
}

function rgbNormToHex([r, g, b]: [number, number, number]): string {
  const ch = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v * 255)))
      .toString(16)
      .padStart(2, "0");
  return `#${ch(r)}${ch(g)}${ch(b)}`;
}
