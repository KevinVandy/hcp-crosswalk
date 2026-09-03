import { defineConfig } from "vite";

export default defineConfig({
  build: {
    sourcemap: true,
    emptyOutDir: false,
  },
  plugins: [
    {
      name: "forge-preload-rolldown-compatibility",
      configResolved(config) {
        const output = config.build.rolldownOptions.output;
        const outputs = Array.isArray(output) ? output : [output];
        for (const options of outputs) {
          if (!options) continue;
          delete options.inlineDynamicImports;
          options.codeSplitting = false;
        }
      },
    },
  ],
});
