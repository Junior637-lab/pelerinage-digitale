import { cp } from "node:fs/promises";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const projectRoot = resolve(process.cwd());
const appRoot = resolve(projectRoot, "pop");
const outputRoot = resolve(projectRoot, "dist");

const copyLegacyAssets: Plugin = {
  name: "copy-public-app-assets",
  apply: "build",
  async closeBundle() {
    await Promise.all(
      ["css", "assets"].map((directory) =>
        cp(resolve(appRoot, directory), resolve(outputRoot, directory), {
          recursive: true,
          force: true,
          filter: (source) => !source.endsWith(".tmp"),
        }),
      ),
    );
    await Promise.all(
      ["manifest.json", "sw.js"].map((file) =>
        cp(resolve(appRoot, file), resolve(outputRoot, file), { force: true }),
      ),
    );
  },
};

export default defineConfig({
  root: appRoot,
  base: "./",
  publicDir: false,
  plugins: [react(), copyLegacyAssets],
  build: {
    outDir: outputRoot,
    emptyOutDir: true,
  },
});
