// One slot holds one chat, and is the single place that knows everything about it. It
// holds the messages, what the agent is doing, the approvals it waits for, and
// the agent program itself. The panel and the scene only draw what is here, so
// a crashed window loses nothing.
//
// Its events (SlotEvents) and the items of a chat (Item) are in types.ts.

import { EventEmitter } from "node:events";
import { basename } from "node:path";
import type { CompactionUpdate, SessionUpdate, ToolCall, ToolCallUpdate } from "@agentclientprotocol/sdk";
import { AgentSession, asPrinted, changesOf, DETAIL_SIZE, printedOf, textOf, toSettings } from "./agent.ts";
import { isQuestion } from "./antigravity.ts";
import { factsOf, noteIn } from "./claude.ts";
import { plainCommand } from "./codex.ts";
import { readTimes, type Times } from "./times.ts";
import { droppedNote, editorNote, ownFile, splitDropped, splitNote } from "./notes.ts";
import type {
  AgentEvents, AgentSpec, Answers, Command, Dropped, EditorFile, Image, Item, ItemOf, Machine, NewItem, PastChat, PermissionAsked, Plan, QuestionAsked,
  SavedChat, Server, Setting, SlotEvents, SlotState, Status, Step, ToolServer, View, Waiting,
} from "../types.ts";

const COMPACT = "/compact";
const PRINTED_KINDS = new Set(["execute", "read"]); // steps whose output is shown as printed

interface SlotOptions {
  spec: AgentSpec;
  appRoot: string;
  saved: SavedChat | null | undefined; // the chat from the last run
  defaultCwd: () => string; // the folder new chats start in
  watching: () => boolean; // is the user looking at this chat right now?
  tools?: () => ToolServer | null; // trynket's tools for the agent
  machine?: (server: Server) => Promise<Machine>; // the way to a server
}

// The messages that streamed text can be added to.
type TextItem = ItemOf<"user" | "reply" | "thought">;

export class Slot extends EventEmitter<SlotEvents> {
  agent: AgentSession | null = null; // the running agent program
  starting: Promise<void> | null = null; // while it starts and opens the chat

  // The chat. setChat() starts these over.
  private chatKey = 0;
  sessionId: string | null = null;
  cwd: string | null = null;
  server: Server | null = null; // where the agent and its files are; null for this computer
  items: Item[] = [];
  commands: Command[] = [];
  loading = false; // the agent is replaying an old chat
  private opening = false; // an old chat is on its way, and there is nothing to show yet
  busy = false; // a reply is on its way
  private thinking = false; // ... and the agent shows nothing right now
  private plan: Plan = []; // the agent's to-do list
  private settings: Setting[] = []; // the model, the permission mode, ...
  private full: number | null = null; // how full the agent's memory is, 0 to 1
  private releasing = false; // it was full, and we already asked the agent to make the chat shorter
  waiting: Waiting[] = []; // typed while the agent was busy; sent one by one
  // Has anything been said? The agent only keeps chats that were used, so an
  // unused one is never saved or reopened.
  private used = false;
  private named: string | null = null; // the chat's title, from the agent
  private lastTitle: string | null = null; // the title it had before the restart
  private open: TextItem | null = null; // the message that streamed text is being added to
  private replayAt = 0; // where the next replayed item goes
  private times: Times = new Map(); // when the replayed messages were said
  private yours = 0; // how many of your messages were replayed
  private queued: Omit<Waiting, "id"> | null = null; // waits for the agent to be ready
  // By tool call id. item is where it shows; printed is what a command printed so far.
  private readonly steps = new Map<string, { step: Step; item: Item; printed?: string }>();
  private unseen = false; // finished while the user was looking elsewhere
  private failed = false; // hit an error the user has not seen yet

  readonly spec: AgentSpec;
  private readonly appRoot: string;
  private readonly defaultCwd: () => string;
  private readonly watching: () => boolean;
  private readonly tools: () => ToolServer | null;
  private readonly machine: SlotOptions["machine"];
  private nextId = 1;

  constructor({ spec, appRoot, saved, defaultCwd, watching, tools = () => null, machine }: SlotOptions) {
    super();
    this.spec = spec;
    this.appRoot = appRoot;
    this.defaultCwd = defaultCwd;
    this.watching = watching;
    this.tools = tools;
    this.machine = machine;
    this.setChat(saved?.sessionId ?? null, saved?.cwd ?? null, saved?.server ?? null);
    this.lastTitle = saved?.title ?? null;
    this.unseen = saved?.unseen ?? false;
    this.waiting = (saved?.waiting ?? []).map((message) => ({ ...message, files: message.files ?? [], id: this.nextId++ }));
  }

  // Forget the chat held now and hold this one. sessionId null means a new chat.
  private setChat(sessionId: string | null, cwd: string | null, server: Server | null): void {
    this.chatKey++;
    this.sessionId = sessionId;
    this.cwd = cwd;
    this.server = server;
    this.used = sessionId !== null;
    this.named = null;
    this.lastTitle = null;
    this.items = [];
    this.commands = [];
    this.open = null;
    this.loading = false;
    this.opening = false;
    this.replayAt = 0;
    this.queued = null;
    this.busy = false;
    this.thinking = false;
    this.plan = [];
    this.settings = [];
    this.full = null;
    this.releasing = false;
    this.waiting = [];
    this.steps.clear();
    this.unseen = false;
    this.failed = false;
  }

  get state(): SlotState {
    if (this.agent?.waiting || this.unseen || this.failed) return "needs";
    if (this.busy || this.starting) return "working";
    return "free";
  }

  // What the chat is about, for the list: the agent's title for it, or else the
  // first thing the user said. null for a chat with nothing in it yet.
  get title(): string | null {
    if (this.named ?? this.lastTitle) return this.named ?? this.lastTitle;
    const first = this.items.find((item) => item.kind === "user" && item.text.trim());
    if (first?.kind === "user") return shorten(first.text);
    return this.used && this.cwd ? `A chat in ${basename(this.cwd)}` : null;
  }

  // What to remember after a restart.
  get saved(): SavedChat | null {
    if (!this.used || !this.sessionId || !this.cwd) return null;
    const { sessionId, cwd, server, title, waiting, unseen } = this;
    return { agentId: this.spec.id, sessionId, cwd, ...(server && { server }), ...(title && { title }), ...(waiting.length > 0 && { waiting }), ...(unseen && { unseen }) };
  }

  status(): Status {
    return {
      cwd: this.cwd ?? this.defaultCwd(),
      server: this.server,
      busy: this.busy,
      thinking: this.thinking || this.opening,
      plan: this.plan,
      settings: this.settings,
      full: this.full,
    };
  }

  // Everything the panel needs to draw this chat.
  view(): View {
    return { chatKey: this.chatKey, agentName: this.spec.name, ...this.status(), items: this.items, commands: this.commands, waiting: this.waiting };
  }

  // ---------------------------------------------------------------- items

  // Add an item at the end.
  add(item: NewItem): Item {
    return this.insert(item, this.items.length);
  }

  private insert(item: NewItem, at: number): Item {
    const added: Item = { id: this.nextId++, ...item };
    this.items.splice(at, 0, added);
    this.emitItem(added);
    return added;
  }

  update<T extends Item>(item: T, changes: Partial<T>): void {
    Object.assign(item, changes);
    this.emitItem(item);
  }

  private emitItem(item: Item): void {
    const at = this.items.indexOf(item);
    if (this.loading && at < this.replayAt) return; // the replayed part shows when it is complete
    const next = this.items[at + 1];
    this.emit("item", { item, before: next?.id ?? null });
  }

  find(id: number): Item | undefined {
    return this.items.find((item) => item.id === id);
  }

  // Streamed text: goes on in the open message, or starts a new one. Replayed
  // messages stay above anything the user typed while the chat was loading.
  private addText(kind: TextItem["kind"], text: string, messageId?: string | null): TextItem {
    const at = this.loading ? this.times.get(messageId ?? "") : Date.now();
    const time = kind !== "thought" && at ? { at } : {};
    if (this.open?.kind === kind) this.update(this.open, { text: this.open.text + text, ...time });
    else this.open = this.put({ kind, text, ...time }) as TextItem;
    return this.open;
  }

  // Add an item that comes from the agent: at the end, or in the replayed part.
  private put(item: NewItem): Item {
    return this.insert(item, this.loading ? this.replayAt++ : this.items.length);
  }

  // ---------------------------------------------------------------- what the user does

  // The user opened this chat. Warm up the agent, so the first reply comes sooner.
  look(): void {
    if (this.unseen) {
      this.unseen = false;
      this.emit("save");
    }
    this.failed = false;
    this.emit("status");
    this.ensure().catch(() => {}); // the error is already in the chat
  }

  // Send a message, now or when the agent is done with the one before. With no
  // text, only go on with the messages that still wait (after an error).
  // editor: the file to send along. A / command would take it for its own text.
  // files: dropped on the chat.
  send(text: string, images: Image[] = [], editor: EditorFile | null = null, files: Dropped[] = []): void {
    editor = text.startsWith("/") ? null : ownFile(editor, this.cwd ?? this.defaultCwd(), this.server);
    files = files.filter((file) => file.server === this.server?.id);
    if (text || images.length || files.length) this.waiting = [...this.waiting, { id: this.nextId++, text, images, files, editor }];
    this.sendNext();
    this.emit("waiting");
  }

  // Remove a message that still waits.
  takeBack(id: number): void {
    this.waiting = this.waiting.filter((message) => message.id !== id);
    this.emit("waiting");
  }

  private sendNext(): void {
    if (this.busy || !this.waiting.length) return;
    // Only ask for compaction if this session advertised it, and only once.
    if (this.full !== null && this.full >= 1 && this.canRelease && !this.releasing) {
      this.releasing = true;
      if (this.waiting[0].text !== COMPACT) return this.say({ text: COMPACT, images: [], files: [], editor: null });
    }
    const [next, ...rest] = this.waiting;
    this.waiting = rest;
    this.emit("waiting");
    this.say(next);
  }

  private get canRelease(): boolean {
    return this.commands.some((command) => `/${command.name}` === COMPACT);
  }

  // Make room in the agent's memory: it goes on with a summary of the chat.
  release(): void {
    if (this.canRelease && !this.waiting.some((message) => message.text === COMPACT)) this.send(COMPACT);
  }

  async setSetting(id: string, value: string): Promise<void> {
    await this.ensure();
    await this.agent?.setSetting(id, value);
  }

  private say({ text, images, files, editor }: Omit<Waiting, "id">): void {
    this.add({ kind: "user", text, at: Date.now(), images, files, ...(editor && { file: editor.file }) });
    if (!this.loading) this.open = null;
    this.queued = { text, images, files, editor };
    this.busy = true;
    this.thinking = true;
    this.emit("status");
    this.ensure(1).then(() => this.sendQueued(), () => {});
  }

  private sendQueued(): void {
    if (this.queued === null || !this.agent || this.starting) return;
    const { text, images, files, editor } = this.queued;
    this.queued = null;
    if (images.length && !this.agent.takesImages) return this.fail(`${this.spec.name} cannot read images.`);
    this.used = true;
    this.emit("save");
    // A picture's path is on this computer; an agent on a server cannot use it.
    const notes = [droppedNote(files, this.server ? [] : images), editor && editorNote(editor)];
    this.agent.send(text, images, notes.filter((note) => note !== null));
  }

  cancel(): void {
    if (this.queued !== null) {
      // not sent yet, so there is nothing to stop in the agent
      this.queued = null;
      this.endTurn();
      this.add({ kind: "error", text: "Stopped." });
      this.emit("status");
      this.sendNext();
      return;
    }
    this.agent?.cancel();
    this.closeRequests();
    this.emit("status");
  }

  approve(id: number, optionId: string): void {
    const item = this.find(id);
    if (item?.kind !== "permission" || item.answer) return;
    const option = item.options.find((o) => o.optionId === optionId);
    if (!option) return;
    this.agent?.respond(item.pendingId, optionId);
    this.update(item, { answer: option.name });
    this.emit("status");
  }

  // Answer the agent's questions. null skips them all.
  reply(id: number, answers: Answers | null): void {
    const item = this.find(id);
    if (item?.kind !== "question" || item.answer) return;
    const given: Record<string, string | string[] | number | boolean> = {};
    for (const { name, type } of item.questions) {
      const value = answers?.[name];
      if (!value?.length) continue;
      given[name] = type === "boolean" ? value === "true" : type === "number" || type === "integer" ? Number(value) : value;
    }
    for (const { input } of item.questions) {
      if (input && !(input in given) && answers?.[input]) given[input] = answers[input];
    }
    const said = Object.values(given).flat().join(", ");
    this.agent?.reply(item.pendingId, said ? given : null);
    this.thinking = this.busy;
    this.update(item, { answer: said || "Skipped" });
    this.emit("status");
  }

  // Hold a different chat: a new one (sessionId null) or an old one.
  switchTo(sessionId: string | null, cwd: string, title: string | null = null, server = this.server): void {
    this.stop();
    this.setChat(sessionId, cwd, server);
    this.lastTitle = title;
    this.emit("save");
    this.emit("reset");
    this.ensure().catch(() => {});
  }

  // Past chats, newest first, without the one held now.
  async pastChats(): Promise<PastChat[]> {
    await this.ensure(1);
    if (!this.agent) throw new Error("The agent stopped.");
    const sessions = await this.agent.listSessions();
    const { server } = this;
    return sessions.filter((s) => s.sessionId !== this.sessionId).map((s) => ({ ...s, ...(server && { server }) }));
  }

  // This chat went on outside trynket (VS Code, a terminal) and is done there.
  finishedOutside(): void {
    this.unseen = true;
    this.emit("status");
  }

  // ---------------------------------------------------------------- the agent

  // Start the agent if needed and open the chat. Reopening an old chat draws it
  // again from the agent's history, all at once; the last `keep` items are newer
  // than that history and stay.
  private ensure(keep = 0): Promise<void> {
    if (this.agent) return this.starting ?? Promise.resolve();
    const { server, machine } = this;
    const agent = server
      ? new AgentSession(this.spec, this.appRoot, null, async () => machine!(server)) // trynket's tools are only here
      : new AgentSession(this.spec, this.appRoot, this.tools());
    this.agent = agent;
    // Ignore events from an agent we already replaced.
    const live = <T>(fn: (payload: T) => void) => (payload: T) => {
      if (this.agent === agent) fn(payload);
    };
    agent.on("update", live((u: SessionUpdate) => this.onUpdate(u)));
    agent.on("permission", live((p: PermissionAsked) => this.onPermission(p)));
    agent.on("question", live((q: QuestionAsked) => this.onQuestion(q)));
    agent.on("turn-end", live((e: AgentEvents["turn-end"][0]) => this.onTurnEnd(e)));
    agent.on("error", live((e: AgentEvents["error"][0]) => this.fail(e.message)));
    agent.on("exit", live((e: AgentEvents["exit"][0]) => this.onExit(e)));

    const old = this.items.length - keep;
    this.opening = this.used && !old;
    this.starting = this.start(agent, old);
    this.emit("status");
    return this.starting;
  }

  // The first `old` items are replaced by the agent's history.
  private async start(agent: AgentSession, old: number): Promise<void> {
    try {
      await agent.connect();
      if (this.agent !== agent) return;
      if (!(await this.reopen(agent, old))) {
        if (this.agent !== agent) return;
        await agent.newSession(this.cwd ?? this.defaultCwd());
        if (this.agent !== agent) return;
        this.sessionId = agent.sessionId;
        this.cwd = agent.cwd;
        if (this.used) {
          // the old chat is gone; do not look for it again after a restart
          this.used = false;
          this.lastTitle = null;
          this.emit("save");
        }
      }
    } catch (err) {
      if (this.agent !== agent) return;
      this.stop();
      let message = err instanceof Error ? err.message : String(err);
      if (this.spec.id === "codex" && err instanceof Error && "code" in err && err.code === -32000) {
        message = this.server
          ? `Sign in on ${this.server.name} with codex-acp login, then try again.`
          : "Sign in with codex login or run npx codex-acp login in the trynket folder, then try again.";
      }
      this.fail(`Could not start ${this.spec.name}: ${message}`);
      throw err;
    }
    if (this.agent !== agent) return;
    this.starting = null;
    this.emit("status");
  }

  // Reopen the chat this slot holds. False if there is none, or it is gone.
  private async reopen(agent: AgentSession, old: number): Promise<boolean> {
    const chat = this.saved;
    if (!chat) return false;
    this.open = null;
    this.replayAt = 0;
    this.yours = 0;
    this.steps.clear();
    this.loading = true;
    this.times = await (agent.machine?.times(this.spec.id, chat.sessionId) ?? readTimes(this.spec.id, chat.sessionId));
    if (this.agent !== agent) return false;
    const found = agent.canLoad && (await agent.loadSession(chat.sessionId, chat.cwd));
    if (this.agent !== agent) return false;
    this.times.clear();
    this.open = null;
    this.endSteps();
    this.items.splice(this.replayAt, old);
    this.loading = false;
    this.opening = false;
    this.emit("reset");
    if (!found) this.insert({ kind: "note", text: "The earlier chat could not be reopened, so this is a new one." }, 0);
    return found;
  }

  // Stop the agent program. The chat stays and can be opened again.
  stop(): void {
    const agent = this.agent;
    this.agent = null;
    this.starting = null;
    this.opening = false;
    if (this.loading) this.items.splice(0, this.replayAt); // half a chat
    this.loading = false;
    agent?.stop();
  }

  // ---------------------------------------------------------------- what the agent does

  onUpdate(u: SessionUpdate): void {
    switch (u.sessionUpdate) {
      case "agent_message_chunk":
      case "agent_thought_chunk":
        if (u.content.type !== "text") break;
        this.addText(u.sessionUpdate === "agent_message_chunk" ? "reply" : "thought", u.content.text, u.messageId);
        this.setThinking(false);
        break;
      case "user_message_chunk":
        // Only from history. What the user types now is added by send().
        if (!this.loading) break;
        if (u.content.type === "text") {
          const note = noteIn(u.content.text);
          if (note === "hide") break;
          if (note === "stopped") {
            this.open = null;
            this.put({ kind: "error", text: "Stopped." });
            break;
          }
          const { text: typed, file } = splitNote(u.content.text);
          const { text, files } = splitDropped(typed);
          const said = this.addText("user", text, this.yourId(u.messageId)) as ItemOf<"user">;
          if (file) this.update(said, { file });
          if (files.length) this.update(said, { files: files.map((each) => ({ ...each, ...(this.server && { server: this.server.id }) })) });
        }
        if (u.content.type === "image") {
          const said = this.addText("user", "", this.yourId(u.messageId)) as ItemOf<"user">;
          this.update(said, { images: [...(said.images ?? []), { mimeType: u.content.mimeType, data: u.content.data }] });
        }
        break;
      case "tool_call":
      case "tool_call_update":
        this.onTool(u);
        break;
      case "compaction_update":
        this.onShorter(u);
        break;
      case "plan":
        this.plan = u.entries.map(({ content, status }) => ({ content, status }));
        this.emit("status");
        break;
      case "available_commands_update":
        this.commands = (u.availableCommands ?? []).map((c) => ({ name: c.name, description: c.description ?? "" }));
        this.emit("commands");
        break;
      case "config_option_update":
        this.settings = toSettings(u.configOptions);
        this.emit("status");
        break;
      case "session_info_update":
        if (u.title === undefined) break;
        this.named = u.title?.trim() || null;
        this.emit("save");
        this.emit("status");
        break;
      case "usage_update":
        if (!(u.size > 0)) break;
        this.full = u.used / u.size;
        if (this.full < 1) this.releasing = false;
        this.emit("status");
        break;
    }
  }

  // The id of a replayed message of yours. One that comes without an id is
  // called by its place (Antigravity's do): "said-1" is the first.
  private yourId(messageId: string | null | undefined): string {
    return messageId ?? `said-${this.open?.kind === "user" ? this.yours : ++this.yours}`;
  }

  // A new step, or news about one.
  private onTool(u: (ToolCall | ToolCallUpdate) & { sessionUpdate: string }): void {
    const about = factsOf(u._meta);
    if (about.question || isQuestion(u)) return; // shown as a question

    let entry = this.steps.get(u.toolCallId);
    if (!entry) {
      if (u.sessionUpdate !== "tool_call") return; // late news about a step of an earlier turn
      const step: Step = { toolId: u.toolCallId, title: "Working", toolKind: "other", status: "pending", detail: "", changes: [], file: null, steps: [] };
      const parent = about.parent ? this.steps.get(about.parent) : undefined;
      if (parent) {
        parent.step.steps.push(step);
        entry = { step, item: parent.item };
      } else {
        this.open = null; // text after this is a new message
        const item = this.put({ kind: "tool", ...step }) as ItemOf<"tool">;
        entry = { step: item, item };
      }
      this.steps.set(u.toolCallId, entry);
    }
    const { step, item } = entry;
    const input = (u.rawInput ?? {}) as Record<string, unknown>;
    const command = input.command ?? input.CommandLine; // Antigravity says CommandLine
    const description = input.description ?? input.toolSummary; // and toolSummary
    if (typeof command === "string") step.command = plainCommand(command, u.title);
    // A command's title is the command itself; what it is for reads better.
    if (step.command && typeof description === "string" && description) step.title = description;
    else if (u.title && u.title !== step.command) step.title = u.title;
    else if (u.title && step.title === "Working") step.title = u.title;
    if (u.kind) step.toolKind = u.kind;
    if (u.status) step.status = u.status;
    if (u.content) {
      const text = textOf(u.content);
      if (text || entry.printed === undefined) step.detail = PRINTED_KINDS.has(step.toolKind) ? asPrinted(text) : text;
      step.changes = changesOf(u.content, u.locations);
    }
    const piece = printedOf(u._meta);
    if (piece !== null) {
      entry.printed = ((entry.printed ?? "") + piece).slice(0, DETAIL_SIZE);
      step.detail = asPrinted(entry.printed);
    }
    const place = u.locations?.[0];
    if (place && step.toolKind !== "search") step.file = place.line ? `${place.path}:${place.line}` : place.path;
    this.emitItem(item);

    // Between two steps the agent is thinking again.
    const running = [...this.steps.values()].some((e) => ["pending", "in_progress"].includes(e.step.status));
    this.setThinking(this.busy && !this.loading && !running);
  }

  // The agent makes the chat shorter, or did so in an old chat: one step. The
  // summary it wrote is for itself, so it is not shown.
  private onShorter({ compactionId, status, error }: CompactionUpdate): void {
    const running = status === "in_progress";
    this.onTool({
      sessionUpdate: this.steps.has(compactionId) ? "tool_call_update" : "tool_call",
      toolCallId: compactionId,
      title: running ? "Compacting the chat" : status === "completed" ? "Compacted the chat" : "Compact the chat",
      kind: "think",
      status: running ? "in_progress" : status === "completed" ? "completed" : "failed",
      ...(error ? { content: [{ type: "content", content: { type: "text", text: error } }] } : {}),
    });
  }

  private setThinking(value: boolean): void {
    if (this.thinking === value) return;
    this.thinking = value;
    this.emit("status");
  }

  // Nothing runs any more: steps that never ended did not finish.
  private endSteps(): void {
    for (const { step, item } of this.steps.values()) {
      if (step.status === "completed" || step.status === "failed") continue;
      step.status = "stopped";
      this.emitItem(item);
    }
    this.steps.clear();
    if (this.plan.every((entry) => entry.status === "completed")) this.plan = [];
  }

  private onPermission({ id, toolCallId, title: asked, detail, changes: shown, options }: PermissionAsked): void {
    const step = this.steps.get(toolCallId)?.step;
    const title = asked ?? step?.title ?? "May I continue?";
    const changes = shown.length ? shown : (step?.changes ?? []);
    this.open = null;
    this.thinking = false;
    this.add({ kind: "permission", pendingId: id, title, detail, changes, options, answer: null });
    this.emit("status");
    this.notify(`${this.spec.name} needs your OK`, title);
  }

  private onQuestion({ id, title, questions }: QuestionAsked): void {
    this.open = null;
    this.thinking = false;
    this.add({ kind: "question", pendingId: id, title, questions, answer: null });
    this.emit("status");
    this.notify(`${this.spec.name} has a question`, title);
  }

  private onTurnEnd({ stopReason }: AgentEvents["turn-end"][0]): void {
    this.endTurn();
    if (stopReason === "cancelled") {
      this.add({ kind: "error", text: "Stopped." });
    } else if (!this.waiting.length && !this.watching()) {
      this.unseen = true;
      this.notify(`${this.spec.name} is done`, basename(this.cwd ?? ""));
    }
    this.emit("status");
    this.sendNext();
  }

  private onExit({ code, stderr }: AgentEvents["exit"][0]): void {
    const inUse = this.busy || this.starting;
    this.stop();
    if (code) this.fail(`The agent stopped (exit code ${code}).\n${stderr.slice(-600)}`);
    else if (inUse) this.fail("The agent stopped.");
    else this.emit("status");
  }

  private fail(message: string): void {
    this.queued = null;
    this.endTurn();
    this.add({ kind: "error", text: message });
    if (!this.watching()) this.failed = true;
    this.emit("status");
    this.notify(`${this.spec.name} hit a problem`, message);
  }

  private endTurn(): void {
    this.busy = false;
    this.thinking = false;
    if (!this.loading) {
      this.open = null;
      this.endSteps();
    }
    this.closeRequests();
  }

  // Approvals and questions nobody waits for any more can no longer be answered.
  private closeRequests(): void {
    for (const item of this.items) {
      if ((item.kind === "permission" || item.kind === "question") && !item.answer) this.update(item, { answer: "Cancelled" });
    }
  }

  private notify(title: string, body: string): void {
    if (!this.watching()) this.emit("notify", { title, body });
  }
}

// The first line, at most about 60 characters, cut at a space.
function shorten(text: string): string {
  const line = text.trim().split("\n")[0].replace(/\s+/g, " ");
  if (line.length <= 60) return line;
  const cut = line.slice(0, 60);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 30 ? cut.lastIndexOf(" ") : 60)}…`;
}
