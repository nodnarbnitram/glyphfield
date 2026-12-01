import { defineConfig } from "tsup";

const shared = {
  format: ["esm" as const],
  dts: true,
  sourcemap: true,
  external: ["react", "react/jsx-runtime"],
};

export default defineConfig([
  {
    ...shared,
    clean: true,
    treeshake: true,
    entry: {
      index: "src/index.ts",
      "scenes/index": "src/scenes/index.ts",
      "webgl/index": "src/webgl/index.ts",
      "grid/index": "src/grid/index.ts",
      "adapters/index": "src/adapters/index.ts",
    },
  },
  {
    ...shared,
    clean: false,
    treeshake: false,
    entry: {
      "react/index": "src/react/index.tsx",
    },
    banner: {
      js: '"use client";',
    },
  },
]);
