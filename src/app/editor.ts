// What the user has open in their editor: the file, and the folder of each window, as the extension (vscode/) reports it.
// The note that tells the agent about it is in chat/notes.ts.

import type { EditorFile, Project } from "../types.ts";
import { toServer } from "./remote.ts";

const GONE = 15_000; // ms without news after which an editor window counts as closed
const TEXT_SIZE = 20_000; // how much selected text to send along, in characters

interface Window {
  since: number; // when the user last did something there
  heard: number;
  open: EditorFile | null;
  project: Omit<Project, "name"> | null;
}

export class Editors {
  private readonly windows = new Map<string, Window>();

  // News from a window. Anything on this machine can send it, so check it all.
  hear(news: Record<string, unknown>, now = Date.now()): void {
    const { window, since } = news;
    if (typeof window !== "string" || typeof since !== "number") return;
    this.windows.set(window, { since, heard: now, open: toEditorFile(news), project: toProject(news) });
  }

  // The file in the window that was used last.
  current(now = Date.now()): EditorFile | null {
    return this.byUse(now)[0]?.open ?? null;
  }

  // The folders of all windows, each once. The one used last comes first.
  projects(now = Date.now()): Omit<Project, "name">[] {
    const all = this.byUse(now).flatMap(({ project }) => (project ? [project] : []));
    const same = (a: Omit<Project, "name">, b: Omit<Project, "name">) => a.folder === b.folder && a.server?.id === b.server?.id;
    return all.filter((project, i) => all.findIndex((other) => same(other, project)) === i);
  }

  private byUse(now: number): Window[] {
    for (const [id, window] of this.windows) if (now - window.heard > GONE) this.windows.delete(id);
    return [...this.windows.values()].sort((a, b) => b.since - a.since);
  }
}

function toEditorFile({ server, path, from, to, text }: Record<string, unknown>): EditorFile | null {
  if (typeof path !== "string" || !path || /[\r\n]/.test(path)) return null;
  const lines = Number.isInteger(from) && Number.isInteger(to) ? (from === to ? `:${from}` : `:${from}-${to}`) : "";
  const where = toServer(server) ? { server: server as string } : {};
  return { ...where, file: path + lines, text: typeof text === "string" ? text.slice(0, TEXT_SIZE) : "" };
}

function toProject({ folder, folderServer, remote }: Record<string, unknown>): Omit<Project, "name"> | null {
  if (typeof folder !== "string" || !folder || /[\r\n]/.test(folder)) return remote ? { folder: null, server: null } : null;
  const server = toServer(folderServer);
  return remote && !server ? null : { folder, server };
}
