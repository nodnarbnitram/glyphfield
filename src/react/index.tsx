"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { GlyphfieldEngine } from "../core/engine.js";
import type { ColorMode, PaletteInput } from "../core/palette.js";
import type { BackgroundSignals } from "../core/signals.js";
import type { Scene, StyleMode, StylizerConfig } from "../core/types.js";
import { createScene, type BuiltinSceneId } from "../scenes/index.js";

export interface GlyphfieldProps {
  /** Built-in scene id or a custom Scene factory/instance. */
  scene: BuiltinSceneId | (() => Scene) | Scene;
  /** Reactive signals that drive scene intensity, load, entities, and focus. */
  signals?: BackgroundSignals;
  /** Stylizer mode or partial config (crosshatch, bayer, ascii, halftone, braille, raw). */
  stylizer?: StyleMode | Partial<StylizerConfig>;
  /** Palette preset name or custom Palette object. */
  palette?: PaletteInput;
  /** Color mode override ("dark" | "light"). */
  mode?: ColorMode;
  /** Readability dim overlay 0..1. */
  dim?: number;
  /** Scene-specific options (e.g. Meadow weather). */
  sceneOptions?: Record<string, unknown>;
  /** Enable pointer interactivity (default true). */
  interactive?: boolean;
  /** Respect prefers-reduced-motion (default true). */
  respectReducedMotion?: boolean;
  /** Called once the underlying GlyphfieldEngine instance is mounted. */
  onReady?: (engine: GlyphfieldEngine) => void;
  className?: string;
  style?: CSSProperties;
}

function resolveScene(input: GlyphfieldProps["scene"]): Scene {
  if (typeof input === "string") return createScene(input);
  if (typeof input === "function") return input();
  return input;
}

/**
 * Declarative React background component.
 * Renders a full-bleed container and keeps WebGL2 / 2D Grid context alive
 * across reactive signal, style, palette, and scene changes.
 */
export function Glyphfield({
  scene,
  signals,
  stylizer,
  palette,
  mode,
  dim,
  sceneOptions,
  interactive = true,
  respectReducedMotion = true,
  onReady,
  className,
  style,
}: GlyphfieldProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<GlyphfieldEngine | null>(null);
  const prevSceneKey = useRef<string | Scene | (() => Scene)>(scene);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const initialScene = resolveScene(scene);
    const engine = new GlyphfieldEngine(el, {
      scene: initialScene,
      signals,
      style: stylizer,
      palette,
      mode,
      interactive,
      respectReducedMotion,
    });
    if (typeof dim === "number") engine.setDim(dim);
    if (sceneOptions) engine.setSceneOptions(sceneOptions);

    engineRef.current = engine;
    prevSceneKey.current = scene;
    onReady?.(engine);

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
    // Mount once per container lifecycle; subsequent prop updates go through setters below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interactive, respectReducedMotion]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || prevSceneKey.current === scene) return;
    prevSceneKey.current = scene;
    engine.setScene(resolveScene(scene), false);
    if (sceneOptions) engine.setSceneOptions(sceneOptions);
  }, [scene, sceneOptions]);

  useEffect(() => {
    if (signals) engineRef.current?.setSignals(signals);
  }, [signals]);

  useEffect(() => {
    if (stylizer) engineRef.current?.setStyle(stylizer);
  }, [stylizer]);

  useEffect(() => {
    if (palette) engineRef.current?.setPalette(palette);
  }, [palette]);

  useEffect(() => {
    engineRef.current?.setMode(mode);
  }, [mode]);

  useEffect(() => {
    if (typeof dim === "number") engineRef.current?.setDim(dim);
  }, [dim]);

  useEffect(() => {
    if (sceneOptions) engineRef.current?.setSceneOptions(sceneOptions);
  }, [sceneOptions]);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={className}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        overflow: "hidden",
        ...style,
      }}
    />
  );
}

/** Imperative ref hook for triggering bursts or inspecting engine snapshots from React. */
export function useGlyphfield() {
  const ref = useRef<GlyphfieldEngine | null>(null);
  const onReady = useRef((engine: GlyphfieldEngine) => {
    ref.current = engine;
  }).current;
  return { engineRef: ref, onReady };
}
