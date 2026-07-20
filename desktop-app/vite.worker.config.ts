import path from "node:path";
import { builtinModules } from "node:module";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const directory = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@shared": path.resolve(directory, "src/shared"),
    },
  },
  build: {
    target: "node22",
    outDir: ".vite/build",
    emptyOutDir: false,
    sourcemap: true,
    lib: {
      entry: path.resolve(directory, "src/worker/analysis-worker.ts"),
      formats: ["cjs"],
      fileName: () => "analysis-worker.js",
    },
    rollupOptions: {
      external: builtinModules.flatMap((name) => [name, `node:${name}`]),
    },
  },
});
