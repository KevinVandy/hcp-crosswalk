import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const directory = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(directory, "src/renderer"),
      "@shared": path.resolve(directory, "src/shared"),
      react: path.resolve(directory, "../node_modules/react"),
      "react-dom": path.resolve(directory, "../node_modules/react-dom"),
    },
    dedupe: ["react", "react-dom"],
  },
  test: {
    environment: "node",
    server: {
      deps: {
        inline: [
          "react",
          "react-dom",
          "@tanstack/react-table",
          "@base-ui/react",
        ],
      },
    },
  },
});
