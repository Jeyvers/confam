import { defineConfig, type Plugin } from "vite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import appConfig from "../shared/app.config.json";

// Emits manifest.json with the app name from shared/app.config.json (rename in one place).
const manifest = (): Plugin => ({
  name: "emit-manifest",
  generateBundle() {
    const src = readFileSync(resolve(__dirname, "manifest.template.json"), "utf8");
    this.emitFile({ type: "asset", fileName: "manifest.json", source: src.replaceAll("__APP_NAME__", appConfig.appName) });
  },
});

// MV3 forbids remote code, so everything (incl. Firebase) is bundled locally.
export default defineConfig({
  root: "src",
  plugins: [manifest()],
  build: {
    outDir: resolve(__dirname, "dist"),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        sidepanel: resolve(__dirname, "src/sidepanel.html"),
        background: resolve(__dirname, "src/background.ts"),
      },
      output: { entryFileNames: "[name].js" },
    },
  },
});
