import { clamp, hexToRgb, sampleRgbRamp } from "../core/math.js";

/**
 * Palette-indexed 2D ASCII cell grid with counting-sort draw batching.
 * One fillStyle per palette tone per frame makes 15,000+ ASCII cells run at 60fps.
 */
export class GridCanvas {
  width = 0;
  height = 0;
  dpr = 1;
  cw = 10;
  ch = 14;
  cols = 0;
  rows = 0;

  glyph: string[] = [];
  fg = new Uint8Array(0);
  block = new Uint8Array(0);

  private order = new Int32Array(0);
  private counts: Int32Array;
  private starts: Int32Array;
  private paletteSize: number;

  constructor(paletteSize: number) {
    this.paletteSize = paletteSize;
    this.counts = new Int32Array(paletteSize);
    this.starts = new Int32Array(paletteSize);
  }

  resize(width: number, height: number, dpr: number, cw: number, ch: number): void {
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    this.cw = cw;
    this.ch = ch;
    this.cols = Math.ceil(width / cw);
    this.rows = Math.ceil(height / ch);
    const n = this.cols * this.rows;
    this.glyph = new Array<string>(n).fill("");
    this.fg = new Uint8Array(n);
    this.block = new Uint8Array(n);
    this.order = new Int32Array(n);
  }

  clear(): void {
    this.glyph.fill("");
    this.fg.fill(0);
    this.block.fill(0);
  }

  cellAt(x: number, y: number): number {
    const c = Math.floor(x / this.cw);
    const r = Math.floor(y / this.ch);
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return -1;
    return r * this.cols + c;
  }

  put(i: number, g: string, fgTone: number): void {
    this.glyph[i] = g;
    this.fg[i] = fgTone;
  }

  putBlock(i: number, blockTone: number): void {
    this.block[i] = blockTone;
  }

  flushBlocks(ctx: CanvasRenderingContext2D, styles: readonly string[]): void {
    const { cols, cw, ch, counts, starts, order } = this;
    this.sortBy(this.block);
    for (let k = 1; k < this.paletteSize; k++) {
      if (!counts[k]) continue;
      ctx.fillStyle = styles[k];
      for (let j = starts[k]; j < starts[k] + counts[k]; j++) {
        const i = order[j];
        ctx.fillRect((i % cols) * cw, ((i / cols) | 0) * ch, cw, ch);
      }
    }
  }

  flushGlyphs(ctx: CanvasRenderingContext2D, styles: readonly string[], fontFamily: string): void {
    const { cols, cw, ch, counts, starts, order, glyph } = this;
    ctx.font = `600 ${Math.round(ch * 0.74)}px ${fontFamily}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    this.sortBy(this.fg);
    for (let k = 1; k < this.paletteSize; k++) {
      if (!counts[k]) continue;
      ctx.fillStyle = styles[k];
      for (let j = starts[k]; j < starts[k] + counts[k]; j++) {
        const i = order[j];
        const g = glyph[i];
        if (g) ctx.fillText(g, (i % cols) * cw + cw / 2, ((i / cols) | 0) * ch + ch / 2 + 1);
      }
    }
  }

  private sortBy(colors: Uint8Array): void {
    const { counts, starts, order } = this;
    counts.fill(0);
    for (let i = 0; i < colors.length; i++) counts[colors[i]]++;
    starts[0] = 0;
    for (let k = 1; k < this.paletteSize; k++) starts[k] = starts[k - 1] + counts[k - 1];
    const cursor = starts.slice();
    for (let i = 0; i < colors.length; i++) order[cursor[colors[i]]++] = i;
  }
}

/** Build a 2D tone palette blending a cool ramp toward a warm ramp. */
export function buildDualTonePalette(
  coolHex: readonly string[],
  warmHex: readonly string[],
  levels = 16,
  warmthSteps = 8,
): string[] {
  const cool = coolHex.map(hexToRgb);
  const warm = warmHex.map(hexToRgb);
  const styles = ["transparent"];
  for (let b = 0; b < levels; b++) {
    const c = sampleRgbRamp(cool, b / (levels - 1));
    const h = sampleRgbRamp(warm, b / (levels - 1));
    for (let w = 0; w < warmthSteps; w++) {
      const k = w / (warmthSteps - 1);
      const r = Math.round(c[0] + (h[0] - c[0]) * k);
      const g = Math.round(c[1] + (h[1] - c[1]) * k);
      const bl = Math.round(c[2] + (h[2] - c[2]) * k);
      styles.push(`rgb(${r},${g},${bl})`);
    }
  }
  return styles;
}

export function toneIndex(b: number, w: number, levels = 16, warmthSteps = 8): number {
  const bi = clamp(Math.round(b * (levels - 1)), 0, levels - 1);
  const wi = clamp(Math.round(w * (warmthSteps - 1)), 0, warmthSteps - 1);
  return 1 + bi * warmthSteps + wi;
}

/** Pre-rendered radial glow sprite for fast additive lighting in 2D canvas. */
export function createGlowSprite(rgb: string, size = 128): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const half = size / 2;
  const grad = g.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, `rgba(${rgb},1)`);
  grad.addColorStop(0.3, `rgba(${rgb},0.4)`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

/** Subtle crisp cell grid lines snapped to device pixels. */
export function paintCellGrid(
  g: CanvasRenderingContext2D,
  W: number,
  H: number,
  cw: number,
  ch: number,
  dpr: number,
  strokeStyle = "rgba(255,255,255,0.055)",
): void {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.strokeStyle = strokeStyle;
  g.lineWidth = 1;
  g.beginPath();
  for (let c = 0; c <= Math.ceil(W / cw); c++) {
    const x = Math.round(c * cw * dpr) + 0.5;
    g.moveTo(x, 0);
    g.lineTo(x, H * dpr);
  }
  for (let r = 0; r <= Math.ceil(H / ch); r++) {
    const y = Math.round(r * ch * dpr) + 0.5;
    g.moveTo(0, y);
    g.lineTo(W * dpr, y);
  }
  g.stroke();
}
