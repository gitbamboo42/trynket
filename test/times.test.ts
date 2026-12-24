// When the messages of old chats were said, from the files each agent keeps.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readAntigravityTimes } from "../src/chat/antigravity.ts";
import { readCodexTimes } from "../src/chat/codex.ts";
import { readTimes } from "../src/chat/times.ts";
import { writeSteps } from "./antigravity-db.ts";

const folder = () => mkdtempSync(join(tmpdir(), "trynket-test-"));

test("Codex: a message's time is when it ended", async () => {
  const codex = folder();
  mkdirSync(join(codex, "sessions", "2026", "01", "02"), { recursive: true });
  const ended = (timestamp: string, type: string, id: string) =>
    JSON.stringify({ timestamp, type: "event_msg", payload: { type: "item_completed", item: { type, id } } });
  const lines = [
    JSON.stringify({ timestamp: "2026-01-02T09:59:00.000Z", type: "session_meta", payload: {} }),
    ended("2026-01-02T10:00:00.000Z", "UserMessage", "asked-1"),
    JSON.stringify({ timestamp: "2026-01-02T10:00:30.000Z", type: "response_item", payload: { type: "message", id: "said-1" } }),
    ended("2026-01-02T10:01:00.000Z", "AgentMessage", "said-1"),
  ];
  // the last line is cut off, as while Codex writes it
  writeFileSync(join(codex, "sessions", "2026", "01", "02", "rollout-2026-01-02T03-59-00-chat-1.jsonl"), `${lines.join("\n")}\n{"time`);
  assert.deepEqual(
    [...(await readCodexTimes("chat-1", codex))],
    [["asked-1", Date.parse("2026-01-02T10:00:00.000Z")], ["said-1", Date.parse("2026-01-02T10:01:00.000Z")]],
  );
  assert.equal((await readCodexTimes("chat-2", codex)).size, 0);
});

test("Antigravity: a step's time is when it ended, or else when it started", async () => {
  const gemini = folder();
  writeSteps(join(gemini, "conversations", "chat-1.db"), [
    { type: 14, start: Date.parse("2026-01-02T10:00:00.123Z") },
    { type: 15, start: Date.parse("2026-01-02T10:00:01.000Z"), end: Date.parse("2026-01-02T10:00:09.500Z") },
    { type: 14, start: Date.parse("2026-01-02T10:05:00.000Z") },
  ]);
  assert.deepEqual([...(await readAntigravityTimes("chat-1", gemini))], [
    ["said-1", Date.parse("2026-01-02T10:00:00.123Z")],
    ["step-1", Date.parse("2026-01-02T10:00:09.500Z")],
    ["said-2", Date.parse("2026-01-02T10:05:00.000Z")],
  ]);
  assert.equal((await readAntigravityTimes("chat-2", gemini)).size, 0);
  assert.equal((await readAntigravityTimes("../chat-1", gemini)).size, 0);
});

test("an agent with no reader gets no times", async () => {
  assert.equal((await readTimes("someone-else", "chat-1")).size, 0);
});
