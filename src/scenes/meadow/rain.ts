import { rand } from "../../core/math.js";
import type { RainParams } from "./weather.js";

export interface Drop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  ground: number;
  near: number;
}

export interface Splash {
  x: number;
  y: number;
  born: number;
  near: number;
}

export interface RainSource {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  ground0: number;
  ground1: number;
  strength: number;
}

const MAX_DROPS = 1500;

export class Rain {
  drops: Drop[] = [];
  splashes: Splash[] = [];
  flash = 0;
  private echoAt = Infinity;
  private carry = new Map<number, number>();

  strike(time: number): void {
    this.flash = 1;
    this.echoAt = time + rand(0.18, 0.32);
  }

  step(dt: number, time: number, p: RainParams, sources: RainSource[]): void {
    sources.forEach((src, k) => {
      if (src.strength < 0.01) return;
      let due = (this.carry.get(k) ?? 0) + p.rate * (src.x1 - src.x0) * src.strength * dt;
      while (due >= 1 && this.drops.length < MAX_DROPS) {
        due--;
        const near = Math.random() ** 1.6;
        const vy = p.speed[0] + (p.speed[1] - p.speed[0]) * near;
        this.drops.push({
          x: rand(src.x0, src.x1),
          y: rand(src.y0, src.y1),
          vx: vy * p.slant,
          vy,
          ground: src.ground0 + (src.ground1 - src.ground0) * (near * 0.85 + Math.random() * 0.15),
          near,
        });
      }
      this.carry.set(k, Math.min(due, 4));
    });

    let w = 0;
    for (const d of this.drops) {
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      if (d.y < d.ground) {
        this.drops[w++] = d;
      } else if (p.splash) {
        this.splashes.push({ x: d.x, y: d.ground, born: time, near: d.near });
      }
    }
    this.drops.length = w;
    this.splashes = this.splashes.filter((s) => time - s.born < 0.22);

    if (time >= this.echoAt) {
      this.flash = Math.max(this.flash, 0.6);
      this.echoAt = Infinity;
    }
    this.flash *= Math.exp(-dt * 7);
  }
}
