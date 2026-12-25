import type { AgentChoice, Project } from "../../types.ts";

// Without a local chat, /ide is out of reach. A server window without a
// folder already has the extension and just needs a folder opened in it.
export function offerSetup(agents: AgentChoice[], projects: Project[]): boolean {
  return agents.every((agent) => !agent.checking && agent.problem !== null)
    && projects.every((project) => !project.server && project.folder !== null);
}

// A remembered or tentative choice may only work on a server. Fall back to a
// local agent while no server folder is open, without losing that preference.
export function selectedAgent(agents: AgentChoice[], selected: string | null, servers: boolean): AgentChoice {
  const choice = agents.find((agent) => selected === null ? agent.lastUsed : agent.id === selected);
  if (choice && (servers || !choice.problem)) return choice;
  return agents.find((agent) => agent.localDefault)!;
}
