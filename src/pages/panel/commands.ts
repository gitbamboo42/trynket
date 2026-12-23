import type { Command } from "../../types.ts";

// Include the prefix in the suggestion so picking it inserts exactly what was shown.
export type ListedCommand = Command & { group: string };

export function suggestions(text: string, own: Record<string, string>, commands: Command[], agentName: string): ListedCommand[] {
  if (!/^[/$]\S*$/.test(text)) return [];
  const typed = text.toLowerCase();
  const shown: ListedCommand[] = [];
  for (const [name, description] of Object.entries(own)) {
    if (("/" + name).startsWith(typed)) shown.push({ name: "/" + name, description, group: "trynket" });
  }
  for (const command of commands) {
    // Codex advertises skills as $name. Offer them in the / list and directly under $.
    const skill = command.name.startsWith("$");
    if (!skill && Object.hasOwn(own, command.name.toLowerCase())) continue;
    const name = skill ? command.name : "/" + command.name;
    if (typed === "/" || name.toLowerCase().startsWith(typed)) shown.push({ ...command, name, group: agentName });
  }
  return shown;
}

export function appCommand(message: string, own: Record<string, string>) {
  const match = /^\/(\S+)\s*([\s\S]*)$/.exec(message);
  if (!match) return null;
  const name = match[1].toLowerCase();
  return Object.hasOwn(own, name) ? { name, arg: match[2].trim() } : null;
}
