// A tiny ACP agent for the tests. It needs no login and no network.
//
// Like Claude Code, it only keeps chats in which something was said. They live
// in the file named by FAKE_STORE, so they outlast the program.
//
// What you say decides what it does: "tool" uses a tool, "ask" asks for
// permission, "edit" changes a file and asks first, "question" asks the user something, "work" thinks, plans and uses
// a helper agent, "others" uses steps the way Codex and Antigravity send them, "fill" fills its memory, "/compact" empties it, "wait" never finishes, "refuse" stops early, "die" crashes it.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

type Params = { clientCapabilities?: { session?: { compaction?: object } }; sessionId: string; value?: string; prompt: { type: string; text?: string }[] };

const store = process.env.FAKE_STORE!;
const chats: Record<string, string[]> = existsSync(store) ? JSON.parse(readFileSync(store, "utf8")) : {};
const write = (message: object) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
const update = (sessionId: string, u: object) => write({ method: "session/update", params: { sessionId, update: u } });
const says = (sessionId: string, role: "user" | "agent", text: string, messageId?: string) =>
  update(sessionId, { sessionUpdate: `${role}_message_chunk`, content: { type: "text", text }, messageId });
const useTool = (id: string) => {
  update(id, { sessionUpdate: "tool_call", toolCallId: "t1", title: "Reading a file", status: "pending" });
  update(id, { sessionUpdate: "tool_call_update", toolCallId: "t1", status: "completed" });
};

// As Claude Code does, if the app says it can show this. Else an old chat has the summary as a message.
let showsShorter = false;
const shorter = (id: string, status: string) => {
  if (showsShorter) update(id, { sessionUpdate: "compaction_update", compactionId: "c1", status, summary: [{ type: "text", text: "A long summary" }] });
  else if (status === "completed") says(id, "user", "A long summary", "c1");
};

const printed = (text: string) => [{ type: "content", content: { type: "text", text } }];

// What Claude Code sends for two questions: pick one, and pick several.
const FORM = {
  type: "object",
  properties: {
    question_0: {
      type: "string",
      title: "Color",
      description: "Which color?",
      oneOf: [{ const: "Red", title: "Red", description: "Warm" }, { const: "Blue", title: "Blue" }],
    },
    question_0_custom: { type: "string", title: "Other" },
    question_1: { type: "array", title: "Sizes", description: "Which sizes?", items: { anyOf: [{ const: "S", title: "S" }, { const: "L", title: "L" }] } },
    question_1_custom: { type: "string", title: "Other" },
  },
};

// Two settings, as Claude Code sends them.
let model = "big";
const settings = () => [
  { id: "model", name: "Model", category: "model", type: "select", currentValue: model, options: [{ value: "big", name: "Big", description: "Smart" }, { value: "small", name: "Small" }] },
  { id: "fast", name: "Fast", type: "boolean", currentValue: false },
];
const memory = (id: string, used: number) => update(id, { sessionUpdate: "usage_update", used, size: 200 });

function work(id: string) {
  const step = (toolCallId: string, title: string, kind: string, parentToolUseId?: string, rawInput?: object) =>
    update(id, {
      sessionUpdate: "tool_call", toolCallId, title, kind, status: "pending", rawInput,
      _meta: { claudeCode: { toolName: kind, parentToolUseId } },
    });
  const end = (toolCallId: string, status: string, text: string) =>
    update(id, { sessionUpdate: "tool_call_update", toolCallId, status, content: printed(text) });
  update(id, { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Let me " } });
  update(id, { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "think." } });
  update(id, { sessionUpdate: "plan", entries: [{ content: "Look", status: "completed", priority: "medium" }, { content: "Fix", status: "pending", priority: "medium" }] });
  step("w1", "npm test", "execute", undefined, { command: "npm test", description: "Run the tests" });
  end("w1", "failed", "1 failed");
  step("w2", "Find the bug", "think");
  step("w3", "Read a.js", "read", "w2");
  end("w3", "completed", "let a;");
  end("w2", "completed", "Found it.");
  step("w4", "Long job", "execute"); // never ends
}

// Steps as Codex and Antigravity send them.
function others(id: string) {
  // Codex: the command in a shell, and what it printed in pieces in _meta
  update(id, {
    sessionUpdate: "tool_call", toolCallId: "c1", title: "ls", kind: "execute", status: "in_progress",
    rawInput: { command: "/bin/zsh -lc ls" }, content: [{ type: "terminal", terminalId: "c1" }],
  });
  update(id, { sessionUpdate: "tool_call_update", toolCallId: "c1", _meta: { terminal_output_delta: { data: "a.js\n", terminal_id: "c1" } } });
  update(id, { sessionUpdate: "tool_call_update", toolCallId: "c1", status: "completed", _meta: { terminal_output_delta: { data: "b.js\n", terminal_id: "c1" } } });
  // Antigravity: its own names, plain output, and a step for each question it asks
  update(id, { sessionUpdate: "tool_call", toolCallId: "g1", title: "wc -l a.js", kind: "execute", status: "in_progress", rawInput: { CommandLine: "wc -l a.js", toolSummary: "Count lines" } });
  update(id, { sessionUpdate: "tool_call_update", toolCallId: "g1", status: "completed", content: printed("3 a.js\r\n") });
  update(id, { sessionUpdate: "tool_call", toolCallId: "g2", name: "ask_question", title: "Run ask_question", kind: "other", status: "completed" });
}

let waiting: number | null = null; // the prompt that has not been answered yet
let asking: string | null = null;
let afterAnswer: (() => void) | null = null;

function finish(stopReason: string) {
  write({ id: waiting, result: { stopReason } });
  waiting = null;
}

const handlers: Record<string, (id: number, params: Params) => void> = {
  initialize: (id, { clientCapabilities }) => {
    showsShorter = !!clientCapabilities?.session?.compaction;
    write({ id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true, promptCapabilities: { image: !process.env.NO_IMAGES } } } });
  },
  "session/new": (id) => {
    if (process.env.FAKE_SIGNED_OUT) return write({ id, error: { code: -32000, message: "Authentication required" } });
    const sessionId = `chat-${process.pid}-${id}`;
    write({ id, result: { sessionId, configOptions: settings() } });
    update(sessionId, { sessionUpdate: "available_commands_update", availableCommands: [{ name: "compact", description: "Make the chat shorter" }] });
  },
  "session/set_config_option": (id, { value }) => {
    if (value === "broken") return write({ id, error: { code: -32602, message: "No such model" } });
    model = value!;
    write({ id, result: { configOptions: settings() } });
  },
  "session/load": (id, { sessionId }) => {
    // slow, so a test can type while the chat is loading
    setTimeout(() => {
      if (!chats[sessionId]) return write({ id, error: { code: -32002, message: "Resource not found" } });
      for (const text of chats[sessionId]) {
        if (text === "/compact") shorter(sessionId, "completed");
        says(sessionId, "user", text, process.env.NO_USER_IDS ? undefined : `asked-${text}`); // Antigravity's have none
        says(sessionId, "agent", "Let me look.");
        useTool(sessionId);
        says(sessionId, "agent", `You said ${text}`, `answered-${text}`);
      }
      write({ id, result: {} });
    }, 150);
  },
  "session/list": (id) => {
    write({ id, result: { sessions: Object.keys(chats).map((sessionId) => ({ sessionId, cwd: "/", title: sessionId })) } });
  },
  "session/cancel": () => finish("cancelled"),
  "session/prompt": (id, { sessionId, prompt }) => {
    const text = prompt.find((block) => block.type === "text")?.text ?? "";
    const all = prompt.flatMap((block) => (block.type === "text" ? [block.text!] : [])).join("");
    const images = prompt.filter((block) => block.type === "image").length;
    waiting = id;
    chats[sessionId] = [...(chats[sessionId] ?? []), all];
    writeFileSync(store, JSON.stringify(chats));
    // Like Codex, only recognize /status at the very start of a prompt.
    if (prompt[0]?.text === "/status") {
      says(sessionId, "agent", `Status with ${images} image(s)`);
      return finish("end_turn");
    }
    if (text === "die") process.exit(3);
    if (text === "wait") return;
    if (text === "refuse") return finish("refusal");
    if (text === "ask") {
      asking = "ask-1";
      const options = [{ optionId: "yes", name: "Allow", kind: "allow_once" }, { optionId: "no", name: "Reject", kind: "reject_once" }];
      write({ id: asking, method: "session/request_permission", params: { sessionId, toolCall: { toolCallId: "t2", title: "Delete it" }, options } });
      return;
    }
    if (text === "edit") {
      // As Claude Code does: first only the piece that changes, later also its line.
      asking = "ask-1";
      const piece = { type: "diff", path: "/a.js", oldText: "let a;\nlet b;", newText: "let a;\nlet c;\nlet d;" };
      const options = [{ optionId: "yes", name: "Allow", kind: "allow_once" }];
      update(sessionId, { sessionUpdate: "tool_call", toolCallId: "e1", title: "Edit a.js", kind: "edit", status: "pending", content: [piece], locations: [{ path: "/a.js" }] });
      write({ id: asking, method: "session/request_permission", params: { sessionId, toolCall: { toolCallId: "e1", title: "Edit a.js" }, options } });
      afterAnswer = () =>
        update(sessionId, { sessionUpdate: "tool_call_update", toolCallId: "e1", status: "completed", content: [piece], locations: [{ path: "/a.js", line: 40 }] });
      return;
    }
    if (text === "question") {
      asking = "ask-2";
      write({ id: asking, method: "elicitation/create", params: { mode: "form", sessionId, message: "Please answer.", requestedSchema: FORM } });
      return;
    }
    if (text === "work") work(sessionId);
    if (text === "others") others(sessionId);
    if (text === "fill") memory(sessionId, 200);
    if (text === "/compact") {
      shorter(sessionId, "in_progress");
      shorter(sessionId, "completed");
      memory(sessionId, process.env.STAYS_FULL ? 200 : 20);
    }
    if (images) says(sessionId, "agent", `${images} image(s). `);
    if (text === "tool") {
      says(sessionId, "agent", "Let me look.");
      useTool(sessionId);
    }
    says(sessionId, "agent", "You said ");
    says(sessionId, "agent", text);
    finish("end_turn");
  },
};

createInterface({ input: process.stdin }).on("line", (line) => {
  const message = JSON.parse(line);
  if (message.method) return handlers[message.method]?.(message.id, message.params);
  if (message.id !== asking || waiting === null) return;
  // the answer to "ask" or "question"
  if (asking === "ask-2") says(Object.keys(chats).at(-1)!, "agent", JSON.stringify(message.result));
  afterAnswer?.();
  afterAnswer = null;
  finish("end_turn");
});
