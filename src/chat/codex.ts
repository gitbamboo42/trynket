// What trynket needs to know about Codex itself, like claude.ts for Claude Code.

import { createReadStream, existsSync, readdirSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import type { Times } from "./times.ts";

// The codex program that comes with codex-acp. codex-acp would start it with
// process.execPath as if that were Node, which does not work in Electron, so we
// pass it as CODEX_PATH, codex-acp's own setting for where codex is.
export function codexProgram(appRoot: string): string | undefined {
  try {
    const codex = createRequire(join(appRoot, "node_modules", "@agentclientprotocol", "codex-acp", "package.json"))
      .resolve("@openai/codex/package.json");
    const vendor = join(dirname(createRequire(codex).resolve(`@openai/codex-${process.platform}-${process.arch}/package.json`)), "vendor");
    const file = process.platform === "win32" ? "codex.exe" : "codex";
    return readdirSync(vendor).map((target) => join(vendor, target, "bin", file)).find((path) => existsSync(path));
  } catch {
    return undefined; // codex-acp then looks for codex itself
  }
}

// Codex runs a command through the shell, as /bin/zsh -lc "…", and gives the
// command itself as the title.
export function plainCommand(command: string, title: string | null | undefined): string {
  return title && /^\S*\/(ba|z)?sh -lc /.test(command) ? title : command;
}

// When each message of an old chat was said. Codex keeps each chat in a file,
// sessions/<year>/<month>/<day>/rollout-<time>-<chat id>.jsonl. A message that
// ended has a line "item_completed" with the id the agent gives the message.
export async function readCodexTimes(sessionId: string, folder = process.env.CODEX_HOME || join(homedir(), ".codex")): Promise<Times> {
  const times: Times = new Map();
  try {
    const file = await findChat(sessionId, join(folder, "sessions"));
    if (!file) return times;
    for await (const text of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
      const line = parsed(text);
      const item = line?.type === "event_msg" && line.payload?.type === "item_completed" ? line.payload.item : undefined;
      const at = Date.parse(line?.timestamp ?? "");
      if (item?.id && at) times.set(item.id, at);
    }
  } catch {
    // The chat matters more than its times.
  }
  return times;
}

async function findChat(sessionId: string, sessions: string): Promise<string | null> {
  if (!/^[\w-]+$/.test(sessionId)) return null;
  const file = (await readdir(sessions, { recursive: true })).find((name) => name.endsWith(`-${sessionId}.jsonl`));
  return file ? join(sessions, file) : null;
}

interface Line {
  type?: string;
  timestamp?: string;
  payload?: { type?: string; item?: { id?: string } };
}

function parsed(text: string): Line | null {
  try {
    return JSON.parse(text);
  } catch {
    return null; // a line that is still being written
  }
}
