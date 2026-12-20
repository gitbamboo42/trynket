// Runs a Node script with Electron's own Node (started with
// ELECTRON_RUN_AS_NODE=1). We remove that variable first, so it does not leak
// into the commands the agent runs; Electron apps started from there would
// otherwise behave like plain Node.

import { pathToFileURL } from "node:url";

delete process.env.ELECTRON_RUN_AS_NODE;
const script = process.argv[2];
process.argv.splice(1, 2, script); // the script sees itself as argv[1]
await import(pathToFileURL(script).href);
