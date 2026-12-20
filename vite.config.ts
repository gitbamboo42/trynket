// Builds the two pages: src/pages/panel -> dist/panel and src/pages/scene -> dist/scene.
// The rest of trynket runs as it is.

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { join } from "node:path";
import { defineConfig } from "vite";

const pages = join(import.meta.dirname, "src/pages");

export default defineConfig({
  root: pages,
  base: "./", // the pages are opened as files, not from a server
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": join(pages, "panel") } },
  build: {
    outDir: join(import.meta.dirname, "dist"),
    emptyOutDir: true,
    rollupOptions: { input: [join(pages, "panel/index.html"), join(pages, "scene/index.html")] },
  },
});
