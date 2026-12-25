// The core: one running agent program and one chat with it, spoken to over ACP.
//
// This is the only file that talks ACP. The rest of the app listens to its
// events (AgentEvents in types.ts). Updates are passed on as ACP sends them. If
// an agent ever needs its own SDK instead of ACP, it only has to emit updates in
// the same shape.

import { execFile, spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { accessSync, constants, existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join, resolve } from "node:path";
import { Readable, Writable } from "node:stream";
import { promisify } from "node:util";
import * as acp from "@agentclientprotocol/sdk";
import crossSpawn from "cross-spawn";
import { structuredPatch } from "diff";
import semver from "semver";
import type { AgentEvents, AgentProcess, AgentSpec, Change, Choice, Image, Machine, PastChat, Question, Setting, ToolServer } from "../types.ts";

const RUN_NODE = join(import.meta.dirname, "run-node.ts");

// Runs Node scripts. On a Mac, Electron's helper app: it has no Dock icon, so
// programs the agents start (like codex) do not bounce in the Dock.
export const NODE = helperApp() ?? process.execPath;

function helperApp(): string | null {
  if (process.platform !== "darwin") return null;
  const name = `${basename(process.execPath)} Helper`;
  const helper = join(dirname(process.execPath), "..", "Frameworks", `${name}.app`, "Contents", "MacOS", name);
  return existsSync(helper) ? helper : null;
}
const { methods } = acp;
const NOT_FOUND = -32002; // ACP's error code for a chat that does not exist
export const DETAIL_SIZE = 20_000; // how much of a step's output to keep, in characters
const CHANGE_LINES = 1000; // how many lines of one change to keep
const DIFF_TIME = 500; // how long comparing two texts may take, in ms

// What the agent should know about trynket. It comes with trynket's tools, or by
// itself where those are not: on a server.
export const INSTRUCTIONS =
  "The user reads this chat in trynket, a small chat window that can show pictures. When you make a plot, a screenshot or "
  + "another picture for the user, show it in your reply as ![what it shows](path/to/file.png). It can be a png, svg, jpg, gif "
  + "or webp file on this computer; write a path with spaces as ![what it shows](<path/to/my file.png>). A click on it opens the file.";

// The server extension bundles the Claude script. Other adapters run from the server's PATH.
export function remoteSpec(spec: AgentSpec): AgentSpec {
  if (!spec.remoteCommand) return spec;
  const { id, name, remoteCommand, args, env } = spec;
  return { id, name, command: remoteCommand, args, env };
}

// Also looks for an entry's command in its own folders, after the usual ones.
export function withPath(env: NodeJS.ProcessEnv, dirs: string[] = []): NodeJS.ProcessEnv {
  const path = env.PATH ?? (process.platform === "win32" ? env.Path : undefined);
  if (!dirs.length && path === env.PATH) return env;
  const more = dirs.map((dir) => dir.replace(/^~(?=\/|$)/, homedir()));
  return { ...env, PATH: [path, ...more].filter(Boolean).join(delimiter) };
}

function executable(file: string): boolean {
  try {
    if (!statSync(file).isFile()) return false;
    if (process.platform === "win32") return /\.(exe|com|cmd|bat)$/i.test(file);
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function findProgram(name: string, path: string[] = [], env: NodeJS.ProcessEnv = process.env): string | null {
  if (isAbsolute(name)) return executable(name) ? name : null;
  const dirs = (withPath(env, path).PATH ?? "").split(delimiter).filter(Boolean);
  const names = process.platform === "win32" && !/\.(exe|com|cmd|bat)$/i.test(name)
    ? [".exe", ".cmd", ".com", ".bat"].map((ext) => name + ext) : [name];
  for (const dir of dirs) {
    const found = names.map((n) => resolve(dir, n)).find(executable);
    if (found) return found;
  }
  return null;
}

// An explicit override must work on its own. Never silently use another installation.
function localProgram({ script, program, programEnv, command, path }: AgentSpec, env: NodeJS.ProcessEnv): string | null {
  const override = script && programEnv && env[programEnv];
  const name = override || (script ? program : command);
  return name ? findProgram(name, path, env) : null;
}

// Whether an entry's program is on this computer. A script comes with trynket,
// but the agent program it starts (program) does not.
export function installed(spec: AgentSpec, env: NodeJS.ProcessEnv = process.env): boolean {
  if (spec.script && !spec.program) return true;
  return localProgram(spec, { ...env, ...spec.env }) !== null;
}

async function readVersion(file: string, env: NodeJS.ProcessEnv): Promise<string> {
  const options = { env, timeout: 10_000, windowsHide: true };
  if (process.platform === "win32" && /\.(cmd|bat)$/i.test(file)) {
    // npm shims need cmd.exe. Keep the path out of the command text and quote
    // its expansion, including when the installation folder contains spaces.
    const cmd = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe");
    const args = ["/d", "/v:off", "/s", "/c", '""%TRYNKET_CLI%" --version"'];
    return (await promisify(execFile)(cmd, args, {
      ...options, windowsVerbatimArguments: true, env: { ...env, TRYNKET_CLI: file },
    })).stdout;
  }
  return (await promisify(execFile)(file, ["--version"], options)).stdout;
}

// What to tell the user if an entry's program is older than its minVersion, or
// null. A program that does not say its version counts as new enough.
async function tooOld(spec: AgentSpec, file: string | null, env: NodeJS.ProcessEnv): Promise<string | null> {
  const { script, command, program, minVersion, update, path } = spec;
  const name = script ? program : command;
  if (!name || !minVersion || !file) return null;
  let said: string;
  try {
    said = await readVersion(file, withPath(env, path));
  } catch {
    return null; // if it is really broken, starting a chat says so
  }
  const version = said.match(/\d+(?:\.\d+)+(?:-[\w.-]+)?/)?.[0];
  if (!version || !older(version, minVersion)) return null;
  const how = update ? `Run "${update}"` : "Update it (see docs/agents.md in the trynket folder)";
  return `Your ${name} is version ${version}. trynket needs ${minVersion} or newer. ${how}, then restart trynket.`;
}

// Share the startup check only while the same program is first on PATH.
type LocalProgram = { file: string | null; problem: Promise<string | null> };
const versions = new WeakMap<AgentSpec, LocalProgram>();

function checkedProgram(spec: AgentSpec, env: NodeJS.ProcessEnv): LocalProgram {
  const all = { ...env, ...spec.env };
  const file = localProgram(spec, all);
  const previous = versions.get(spec);
  if (previous?.file === file) return previous;
  const check = { file, problem: tooOld(spec, file, all) };
  versions.set(spec, check);
  return check;
}

export function checkVersion(spec: AgentSpec, env: NodeJS.ProcessEnv = process.env): Promise<string | null> {
  return checkedProgram(spec, env).problem;
}

// Accept short versions like 0.99, but keep 0.166.0-alpha.1 below 0.166.0.
export function older(a: string, b: string): boolean {
  const [version, minimum] = [a, b].map((v) => semver.coerce(v, { includePrerelease: true }));
  return !!version && !!minimum && semver.lt(version, minimum);
}

export class AgentSession extends EventEmitter<AgentEvents> {
  sessionId: string | null = null;
  cwd: string | null = null;
  private readonly agent: AgentSpec;
  private readonly appRoot: string;
  private readonly tools: ToolServer | null;
  machine: Machine | null = null; // the server it runs on; null for this computer
  private readonly findMachine: (() => Promise<Machine>) | null;
  private stopped = false;
  private proc: AgentProcess | null = null;
  private conn: acp.ClientConnection | null = null;
  private capabilities: acp.AgentCapabilities = {};
  private busy = false;
  // What the agent waits for: id -> the function that gives it the answer.
  private readonly permissions = new Map<number, (answer: acp.RequestPermissionResponse) => void>();
  private readonly questions = new Map<number, (answer: acp.CreateElicitationResponse) => void>();
  private nextId = 1;
  private stderrTail = "";

  constructor(agent: AgentSpec, appRoot: string, tools: ToolServer | null = null, findMachine: (() => Promise<Machine>) | null = null) {
    super();
    this.agent = agent;
    this.appRoot = appRoot;
    this.tools = tools;
    this.findMachine = findMachine;
  }

  // Start the agent program. No chat yet: follow with newSession or loadSession.
  async connect(): Promise<void> {
    this.machine = (await this.findMachine?.()) ?? null;
    let file: string | null = null;
    if (!this.machine) {
      const local = checkedProgram(this.agent, process.env);
      const error = await local.problem;
      if (error) throw new Error(error);
      file = local.file;
    }
    if (this.stopped) throw new Error("The agent was stopped.");
    const spec = this.machine ? remoteSpec(this.agent) : this.agent;
    const proc = this.machine ? this.machine.start(spec) : this.spawnAgent(file);
    this.proc = proc;
    // The program could not be started at all, for example because it is not installed.
    const notStarted = new Promise<never>((_resolve, reject) => {
      proc.on("error", (err: NodeJS.ErrnoException) => {
        reject(err.code === "ENOENT" ? new Error(`"${spec.command}" was not found. Is it installed?`) : err);
      });
    });
    proc.stderr.on("data", (chunk) => {
      this.stderrTail = (this.stderrTail + chunk.toString()).slice(-2000);
    });
    proc.on("exit", (code) => {
      this.cancelPending();
      this.emit("exit", { code, stderr: this.stderrTail });
    });

    const stream = acp.ndJsonStream(
      Writable.toWeb(proc.stdin) as WritableStream<Uint8Array>,
      Readable.toWeb(proc.stdout) as ReadableStream<Uint8Array>,
    );

    this.conn = acp
      .client({ name: "trynket" })
      .onRequest(methods.client.session.requestPermission, (ctx) => this.askPermission(ctx.params))
      .onRequest(methods.client.elicitation.create, (ctx) => this.askQuestion(ctx.params))
      // Every update for our chat, whether live or replayed from history.
      .onNotification(methods.client.session.update, (ctx) => {
        if (ctx.params.sessionId === this.sessionId) this.emit("update", ctx.params.update);
      })
      .connect(stream);

    const started = this.conn.agent.request(methods.agent.initialize, {
      protocolVersion: acp.PROTOCOL_VERSION,
      // We do not offer file or terminal access, so the agent uses its own
      // built-in tools for those. We can show questions, and that a chat was made
      // shorter; without the second, an old chat comes with Claude's long summary
      // of it as if the user had said that.
      clientCapabilities: { elicitation: { form: {} }, session: { compaction: {} } },
    });
    const init = await Promise.race([notStarted, started]);
    this.capabilities = init.agentCapabilities ?? {};
  }

  private get connection(): acp.ClientConnection {
    if (!this.conn) throw new Error("The agent is not connected.");
    return this.conn;
  }

  get canLoad(): boolean {
    return !!this.capabilities.loadSession;
  }

  get takesImages(): boolean {
    return !!this.capabilities.promptCapabilities?.image;
  }

  private get toolServers(): acp.McpServer[] {
    if (!this.tools || !this.capabilities.mcpCapabilities?.http) return [];
    const { url, token } = this.tools;
    return [{ type: "http", name: "trynket", url, headers: [{ name: "Authorization", value: `Bearer ${token}` }] }];
  }

  private get about(): Pick<acp.NewSessionRequest, "systemPrompt"> {
    if (!this.machine || !this.capabilities.sessionCapabilities?.systemPrompt) return {};
    return { systemPrompt: { mode: "append", content: [{ type: "text", text: INSTRUCTIONS }] } };
  }

  async newSession(cwd: string): Promise<void> {
    const res = await this.connection.agent.request(methods.agent.session.new, { cwd, mcpServers: this.toolServers, ...this.about });
    this.sessionId = res.sessionId;
    this.cwd = cwd;
    this.settingsAre(res.configOptions);
  }

  // Reopen an old chat. The agent replays its history as "update" events
  // before this resolves. Returns false if the chat no longer exists.
  async loadSession(sessionId: string, cwd: string): Promise<boolean> {
    this.sessionId = sessionId;
    this.cwd = cwd;
    try {
      const res = await this.connection.agent.request(methods.agent.session.load, { sessionId, cwd, mcpServers: this.toolServers, ...this.about });
      this.settingsAre(res?.configOptions);
      return true;
    } catch (err) {
      if ((err as { code?: unknown }).code === NOT_FOUND) return false;
      throw err;
    }
  }

  async setSetting(configId: string, value: string): Promise<void> {
    if (!this.sessionId) return;
    const res = await this.connection.agent.request(methods.agent.session.setConfigOption, { sessionId: this.sessionId, configId, value });
    this.settingsAre(res.configOptions);
  }

  // Report the settings in an answer the same way as later changes to them.
  private settingsAre(configOptions: acp.SessionConfigOption[] | null | undefined): void {
    if (configOptions) this.emit("update", { sessionUpdate: "config_option_update", configOptions });
  }

  // Past chats, newest first.
  async listSessions(): Promise<PastChat[]> {
    const res = await this.connection.agent.request(methods.agent.session.list, {});
    return (res.sessions ?? [])
      .map((s) => ({ agentId: this.agent.id, sessionId: s.sessionId, cwd: s.cwd, title: s.title || "Untitled chat", updatedAt: s.updatedAt ?? "" }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  private spawnAgent(file: string | null): AgentProcess {
    const { script, command, program, programEnv, path, args = [] } = this.agent;
    const env = withPath({ ...process.env, ...this.agent.env }, path);
    if (script && program && programEnv) {
      if (!file) throw new Error(`"${env[programEnv] || program}" was not found. Is it installed?`);
      env[programEnv] = file;
    }
    // Each chat says its own folder, so the program itself can start anywhere.
    const cwd = homedir();

    if (script) {
      // A Node script shipped in node_modules. Run it with Electron's own Node,
      // so the user does not need Node installed.
      return spawn(NODE, [RUN_NODE, join(this.appRoot, script), ...args], {
        cwd,
        env: { ...env, ELECTRON_RUN_AS_NODE: "1" },
      });
    }
    if (!command) throw new Error(`agents.json gives no script or command for "${this.agent.name}".`);
    if (!file) throw new Error(`"${command}" was not found. Is it installed?`);
    // cross-spawn also handles npm's Windows batch launchers and their arguments.
    return crossSpawn.spawn(file, args, { cwd, env, windowsHide: true });
  }

  // notes: what the agent should know that the user did not type.
  send(text: string, images: Image[] = [], notes: string[] = []): void {
    if (this.busy || !this.sessionId) return;
    this.busy = true;
    const prompt: acp.ContentBlock[] = images.map(({ mimeType, data }) => ({ type: "image", mimeType, data }));
    // Codex checks only the first block for a slash command.
    if (this.agent.id === "codex" && text.startsWith("/")) prompt.unshift({ type: "text", text });
    else if (text) prompt.push({ type: "text", text });
    for (const note of notes) prompt.push({ type: "text", text: note });
    this.connection.agent
      .request(methods.agent.session.prompt, { sessionId: this.sessionId, prompt })
      .then((res) => {
        this.busy = false;
        this.emit("turn-end", { stopReason: res.stopReason });
      })
      .catch((err) => {
        this.busy = false;
        this.emit("error", { message: err.message ?? String(err) });
      });
  }

  cancel(): void {
    if (!this.sessionId) return;
    this.cancelPending();
    this.connection.agent.notify(methods.agent.session.cancel, { sessionId: this.sessionId });
  }

  // ---------------------------------------------------------------- what the agent asks

  private askPermission({ toolCall, options }: acp.RequestPermissionRequest): Promise<acp.RequestPermissionResponse> {
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.permissions.set(id, resolve);
      this.emit("permission", {
        id,
        toolCallId: toolCall.toolCallId,
        title: toolCall.title ?? null,
        detail: textOf(toolCall.content),
        changes: changesOf(toolCall.content, toolCall.locations),
        options: options.map((o) => ({ optionId: o.optionId, name: o.name, reject: o.kind.startsWith("reject") })),
      });
    });
  }

  respond(id: number, optionId: string): void {
    this.permissions.get(id)?.({ outcome: { outcome: "selected", optionId } });
    this.permissions.delete(id);
  }

  private async askQuestion(params: acp.CreateElicitationRequest): Promise<acp.CreateElicitationResponse> {
    if (!acp.CreateElicitationRequest.isForm(params)) return { action: "cancel" };
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.questions.set(id, resolve);
      this.emit("question", { id, title: params.message, questions: toQuestions(params.requestedSchema) });
    });
  }

  // answers: field name -> value, or null to skip the questions.
  reply(id: number, answers: Record<string, acp.ElicitationContentValue> | null): void {
    this.questions.get(id)?.(answers ? { action: "accept", content: answers } : { action: "decline" });
    this.questions.delete(id);
  }

  private cancelPending(): void {
    for (const resolve of this.permissions.values()) resolve({ outcome: { outcome: "cancelled" } });
    for (const resolve of this.questions.values()) resolve({ action: "cancel" });
    this.permissions.clear();
    this.questions.clear();
  }

  get waiting(): boolean {
    return this.permissions.size + this.questions.size > 0;
  }

  stop(): void {
    this.stopped = true;
    this.cancelPending();
    this.proc?.kill();
  }
}

// The text in an ACP content list, for example what a command printed.
export function textOf(content: acp.ToolCallContent[] | null | undefined): string {
  return (content ?? [])
    .flatMap((c) => (c.type === "content" && c.content.type === "text" ? [c.content.text] : []))
    .join("\n\n")
    .slice(0, DETAIL_SIZE);
}

// A piece of what a command printed, when the agent sends it in _meta, the way
// Zed reads it (Codex does). Each piece goes after the ones before.
export function printedOf(meta: Record<string, unknown> | null | undefined): string | null {
  const piece = meta?.terminal_output_delta as { data?: unknown } | undefined;
  return typeof piece?.data === "string" ? piece.data : null;
}

// Output shown as it was printed: in a code block, unless the agent already put
// it in one (Claude Code does).
export function asPrinted(text: string): string {
  if (!text.trim() || /^\s*```/.test(text)) return text;
  const shown = text.replace(/\r\n/g, "\n").slice(0, DETAIL_SIZE).replace(/\n$/, "");
  let fence = "```";
  while (shown.includes(fence)) fence += "`";
  return `${fence}\n${shown}\n${fence}`;
}

// The file changes in an ACP content list. An edit comes as its old and new text,
// for the whole file or only the piece around it. When the edit is done, each
// piece has a place (locations) that says on which line it starts.
export function changesOf(
  content: acp.ToolCallContent[] | null | undefined,
  locations: acp.ToolCallLocation[] | null | undefined,
): Change[] {
  const diffs = (content ?? []).filter((c) => c.type === "diff");
  return diffs.map(({ path, oldText, newText }, i) => {
    const place = locations?.length === diffs.length && locations[i].path === path ? locations[i] : null;
    return compare(path, oldText ?? "", newText, place?.line ?? null);
  });
}

function compare(path: string, before: string, after: string, startLine: number | null): Change {
  const options = { context: 3, stripTrailingCr: true, timeout: DIFF_TIME };
  const patch = structuredPatch(path, path, endLine(before), endLine(after), "", "", options);
  // Too different to compare in time: all of the old text, then all of the new.
  const parts = patch
    ? patch.hunks.map((hunk) => hunk.lines)
    : [[...linesOf(before).map((line) => `-${line}`), ...linesOf(after).map((line) => `+${line}`)]];
  const count = (sign: string) => parts.flat().filter((line) => line.startsWith(sign)).length;

  // Open the file at the first line that changed, not at the lines before it.
  let file = path;
  if (startLine !== null && parts.length) {
    const same = parts[0].findIndex((line) => !line.startsWith(" "));
    file = `${path}:${startLine + (patch ? patch.hunks[0].newStart - 1 : 0) + same}`;
  }

  let room = CHANGE_LINES;
  const kept = parts.map((part) => {
    const lines = part.slice(0, room);
    room -= lines.length;
    return lines;
  });
  const hidden = parts.flat().length - kept.flat().length;
  return {
    file, added: count("+"), removed: count("-"), parts: kept.filter((part) => part.length), hidden,
    ...(hidden > 0 && { all: parts }),
  };
}

// Pieces of a file come without the last line's end, which would count as a change.
const endLine = (text: string) => (text && !text.endsWith("\n") ? `${text}\n` : text);
const linesOf = (text: string) => endLine(text).split(/\r?\n/).slice(0, -1);

// The settings where you pick one from a list, with lists of lists made flat.
export function toSettings(options: acp.SessionConfigOption[]): Setting[] {
  return options.flatMap((option) => {
    if (option.type !== "select") return [];
    const choices = option.options
      .flatMap((o) => ("options" in o ? o.options : [o]))
      .map((o) => ({ value: o.value, label: o.name, description: o.description ?? "" }));
    return [{ id: option.id, kind: option.category ?? "", name: option.name, value: option.currentValue, choices }];
  });
}

// The parts of a form field that matter here. ACP has a type per kind of field;
// a field can be any of them, so every part may be missing.
interface Field {
  type: string;
  title?: string | null;
  description?: string | null;
  enum?: string[] | null;
  oneOf?: acp.EnumOption[] | null;
  anyOf?: acp.EnumOption[] | null;
  items?: Partial<Field>;
}

// ACP describes questions as a form (JSON Schema). Turn it into a plain list.
// Claude Code sends a typed answer as a field of its own: "question_0" has the
// choices, "question_0_custom" the text.
export function toQuestions(schema: acp.ElicitationSchema): Question[] {
  const fields = (schema.properties ?? {}) as Record<string, Field>;
  const questions: Question[] = [];
  for (const [name, field] of Object.entries(fields)) {
    if (name.endsWith("_custom") && name.slice(0, -"_custom".length) in fields) continue;
    const choices = choicesOf(field);
    questions.push({
      name,
      type: field.type,
      title: field.title ?? "",
      text: field.description ?? "",
      required: (schema.required ?? []).includes(name),
      multiple: field.type === "array",
      choices,
      input: `${name}_custom` in fields ? `${name}_custom` : choices ? null : name,
    });
  }
  return questions;
}

function choicesOf(field: Field): Choice[] | null {
  if (field.type === "boolean") {
    return [{ value: "true", label: "Yes", description: "" }, { value: "false", label: "No", description: "" }];
  }
  const from = field.type === "array" ? (field.items ?? {}) : field;
  const options = from.oneOf ?? from.anyOf;
  if (options) return options.map((o) => ({ value: o.const, label: o.title ?? o.const, description: o.description ?? "" }));
  return from.enum?.map((value) => ({ value, label: value, description: "" })) ?? null;
}
