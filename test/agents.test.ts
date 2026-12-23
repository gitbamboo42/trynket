import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { remoteSpec } from "../src/chat/agent.ts";
import { pastSessions } from "../src/chat/history.ts";
import type { AgentSpec, PastChat } from "../src/types.ts";

const agents: AgentSpec[] = JSON.parse(readFileSync(new URL("../agents.json", import.meta.url), "utf8"));
const codex = agents.find((agent) => agent.id === "codex")!;
const claude = agents.find((agent) => agent.id === "claude")!;

test("Codex uses the bundled adapter locally and the server's command remotely", () => {
  const remote = remoteSpec(codex);
  assert.equal(remote.command, "codex-acp");
  assert.equal(remote.script, undefined);
  assert.match(codex.script!, /codex-acp\/dist\/index\.js$/);
  assert.equal(remoteSpec(claude), claude);
});

const chat = (agentId: string, day: number): PastChat => ({
  agentId, sessionId: "shared-id", title: "Chat", cwd: "/project", updatedAt: `2026-12-0${day}`,
});

test("history distinguishes the same session ID on different agents and servers", () => {
  const local = chat("codex", 1);
  const other = chat("claude", 2);
  const remote = { ...chat("codex", 3), server: { id: "ssh-remote+lab", name: "lab" } };
  assert.deepEqual(pastSessions(agents, [local, other, remote, local], [local]), [remote, other]);
  assert.deepEqual(pastSessions(agents, [remote, local], [remote]), [local]);
});

test("history skips entries for agents that are no longer configured", () => {
  const removed = chat("removed-agent", 3);
  const current = chat("claude", 1);
  assert.deepEqual(pastSessions(agents, [current, removed], []), [current]);
  assert.deepEqual(pastSessions(agents, [current], [removed]), [current]);
});
