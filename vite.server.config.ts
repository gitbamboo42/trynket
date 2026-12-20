// Builds the part that runs on a server (src/remote) into dist/remote: the extension,
// and the connector to Claude with everything it needs in one file.

import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "vite";

const root = import.meta.dirname;
const out = join(root, "dist/remote");

export default defineConfig({
  root,
  publicDir: false,
  ssr: { noExternal: true },
  plugins: [{ name: "manifest", closeBundle: () => copyFileSync(join(root, "src/remote/package.json"), join(out, "package.json")) }],
  build: {
    ssr: true,
    target: "node22",
    outDir: out,
    emptyOutDir: true,
    rollupOptions: {
      external: ["vscode"], // VS Code gives it to its extensions
      input: {
        main: join(root, "src/remote/main.ts"),
        connector: join(root, "node_modules/@agentclientprotocol/claude-agent-acp/dist/index.js"),
      },
    },
  },
});
