// What trynket knows while it runs: its settings, the themes, and the chats in the
// list. saveState() writes what the next start needs.

import { app } from "electron";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { checkVersion, installed } from "../chat/agent.ts";
import type { Slot } from "../chat/slots.ts";
import type { AgentChoice, AgentSpec, PastChat, SavedChat, Theme } from "../types.ts";

export const appRoot = app.getAppPath();
export const agents: AgentSpec[] = JSON.parse(readFileSync(join(appRoot, "agents.json"), "utf8"));
// Agents that cannot be used, and why: shown, but cannot be picked. Programs that
// are too old are added by checkVersions, once trynket has started.
export const unavailable = new Map(
  agents.filter((agent) => !installed(agent)).map((agent) => [agent.id, `${agent.name} is not installed. See docs/agents.md in the trynket folder.`]),
);

// Keep the preferred agent selected while checking, with local folders disabled.
const checking = new Set(agents.filter((agent) => agent.minVersion && !unavailable.has(agent.id)));

export function checkVersions(changed: () => void): void {
  for (const agent of checking) void checkVersion(agent).then((problem) => {
    checking.delete(agent);
    if (problem) unavailable.set(agent.id, problem);
    changed();
  });
}

export function localProblem(agent: AgentSpec): string | null {
  return checking.has(agent) ? `Checking ${agent.name} version…` : unavailable.get(agent.id) ?? null;
}

export function agentChoices(): AgentChoice[] {
  const local = lastAgent();
  return agents.map((agent) => ({
    id: agent.id, name: agent.name, problem: localProblem(agent), checking: checking.has(agent),
    lastUsed: agent.id === state.lastAgent, localDefault: agent === local,
  }));
}

export const themes: Theme[] = JSON.parse(readFileSync(join(import.meta.dirname, "themes.json"), "utf8"));

// What is remembered after a restart.
interface SavedState {
  lastAgent?: string; // the most recent agent used to create a chat
  theme?: string;
  size?: number; // of the text, one of SIZES
  iconSize?: number; // the same for the drawing
  cwd?: string;
  panelWidth?: number;
  panelHeight?: number;
  history?: PastChat[];
  chats?: (SavedChat | null)[]; // older versions saved an empty slot as null
  serverKey?: string; // proves to the VS Code extension that this is trynket (see remote.ts)
  restart?: Restart; // only while trynket restarts itself
}

// How it looked before, to come back the same way.
export interface Restart {
  agentId?: string;
  serverId?: string;
  cwd?: string; // an unused chat has no saved session to recover its folder from
  sessionId: string | null; // the chat shown last; null for one nobody has used
  open: boolean;
  focused: boolean; // was the user typing there, or in another app?
}

export const state = loadState();
export const { restart: before } = state;
delete state.restart;

// Every chat in the list has a slot, with a number that is never used again.
export const slots = new Map<number, Slot>();

function statePath(): string {
  return join(app.getPath("userData"), "state.json");
}

function loadState(): SavedState {
  try {
    return JSON.parse(readFileSync(statePath(), "utf8"));
  } catch {
    return {};
  }
}

export function saveState(): void {
  // Keep sessions for temporarily removed adapters without running them under a different one.
  const unavailable = state.chats?.filter((chat) => chat?.agentId && !agents.some((a) => a.id === chat.agentId)) ?? [];
  const current = [...slots.values()].map((slot) => slot.saved);
  state.chats = [...current, ...unavailable].filter((chat) => chat !== null);
  writeFileSync(statePath(), JSON.stringify(state, null, 2));
}

export function serverKey(): string {
  if (!state.serverKey) {
    state.serverKey = randomBytes(24).toString("hex");
    saveState();
  }
  return state.serverKey;
}

export function lastAgent() {
  const ready = agents.filter((agent) => !unavailable.has(agent.id));
  return ready.find((agent) => agent.id === state.lastAgent) ?? ready[0] ?? agents[0];
}

export function defaultCwd(): string {
  return state.cwd ?? homedir();
}

// The last part of a folder's path; the usual folder is mostly your home folder.
export function projectName(folder: string): string {
  return folder === homedir() ? "Home" : (folder.split(/[\\/]/).filter(Boolean).pop() ?? folder);
}

export function currentTheme(): Theme {
  return themes.find((t) => t.key === state.theme) ?? themes[0];
}
