import { smoothstep } from "../../core/math.js";

export const PLINTH = 1;
export const BASE = 2;
export const POST = 3;
export const RING = 4;
export const BRACKET = 5;
export const PLATE = 6;
export const BODY = 7;
export const BRIM = 8;
export const ROOF = 9;
export const KNOB = 10;
export const FINIAL = 11;

export const LANTERN_V = 0.795;

export const LAMP_GLYPHS: Record<number, [string, string, string, string]> = {
  [PLINTH]: ["[", "#", "]", "#"],
  [BASE]: ["/", "#", "\\", "|"],
  [POST]: ["|", "#", "|", "|"],
  [RING]: ["=", "=", "=", "="],
  [BRACKET]: ["\\", "#", "/", "Y"],
  [PLATE]: ["=", "=", "=", "="],
  [BODY]: ["[", "", "]", ""],
  [BRIM]: ["<", "=", ">", "="],
  [ROOF]: ["/", "#", "\\", "^"],
  [KNOB]: ["o", "o", "o", "o"],
  [FINIAL]: ["'", "'", "'", "'"],
};

export function lampPart(v: number, out: { hw: number }): number {
  if (v < 0.025) return (out.hw = 0.058), PLINTH;
  if (v < 0.12) return (out.hw = 0.048 - 0.026 * smoothstep(0.025, 0.12, v)), BASE;
  if (v < 0.62) {
    if ((v > 0.3 && v < 0.32) || v > 0.595) return (out.hw = 0.03), RING;
    return (out.hw = 0.019), POST;
  }
  if (v < 0.68) return (out.hw = 0.019 + 0.03 * smoothstep(0.62, 0.68, v)), BRACKET;
  if (v < 0.705) return (out.hw = 0.066), PLATE;
  if (v < 0.885) return (out.hw = 0.058 + (0.022 * (v - 0.705)) / 0.18), BODY;
  if (v < 0.905) return (out.hw = 0.096), BRIM;
  if (v < 0.965) return (out.hw = 0.012 + 0.076 * (1 - (v - 0.905) / 0.06)), ROOF;
  if (v < 0.978) return (out.hw = 0.014), KNOB;
  return (out.hw = 0.006), FINIAL;
}
