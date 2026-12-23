// The chat on the screen, before and after trynket restarts itself. Nothing here
// needs Electron, so the tests can use it.

import type { Slot } from "../chat/slots.ts";
import { toServer } from "./remote.ts";
import type { Restart } from "./state.ts";

// What to remember about the chat shown last.
export function remember(slot: Slot | undefined): Pick<Restart, "agentId" | "serverId" | "cwd" | "sessionId"> {
  return { agentId: slot?.spec.id, serverId: slot?.server?.id, cwd: slot?.status().cwd, sessionId: slot?.saved?.sessionId ?? null };
}

// The number of the slot with that chat; a new slot if nobody had used the chat.
// undefined if its server is not known any more.
export function findAgain(
  { agentId, serverId, cwd, sessionId }: Omit<Restart, "open" | "focused">,
  slots: Map<number, Slot>,
  addSlot: (saved: null, agentId?: string) => number,
): number | undefined {
  const here = [...slots].find(([, slot]) => sessionId && slot.sessionId === sessionId
    && (!agentId || (slot.spec.id === agentId && slot.server?.id === serverId)))?.[0];
  if (here !== undefined) return here;
  // A new chat can already have a folder on a server. Never reopen it locally.
  const server = toServer(serverId);
  if (serverId && (!server || !cwd)) return undefined;
  const i = addSlot(null, agentId);
  if (cwd) slots.get(i)!.switchTo(sessionId, cwd, null, server);
  return i;
}
