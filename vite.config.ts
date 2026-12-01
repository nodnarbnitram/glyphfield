import { defineConfig } from "vite";

export default defineConfig({
  root: ".",
  base: "./",
  server: {
    port: 5179,
  },
  build: {
    outDir: "dist-site",
    emptyOutDir: true,
  },
});
