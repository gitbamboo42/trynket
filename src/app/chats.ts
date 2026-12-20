// The list of chats: adding one, reopening a past one, taking one off. What happens
// in each chat lives in chat/slots.ts.

import { AgentSession } from "../chat/agent.ts";
import { Slot } from "../chat/slots.ts";
import type { PastChat, Project, SavedChat } from "../types.ts";
import { restartWhenQuiet } from "./restart.ts";
import { toolServer } from "./listen.ts";
import { waitForServer } from "./remote.ts";
import { agents, appRoot, defaultCwd, saveState, slots, state } from "./state.ts";
import { closePanel, forgetSlot, notify, openSlot, panel, showChats, toPanel, watching } from "./windows.ts";

export const HISTORY_SIZE = 12; // how many past chats to show

let nextSlot = 1;
for (const saved of state.chats ?? []) if (saved) addSlot(saved);

export function addSlot(saved: SavedChat | null): number {
  const i = nextSlot++;
  const slot = new Slot({
    spec: agents[0],
    appRoot,
    saved,
    defaultCwd,
    watching: () => watching(i),
    tools: () => toolServer,
    machine: waitForServer,
  });
  slots.set(i, slot);
  slot.on("reset", () => {
    toPanel("slot:reset", { slot: i, view: slot.view() });
    showChats();
  });
  slot.on("item", (change) => {
    toPanel("slot:item", { slot: i, ...change });
    showChats();
  });
  slot.on("commands", () => toPanel("slot:commands", { slot: i, commands: slot.commands }));
  slot.on("status", () => {
    toPanel("slot:status", { slot: i, status: slot.status() });
    showChats();
    restartWhenQuiet();
  });
  slot.on("waiting", () => {
    toPanel("slot:waiting", { slot: i, waiting: slot.waiting });
    saveState();
  });
  slot.on("notify", ({ title, body }) => notify(title, body, () => openSlot(i)));
  slot.on("save", saveState);
  return i;
}

// A chat nobody has used yet is as good as a new one.
function emptySlot(): number | undefined {
  return [...slots].find(([, slot]) => slot.title === null && slot.state !== "needs")?.[0];
}

export function newChat({ folder, server }: Pick<Project, "folder" | "server"> = { folder: null, server: null }): void {
  const cwd = folder ?? defaultCwd();
  const i = emptySlot() ?? addSlot(null);
  const slot = slots.get(i)!;
  const { cwd: before, server: serverBefore } = slot.status();
  if (cwd !== before || server?.id !== serverBefore?.id) slot.switchTo(null, cwd, null, server);
  showSlot(i);
}

function showSlot(i: number): void {
  toPanel("slot:reset", { slot: i, view: slots.get(i)!.view() });
  if (watching(i)) panel?.focus(); // the list had the keyboard
  else openSlot(i);
}

// Past chats that are not in the list, newest first. A running agent can tell;
// if there is none here, one starts just for this. A server is only asked while
// a chat runs there.
export async function pastChats(): Promise<PastChat[]> {
  const running = new Map([...slots.values()].filter((slot) => slot.agent).map((slot) => [slot.server?.id, slot]));
  const local = running.get(undefined);
  running.delete(undefined);
  const lists = await Promise.all([
    local ? local.pastChats() : askNewAgent(),
    ...[...running.values()].map((slot) => slot.pastChats().catch(() => [])),
  ]);
  const chats = lists.flat().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const here = new Set([...slots.values()].map((slot) => slot.sessionId));
  return chats.filter((chat) => !here.has(chat.sessionId)).slice(0, HISTORY_SIZE);
}

async function askNewAgent(): Promise<PastChat[]> {
  const agent = new AgentSession(agents[0], appRoot);
  try {
    await agent.connect();
    return await agent.listSessions();
  } finally {
    agent.stop();
  }
}

// Put a past chat back in the list, and open it.
export function reopenChat({ sessionId, cwd, title, server }: PastChat): void {
  const here = [...slots].find(([, slot]) => slot.sessionId === sessionId)?.[0];
  const empty = emptySlot();
  if (here === undefined && empty !== undefined) slots.get(empty)!.switchTo(sessionId, cwd, title, server ?? null);
  showSlot(here ?? empty ?? addSlot({ sessionId, cwd, title, server }));
  saveState();
}

// Take a chat off the list. It can still be found with /history.
export function removeChat(i: number): void {
  const slot = slots.get(i);
  if (slot?.state !== "free") return; // never stop work, or lose a question
  if (watching(i)) closePanel(true); // its chat is gone, so there is nothing to fade out
  slot.removeAllListeners(); // its last words would put it back
  slot.stop();
  slots.delete(i);
  forgetSlot(i);
  saveState();
  showChats();
}
