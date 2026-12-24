// The part of trynket that runs on a server: a VS Code extension of its own, which
// the other one (vscode/) installs there. It starts the agent next to the files,
// and looks up files. VS Code carries the messages between the two extensions, so
// there is no other connection to the server.
//
// It is built into dist/remote (see vite.server.config.ts), with the agent's connector.

import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { pathToFileURL } from "node:url";
import * as vscode from "vscode";
import { findFile, findPicture } from "../files.ts";
import { readTimes } from "../chat/times.ts";
import type { AgentSpec, FromServer, ToServer } from "../types.ts";

const agents = new Map<string, ChildProcessWithoutNullStreams>();

export function activate(context: { subscriptions: { dispose(): void }[] }): void {
  const { version } = JSON.parse(readFileSync(join(import.meta.dirname, "package.json"), "utf8"));
  const parts = [
    vscode.commands.registerCommand("trynket.server.version", () => version),
    vscode.commands.registerCommand("trynket.server.do", (message: ToServer) => void act(message)),
    vscode.commands.registerCommand("trynket.server.stop", stopAll),
    { dispose: stopAll },
    // VS Code runs an updated extension only after a reload. So go on with the new
    // one, which is in a folder next to this one.
    vscode.commands.registerCommand("trynket.server.update", async (wanted: string) => {
      const path = join(import.meta.dirname, "..", `trynket.trynket-server-${wanted}`, "main.js");
      if (wanted === version || !existsSync(path)) return;
      const newer: { activate: typeof activate } = await import(/* @vite-ignore */ pathToFileURL(path).href);
      for (const part of parts) part.dispose();
      newer.activate(context);
    }),
  ];
  context.subscriptions.push(...parts);
}

async function act(message: ToServer): Promise<void> {
  const { id } = message;
  try {
    switch (message.do) {
      case "start":
        return start(id, message.spec);
      case "write":
        return void agents.get(id)?.stdin.write(message.text);
      case "stop":
        return void agents.get(id)?.kill();
      case "find":
        return say({ id, answer: findFile(message.file, message.cwd) });
      case "picture": {
        const picture = findPicture(message.file, message.cwd);
        return say({ id, answer: picture && { mimeType: picture.mimeType, data: await readFile(picture.path, "base64") } });
      }
      case "times":
        return say({ id, answer: [...(await readTimes(message.agentId, message.sessionId))] });
    }
  } catch (err) {
    say({ id, failed: err instanceof Error ? err.message : String(err) });
  }
}

function stopAll(): void {
  for (const agent of agents.values()) agent.kill();
}

// ---------------------------------------------------------------- the agent

function start(id: string, { script, command, args = [], env }: AgentSpec): void {
  const all: NodeJS.ProcessEnv = { ...process.env, ...env };
  if (script) {
    all.CLAUDE_CODE_EXECUTABLE ??= findClaude();
    // VS Code's own Node runs it, so the server does not need Node.
    args = [join(import.meta.dirname, "connector.js"), ...args];
    command = process.execPath;
  }
  if (!command) throw new Error("agents.json gives no script or command.");
  const agent = spawn(command, args, { cwd: homedir(), env: all });
  agents.set(id, agent);
  agent.stdout.setEncoding("utf8").on("data", (out: string) => say({ id, out }));
  agent.stderr.setEncoding("utf8").on("data", (err: string) => say({ id, err }));
  agent.stdin.on("error", () => {}); // it stopped; "close" says so
  agent.on("error", (err) => {
    agents.delete(id);
    say({ id, failed: err.message });
  });
  agent.on("close", (exit) => {
    if (agents.delete(id)) say({ id, exit });
  });
}

// The Claude program that is already on the server: from the Claude Code
// extension, or installed by itself.
function findClaude(): string {
  const name = process.platform === "win32" ? "claude.exe" : "claude";
  const extension = vscode.extensions.getExtension("anthropic.claude-code")?.extensionPath;
  const places = [
    ...(extension ? [join(extension, "resources", "native-binary")] : []),
    ...(process.env.PATH ?? "").split(delimiter),
    join(homedir(), ".local", "bin"),
  ];
  const found = places.filter(Boolean).map((dir) => join(dir, name)).find((path) => existsSync(path));
  if (!found) throw new Error("Claude Code is not on this server. Install its extension there in VS Code, and log in once.");
  return found;
}

// ---------------------------------------------------------------- back to trynket

// One at a time, so that they arrive in order. Text that comes in meanwhile is
// sent in one piece.
const waiting: FromServer[] = [];
let sending = false;

function say(message: FromServer): void {
  const last = waiting.at(-1);
  if (last && last.id === message.id && "out" in last && "out" in message) last.out += message.out;
  else waiting.push(message);
  if (!sending) void sendAll();
}

async function sendAll(): Promise<void> {
  sending = true;
  for (let next = waiting.shift(); next; next = waiting.shift()) {
    // It fails when the window is gone; then nobody needs the answer.
    await Promise.resolve(vscode.commands.executeCommand("trynket.fromServer", next)).catch(() => {});
  }
  sending = false;
}
