// The list of chats: adding one, reopening a past one, taking one off. What happens
// in each chat lives in chat/slots.ts.

import { AgentSession } from "../chat/agent.ts";
import { pastSessions } from "../chat/history.ts";
import { Slot } from "../chat/slots.ts";
import type { AgentSpec, PastChat, Project, SavedChat } from "../types.ts";
import { restartWhenQuiet } from "./restart.ts";
import { toolServer } from "./listen.ts";
import { waitForServer } from "./remote.ts";
import { agents, appRoot, defaultCwd, lastAgent, localProblem, saveState, slots, state, unavailable } from "./state.ts";
import { closePanel, forgetSlot, notify, openSlot, panel, showChats, showList, toPanel, watching } from "./windows.ts";

export const HISTORY_SIZE = 12; // how many past chats to show

let nextSlot = 1;
for (const saved of state.chats ?? []) {
  if (saved && (!saved.agentId || agents.some((a) => a.id === saved.agentId))) addSlot(saved);
}

export function addSlot(saved: SavedChat | null, agentId = saved?.agentId): number {
  // Before agent selection, every saved session belonged to the first configured agent.
  const spec = agentId ? agents.find((a) => a.id === agentId) : saved ? agents[0] : lastAgent();
  if (!spec) throw new Error(`Unknown agent: ${agentId}`);
  const i = nextSlot++;
  const slot = new Slot({
    spec,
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
function emptySlot(agentId: string): number | undefined {
  return [...slots].find(([, slot]) => slot.spec.id === agentId && slot.title === null && slot.state === "free")?.[0];
}

export function newChat(
  { folder, server, agentId = lastAgent().id }: Pick<Project, "folder" | "server"> & { agentId?: string } = { folder: null, server: null },
): void {
  const agent = agents.find((agent) => agent.id === agentId);
  if (!agent) return;
  if (!server && localProblem(agent)) return showList("new");
  const cwd = folder ?? defaultCwd();
  const i = emptySlot(agentId) ?? addSlot(null, agentId);
  const slot = slots.get(i)!;
  const { cwd: before, server: serverBefore } = slot.status();
  if (cwd !== before || server?.id !== serverBefore?.id) slot.switchTo(null, cwd, null, server);
  state.lastAgent = agentId;
  saveState();
  showSlot(i);
}

function showSlot(i: number): void {
  toPanel("slot:reset", { slot: i, view: slots.get(i)!.view() });
  if (watching(i)) panel?.focus(); // the list had the keyboard
  else openSlot(i);
}

// Ask each local adapter and each connected server once. Other providers can
// still show their history if one isn't signed in or has gone offline.
export async function pastChats(): Promise<PastChat[]> {
  const sources = new Map<string, () => Promise<PastChat[]>>();
  const source = (spec: AgentSpec, serverId?: string) => JSON.stringify([spec.id, serverId]);
  for (const spec of agents) if (!unavailable.has(spec.id)) sources.set(source(spec), () => askNewAgent(spec));
  for (const slot of slots.values()) {
    if (slot.agent) sources.set(source(slot.spec, slot.server?.id), () => slot.pastChats());
  }
  const lists = await Promise.allSettled([...sources.values()].map((ask) => ask()));
  const chats = lists.flatMap((list) => list.status === "fulfilled" ? list.value : []);
  const archived = state.history ?? [];
  if (lists.every((list) => list.status === "rejected") && !archived.length) throw new Error("No agent could load history.");

  const open = [...slots.values()].map((slot) => slot.saved).filter((chat) => chat !== null);
  return pastSessions(agents, [...chats, ...archived], open).slice(0, HISTORY_SIZE);
}

async function askNewAgent(spec: AgentSpec): Promise<PastChat[]> {
  const agent = new AgentSession(spec, appRoot);
  try {
    await agent.connect();
    return await agent.listSessions();
  } finally {
    agent.stop();
  }
}

// Put a past chat back in the list, and open it without changing the last agent.
export function reopenChat({ agentId, sessionId, cwd, title, server }: PastChat): void {
  if (!agentId || !agents.some((a) => a.id === agentId)) return;
  const here = [...slots].find(([, slot]) => slot.sessionId === sessionId && slot.spec.id === agentId && slot.server?.id === server?.id)?.[0];
  const empty = emptySlot(agentId);
  if (here === undefined && empty !== undefined) slots.get(empty)!.switchTo(sessionId, cwd, title, server ?? null);
  showSlot(here ?? empty ?? addSlot({ agentId, sessionId, cwd, title, server }));
  state.history = state.history?.filter((chat) => chat.agentId !== agentId || chat.sessionId !== sessionId || chat.server?.id !== server?.id);
  saveState();
}

// Take a chat off the list. It can still be found with /history.
export function removeChat(i: number): void {
  const slot = slots.get(i);
  if (slot?.state !== "free") return; // never stop work, or lose a question
  if (watching(i)) closePanel(true); // its chat is gone, so there is nothing to fade out
  // Keep remote chats in History after the last agent on that server stops.
  const saved = slot.saved;
  if (saved?.server) {
    const { agentId, sessionId, server, cwd } = saved;
    const entry = { agentId, sessionId, server, cwd, title: slot.title ?? "Untitled chat", updatedAt: new Date().toISOString() };
    state.history = [entry, ...(state.history ?? [])].slice(0, HISTORY_SIZE);
  }
  slot.removeAllListeners(); // its last words would put it back
  slot.stop();
  slots.delete(i);
  forgetSlot(i);
  saveState();
  showChats();
}
