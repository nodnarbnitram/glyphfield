import type { TriggerPayload } from "../core/signals.js";
import type {
  Scene,
  SceneDescriptor,
  SceneFrameContext,
  StyleMode,
} from "../core/types.js";
import { GLSL_COMMON } from "./glsl-common.js";
import {
  buildAsciiAtlasTexture,
  createProgram,
  createRenderTarget,
  resizeRenderTarget,
  type RenderTarget,
} from "./gl-utils.js";
import { STYLIZER_FRAG } from "./stylizer.js";

const STYLE_INDEX: Record<StyleMode, number> = {
  crosshatch: 0,
  bayer: 1,
  ascii: 2,
  halftone: 3,
  braille: 4,
  raw: 5,
};

export interface ShaderSceneDefinition {
  descriptor: Omit<SceneDescriptor, "renderer">;
  /**
   * GLSL ES 3.00 body that implements `vec4 shade(vec2 uv)` (or full shader body
   * with `void main()`). If `void main` is omitted, a wrapper calling `shade(vUv)`
   * is appended automatically.
   *
   * Output channels:
   *   r = primary luminance (0..1)
   *   g = bloom mask (0..1)
   *   b = accent tint mix (0..1)
   *   a = crisp star pass-through (0..1)
   */
  fragment: string;
  /** Optional custom uniform binder called before the scene pass draws. */
  bindUniforms?: (
    gl: WebGL2RenderingContext,
    program: WebGLProgram,
    ctx: SceneFrameContext,
    options: Record<string, unknown>,
  ) => void;
  /** Optional initial scene-specific options. */
  initialOptions?: Record<string, unknown>;
}

/**
 * Turns any concise GLSL fragment shader into a full glyphfield WebGL2 Scene
 * with automatic multi-pass ASCII/Crosshatch/Bayer/Halftone/Braille dithering,
 * palette mapping, bloom, dimming, and reactive signal uniforms.
 */
export function createShaderScene(def: ShaderSceneDefinition): Scene {
  const fullFrag = def.fragment.includes("void main")
    ? `${GLSL_COMMON}\n${def.fragment}`
    : `${GLSL_COMMON}\n${def.fragment}\nvoid main() { fragColor = shade(vUv); }\n`;

  const descriptor: SceneDescriptor = {
    ...def.descriptor,
    renderer: "webgl2",
  };

  let gl: WebGL2RenderingContext | null = null;
  let sceneProg: WebGLProgram | null = null;
  let styleProg: WebGLProgram | null = null;
  let vao: WebGLVertexArrayObject | null = null;
  let rt: RenderTarget | null = null;
  let atlasTex: WebGLTexture | null = null;
  let atlasCount = 10;
  let atlasKey = "";
  let options: Record<string, unknown> = { ...(def.initialOptions ?? {}) };

  const nodeData = new Float32Array(16 * 4);

  // Cached uniform locations
  let sLoc: Record<string, WebGLUniformLocation | null> = {};
  let pLoc: Record<string, WebGLUniformLocation | null> = {};

  function cacheLocations() {
    if (!gl || !sceneProg || !styleProg) return;
    sLoc = {
      uResolution: gl.getUniformLocation(sceneProg, "uResolution"),
      uDpr: gl.getUniformLocation(sceneProg, "uDpr"),
      uTime: gl.getUniformLocation(sceneProg, "uTime"),
      uIntensity: gl.getUniformLocation(sceneProg, "uIntensity"),
      uLoad: gl.getUniformLocation(sceneProg, "uLoad"),
      uBurst: gl.getUniformLocation(sceneProg, "uBurst"),
      uBurstAge: gl.getUniformLocation(sceneProg, "uBurstAge"),
      uBurstOrigin: gl.getUniformLocation(sceneProg, "uBurstOrigin"),
      uPointer: gl.getUniformLocation(sceneProg, "uPointer"),
      uFocus: gl.getUniformLocation(sceneProg, "uFocus"),
      uNodeCount: gl.getUniformLocation(sceneProg, "uNodeCount"),
      uNodes: gl.getUniformLocation(sceneProg, "uNodes"),
    };
    pLoc = {
      uScene: gl.getUniformLocation(styleProg, "uScene"),
      uAsciiAtlas: gl.getUniformLocation(styleProg, "uAsciiAtlas"),
      uAsciiCount: gl.getUniformLocation(styleProg, "uAsciiCount"),
      uResolution: gl.getUniformLocation(styleProg, "uResolution"),
      uDpr: gl.getUniformLocation(styleProg, "uDpr"),
      uStyleMode: gl.getUniformLocation(styleProg, "uStyleMode"),
      uCellSize: gl.getUniformLocation(styleProg, "uCellSize"),
      uBloom: gl.getUniformLocation(styleProg, "uBloom"),
      uDim: gl.getUniformLocation(styleProg, "uDim"),
      uContrast: gl.getUniformLocation(styleProg, "uContrast"),
      uVignette: gl.getUniformLocation(styleProg, "uVignette"),
      uBg: gl.getUniformLocation(styleProg, "uBg"),
      uStop0: gl.getUniformLocation(styleProg, "uStop0"),
      uStop1: gl.getUniformLocation(styleProg, "uStop1"),
      uStop2: gl.getUniformLocation(styleProg, "uStop2"),
      uStop3: gl.getUniformLocation(styleProg, "uStop3"),
      uAccent: gl.getUniformLocation(styleProg, "uAccent"),
    };
  }

  return {
    descriptor,

    mount(canvas: HTMLCanvasElement) {
      const ctx = canvas.getContext("webgl2", {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: "high-performance",
        preserveDrawingBuffer: false,
      });
      if (!ctx) throw new Error("WebGL2 is unavailable in this browser/environment");
      gl = ctx;
      sceneProg = createProgram(gl, fullFrag);
      styleProg = createProgram(gl, STYLIZER_FRAG);
      vao = gl.createVertexArray();
      rt = createRenderTarget(gl, canvas.width || 2, canvas.height || 2);
      cacheLocations();
    },

    resize(width: number, height: number, dpr: number) {
      if (!gl || !rt) return;
      const pw = Math.max(1, Math.round(width * dpr));
      const ph = Math.max(1, Math.round(height * dpr));
      resizeRenderTarget(gl, rt, pw, ph);
    },

    step() {
      // Pure shader scenes advance via FrameContext.time and SignalController.
    },

    onTrigger(_event: string, _payload: TriggerPayload) {
      // Handled via uBurst / uBurstAge / uBurstOrigin uniforms.
    },

    setOptions(next: Record<string, unknown>) {
      options = { ...options, ...next };
    },

    render(ctx: SceneFrameContext) {
      if (!gl || !sceneProg || !styleProg || !vao || !rt) return;
      const pw = Math.max(1, Math.round(ctx.width * ctx.dpr));
      const ph = Math.max(1, Math.round(ctx.height * ctx.dpr));
      if (rt.width !== pw || rt.height !== ph) {
        resizeRenderTarget(gl, rt, pw, ph);
      }

      // Rebuild ASCII glyph atlas lazily if ramp or font changed
      const key = `${ctx.stylizer.asciiRamp}::${ctx.fontFamily}`;
      if (!atlasTex || atlasKey !== key) {
        if (atlasTex) gl.deleteTexture(atlasTex);
        const built = buildAsciiAtlasTexture(gl, ctx.stylizer.asciiRamp, ctx.fontFamily);
        atlasTex = built.texture;
        atlasCount = built.count;
        atlasKey = key;
      }

      // Pack up to 16 active nodes into vec4 uniform array
      const nodes = ctx.signals.nodes;
      const count = Math.min(16, nodes.length);
      for (let i = 0; i < count; i++) {
        const n = nodes[i];
        nodeData[i * 4 + 0] = n.seed;
        nodeData[i * 4 + 1] = n.presence;
        nodeData[i * 4 + 2] = n.load;
        nodeData[i * 4 + 3] = n.activity + n.pulse * 0.85;
      }

      gl.bindVertexArray(vao);

      // ── Pass 1: Render scene into offscreen FBO ─────────────────────────
      gl.bindFramebuffer(gl.FRAMEBUFFER, rt.fbo);
      gl.viewport(0, 0, pw, ph);
      gl.useProgram(sceneProg);

      gl.uniform2f(sLoc.uResolution, pw, ph);
      gl.uniform1f(sLoc.uDpr, ctx.dpr);
      gl.uniform1f(sLoc.uTime, ctx.time);
      gl.uniform1f(sLoc.uIntensity, ctx.signals.intensity);
      gl.uniform1f(sLoc.uLoad, ctx.signals.load);
      gl.uniform1f(sLoc.uBurst, ctx.signals.burst);
      gl.uniform1f(sLoc.uBurstAge, ctx.signals.burstAge);
      gl.uniform2f(sLoc.uBurstOrigin, ctx.signals.burstOrigin.x, 1.0 - ctx.signals.burstOrigin.y);
      gl.uniform3f(
        sLoc.uPointer,
        ctx.signals.pointer.x,
        1.0 - ctx.signals.pointer.y,
        ctx.signals.pointer.active,
      );
      gl.uniform2f(sLoc.uFocus, ctx.signals.focus.x, 1.0 - ctx.signals.focus.y);
      gl.uniform1i(sLoc.uNodeCount, count);
      if (sLoc.uNodes) gl.uniform4fv(sLoc.uNodes, nodeData);

      def.bindUniforms?.(gl, sceneProg, ctx, options);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // ── Pass 2: ASCII / Crosshatch / Bayer / Bloom Stylizer ─────────────
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, pw, ph);
      gl.useProgram(styleProg);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, rt.texture);
      gl.uniform1i(pLoc.uScene, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, atlasTex);
      gl.uniform1i(pLoc.uAsciiAtlas, 1);
      gl.uniform1f(pLoc.uAsciiCount, atlasCount);

      gl.uniform2f(pLoc.uResolution, pw, ph);
      gl.uniform1f(pLoc.uDpr, ctx.dpr);
      gl.uniform1i(pLoc.uStyleMode, STYLE_INDEX[ctx.stylizer.style] ?? 0);
      gl.uniform1f(pLoc.uCellSize, ctx.stylizer.cellSize);
      gl.uniform1f(pLoc.uBloom, ctx.stylizer.bloom);
      gl.uniform1f(pLoc.uDim, ctx.stylizer.dim);
      gl.uniform1f(pLoc.uContrast, ctx.stylizer.contrast);
      gl.uniform1f(pLoc.uVignette, ctx.stylizer.vignette);

      const pal = ctx.palette;
      gl.uniform3fv(pLoc.uBg, pal.bg);
      gl.uniform3fv(pLoc.uStop0, pal.stops[0]);
      gl.uniform3fv(pLoc.uStop1, pal.stops[1]);
      gl.uniform3fv(pLoc.uStop2, pal.stops[2]);
      gl.uniform3fv(pLoc.uStop3, pal.stops[3]);
      gl.uniform3fv(pLoc.uAccent, pal.accent);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
    },

    destroy() {
      if (!gl) return;
      if (sceneProg) gl.deleteProgram(sceneProg);
      if (styleProg) gl.deleteProgram(styleProg);
      if (vao) gl.deleteVertexArray(vao);
      if (rt) {
        gl.deleteFramebuffer(rt.fbo);
        gl.deleteTexture(rt.texture);
      }
      if (atlasTex) gl.deleteTexture(atlasTex);
      gl = null;
      sceneProg = null;
      styleProg = null;
      vao = null;
      rt = null;
      atlasTex = null;
    },
  };
}
