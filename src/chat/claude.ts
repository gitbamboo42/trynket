// What a chat needs to know about Claude Code itself, so that slots.ts works with any
// agent. For another agent nothing here matches, and its chats still work.
// Two things live elsewhere: the form of its questions (agent.ts) and its hooks (app/listen.ts).

import { createReadStream } from "node:fs";
import { access, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

// Its command that makes a chat shorter.
export const COMPACT = "/compact";

// ---------------------------------------------------------------- notes in an old chat

// Claude Code keeps some notes in a chat as if the user had said them: what was
// open in VS Code, and that the user stopped a reply. A new kind of note goes here.
// (Its summary of a chat that got shorter comes as a "compaction_update", because
// agent.ts tells it that we can show that.)
const IDE_NOTE = /^\s*<(ide_opened_file|ide_selection)>[\s\S]*<\/\1>\s*$/;
const STOPPED = /^\s*\[Request interrupted by user[^\]\n]*\]\s*$/;

export function noteIn(said: string): "hide" | "stopped" | null {
  if (IDE_NOTE.test(said)) return "hide";
  return STOPPED.test(said) ? "stopped" : null;
}

// ---------------------------------------------------------------- facts about a step

// The step that this one belongs to, and whether it is a question to the user.
export function factsOf(meta: Record<string, unknown> | null | undefined): { parent?: string; question: boolean } {
  const { toolName, parentToolUseId } = (meta?.claudeCode ?? {}) as { toolName?: string; parentToolUseId?: string };
  return { parent: parentToolUseId, question: toolName === "AskUserQuestion" };
}

// ---------------------------------------------------------------- times

// When each message of an old chat was said. The agent sends an old chat again
// without its times, but Claude Code keeps them in the chat's own file, also for
// chats from VS Code or a terminal. An agent that keeps no such file gets no times.

// The id the agent gives a message -> its time, in ms.
export type Times = Map<string, number>;

interface Line {
  type?: string;
  uuid?: string;
  timestamp?: string;
  message?: { id?: string };
}

export async function readTimes(sessionId: string, folder = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude")): Promise<Times> {
  const times: Times = new Map();
  try {
    const file = await findChat(sessionId, join(folder, "projects"));
    if (!file) return times;
    for await (const text of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
      const line = parsed(text);
      // The agent names its own messages by message.id, and yours by uuid. A long
      // message is on several lines; the last one says when it was done.
      const id = line?.type === "assistant" ? (line.message?.id ?? line.uuid) : line?.type === "user" ? line.uuid : undefined;
      const at = Date.parse(line?.timestamp ?? "");
      if (id && at) times.set(id, at);
    }
  } catch {
    // The chat matters more than its times.
  }
  return times;
}

// Each folder you worked in has its own folder of chats.
async function findChat(sessionId: string, projects: string): Promise<string | null> {
  if (!/^[\w-]+$/.test(sessionId)) return null;
  for (const project of await readdir(projects)) {
    const file = join(projects, project, `${sessionId}.jsonl`);
    if (await access(file).then(() => true, () => false)) return file;
  }
  return null;
}

function parsed(text: string): Line | null {
  try {
    return JSON.parse(text);
  } catch {
    return null; // a line that is still being written
  }
}
