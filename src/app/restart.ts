// Restarting trynket with its newest code, for /restart and for the agent's tool.
//
// The agents run inside trynket, so a restart stops them. That is why it waits
// until none is working. It checks and builds the code first: with a mistake in
// it, trynket would not start again.

import { app } from "electron";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { NODE } from "../chat/agent.ts";
import type { Slot } from "../chat/slots.ts";
import { remember } from "./comeback.ts";
import { appRoot, saveState, slots, state } from "./state.ts";
import { active, panel, panelVisible } from "./windows.ts";

let restartFor: Slot | null = null; // the chat that asked for a restart
let restartTimer: NodeJS.Timeout | undefined;
const REST = 500; // ms without work, so the last words are on the screen and saved

export function working(): boolean {
  return [...slots.values()].some((slot) => slot.busy);
}

export function askRestart(slot: Slot): void {
  restartFor = slot;
  restartWhenQuiet();
}

// Also called each time a chat's status changes.
export function restartWhenQuiet(): void {
  if (!restartFor) return;
  clearTimeout(restartTimer);
  restartTimer = setTimeout(restart, REST);
}

async function restart(): Promise<void> {
  if (working()) return;
  const problem = await build();
  if (!restartFor || working()) return; // done already, or a new message came in
  const slot = restartFor;
  restartFor = null;
  if (problem) {
    slot.add({ kind: "error", text: `trynket did not restart. Its new code has a mistake:\n${problem}` });
    return;
  }
  const last = active === null ? undefined : slots.get(active);
  state.restart = { ...remember(last), open: panelVisible(), focused: panel?.isFocused() ?? false };
  saveState();
  app.relaunch();
  app.quit();
}

// ---------------------------------------------------------------- checking and building the code

// Both tools run with Electron's own Node, like the agents.
const run = promisify(execFile);
const STEPS = [
  ["typescript/bin/tsc"],
  ["vite/bin/vite.js", "build", "--logLevel", "error"],
  ["vite/bin/vite.js", "build", "-c", "vite.server.config.ts", "--logLevel", "error"],
];
const PROBLEM_SIZE = 2000; // how much of what went wrong to show, in characters

let running: Promise<string | null> | null = null;

// Returns what is wrong with the code, or null if it is fine and built. Two builds
// at once would write the same files, so a second call waits for the first one.
export function build(): Promise<string | null> {
  running ??= runSteps().finally(() => (running = null));
  return running;
}

async function runSteps(): Promise<string | null> {
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: "1", NO_COLOR: "1" };
  for (const [script, ...args] of STEPS) {
    try {
      await run(NODE, [join(appRoot, "node_modules", script), ...args], { cwd: appRoot, env, timeout: 120_000 });
    } catch (err) {
      const { stdout, stderr, message } = err as { stdout?: string; stderr?: string; message: string };
      const said = [stdout, stderr].join("\n").replace(/^ +at .*\n?/gm, "").trim(); // without the tool's own code
      return (said || message).slice(0, PROBLEM_SIZE);
    }
  }
  return null;
}
