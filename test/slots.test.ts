// Tests for src/chat/slots.ts, with a fake agent. Run: npm test

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { Slot } from "../src/chat/slots.ts";
import { writeSteps } from "./antigravity-db.ts";
import type { AgentSpec, Item, ItemOf, SavedChat } from "../src/types.ts";

const FAKE = join(import.meta.dirname, "fake-agent.ts");

// A trynket with one slot. start() is like starting the app again: a new slot
// that only knows what the last one saved.
function setup(t: TestContext, { command = process.execPath, env = {}, agentId = "fake", more = {} as Partial<AgentSpec> } = {}) {
  const FAKE_STORE = join(mkdtempSync(join(tmpdir(), "trynket-test-")), "chats.json");
  const app = { watching: true, notes: [] as string[], saved: null as SavedChat | null, start };
  function start(): Slot {
    const slot = new Slot({
      spec: { id: agentId, name: "Fake", command, args: [FAKE], env: { FAKE_STORE, ...env }, ...more },
      appRoot: "/",
      saved: app.saved,
      defaultCwd: () => "/",
      watching: () => app.watching,
    });
    slot.on("save", () => (app.saved = slot.saved));
    slot.on("notify", (note) => app.notes.push(note.title));
    t.after(() => slot.stop());
    return slot;
  }
  return app;
}

async function until(check: () => unknown, what = check.toString()) {
  for (let k = 0; k < 400; k++) {
    if (check()) return;
    await new Promise((done) => setTimeout(done, 10));
  }
  assert.fail(`Waited too long for: ${what}`);
}

const ready = (slot: Slot) => until(() => slot.agent && !slot.starting, "the agent to be ready");
const quiet = (slot: Slot) => until(() => !slot.busy && !slot.starting, "the reply to end");
const texts = (slot: Slot) =>
  slot.items.map((item) => `${item.kind}: ${"text" in item ? item.text : "title" in item ? item.title : ""}`);
const allOf = <K extends Item["kind"]>(slot: Slot, kind: K) => slot.items.filter((item): item is ItemOf<K> => item.kind === kind);

async function say(slot: Slot, text: string) {
  slot.send(text);
  await quiet(slot);
}

test("a message gets its reply", async (t) => {
  const slot = setup(t).start();
  await say(slot, "hi");
  assert.deepEqual(texts(slot), ["user: hi", "reply: You said hi"]);
  assert.equal(slot.state, "free");
});

test("an unused chat is not saved", async (t) => {
  const app = setup(t);
  const slot = app.start();
  slot.look();
  await ready(slot);
  assert.equal(slot.saved, null);
  await say(slot, "hi");
  assert.equal(app.saved?.sessionId, slot.sessionId);
  assert.equal(app.saved?.agentId, "fake");
  assert.equal(slot.view().agentName, "Fake");
});

test("a saved chat that is gone becomes a new one", async (t) => {
  const app = setup(t);
  app.saved = { sessionId: "gone", cwd: "/" };
  const slot = app.start();
  await say(slot, "hi");
  assert.deepEqual(slot.items.map((item) => item.kind), ["note", "user", "reply"]);
  assert.notEqual(app.saved?.sessionId, "gone");
});

test("a message sent while an old chat loads stays, below the history", async (t) => {
  const app = setup(t);
  const first = app.start();
  await say(first, "one");
  first.stop();

  const slot = app.start();
  slot.look();
  await until(() => slot.loading);
  slot.send("two");
  assert.equal(slot.busy, true);
  await quiet(slot);
  assert.deepEqual(texts(slot), [
    "user: one", "reply: Let me look.", "tool: Reading a file", "reply: You said one",
    "user: two", "reply: You said two",
  ]);
});

test("an old chat shows all at once, not message by message", async (t) => {
  const app = setup(t);
  const first = app.start();
  await say(first, "one");
  first.stop();

  const slot = app.start();
  const shown: string[] = [];
  slot.on("item", () => shown.push("item"));
  slot.on("reset", () => shown.push(`reset ${slot.items.length}`));
  slot.look();
  assert.equal(slot.status().thinking, true);
  await ready(slot);
  assert.deepEqual(shown, ["reset 4"]);
  assert.equal(slot.status().thinking, false);
});

test("messages have a time; those of an old chat come from Claude Code's file", async (t) => {
  const app = setup(t, { agentId: "claude" });
  const first = app.start();
  const before = Date.now();
  await say(first, "one");
  for (const item of [allOf(first, "user")[0], allOf(first, "reply")[0]]) assert.ok(item.at! >= before && item.at! <= Date.now());
  first.stop();

  const folder = mkdtempSync(join(tmpdir(), "trynket-test-"));
  mkdirSync(join(folder, "projects", "-my-project"), { recursive: true });
  const lines = [
    { type: "user", uuid: "asked-one", timestamp: "2026-01-02T10:00:00.000Z" },
    { type: "assistant", uuid: "x1", timestamp: "2026-01-02T10:01:00.000Z", message: { id: "answered-one" } },
    { type: "assistant", uuid: "x2", timestamp: "2026-01-02T10:02:00.000Z", message: { id: "answered-one" } },
  ];
  // the last line is cut off, as while Claude Code writes it
  writeFileSync(join(folder, "projects", "-my-project", `${first.sessionId}.jsonl`), `${lines.map((line) => JSON.stringify(line)).join("\n")}\n{"type":"us`);
  process.env.CLAUDE_CONFIG_DIR = folder;
  t.after(() => delete process.env.CLAUDE_CONFIG_DIR);

  const again = app.start();
  again.look();
  await ready(again);
  assert.equal(allOf(again, "user")[0].at, Date.parse("2026-01-02T10:00:00.000Z"));
  // what it said between its steps is not in the file, so it has no time
  assert.deepEqual(allOf(again, "reply").map((item) => item.at), [undefined, Date.parse("2026-01-02T10:02:00.000Z")]);
});

test("a message sent after a crash stays, and the chat goes on", async (t) => {
  const slot = setup(t).start();
  await say(slot, "die");
  await until(() => !slot.agent);
  assert.ok(texts(slot).some((text) => text.includes("exit code 3")));

  const { sessionId } = slot;
  await say(slot, "again");
  assert.equal(slot.sessionId, sessionId);
  assert.deepEqual(texts(slot).slice(-2), ["user: again", "reply: You said again"]);
  assert.equal(texts(slot).filter((text) => text === "user: again").length, 1);
});

test("text after a tool call is a new message", async (t) => {
  const slot = setup(t).start();
  await say(slot, "tool");
  assert.deepEqual(texts(slot), ["user: tool", "reply: Let me look.", "tool: Reading a file", "reply: You said tool"]);
});

test("stopping before the agent is ready does not send the message", async (t) => {
  const slot = setup(t).start();
  slot.send("hi");
  slot.cancel();
  assert.equal(slot.busy, false);
  await ready(slot);
  await new Promise((done) => setTimeout(done, 50));
  assert.deepEqual(texts(slot), ["user: hi", "error: Stopped."]);
});

test("stopping a reply", async (t) => {
  const slot = setup(t).start();
  slot.send("wait");
  await ready(slot);
  await new Promise((done) => setTimeout(done, 50));
  slot.cancel();
  await quiet(slot);
  assert.deepEqual(texts(slot), ["user: wait", "error: Stopped."]);
});

test("a new chat while a message waits for the agent", async (t) => {
  const slot = setup(t).start();
  const first = slot.view().chatKey;
  slot.send("old");
  assert.equal(slot.view().chatKey, first);
  slot.switchTo(null, "/");
  assert.notEqual(slot.view().chatKey, first);
  await say(slot, "new");
  assert.deepEqual(texts(slot), ["user: new", "reply: You said new"]);
});

test("permission: the slot needs you until you answer", async (t) => {
  const slot = setup(t).start();
  slot.send("ask");
  await until(() => slot.agent?.waiting);
  assert.equal(slot.state, "needs");
  const card = allOf(slot, "permission").at(-1)!;
  slot.approve(card.id, "yes");
  await quiet(slot);
  assert.equal(card.answer, "Allow");
  assert.equal(slot.state, "free");
});

test("an edit shows its changes, before you allow it and after", async (t) => {
  const slot = setup(t).start();
  slot.send("edit");
  await until(() => slot.agent?.waiting);
  const card = allOf(slot, "permission").at(-1)!;
  const change = { added: 2, removed: 1, parts: [[" let a;", "-let b;", "+let c;", "+let d;"]], hidden: 0 };
  assert.deepEqual(card.changes, [{ file: "/a.js", ...change }]);
  slot.approve(card.id, "yes");
  await quiet(slot);
  // now it is known where: the first changed line, not the line above it
  assert.deepEqual(allOf(slot, "tool")[0].changes, [{ file: "/a.js:41", ...change }]);
});

test("an approval nobody waits for can no longer be answered", async (t) => {
  const slot = setup(t).start();
  slot.send("ask");
  await until(() => slot.agent?.waiting);
  const card = allOf(slot, "permission").at(-1)!;
  slot.cancel();
  assert.equal(card.answer, "Cancelled");
  slot.approve(card.id, "yes");
  assert.equal(card.answer, "Cancelled");
  await quiet(slot);
});

test("a reply that ends while you look elsewhere lights the slot, however it ends", async (t) => {
  const app = setup(t);
  const slot = app.start();
  app.watching = false;
  await say(slot, "refuse");
  assert.equal(slot.state, "needs");
  assert.deepEqual(app.notes, ["Fake is done"]);
  app.watching = true;
  slot.look();
  assert.equal(slot.state, "free");
});

test("an agent that is not installed says so in the chat", async (t) => {
  const slot = setup(t, { command: "no-such-agent" }).start();
  await say(slot, "hi");
  assert.match(texts(slot).at(-1)!, /"no-such-agent" was not found/);
  assert.equal(slot.agent, null);
});

test("a signed-out local Codex points to the installed CLI", async (t) => {
  const slot = setup(t, { agentId: "codex", env: { FAKE_SIGNED_OUT: "1" } }).start();
  await say(slot, "hi");
  assert.equal(texts(slot).at(-1), "error: Could not start Fake: Sign in with codex login, then try again.");
});

test("a script whose agent program is not installed says so in the chat", async (t) => {
  const more = { script: "fake.js", program: "no-such-program", programEnv: "NO_SUCH_PROGRAM", path: [] };
  const slot = setup(t, { more }).start();
  await say(slot, "hi");
  assert.match(texts(slot).at(-1)!, /"no-such-program" was not found/);
  assert.equal(slot.agent, null);
});

test("past chats leave out the one held now", async (t) => {
  const slot = setup(t).start();
  await say(slot, "one");
  const first = slot.sessionId;
  slot.switchTo(null, "/");
  await say(slot, "two");
  assert.deepEqual((await slot.pastChats()).map((s) => [s.agentId, s.sessionId]), [["fake", first]]);
});

test("thinking, steps and their output stay in the chat", async (t) => {
  const slot = setup(t).start();
  await say(slot, "work");
  assert.deepEqual(texts(slot), [
    "user: work", "thought: Let me think.", "tool: Run the tests", "tool: Find the bug", "tool: Long job", "reply: You said work",
  ]);
  const [test, helper, long] = allOf(slot, "tool");
  assert.equal(test.status, "failed");
  assert.equal(test.command, "npm test");
  assert.equal(test.detail, "```\n1 failed\n```"); // shown as printed
  // a helper agent's steps are inside its own step
  assert.deepEqual(helper.steps.map((step) => [step.title, step.detail]), [["Read a.js", "```\nlet a;\n```"]]);
  assert.equal(helper.detail, "Found it.");
  assert.equal(long.status, "stopped"); // it never ended, but the turn did
});

test("steps from Codex and Antigravity show their command and what it printed", async (t) => {
  const slot = setup(t).start();
  await say(slot, "others");
  const [codex, antigravity, ...more] = allOf(slot, "tool");
  assert.deepEqual([codex.title, codex.command, codex.detail], ["ls", "ls", "```\na.js\nb.js\n```"]);
  assert.deepEqual([antigravity.title, antigravity.command, antigravity.detail], ["Count lines", "wc -l a.js", "```\n3 a.js\n```"]);
  assert.deepEqual(more, []); // its question is shown as a question, not as a step
});

test("an old Antigravity chat: your messages get their times by their place", async (t) => {
  const app = setup(t, { agentId: "antigravity", env: { NO_USER_IDS: "1" } });
  const first = app.start();
  await say(first, "one");
  await say(first, "two");
  first.stop();

  const home = mkdtempSync(join(tmpdir(), "trynket-test-"));
  writeSteps(join(home, ".gemini", "antigravity-cli", "conversations", `${first.sessionId}.db`), [
    { type: 14, start: Date.parse("2026-01-02T10:00:00.000Z") },
    { type: 15, start: Date.parse("2026-01-02T10:00:01.000Z") },
    { type: 14, start: Date.parse("2026-01-02T10:05:00.000Z") },
  ]);
  const before = process.env.HOME;
  process.env.HOME = home;
  t.after(() => (process.env.HOME = before));

  const again = app.start();
  again.look();
  await ready(again);
  assert.deepEqual(allOf(again, "user").map((item) => [item.text, item.at]), [
    ["one", Date.parse("2026-01-02T10:00:00.000Z")],
    ["two", Date.parse("2026-01-02T10:05:00.000Z")],
  ]);
});

test("the to-do list stays until everything is done", async (t) => {
  const slot = setup(t).start();
  await say(slot, "work");
  assert.deepEqual(slot.status().plan.map((entry) => entry.status), ["completed", "pending"]);
  slot.onUpdate({ sessionUpdate: "plan", entries: [{ content: "Look", status: "completed", priority: "medium" }] });
  await say(slot, "hi");
  assert.deepEqual(slot.status().plan, []);
});

async function ask(t: TestContext) {
  const slot = setup(t).start();
  slot.send("question");
  await until(() => slot.agent?.waiting);
  return { slot, card: allOf(slot, "question").at(-1)! };
}

test("questions: your answers reach the agent", async (t) => {
  const { slot, card } = await ask(t);
  assert.equal(slot.state, "needs");
  assert.deepEqual(card.questions.map((q) => [q.name, q.multiple, q.choices?.map((c) => c.label), q.input]), [
    ["question_0", false, ["Red", "Blue"], "question_0_custom"],
    ["question_1", true, ["S", "L"], "question_1_custom"],
  ]);
  slot.reply(card.id, { question_0_custom: "Green", question_1: ["S", "L"] });
  await quiet(slot);
  assert.equal(card.answer, "S, L, Green");
  assert.deepEqual(JSON.parse(allOf(slot, "reply").at(-1)!.text), {
    action: "accept",
    content: { question_0_custom: "Green", question_1: ["S", "L"] },
  });
  assert.equal(slot.state, "free");
});

test("questions: skipping them all", async (t) => {
  const { slot, card } = await ask(t);
  slot.reply(card.id, {});
  await quiet(slot);
  assert.equal(card.answer, "Skipped");
  assert.deepEqual(JSON.parse(allOf(slot, "reply").at(-1)!.text), { action: "decline" });
});

test("questions: stopping the turn closes them", async (t) => {
  const { slot, card } = await ask(t);
  slot.cancel();
  assert.equal(card.answer, "Cancelled");
  await quiet(slot);
  assert.equal(slot.state, "free");
});

const IMAGE = { mimeType: "image/png", data: "aGk=" };

test("the open file goes along with a message, and comes back as a label", async (t) => {
  const app = setup(t);
  const slot = app.start();
  const editor = { file: "/a.R:2-3", text: "x <- 1" };
  slot.send("what is this", [], editor);
  await quiet(slot);
  slot.send("/compact", [], editor); // a command gets no file
  await quiet(slot);
  assert.deepEqual(allOf(slot, "user").map((item) => [item.text, item.file]), [["what is this", "/a.R:2-3"], ["/compact", undefined]]);
  slot.stop();

  const again = app.start(); // reads the chat back from the agent
  again.look();
  await ready(again);
  assert.deepEqual(allOf(again, "user").map((item) => [item.text, item.file]), [["what is this", "/a.R:2-3"], ["/compact", undefined]]);
});

test("dropped files go along with a message, and come back as names", async (t) => {
  const app = setup(t);
  const slot = app.start();
  const files = [{ path: "/data/a b.csv", folder: false }, { path: "/data/figures", folder: true }];
  slot.send("compare", [], { file: "/a.R", text: "" }, [...files, { path: "/x", folder: false, server: "ssh-remote+lab" }]);
  await quiet(slot);
  slot.send("", [], null, files.slice(0, 1)); // nothing typed
  await quiet(slot);
  const said = [["compare", files, "/a.R"], ["", files.slice(0, 1), undefined]];
  assert.deepEqual(allOf(slot, "user").map((item) => [item.text, item.files, item.file]), said);
  slot.stop();

  const again = app.start(); // reads the chat back from the agent
  again.look();
  await ready(again);
  assert.deepEqual(allOf(again, "user").map((item) => [item.text, item.files, item.file]), said);
});

test("images go to the agent with the message", async (t) => {
  const slot = setup(t).start();
  slot.send("look", [IMAGE]);
  await quiet(slot);
  assert.deepEqual(texts(slot), ["user: look", "reply: 1 image(s). You said look"]);
  assert.deepEqual(allOf(slot, "user")[0].images, [IMAGE]);
});

test("Codex receives slash commands before the images without changing Claude's prompt order", async (t) => {
  const codex = setup(t, { agentId: "codex" }).start();
  const claude = setup(t, { agentId: "claude" }).start();
  for (const slot of [codex, claude]) slot.send("/status", [IMAGE, IMAGE]);
  await Promise.all([quiet(codex), quiet(claude)]);
  assert.equal(texts(codex).at(-1), "reply: Status with 2 image(s)");
  assert.equal(texts(claude).at(-1), "reply: 2 image(s). You said /status");
});

test("an agent that cannot read images says so", async (t) => {
  const slot = setup(t, { env: { NO_IMAGES: "1" } }).start();
  slot.send("look", [IMAGE]);
  await quiet(slot);
  assert.deepEqual(texts(slot), ["user: look", "error: Fake cannot read images."]);
});

test("messages typed while the agent is busy are sent in turn", async (t) => {
  const slot = setup(t).start();
  slot.look();
  await ready(slot);
  slot.send("one");
  slot.send("two");
  slot.send("three");
  slot.send("four");
  assert.deepEqual(slot.waiting.map((message) => message.text), ["two", "three", "four"]);
  slot.takeBack(slot.waiting[1].id);
  await until(() => !slot.busy && !slot.waiting.length);
  assert.deepEqual(allOf(slot, "user").map((item) => item.text), ["one", "two", "four"]);
  assert.deepEqual(allOf(slot, "reply").map((item) => item.text), ["You said one", "You said two", "You said four"]);
});

test("stopping a reply sends the message that waits", async (t) => {
  const slot = setup(t).start();
  slot.look();
  await ready(slot);
  slot.send("wait");
  slot.send("hi");
  slot.cancel();
  await until(() => !slot.busy && !slot.waiting.length);
  assert.deepEqual(texts(slot), ["user: wait", "error: Stopped.", "user: hi", "reply: You said hi"]);
});

test("after a crash a waiting message is kept, and the next send sends it first", async (t) => {
  const slot = setup(t).start();
  slot.look();
  await ready(slot);
  slot.send("die");
  slot.send("two");
  await quiet(slot);
  assert.equal(slot.waiting.length, 1);
  slot.send("");
  await until(() => !slot.busy && !slot.waiting.length);
  assert.equal(texts(slot).at(-1), "reply: You said two");
});

test("settings: only lists, and a choice reaches the agent", async (t) => {
  const slot = setup(t).start();
  slot.look();
  await ready(slot);
  const [model, ...others] = slot.status().settings;
  assert.deepEqual([model.kind, model.value, others.length], ["model", "big", 0]);
  assert.deepEqual(model.choices[0], { value: "big", label: "Big", description: "Smart" });
  await slot.setSetting("model", "small");
  assert.equal(slot.status().settings[0].value, "small");
  await assert.rejects(slot.setSetting("model", "broken"), /No such model/);
});

test("a click makes the chat shorter", async (t) => {
  const slot = setup(t).start();
  await say(slot, "hi");
  assert.equal(slot.status().full, null);
  slot.release();
  await quiet(slot);
  assert.equal(slot.status().full, 0.1);
});

test("making the chat shorter is one step, also in an old chat, without the summary", async (t) => {
  const app = setup(t);
  const slot = app.start();
  await say(slot, "/compact");
  const steps = (of: typeof slot) => allOf(of, "tool").filter((item) => item.toolId === "c1").map((item) => [item.title, item.status]);
  assert.deepEqual(steps(slot), [["Compacted the chat", "completed"]]);
  slot.stop();

  const again = app.start();
  again.look();
  await ready(again);
  assert.deepEqual(steps(again), [["Compacted the chat", "completed"]]);
  assert.deepEqual(allOf(again, "user").map((item) => item.text), ["/compact"]);
});

test("notes in an old chat are not shown as if you had said them", async (t) => {
  const slot = setup(t).start();
  slot.look();
  await ready(slot);
  slot.loading = true;
  const said = (text: string, messageId: string) =>
    slot.onUpdate({ sessionUpdate: "user_message_chunk", content: { type: "text", text }, messageId });
  said("<ide_opened_file>The user opened the file /a.R in the IDE.</ide_opened_file>", "1");
  said("what is <ide_opened_file>?", "1");
  said("[Request interrupted by user]", "2");
  said("go on", "3");
  assert.deepEqual(texts(slot), ["user: what is <ide_opened_file>?", "error: Stopped.", "user: go on"]);
});

test("two agents with the same display name keep separate commands and queues", async (t) => {
  const claude = setup(t, { agentId: "claude" }).start();
  const codex = setup(t, { agentId: "codex" }).start();
  await Promise.all([say(claude, "fill"), say(codex, "fill")]);
  assert.equal(claude.saved?.agentId, "claude");
  assert.equal(codex.saved?.agentId, "codex");
  codex.onUpdate({ sessionUpdate: "available_commands_update", availableCommands: [{ name: "review", description: "Review" }] });
  assert.deepEqual(claude.view().commands.map(c => c.name), ["compact"]);
  codex.release();
  claude.release();
  await Promise.all([quiet(claude), say(codex, "/review")]);
  assert.deepEqual(allOf(claude, "user").map(item => item.text), ["fill", "/compact"]);
  assert.deepEqual(allOf(codex, "user").map(item => item.text), ["fill", "/review"]);
});

test("a full chat is made shorter before the next message", async (t) => {
  const slot = setup(t).start();
  await say(slot, "fill");
  assert.equal(slot.status().full, 1);
  slot.send("hi");
  await until(() => !slot.busy && !slot.waiting.length);
  assert.deepEqual(allOf(slot, "user").map((item) => item.text), ["fill", "/compact", "hi"]);
});

test("a chat that stays full is only made shorter once", async (t) => {
  const slot = setup(t, { env: { STAYS_FULL: "1" } }).start();
  await say(slot, "fill");
  slot.send("hi");
  slot.send("again");
  await until(() => !slot.busy && !slot.waiting.length);
  assert.deepEqual(allOf(slot, "user").map((item) => item.text), ["fill", "/compact", "hi", "again"]);
});

test("a chat's title: the first message, cut short, until the agent names it", async (t) => {
  const slot = setup(t).start();
  assert.equal(slot.title, null);
  await say(slot, "Please read the sales table in data/sales.csv and draw one box for each group of shops");
  assert.equal(slot.title, "Please read the sales table in data/sales.csv and draw one…");
  slot.onUpdate({ sessionUpdate: "session_info_update", title: "Box plot of the sales table" });
  assert.equal(slot.title, "Box plot of the sales table");
});

test("unsent messages and an unseen reply are still there after a restart", async (t) => {
  const app = setup(t);
  const before = app.start();
  before.send("die");
  before.send("later");
  await quiet(before);
  app.watching = false;
  before.finishedOutside();
  app.saved = before.saved;

  app.watching = true;
  const after = app.start();
  assert.deepEqual(after.waiting.map((message) => message.text), ["later"]);
  assert.equal(after.state, "needs");
  after.look();
  assert.equal(app.saved?.unseen, undefined);
  await ready(after);
  assert.equal(after.waiting.length, 1); // nothing is sent by itself
  after.send("");
  await until(() => texts(after).includes("reply: You said later"));
  assert.equal(app.saved?.waiting, undefined);
});
