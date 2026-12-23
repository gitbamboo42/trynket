// A session ID belongs to one agent on one machine.
import type { AgentSpec, PastChat, SavedChat } from "../types.ts";

export function pastSessions(agents: AgentSpec[], history: PastChat[], open: SavedChat[]): PastChat[] {
  const bySession = new Map<string, PastChat>();
  const key = (chat: SavedChat) => JSON.stringify([chat.agentId, chat.server?.id, chat.sessionId]);
  for (const chat of history) {
    if (agents.some((agent) => agent.id === chat.agentId)) bySession.set(key(chat), chat);
  }
  for (const chat of open) bySession.delete(key(chat));
  return [...bySession.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
