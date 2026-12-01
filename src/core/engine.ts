import { clamp } from "./math.js";
import { resolvePalette, type ColorMode, type PaletteInput, type ResolvedPalette } from "./palette.js";
import { SignalController, type BackgroundSignals, type TriggerPayload } from "./signals.js";
import {
  DEFAULT_STYLIZER,
  type GlyphfieldOptions,
  type GlyphfieldSnapshot,
  type RendererKind,
  type Scene,
  type StyleMode,
  type StylizerConfig,
} from "./types.js";

const STEP = 1 / 60;
const MAX_STEPS = 4;

/**
 * Unified hybrid runtime for glyphfield backgrounds.
 *
 * Accepts either a <canvas> or a container HTMLElement (e.g. <div>).
 * Handles fixed-timestep simulation, ResizeObserver, IntersectionObserver,
 * prefers-reduced-motion, smooth signal interpolation, event bursts, and
 * seamless switching between WebGL2 shader scenes and 2D cell-grid scenes.
 */
export class GlyphfieldEngine {
  private container: HTMLElement | null = null;
  private canvas: HTMLCanvasElement;
  private targetKind: RendererKind | null = null;
  private scratchCanvas: HTMLCanvasElement | null = null;
  private blit2d: CanvasRenderingContext2D | null = null;

  private scene: Scene;
  private signals: SignalController;
  private paletteInput: PaletteInput;
  private modeOverride?: ColorMode;
  private palette: ResolvedPalette;
  private stylizer: StylizerConfig;
  private maxDpr: number;
  private interactive: boolean;
  private respectReducedMotion: boolean;
  private fontFamily = "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

  private width = 0;
  private height = 0;
  private dpr = 1;
  private time = 0;
  private raf = 0;
  private last = 0;
  private acc = 0;
  private visible = true;
  private paused = false;
  private disposed = false;

  private reducedMotion: MediaQueryList;
  private resizeObserver: ResizeObserver;
  private intersectionObserver: IntersectionObserver;

  constructor(target: HTMLCanvasElement | HTMLElement, options: GlyphfieldOptions) {
    if (target instanceof HTMLCanvasElement) {
      this.canvas = target;
    } else {
      this.container = target;
      const c = document.createElement("canvas");
      c.style.width = "100%";
      c.style.height = "100%";
      c.style.display = "block";
      c.setAttribute("aria-hidden", "true");
      target.appendChild(c);
      this.canvas = c;
    }

    this.scene = options.scene;
    this.signals = new SignalController(options.signals);
    this.maxDpr = options.maxDpr ?? 2;
    this.interactive = options.interactive ?? true;
    this.respectReducedMotion = options.respectReducedMotion ?? true;

    const defaults = this.scene.descriptor.defaults;
    this.paletteInput = options.palette ?? defaults?.palette ?? "emerald";
    this.modeOverride = options.mode;
    this.palette = resolvePalette(this.paletteInput, this.modeOverride);
    this.stylizer = {
      ...DEFAULT_STYLIZER,
      ...(defaults ? stripPalette(defaults) : {}),
      ...(typeof options.style === "string" ? { style: options.style } : options.style),
    };

    const computedFont = getComputedStyle(this.canvas).fontFamily;
    if (computedFont) this.fontFamily = computedFont;

    this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

    this.mountActiveScene();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container ?? this.canvas);

    this.intersectionObserver = new IntersectionObserver(([entry]) => {
      this.visible = entry?.isIntersecting ?? true;
      this.schedule();
    });
    this.intersectionObserver.observe(this.container ?? this.canvas);

    this.reducedMotion.addEventListener("change", this.onMotionPreference);
    if (this.interactive) {
      window.addEventListener("pointermove", this.onPointerMove, { passive: true });
      window.addEventListener("pointerdown", this.onPointerDown, { passive: true });
      document.documentElement.addEventListener("pointerleave", this.onPointerLeave);
      window.addEventListener("blur", this.onPointerLeave);
    }

    this.resize();
    document.fonts?.load(`600 16px ${this.fontFamily}`).then(() => {
      if (!this.disposed && this.isReducedMotion()) this.drawStill();
    });
    this.schedule();
  }

  /** Swap to a different scene smoothly (even across WebGL2 <-> 2D Grid). */
  setScene(next: Scene, applySceneDefaults = false): void {
    if (this.disposed) return;
    this.scene.destroy();
    this.scene = next;

    if (applySceneDefaults && next.descriptor.defaults) {
      const d = next.descriptor.defaults;
      if (d.palette) {
        this.paletteInput = d.palette;
        this.palette = resolvePalette(this.paletteInput, this.modeOverride);
      }
      this.stylizer = { ...this.stylizer, ...stripPalette(d) };
    }

    this.mountActiveScene();
    if (this.width > 0 && this.height > 0) {
      this.resizeActiveScene();
      if (this.isReducedMotion() || this.paused) this.drawStill();
    }
  }

  /** Push new reactive signals; values interpolate smoothly over time. */
  setSignals(signals: BackgroundSignals): void {
    this.signals.set(signals);
    if (this.isReducedMotion() || this.paused) this.drawStill();
  }

  /** Fire an imperative impulse (e.g. "burst", "compact", "flare"). */
  trigger(event: string, payload?: TriggerPayload): void {
    this.signals.trigger(event, payload);
    this.scene.onTrigger?.(event, payload ?? {});
    if (this.isReducedMotion() || this.paused) this.drawStill();
  }

  /** Update scene-specific options if the active scene supports them. */
  setSceneOptions(options: Record<string, unknown>): void {
    this.scene.setOptions?.(options);
    if (this.isReducedMotion() || this.paused) this.drawStill();
  }

  setStyle(style: StyleMode | Partial<StylizerConfig>): void {
    if (typeof style === "string") {
      this.stylizer = { ...this.stylizer, style };
    } else {
      this.stylizer = {
        ...this.stylizer,
        ...style,
        cellSize: clamp(style.cellSize ?? this.stylizer.cellSize, 2, 24),
        bloom: clamp(style.bloom ?? this.stylizer.bloom, 0, 1.5),
        dim: clamp(style.dim ?? this.stylizer.dim, 0, 1),
        contrast: clamp(style.contrast ?? this.stylizer.contrast, 0.4, 2.5),
        vignette: clamp(style.vignette ?? this.stylizer.vignette, 0, 1),
      };
    }
    if (this.isReducedMotion() || this.paused) this.drawStill();
  }

  setPalette(palette: PaletteInput): void {
    this.paletteInput = palette;
    this.palette = resolvePalette(this.paletteInput, this.modeOverride);
    if (this.isReducedMotion() || this.paused) this.drawStill();
  }

  setMode(mode: ColorMode | undefined): void {
    this.modeOverride = mode;
    this.palette = resolvePalette(this.paletteInput, this.modeOverride);
    if (this.isReducedMotion() || this.paused) this.drawStill();
  }

  setDim(dim: number): void {
    this.setStyle({ dim });
  }

  pause(): void {
    this.paused = true;
    cancelAnimationFrame(this.raf);
  }

  resume(): void {
    this.paused = false;
    this.schedule();
  }

  /** Render a single frame at the current state (useful for headless screenshots or scrubbing). */
  renderOnce(dt = STEP): void {
    if (this.disposed || this.width < 1 || this.height < 1) return;
    this.time += dt;
    this.signals.step(dt);
    this.scene.step(dt, this.signals.state);
    this.renderFrame(dt);
  }

  /** Machine-readable snapshot for studio UIs, debugging, and AI agents. */
  snapshot(): GlyphfieldSnapshot {
    const s = this.signals.state;
    return {
      scene: this.scene.descriptor,
      running: !this.disposed && !this.paused && this.visible && !this.isReducedMotion(),
      reducedMotion: this.isReducedMotion(),
      size: { width: this.width, height: this.height, dpr: this.dpr },
      mode: this.palette.mode,
      palette: this.palette.name,
      stylizer: { ...this.stylizer },
      signals: {
        intensity: Number(s.intensity.toFixed(3)),
        load: Number(s.load.toFixed(3)),
        burst: Number(s.burst.toFixed(3)),
        nodeCount: s.nodes.length,
        focus: { ...s.focus },
      },
    };
  }

  destroy(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.scene.destroy();
    this.resizeObserver.disconnect();
    this.intersectionObserver.disconnect();
    this.reducedMotion.removeEventListener("change", this.onMotionPreference);
    if (this.interactive) {
      window.removeEventListener("pointermove", this.onPointerMove);
      window.removeEventListener("pointerdown", this.onPointerDown);
      document.documentElement.removeEventListener("pointerleave", this.onPointerLeave);
      window.removeEventListener("blur", this.onPointerLeave);
    }
    if (this.container && this.canvas.parentElement === this.container) {
      this.container.removeChild(this.canvas);
    }
  }

  // ── internal lifecycle ────────────────────────────────────────────────

  private mountActiveScene(): void {
    const needed = this.scene.descriptor.renderer;
    this.scratchCanvas = null;
    this.blit2d = null;

    if (this.container) {
      // Container mode: swap cleanly to a fresh <canvas> if renderer kind changed.
      if (this.targetKind && this.targetKind !== needed) {
        const fresh = document.createElement("canvas");
        fresh.style.width = "100%";
        fresh.style.height = "100%";
        fresh.style.display = "block";
        fresh.setAttribute("aria-hidden", "true");
        this.canvas.replaceWith(fresh);
        this.canvas = fresh;
      }
      this.targetKind = needed;
      this.scene.mount(this.canvas);
      return;
    }

    // Direct <canvas> mode: if swapping renderer kinds on an existing canvas,
    // either replace in DOM if attached or blit via scratch canvas.
    if (this.targetKind === null) {
      this.targetKind = needed;
      this.scene.mount(this.canvas);
      return;
    }

    if (this.targetKind === needed) {
      this.scene.mount(this.canvas);
      return;
    }

    if (this.targetKind === "2d" && needed === "webgl2") {
      // Render WebGL2 onto offscreen canvas, then blit to user's 2D canvas.
      this.scratchCanvas = document.createElement("canvas");
      this.blit2d = this.canvas.getContext("2d", { alpha: false });
      this.scene.mount(this.scratchCanvas);
      return;
    }

    // Switching webgl2 -> 2d on a direct canvas: clone/replace in DOM if possible.
    if (this.canvas.parentElement) {
      const fresh = this.canvas.cloneNode(false) as HTMLCanvasElement;
      this.canvas.replaceWith(fresh);
      this.canvas = fresh;
      this.targetKind = needed;
      this.scene.mount(this.canvas);
    } else {
      this.scratchCanvas = document.createElement("canvas");
      this.scene.mount(this.scratchCanvas);
    }
  }

  private resize(): void {
    const el = this.container ?? this.canvas;
    const rect = el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    this.width = rect.width;
    this.height = rect.height;
    this.dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
    this.resizeActiveScene();
    if (this.isReducedMotion() || this.paused) this.drawStill();
  }

  private resizeActiveScene(): void {
    const pw = Math.round(this.width * this.dpr);
    const ph = Math.round(this.height * this.dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    if (this.scratchCanvas) {
      this.scratchCanvas.width = pw;
      this.scratchCanvas.height = ph;
    }
    this.scene.resize(this.width, this.height, this.dpr);
  }

  private isReducedMotion(): boolean {
    return this.respectReducedMotion && this.reducedMotion.matches;
  }

  private schedule(): void {
    cancelAnimationFrame(this.raf);
    if (this.disposed || this.paused || !this.visible || this.isReducedMotion()) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (now: number) => {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.acc += dt;
    let steps = 0;
    while (this.acc >= STEP && steps < MAX_STEPS) {
      this.time += STEP;
      this.signals.step(STEP);
      this.scene.step(STEP, this.signals.state);
      this.acc -= STEP;
      steps++;
    }
    if (steps === MAX_STEPS) this.acc = 0;
    this.renderFrame(dt);
    this.raf = requestAnimationFrame(this.frame);
  };

  private renderFrame(dt: number): void {
    if (this.width < 1 || this.height < 1) return;
    this.scene.render({
      width: this.width,
      height: this.height,
      dpr: this.dpr,
      time: this.time,
      dt,
      palette: this.palette,
      mode: this.palette.mode,
      stylizer: this.stylizer,
      signals: this.signals.state,
      fontFamily: this.fontFamily,
    });
    if (this.scratchCanvas && this.blit2d) {
      this.blit2d.setTransform(1, 0, 0, 1, 0, 0);
      this.blit2d.drawImage(this.scratchCanvas, 0, 0);
    }
  }

  private drawStill(): void {
    if (this.width < 1 || this.height < 1) return;
    if (this.time < 2) {
      for (let i = 0; i < 120; i++) {
        this.time += STEP;
        this.signals.step(STEP);
        this.scene.step(STEP, this.signals.state);
      }
    }
    this.renderFrame(STEP);
  }

  private onMotionPreference = () => {
    if (this.isReducedMotion()) {
      cancelAnimationFrame(this.raf);
      this.drawStill();
    } else {
      this.schedule();
    }
  };

  private toNormalized(e: PointerEvent) {
    const rect = (this.container ?? this.canvas).getBoundingClientRect();
    const x = (e.clientX - rect.left) / (rect.width || 1);
    const y = (e.clientY - rect.top) / (rect.height || 1);
    const inside = x >= 0 && y >= 0 && x <= 1 && y <= 1;
    return { x, y, inside };
  }

  private onPointerMove = (e: PointerEvent) => {
    const { x, y, inside } = this.toNormalized(e);
    this.signals.setPointer(x, y, inside && e.pointerType !== "touch");
  };

  private onPointerDown = (e: PointerEvent) => {
    const { x, y, inside } = this.toNormalized(e);
    if (inside && !this.isReducedMotion()) {
      this.trigger("burst", { strength: 0.75, x, y });
    }
  };

  private onPointerLeave = () => {
    this.signals.setPointer(0.5, 0.5, false);
  };
}

function stripPalette(d: Partial<StylizerConfig> & { palette?: PaletteInput }): Partial<StylizerConfig> {
  const { palette: _unused, ...rest } = d;
  return rest;
}

export function createGlyphfield(
  target: HTMLCanvasElement | HTMLElement,
  options: GlyphfieldOptions,
): GlyphfieldEngine {
  return new GlyphfieldEngine(target, options);
}
