import type { ColorMode } from "../../core/palette.js";
import { buildDualTonePalette, toneIndex } from "../../grid/grid-canvas.js";

export interface MeadowTheme {
  cool: string[];
  warm: string[];
  sky: [number, string][];
  ground: [number, string][];
  hills: string;
  trees: string;
  glow: number;
  stars: number;
  pool: number;
  gloom: string;
  flash: string;
  dim: string;
}

export const MEADOW_THEMES: Record<ColorMode, MeadowTheme> = {
  dark: {
    cool: ["#07051a", "#141030", "#271f4f", "#463a7a", "#7566ad", "#ab9fd8", "#e9e3ff"],
    warm: ["#100a10", "#2c1b22", "#573832", "#966747", "#d39f68", "#f5d39a", "#fff6dc"],
    sky: [
      [0, "#0b0820"],
      [0.55, "#17122f"],
      [1, "#352c60"],
    ],
    ground: [
      [0, "#201a3d"],
      [1, "#0a0716"],
    ],
    hills: "#221b45",
    trees: "#100c22",
    glow: 1,
    stars: 1,
    pool: 0.26,
    gloom: "4,3,14",
    flash: "225,220,255",
    dim: "11,8,32",
  },
  light: {
    cool: ["#2a2148", "#3f3466", "#5a4d85", "#7c6fa6", "#a497c6", "#d2c6e6", "#f8f0fb"],
    warm: ["#3a2630", "#5c3c40", "#8a5a50", "#b98262", "#e0aa7a", "#f6cf9e", "#fff3e0"],
    sky: [
      [0, "#6c64a6"],
      [0.55, "#a596cd"],
      [1, "#e9c0c6"],
    ],
    ground: [
      [0, "#8c7eb5"],
      [1, "#5b5087"],
    ],
    hills: "#7b6ea9",
    trees: "#4b4176",
    glow: 0.45,
    stars: 0.12,
    pool: 0.14,
    gloom: "52,42,88",
    flash: "255,252,255",
    dim: "236,230,246",
  },
};

export const MEADOW_LEVELS = 16;
export const MEADOW_WARMTH = 8;
export const MEADOW_PALETTE_SIZE = 1 + MEADOW_LEVELS * MEADOW_WARMTH;

export const meadowTone = (b: number, w: number) =>
  toneIndex(b, w, MEADOW_LEVELS, MEADOW_WARMTH);

export const buildMeadowPalette = (theme: MeadowTheme) =>
  buildDualTonePalette(theme.cool, theme.warm, MEADOW_LEVELS, MEADOW_WARMTH);
