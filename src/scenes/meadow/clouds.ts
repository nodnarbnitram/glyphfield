import { fbm2D, noise2D, smoothstep } from "../../core/math.js";
import type { MeadowWorld } from "./world.js";

const BANKS = [
  { y: 0.22, up: 0.2, down: 0.05, k: 1.9, drift: 0.012 },
  { y: 0.45, up: 0.11, down: 0.022, k: 1.8, drift: 0.008 },
  { y: 0.58, up: 0.07, down: 0.018, k: 1.7, drift: 0.005 },
];

export class CloudField {
  density = new Float32Array(0);
  owner = new Uint8Array(0);
  private cols = 0;
  private rows = 0;
  private cw = 1;
  private ch = 1;
  private c = { x: 0, y: 0, rx: 0, ry: 0 };

  resize(cols: number, rows: number, cw: number, ch: number): void {
    this.cols = cols;
    this.rows = rows;
    this.cw = cw;
    this.ch = ch;
    this.density = new Float32Array(cols * rows).fill(-1);
    this.owner = new Uint8Array(cols * rows);
  }

  update(world: MeadowWorld): void {
    const { cols, cw, ch, density, owner } = this;
    const H = world.height;
    const W = world.width;
    const t = world.time;
    const S = H * 0.5;
    const cover = Math.min(1, world.cover + 0.2 * world.storm);
    const style = world.weather.clouds;
    const skyRows = Math.min(this.rows, Math.ceil((H * 0.66) / ch));
    owner.fill(0);

    for (let r = 0; r < skyRows; r++) {
      const cy = (r + 0.5) * ch;
      const yf = cy / H;
      const ny = cy / (S * 0.3);
      for (let c = 0; c < cols; c++) {
        const x = (c + 0.5) * cw;
        let best = -1;
        if (style === "deck") {
          best = this.deck(x / S + t * 0.01, ny, yf, cover);
        } else {
          for (let b = 0; b < BANKS.length; b++) {
            const d = this.bank(b, x, W, S, ny, yf, t, cover, style === "front");
            if (d > best) best = d;
          }
        }
        density[r * cols + c] = best;
      }
    }
    world.lamps.forEach((_lamp, k) => this.lampCloud(world, k));
  }

  private bank(
    b: number,
    x: number,
    W: number,
    S: number,
    ny: number,
    yf: number,
    t: number,
    cover: number,
    front: boolean,
  ): number {
    const bank = BANKS[b];
    const nx = x / S + t * bank.drift + b * 7.3;
    const lumps = noise2D(nx * 0.55, b * 3.1, 17);
    let amount: number;
    let k = bank.k;
    if (front) {
      const edge = (-0.15 + 1.3 * cover) * W;
      amount = (1 - smoothstep(edge - W * 0.22, edge + W * 0.04, x)) * smoothstep(0.15, 0.5, lumps);
      k *= 1.1;
    } else {
      amount = smoothstep(0.62 - 0.42 * cover, 0.9 - 0.3 * cover, lumps);
      k *= 0.75 + 0.5 * cover;
    }
    if (amount <= 0) return -1;
    const dy = yf - bank.y;
    const reach = dy < 0 ? bank.up * (0.35 + 0.9 * amount) : bank.down;
    const shape = Math.exp(-((dy / reach) ** 2)) * amount;
    if (shape < 0.05) return -1;
    return fbm2D(nx, ny, 41 + b) * shape * k - 0.5;
  }

  private deck(nx: number, ny: number, yf: number, cover: number): number {
    const base = 0.1 + 0.32 * cover + 0.05 * (noise2D(nx * 0.8, 2.5, 23) - 0.5);
    const dy = yf - base;
    const shape = dy < 0 ? 1 : Math.exp(-((dy / 0.035) ** 2));
    if (shape < 0.05) return -1;
    const thin = 1 - smoothstep(0.2, 0.7, cover);
    return fbm2D(nx, ny, 47) * shape * (1.45 + 0.5 * cover) - 0.5 - thin * 0.25 * noise2D(nx * 0.4, 4.1, 29);
  }

  private lampCloud(world: MeadowWorld, k: number): void {
    const { cols, rows, cw, ch, density, owner, c } = this;
    const lamp = world.lamps[k];
    world.lampCloud(lamp, c);
    if (c.rx < cw) return;
    const t = world.time;
    const c0 = Math.max(0, Math.floor((c.x - c.rx) / cw));
    const c1 = Math.min(cols - 1, Math.floor((c.x + c.rx) / cw));
    const r0 = Math.max(0, Math.floor((c.y - c.ry) / ch));
    const r1 = Math.min(rows - 1, Math.floor((c.y + c.ry * 0.6) / ch));
    for (let r = r0; r <= r1; r++) {
      const y = (r + 0.5) * ch;
      let dy = (y - c.y) / c.ry;
      if (dy > 0) dy *= 1.7;
      for (let col = c0; col <= c1; col++) {
        const x = (col + 0.5) * cw;
        const dx = (x - c.x) / c.rx;
        const e = 1 - dx * dx - dy * dy;
        if (e <= 0) continue;
        const d =
          e * (0.5 + 0.9 * fbm2D(x / (c.rx * 0.9) + t * 0.04 + lamp.slot * 5, y / (c.ry * 1.2), 61)) - 0.3;
        const i = r * cols + col;
        if (d > density[i]) {
          density[i] = d;
          owner[i] = k + 1;
        }
      }
    }
  }
}
