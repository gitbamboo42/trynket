// The data that travels between the parts of trynket. If one part changes a
// message and another does not follow, `npm run check` says where.

import type { Readable, Writable } from "node:stream";
import type { PlanEntry, SessionUpdate, ToolCallStatus, ToolKind } from "@agentclientprotocol/sdk";

// One entry of agents.json: a Node script (script) or a program (command).
export interface AgentSpec {
  id: string;
  name: string;
  script?: string;
  program?: string; // the agent program the script starts, found like command
  programEnv?: string; // the variable that tells the script where program is
  minVersion?: string; // the oldest version of program (or command) that works
  update?: string; // the command that updates it, for the message when it is too old
  remoteCommand?: string; // run this installed ACP program instead of a local script on a server
  command?: string;
  path?: string[]; // more folders to find command or program in; "~" is the home folder
  args?: string[];
  env?: Record<string, string>;
}

// One entry of app/themes.json. The drawings are pieces of SVG (see scripts/themes.py).
export interface Theme {
  key: string;
  name: string;
  dark: boolean;
  line: string; // the color of cards that need an answer, and of the list's border
  chat: Record<string, string>; // the chat's colors
  tall: string; // runs up the screen's edge
  entrance: Record<SlotState, string>; // what you click, one drawing for each state
  box: { x: number; y: number; size: number }; // the square around the entrance
  sticker: string; // on the chat's top-left corner
  button: { light: string; dark: string; sign: string }; // the fold button in the sticker, and its minus
  border: { color: string; foot: number }; // the line around the chat; along the bottom it ends foot px from the screen's edge
}

// ---------------------------------------------------------------- a chat

// data is in base64.
export interface Image {
  mimeType: string;
  data: string;
  path?: string; // where it is on this computer, if it is a file that stays there
}

// A file or folder the user dropped on the chat.
export interface Dropped {
  path: string;
  folder: boolean;
  server?: string; // the id of the server it is on; none for this computer
}

// Another computer that VS Code is connected to.
export interface Server {
  id: string; // VS Code's name for it, such as "ssh-remote+lab"
  name: string; // for the user, such as "lab"
}

// What is open in the user's editor.
export interface EditorFile {
  server?: string; // the id of the server it is on; none for this computer
  file: string; // "path", "path:10" or "path:10-15" for the selected lines
  text: string; // what is selected, or ""
}

// trynket's tools for the agent: where they are, and the password for them.
export interface ToolServer {
  url: string;
  token: string;
}

export interface Command {
  name: string;
  description: string;
}

// A chat to find again after a restart.
export interface SavedChat {
  agentId?: string; // absent in chats saved before agent selection
  sessionId: string;
  cwd: string;
  server?: Server; // where it is; none for this computer
  title?: string; // for the list, until the chat is open again
  waiting?: Waiting[]; // messages that were not sent yet
  unseen?: boolean; // done, but the user has not looked yet
}

export interface PastChat extends SavedChat {
  title: string;
  updatedAt: string;
}

export type SlotState = "free" | "working" | "needs";

export type Plan = Pick<PlanEntry, "content" | "status">[];

// Something the agent did, for example running a command.
export interface Step {
  toolId: string;
  title: string;
  toolKind: ToolKind;
  status: ToolCallStatus | "stopped";
  command?: string;
  detail: string; // what came out of it
  changes: Change[]; // what it changed in files
  file: string | null; // the file it is about, as "path" or "path:line"
  steps: Step[]; // what a helper agent did
}

// One change to a file. The lines start with "+" (new), "-" (gone) or " " (the
// same); each part is a piece of the file around a change.
export interface Change {
  file: string; // "path" or "path:line"
  added: number;
  removed: number;
  parts: string[][];
  hidden: number; // lines left out because there are too many
  all?: string[][]; // the parts with those lines too, to copy
}

export interface Choice {
  value: string;
  label: string;
  description: string;
}

// Something about the chat the user can choose, such as the model.
export interface Setting {
  id: string;
  kind: string; // "model", "thought_level", "mode" or another one
  name: string;
  value: string;
  choices: Choice[];
}

export interface Question {
  name: string;
  type: string;
  title: string;
  text: string;
  required: boolean;
  multiple: boolean;
  choices: Choice[] | null;
  input: string | null; // the name to give a typed answer, if one is allowed
}

// What the user answered: question or input name -> text, or a list of texts.
export type Answers = Record<string, string | string[]>;

// Everything that can stand in a chat. at: when it was said, in ms, if known.
export type NewItem =
  | { kind: "user"; text: string; at?: number; images?: Image[]; files?: Dropped[]; file?: string } // file: sent along from the editor
  | { kind: "reply"; text: string; at?: number }
  | { kind: "thought"; text: string }
  | { kind: "command"; text: string }
  | { kind: "note"; text: string }
  | { kind: "error"; text: string }
  | ({ kind: "tool" } & Step)
  | { kind: "permission"; pendingId: number; title: string; detail: string; changes: Change[]; options: PermissionChoice[]; answer: string | null }
  | { kind: "question"; pendingId: number; title: string; questions: Question[]; answer: string | null }
  | { kind: "themes"; current: string; choices: Pick<Theme, "key" | "name">[]; answer: string | null }
  | { kind: "history"; chats: PastChat[] };

export interface PermissionChoice {
  optionId: string;
  name: string;
  reject: boolean;
}

export type Item = NewItem & { id: number };
export type ItemOf<K extends Item["kind"]> = Extract<Item, { kind: K }>;

export interface Status {
  cwd: string;
  server: Server | null; // where the agent runs; null for this computer
  busy: boolean; // a reply is on its way
  thinking: boolean; // ... and the agent shows nothing right now
  plan: Plan;
  settings: Setting[];
  full: number | null; // how full the agent's memory is: 0 is empty, 1 is full; null if not known yet
}

// A message typed while the agent was busy.
export interface Waiting {
  id: number;
  text: string;
  images: Image[];
  files: Dropped[];
  editor: EditorFile | null;
}

// Everything the panel needs to draw a chat.
export interface View extends Status {
  chatKey: number; // changes when a different chat takes over the same slot
  agentName: string;
  items: Item[];
  commands: Command[];
  waiting: Waiting[];
}

// before: the id of the item it comes before, or null for the end.
export interface ItemChange {
  item: Item;
  before: number | null;
}

export interface Note {
  title: string;
  body: string;
}

// ---------------------------------------------------------------- events

// From a slot (chat/slots.ts) to the list of chats (app/chats.ts).
export interface SlotEvents {
  reset: []; // the whole chat changed; draw view() again
  item: [ItemChange]; // one item is new or changed
  status: []; // busy, the to-do list, a setting or the slot's state changed
  waiting: []; // the messages that wait for their turn changed
  commands: []; // the agent's own / commands changed
  notify: [Note]; // something needs the user
  save: []; // the chat to remember after a restart changed
}

// From the agent (agent.ts) to its slot.
export interface AgentEvents {
  update: [SessionUpdate]; // text, a tool call, ...; also the history of a reopened chat
  permission: [PermissionAsked]; // answer with respond()
  question: [QuestionAsked]; // answer with reply()
  "turn-end": [{ stopReason: string }];
  error: [{ message: string }];
  exit: [{ code: number | null; stderr: string }]; // the agent program stopped
}

export interface PermissionAsked {
  id: number;
  toolCallId: string;
  title: string | null;
  detail: string;
  changes: Change[];
  options: PermissionChoice[];
}

export interface QuestionAsked {
  id: number;
  title: string;
  questions: Question[];
}

// ---------------------------------------------------------------- trynket <-> a server

// To src/remote/main.ts. id: of the agent, or of the question. Never used again, also
// not after a restart: the agent from before may still be stopping then.
export type ToServer = { id: string } & (
  | { do: "start"; spec: AgentSpec }
  | { do: "write"; text: string }
  | { do: "stop" }
  | { do: "find" | "picture"; file: string; cwd: string }
  | { do: "times"; agentId: string; sessionId: string }
);

// And back.
export type FromServer = { id: string } & (
  | { out: string } // from the agent
  | { err: string }
  | { exit: number | null }
  | { answer: unknown }
  | { failed: string }
);

// The agent program, here or on a server.
export interface AgentProcess {
  stdin: Writable;
  stdout: Readable;
  stderr: Readable;
  on(event: "error", listener: (err: NodeJS.ErrnoException) => void): unknown;
  on(event: "exit", listener: (code: number | null) => void): unknown;
  kill(): unknown;
}

// What a chat needs from the server it is on.
export interface Machine {
  start(spec: AgentSpec): AgentProcess;
  times(agentId: string, sessionId: string): Promise<Map<string, number>>;
}

// Where a new chat can start: a folder that is open in VS Code, or the usual one.
export interface Project {
  name: string;
  folder: string | null; // null: a window on a server without a folder; VS Code does not say which server
  server: Server | null; // null for this computer
}

// ---------------------------------------------------------------- pages <-> main process

export interface PanelInit {
  open: boolean; // not folded
  theme: Theme;
  active: number | null;
  slots: { slot: number; view: View }[];
  commands: Record<string, string>; // trynket's own: name -> description
  editor: EditorLabel | null;
  height: number; // how tall the chat can get: 1 is the whole screen
  width: number;
  normal: number;
  min: number;
  strip: Strip;
}

// The space for the tall drawing, at the right edge of the screen.
export interface Strip {
  width: number;
  scale: number; // how large the drawing is, for the chat's page: 1 is 30 px wide
}

// What the input box shows of an EditorFile.
export interface EditorLabel {
  file: string;
  server?: string;
  selected: boolean;
}

// A chat as the list in the corner shows it.
export interface ListedChat {
  slot: number;
  title: string | null; // what it is about; null for an empty one
  where: string; // its project, and the server that is on
  state: SlotState;
  open: boolean; // the panel shows it now
}

// In percent.
export interface Sizes {
  text: number;
  icon: number;
}

export type Menu = "chats" | "settings";

export type AgentChoice = Pick<AgentSpec, "id" | "name"> & {
  problem: string | null; // why this agent cannot start locally
  checking: boolean;
  lastUsed: boolean;
  localDefault: boolean;
};

export interface SceneInit {
  agents: AgentChoice[];
  theme: Theme;
  themes: Theme[];
  chats: ListedChat[];
  projects: Project[];
  size: Sizes;
  sizes: number[]; // all that each can be
}

// Questions a page asks the main process.
export interface Asks {
  "panel:init": PanelInit;
  "scene:init": SceneInit;
  "scene:past": PastChat[]; // without the ones in the list
  "scene:install-vscode": string | null; // error message, or null on success
}

export interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Messages from a page to the main process.
export interface ToMain {
  "panel:interactive": boolean;
  "panel:collapse": void;
  "panel:folded": void; // the motion is over, so the window can go
  "panel:send": { slot: number; text: string; images: Image[]; files: Dropped[]; withFile: boolean }; // withFile: and the file open in the editor
  "panel:focus": void; // something was dropped here, so the user goes on here
  "panel:cancel": number;
  "panel:take-back": { slot: number; id: number }; // a message that still waits
  "panel:setting": { slot: number; id: string; value: string };
  "panel:release": number; // make the chat shorter
  "panel:menu": { menu: Menu; above: number }; // show the list, this many px above the bottom of the page
  "panel:permission": { slot: number; id: number; optionId: string };
  "panel:reply": { slot: number; id: number; answers: Answers | null };
  "panel:load": { slot: number } & SavedChat;
  "panel:command": { slot: number; name: string; arg: string };
  "panel:set-width": number;
  "panel:set-height": number;
  "panel:place": Place; // where the chat is in its window; the frosted glass goes behind it
  "panel:open-file": { slot: number; file: string }; // a path, maybe with a line
  "panel:open-picture": { slot: number; file: string };
  "panel:copy": string;
  "panel:copy-picture": Uint8Array<ArrayBuffer>; // a PNG
  "theme:set": { slot: number; id: number; key: string };
  "scene:interactive": boolean;
  "scene:click": void; // on the entrance
  "scene:list-open": Menu | null;
  "scene:back": void; // the list closed: the keyboard goes back to the chat
  "scene:quit": void;
  "scene:open": number; // a chat in the list
  "scene:new": Project & { agentId: string };
  "scene:remove": number; // take a chat off the list
  "scene:reopen": PastChat;
  "scene:theme": string; // keep this one
  "scene:size": { what: keyof Sizes; step: number }; // 1 is larger, -1 smaller
}

// Messages from the main process to a page.
export interface ToPage {
  "slot:reset": { slot: number; view: View };
  "slot:item": { slot: number } & ItemChange;
  "slot:status": { slot: number; status: Status };
  "slot:commands": { slot: number; commands: Command[] };
  "slot:waiting": { slot: number; waiting: Waiting[] };
  "slot:gone": number;
  "panel:show-slot": number;
  "panel:open": { open: boolean; atOnce: boolean }; // unfold or fold; atOnce: without the motion
  "panel:mouse": { x: number; y: number }; // where it is on the page (see followMouse in windows.ts)
  "panel:theme": Theme;
  "panel:strip": Strip;
  "panel:menu": Menu | null; // the list is open
  "panel:editor": EditorLabel | null;
  "scene:theme": Theme;
  "scene:chats": ListedChat[];
  "scene:projects": Project[];
  "scene:agents": AgentChoice[];
  "scene:list": { page: Menu | "new"; agents: AgentChoice[]; above: number | null }; // show the list, above: this many px from the bottom of the screen, or null for next to the entrance
  "scene:size": Sizes;
}

// What preload.cjs gives to the pages, as window.trynket.
export interface Bridge {
  send<C extends keyof ToMain>(channel: C, ...payload: ToMain[C] extends void ? [] : [ToMain[C]]): void;
  invoke<C extends keyof Asks>(channel: C): Promise<Asks[C]>;
  on<C extends keyof ToPage>(channel: C, handler: (payload: ToPage[C]) => void): void;
  pathOf(file: File): string; // "" if it is not from the disk
}

declare global {
  interface Window {
    trynket: Bridge;
  }
}
