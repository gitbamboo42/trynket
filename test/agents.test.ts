import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { installed, remoteSpec, withPath } from "../src/chat/agent.ts";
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

test("an entry's own folders are searched after the usual ones", () => {
  const env = { PATH: "/usr/bin:/bin" };
  assert.equal(withPath(env), env);
  assert.equal(withPath(env, ["~/.local/bin", "/opt/agy"]).PATH, `/usr/bin:/bin:${homedir()}/.local/bin:/opt/agy`);
  assert.equal(withPath({}, ["~"]).PATH, homedir());
});

test("an agent counts as installed when trynket can find its program", () => {
  const dir = mkdtempSync(join(tmpdir(), "trynket-agents-"));
  writeFileSync(join(dir, "agy"), "");
  const env = { PATH: "/nowhere" };
  assert.equal(installed(claude, env), true); // a script comes with trynket
  assert.equal(installed({ id: "a", name: "A", command: "agy" }, env), false);
  assert.equal(installed({ id: "a", name: "A", command: "agy", path: [dir] }, env), true);
  assert.equal(installed({ id: "a", name: "A", command: join(dir, "agy") }, env), true);
  assert.equal(installed({ id: "a", name: "A", command: join(dir, "nope") }, env), false);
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
