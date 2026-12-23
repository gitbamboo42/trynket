// Messages from other programs: Claude Code's hooks (see docs/notifications.md), the VS Code
// extension (vscode/), and the agents, which use trynket's tools (tools.ts).

import { randomBytes } from "node:crypto";
import { createServer, type ServerResponse } from "node:http";
import type { Socket } from "node:net";
import { basename } from "node:path";
import { INSTRUCTIONS } from "../chat/agent.ts";
import type { EditorFile, EditorLabel, Project, ToolServer } from "../types.ts";
import { Editors } from "./editor.ts";
import { askRestart, build } from "./restart.ts";
import { windowConnects } from "./remote.ts";
import { appRoot, defaultCwd, projectName, serverKey, slots } from "./state.ts";
import { answerTools, type Tool } from "./tools.ts";
import { installVsCodeSupport } from "./vscode.ts";
import { notify, openSlot, showProjects, toPanel, watching } from "./windows.ts";

const PORT = 47321; // also in vscode/extension.js

const editors = new Editors();
export let editorFile: EditorFile | null = null; // open in the editor now
export let toolServer: ToolServer | null = null; // null until the server listens

// Only listens on this machine.
//   /hook    Claude Code sessions started elsewhere (VS Code, a terminal). If that
//            chat is in the list, it needs you; otherwise a system notification
//            says so.
//   /editor  the VS Code extension: which file is open
//   /server  the VS Code extension, in a window with a folder on a server; it stays
//            connected (see remote.ts)
//   /tools   trynket's tools, for the agents it started; they know the token
// ready: called when it listens, or when it cannot.
export function startServer(ready: () => void): void {
  const token = randomBytes(24).toString("hex");
  const server = createServer((req, res) => {
    // Browsers always name the page a POST comes from; web pages may not use this.
    const known = ["/hook", "/editor", "/tools"].includes(req.url ?? "");
    if (!known || req.headers.origin) return void res.writeHead(404).end();
    if (req.method !== "POST") return void res.writeHead(405).end();
    if (req.url === "/tools" && req.headers.authorization !== `Bearer ${token}`) return void res.writeHead(401).end();
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 200_000) req.destroy();
    });
    req.on("end", () => {
      if (req.url === "/tools") return void toolsAsked(body, res);
      res.writeHead(204).end();
      if (req.url === "/hook") return hookReceived(body);
      editors.hear(parsed(body) ?? {});
      checkEditor();
    });
  });
  server.on("upgrade", (req, socket) => windowConnects(req, socket as Socket, serverKey()));
  server.on("error", (err) => {
    console.error(`Server not started: ${err.message}`);
    ready();
  });
  server.listen(PORT, "127.0.0.1", () => {
    toolServer = { url: `http://127.0.0.1:${PORT}/tools`, token };
    ready();
  });
  setInterval(checkEditor, 5000);
}

function parsed(body: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(body);
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- the editor

export function editorLabel(): EditorLabel | null {
  return editorFile && { file: editorFile.file, server: editorFile.server, selected: editorFile.text !== "" };
}

// After news from an editor, and now and then, because a closed one sends none.
function checkEditor(): void {
  const before = JSON.stringify(editorLabel());
  editorFile = editors.current();
  if (JSON.stringify(editorLabel()) !== before) toPanel("panel:editor", editorLabel());
  showProjects(projects());
}

// Where a new chat can start: the folders open in VS Code, and the usual one.
export function projects(): Project[] {
  const byUse = editors.projects();
  const open = [...byUse.filter((each) => each.folder !== null), ...byUse.filter((each) => each.folder === null)].map((project) => ({ ...project, name: project.folder === null ? "" : projectName(project.folder) }));
  const usual = { name: projectName(defaultCwd()), folder: defaultCwd(), server: null };
  return [...open.filter(({ folder, server }) => server || folder !== usual.folder), usual];
}

// ---------------------------------------------------------------- other Claude Code sessions

function hookReceived(body: string): void {
  const input = parsed(body); // not JSON still counts as a "done" ping
  // Anything on this machine can send here, so trust no field to be text.
  const field = (name: string): string => {
    const value = input?.[name];
    return typeof value === "string" ? value : "";
  };

  const sessionId = field("session_id");
  const [i, slot] = [...slots].find(([, s]) => !s.server && s.spec.id !== "codex" && s.sessionId && s.sessionId === sessionId) ?? [];
  // A chat trynket runs itself already reports through its agent.
  if (slot?.agent) return;
  const title = field("hook_event_name") === "Notification" ? "Claude Code needs you" : "Claude Code is done";
  const where = basename(field("cwd")) || "Claude Code";
  if (slot && i !== undefined) {
    slot.finishedOutside();
    if (!watching(i)) notify(title, where, () => openSlot(i));
  } else {
    notify(title, field("message") || where);
  }
}

// ---------------------------------------------------------------- trynket's tools for the agents

const TOOLS: Tool[] = [
  {
    name: "install_vscode_support",
    description:
      "Connects trynket, the app this chat runs in, to VS Code: installs trynket's own VS Code extension, so the file and "
      + "lines the user has open in VS Code go along with their messages. Use it only when the user asks for VS Code (or IDE) "
      + "support in trynket. They can also type /ide.",
    run: () => installVsCodeSupport(appRoot, serverKey()),
  },
  {
    name: "restart_trynket",
    description:
      "Restarts trynket, the app this chat runs in, with the newest version of its own code. It checks and builds the code "
      + "first, and tells you what is wrong if it cannot. Use it only when the user asks to restart trynket. Never quit or "
      + "start trynket yourself (npm start): you run inside it, so that would stop you in the middle of your work.",
    run: restartForAgent,
  },
];

async function toolsAsked(body: string, res: ServerResponse): Promise<void> {
  const answer = await answerTools(parsed(body) ?? {}, TOOLS, INSTRUCTIONS);
  if (answer) res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(answer));
  else res.writeHead(202).end();
}

async function restartForAgent(): Promise<string> {
  const problem = await build();
  if (problem) throw new Error(`Not restarted. The code has a mistake:\n${problem}`);
  const asking = [...slots.values()].find((slot) => slot.busy);
  if (!asking) throw new Error("Not restarted: the chat was stopped.");
  askRestart(asking);
  return "The code is fine. trynket restarts when no agent is working any more, so finish your reply now. This chat comes back after it.";
}
