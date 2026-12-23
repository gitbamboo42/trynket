// Tests for chats on a server: the real extension (vscode/), a pretend VS Code, and
// the fake agent as the program on the server.

import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import Module, { createRequire } from "node:module";
import type { AddressInfo, Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { findFile, vsCodeLink } from "../src/files.ts";
import { findAgain, remember } from "../src/app/comeback.ts";
import { findServer, serverName, waitForServer, windowConnects } from "../src/app/remote.ts";
import { Slot } from "../src/chat/slots.ts";
import type { AgentSpec, FromServer, SavedChat, Server, ToServer } from "../src/types.ts";

const LAB: Server = { id: "ssh-remote+lab", name: "lab" };
const FAKE = join(import.meta.dirname, "fake-agent.ts");

// trynket's port, and a VS Code window with a folder on a server. found: the
// version of our part on the server; it is only there after it was installed.
async function setup(t: TestContext, { extensionKey = "secret", found = null as string | null, slowStop = 0 } = {}) {
  const http = createServer().on("upgrade", (req, socket) => {
    windowConnects(req, socket as Socket, "secret");
    app.reconnect = () => {
      socket.destroy();
      setTimeout(() => extension.activate(context), 50); // sooner than its next try
    };
  });
  http.listen(0, "127.0.0.1");
  await once(http, "listening");

  const app = { found, installs: 0, running: new Map<string, ChildProcessWithoutNullStreams>(), close: () => {}, reconnect: () => {} };
  const commands = new Map<string, (...args: any[]) => unknown>();
  const say = (message: FromServer) => commands.get("trynket.fromServer")!(message);
  const act = (message: ToServer) => {
    const { id } = message;
    if (message.do === "start") {
      const { command, args, env } = message.spec;
      const agent = spawn(command!, args!, { env: { ...process.env, ...env } });
      app.running.set(id, agent);
      agent.stdout.setEncoding("utf8").on("data", (out) => say({ id, out }));
      agent.on("close", (exit) => {
        app.running.delete(id);
        say({ id, exit });
      });
    } else if (message.do === "write") app.running.get(id)?.stdin.write(message.text);
    else if (message.do === "stop") setTimeout(() => app.running.get(id)?.kill(), slowStop);
    else if (message.do === "find") say({ id, answer: findFile(message.file, message.cwd) });
    else say({ id, failed: "Not here" });
  };
  const stopAll = () => app.running.forEach((agent) => agent.kill());
  commands.set("trynket.server.do", act);
  commands.set("trynket.server.stop", stopAll);
  commands.set("trynket.server.version", () => app.found ?? Promise.reject(new Error("command not found")));
  commands.set("workbench.extensions.installExtension", () => (app.installs++, (app.found ??= "0.1.7")));
  const nothing = () => ({ dispose() {} });
  const vscode = {
    window: {
      state: { focused: true }, activeTextEditor: undefined, tabGroups: { activeTabGroup: {}, onDidChangeTabs: nothing },
      onDidChangeActiveTextEditor: nothing, onDidChangeTextEditorSelection: nothing, onDidChangeWindowState: nothing,
    },
    env: { remoteName: "ssh-remote" },
    workspace: { workspaceFolders: [{ uri: { scheme: "vscode-remote", authority: LAB.id, path: "/work/maize" } }] },
    commands: {
      registerCommand: (name: string, run: () => unknown) => (commands.set(name, run), { dispose() {} }),
      executeCommand: async (name: string, ...args: unknown[]) => commands.get(name)!(...args),
    },
    Uri: { file: (path: string) => path },
  };
  const folder = mkdtempSync(join(tmpdir(), "trynket-extension-"));
  cpSync(join(import.meta.dirname, "..", "vscode"), folder, { recursive: true });
  writeFileSync(join(folder, "trynket.json"), JSON.stringify({ key: extensionKey, server: "0.1.7" }));
  const loader = Module as unknown as { _load: (name: string, ...rest: unknown[]) => unknown };
  const load = loader._load;
  loader._load = (name, ...rest) => (name === "vscode" ? vscode : load(name, ...rest));
  const extension = createRequire(import.meta.url)(join(folder, "extension.js"));
  loader._load = load;
  extension.port = (http.address() as AddressInfo).port;
  const context = { subscriptions: [] as { dispose: () => void }[] };
  extension.activate(context);
  app.close = () => context.subscriptions.splice(0).forEach((each) => each.dispose());
  t.after(async () => {
    app.close();
    stopAll();
    http.close();
    await until(() => !findServer(LAB.id));
  });
  return app;
}

async function until(check: () => unknown) {
  for (let k = 0; k < 400; k++) {
    if (check()) return;
    await new Promise((done) => setTimeout(done, 10));
  }
  assert.fail(`Waited too long for: ${check}`);
}

function chat(t: TestContext, saved: SavedChat | null = null, store = join(mkdtempSync(join(tmpdir(), "trynket-test-")), "chats.json")) {
  const spec: AgentSpec = { id: "fake", name: "Fake", command: process.execPath, args: [FAKE], env: { FAKE_STORE: store } };
  const slot = new Slot({ spec, appRoot: "/", saved, defaultCwd: () => "/", watching: () => true, machine: waitForServer });
  t.after(() => slot.stop());
  const say = async (text: string) => {
    slot.send(text);
    await until(() => !slot.busy && !slot.starting);
  };
  return { slot, say, store };
}
const texts = (slot: Slot) => slot.items.map((item) => `${item.kind}: ${"text" in item ? item.text : ""}`);

test("a chat on a server: its agent runs there, and it can be reopened", async (t) => {
  const app = await setup(t);
  await until(() => findServer(LAB.id));
  assert.deepEqual(findServer(LAB.id)!.server, LAB);
  assert.equal(app.installs, 0); // nothing is put on a server before a chat starts there

  const first = chat(t);
  first.slot.switchTo(null, "/work/maize", null, LAB);
  await first.say("grüße 🌽");
  assert.deepEqual(texts(first.slot), ["user: grüße 🌽", "reply: You said grüße 🌽"]);
  assert.equal(app.installs, 1);
  assert.equal(app.running.size, 1);
  assert.deepEqual(first.slot.saved?.server, LAB);
  first.slot.stop();
  await until(() => app.running.size === 0);

  const again = chat(t, first.slot.saved, first.store);
  again.slot.look();
  await until(() => !again.slot.starting);
  assert.deepEqual([texts(again.slot)[0], texts(again.slot).at(-1)], ["user: grüße 🌽", "reply: You said grüße 🌽"]);

  assert.deepEqual(await findServer(LAB.id)!.find("fake-agent.ts:3", import.meta.dirname), { path: FAKE, line: 3 });
  assert.equal(await findServer(LAB.id)!.find("nothing.ts", "/"), null);
  await assert.rejects(findServer(LAB.id)!.picture("a.png", "/"), /Not here/);
});

// What a restart does to a chat: it is written to a file, and found in a new list.
function restart(t: TestContext, before: Slot, sessions: SavedChat[] = []) {
  const saved = JSON.parse(JSON.stringify(remember(before)));
  before.stop();
  const slots = new Map(sessions.map((session, i) => [i + 1, chat(t, session).slot]));
  const add = () => {
    slots.set(slots.size + 1, chat(t).slot);
    return slots.size;
  };
  const i = findAgain(saved, slots, add);
  return { slots, slot: i === undefined ? undefined : slots.get(i), saved, add };
}

test("an unused chat on a server is still there after a restart", async (t) => {
  const app = await setup(t);
  await until(() => findServer(LAB.id));
  const { slot: before } = chat(t);
  before.switchTo(null, "/work/maize", null, LAB);
  await until(() => !before.starting);
  assert.equal(before.saved, null); // nobody used it, so it is not in the saved list

  const { slot, saved, add } = restart(t, before);
  assert.deepEqual([slot?.status().server, slot?.status().cwd], [LAB, "/work/maize"]);
  await until(() => !slot!.starting && app.running.size === 1); // its agent runs on the server
  assert.equal(slot!.cwd, "/work/maize");

  // Without its folder it does not come back at all, rather than on this computer.
  const none = new Map<number, Slot>();
  assert.equal(findAgain({ ...saved, cwd: undefined }, none, add), undefined);
  assert.equal(none.size, 0);
});

test("a restart keeps the folder of an unused chat here, and finds a used one", async (t) => {
  const { slot: unused } = chat(t);
  unused.switchTo(null, tmpdir(), null, null);
  await until(() => !unused.starting);
  const { slot } = restart(t, unused);
  assert.deepEqual([slot?.status().server, slot?.status().cwd], [null, tmpdir()]);

  const { slot: used, say } = chat(t);
  await say("hi");
  const after = restart(t, used, [used.saved!]);
  assert.equal(after.slots.size, 1); // no second chat
  assert.equal(after.slot?.sessionId, used.sessionId);
});

test("the agent from before may stop slowly", async (t) => {
  const app = await setup(t, { slowStop: 100 });
  await until(() => findServer(LAB.id));
  const { slot, say } = chat(t);
  slot.switchTo(null, "/work", null, LAB);
  await say("one");
  // trynket starts again: a new connection, while the old agent still runs.
  slot.stop();
  app.reconnect();
  await until(() => !findServer(LAB.id));
  await until(() => findServer(LAB.id));
  await say("two");
  await new Promise((done) => setTimeout(done, 200));
  await say("three");
  assert.equal(texts(slot).at(-1), "reply: You said three");
  assert.equal(app.running.size, 1);
});

test("closing the VS Code window stops the agent, and the chat says so", async (t) => {
  const app = await setup(t);
  await until(() => findServer(LAB.id));
  const { slot } = chat(t);
  slot.switchTo(null, "/work", null, LAB);
  slot.send("wait");
  await until(() => slot.busy && !slot.starting);
  app.close();
  await until(() => !slot.busy);
  assert.match(texts(slot).at(-1)!, /error: The agent stopped/);
  await until(() => app.running.size === 0);
  assert.equal(findServer(LAB.id), undefined);
});

test("a server with an older version of our part asks for a reload", async (t) => {
  await setup(t, { found: "0.1.6" });
  const { slot, say } = chat(t);
  slot.switchTo(null, "/work", null, LAB);
  await say("hi");
  assert.match(texts(slot).at(-1)!, /Reload the VS Code window/);
});

test("the extension does not trust a program that does not know the key", async (t) => {
  await setup(t, { extensionKey: "another" });
  await new Promise((done) => setTimeout(done, 200));
  assert.equal(findServer(LAB.id), undefined);
});

test("a file on another computer does not go along", async (t) => {
  const { slot, say } = chat(t);
  slot.send("hi", [], { server: LAB.id, file: "/a.R", text: "" });
  await until(() => !slot.busy && !slot.starting);
  await say("there");
  assert.equal(slot.items[0].kind === "user" && slot.items[0].file, undefined);
});

test("names of servers, and links to their files", () => {
  assert.equal(serverName("ssh-remote+lab"), "lab");
  assert.equal(serverName(`ssh-remote+${Buffer.from('{"hostName":"Lab-2","port":22}').toString("hex")}`), "Lab-2");
  assert.equal(serverName("wsl+Ubuntu"), "Ubuntu");
  assert.equal(serverName("dev-container+7b2268"), "dev-container");
  assert.equal(vsCodeLink({ path: "/a b/c.R", line: 4 }, LAB.id), "vscode://vscode-remote/ssh-remote+lab/a%20b/c.R:4");
});
