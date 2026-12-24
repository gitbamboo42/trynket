// Chats on a server that VS Code is connected to. VS Code makes the connection;
// trynket only talks to its extension in the VS Code window (vscode/), which
// passes everything on to the part that runs on the server (src/remote/).

import { createHmac, randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import type { IncomingMessage } from "node:http";
import type { Socket } from "node:net";
import { Readable, Writable } from "node:stream";
import { StringDecoder } from "node:string_decoder";
import type { AgentProcess, AgentSpec, FromServer, Machine, Server, ToServer } from "../types.ts";

const WAIT = 12_000; // ms for a window to connect, for example after a restart of trynket

type Heard = (message: FromServer | null) => void; // null: the connection is gone

// One VS Code window with a folder on a server.
export class ServerWindow implements Machine {
  readonly server: Server;
  private readonly socket: Socket;
  private readonly heard = new Map<string, Heard>();

  constructor(socket: Socket, server: Server) {
    this.socket = socket;
    this.server = server;
  }

  hear(message: FromServer): void {
    this.heard.get(message.id)?.(message);
  }

  gone(): void {
    for (const heard of [...this.heard.values()]) heard(null);
    this.heard.clear();
  }

  private send(message: ToServer): void {
    if (this.socket.writable) this.socket.write(`${JSON.stringify(message)}\n`);
  }

  start(spec: AgentSpec): AgentProcess {
    const id = randomUUID();
    const agent = new ServerAgent((message) => this.send({ id, ...message }));
    this.heard.set(id, (message) => {
      if (agent.hear(message)) this.heard.delete(id);
    });
    this.send({ id, do: "start", spec });
    return agent;
  }

  private ask(question: { do: "find" | "picture"; file: string; cwd: string } | { do: "times"; agentId: string; sessionId: string }): Promise<unknown> {
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      this.heard.set(id, (message) => {
        this.heard.delete(id);
        if (message && "answer" in message) resolve(message.answer);
        else reject(new Error(message && "failed" in message ? message.failed : "The connection to the server is gone."));
      });
      this.send({ id, ...question });
    });
  }

  find(file: string, cwd: string): Promise<{ path: string; line: number | null } | null> {
    return this.ask({ do: "find", file, cwd }) as ReturnType<ServerWindow["find"]>;
  }

  picture(file: string, cwd: string): Promise<{ mimeType: string; data: string } | null> {
    return this.ask({ do: "picture", file, cwd }) as ReturnType<ServerWindow["picture"]>;
  }

  async times(agentId: string, sessionId: string): Promise<Map<string, number>> {
    const times = await this.ask({ do: "times", agentId, sessionId }).catch(() => []); // the chat matters more
    return new Map(times as [string, number][]);
  }
}

// An agent on a server, which looks like a program that runs here.
class ServerAgent extends EventEmitter<{ error: [Error]; exit: [number | null] }> implements AgentProcess {
  readonly stdout = new Readable({ read() {} });
  readonly stderr = new Readable({ read() {} });
  readonly stdin: Writable;
  readonly kill: () => void;

  constructor(send: (message: { do: "write"; text: string } | { do: "stop" }) => void) {
    super();
    this.stdin = new Writable({
      decodeStrings: false,
      write: (chunk: string | Uint8Array, _encoding, done) => {
        send({ do: "write", text: typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8") });
        done();
      },
    });
    this.kill = () => send({ do: "stop" });
  }

  // Returns true when this was the last news.
  hear(message: FromServer | null): boolean {
    if (message && "out" in message) this.stdout.push(message.out);
    else if (message && "err" in message) this.stderr.push(message.err);
    else {
      this.stdout.push(null);
      this.stderr.push(null);
      if (message && "failed" in message) this.emit("error", new Error(message.failed));
      else this.emit("exit", message && "exit" in message ? message.exit : null);
      return true;
    }
    return false;
  }
}

// ---------------------------------------------------------------- the windows

const windows = new Set<ServerWindow>();

export function findServer(id: string): ServerWindow | undefined {
  return [...windows].find((window) => window.server.id === id);
}

export async function waitForServer({ id, name }: Server): Promise<ServerWindow> {
  const until = Date.now() + WAIT;
  for (;;) {
    const window = findServer(id);
    if (window) return window;
    if (Date.now() > until) throw new Error(`${name} is not open in VS Code. Open a folder on it there, then try again.`);
    await new Promise((done) => setTimeout(done, 200));
  }
}

// A VS Code window connects. It must be sure that it talks to trynket and not to
// another program on this port, because what it hears can run commands on the
// server. So it asks something only trynket can answer, with the key that trynket
// put in the extension.
export function windowConnects(req: IncomingMessage, socket: Socket, key: string): void {
  const ask = req.headers["x-trynket-ask"];
  // Browsers always name the page a request comes from; web pages may not use this.
  if (req.url !== "/server" || req.headers.origin || typeof ask !== "string") return void socket.destroy();
  const answer = createHmac("sha256", key).update(ask).digest("hex");
  socket.setNoDelay(true);
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: trynket\r\nX-Trynket-Answer: ${answer}\r\n\r\n`);

  let window: ServerWindow | null = null;
  onLines(socket, (line) => {
    const message = parsed(line);
    if (window) {
      if (typeof message?.id === "string") window.hear(message as FromServer);
      return;
    }
    const server = toServer(message?.server);
    if (!server) return void socket.destroy();
    window = new ServerWindow(socket, server);
    windows.add(window);
  });
  socket.on("error", () => {}); // "close" follows
  socket.on("end", () => socket.destroy()); // or it stays half open
  socket.on("close", () => {
    if (!window) return;
    windows.delete(window);
    window.gone();
  });
}

function onLines(socket: Socket, hear: (line: string) => void): void {
  const letters = new StringDecoder("utf8"); // a letter can be cut in two
  let rest = "";
  socket.on("data", (chunk: Buffer) => {
    const lines = (rest + letters.write(chunk)).split("\n");
    rest = lines.pop()!;
    lines.forEach(hear);
  });
}

function parsed(line: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(line);
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- names

// From an id that another program sent, so check it.
export function toServer(id: unknown): Server | null {
  return typeof id === "string" && /^[\w.@%:[\]+-]+$/.test(id) ? { id, name: serverName(id) } : null;
}

// "ssh-remote+lab" is "lab". VS Code writes a name with capitals or a port as hex.
export function serverName(id: string): string {
  const [kind, ...rest] = id.split("+");
  const name = rest.join("+");
  if (/^(7b)([0-9a-f]{2})+$/.test(name)) {
    try {
      const { hostName } = JSON.parse(Buffer.from(name, "hex").toString("utf8"));
      if (typeof hostName === "string" && hostName) return hostName;
    } catch {
      // not that
    }
  }
  return kind.includes("container") || !name ? kind : name;
}
