import assert from "node:assert/strict";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { AgentSession, checkVersion, findProgram, installed, older, remoteSpec, withPath } from "../src/chat/agent.ts";
import { pastSessions } from "../src/chat/history.ts";
import { offerSetup, selectedAgent } from "../src/pages/scene/agents.ts";
import type { AgentSpec, PastChat } from "../src/types.ts";

const agents: AgentSpec[] = JSON.parse(readFileSync(new URL("../agents.json", import.meta.url), "utf8"));
const codex = agents.find((agent) => agent.id === "codex")!;
const claude = agents.find((agent) => agent.id === "claude")!;

// Exercise npm's .cmd launcher on Windows, including paths with spaces.
function program(dir: string, name: string, says = ""): string {
  const windows = process.platform === "win32";
  const file = join(dir, windows ? `${name}.cmd` : name);
  writeFileSync(file, windows ? `@if "%1"=="--version" echo ${says}\r\n` : `#!/bin/sh\necho "${says}"\n`);
  chmodSync(file, 0o755);
  return file;
}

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
  assert.equal(withPath(env, ["~/.local/bin", "/opt/agy"]).PATH, [env.PATH, `${homedir()}/.local/bin`, "/opt/agy"].join(delimiter));
  assert.equal(withPath({}, ["~"]).PATH, homedir());
});

test("an agent counts as installed when trynket can find its program", () => {
  const dir = mkdtempSync(join(tmpdir(), "trynket-agents-"));
  const agy = program(dir, "agy");
  const env = { PATH: "/nowhere" };
  assert.equal(installed({ id: "a", name: "A", script: "a.js" }, env), true); // a script comes with trynket
  assert.equal(installed({ id: "a", name: "A", command: "agy" }, env), false);
  assert.equal(installed({ id: "a", name: "A", command: "agy", path: [dir] }, env), true);
  assert.equal(installed({ id: "a", name: "A", command: agy }, env), true);
  assert.equal(installed({ id: "a", name: "A", command: join(dir, "nope") }, env), false);
});

test("a directory or non-executable earlier on PATH does not hide the program", () => {
  const dir = mkdtempSync(join(tmpdir(), "trynket-agents-"));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  const file = program(bin, "codex");
  const folder = join(dir, process.platform === "win32" ? "codex.exe" : "codex");
  mkdirSync(folder);
  writeFileSync(join(bin, "claude"), "", { mode: 0o644 });
  const env = { PATH: [dir, bin].join(delimiter) };
  assert.equal(findProgram(folder, [], env), null);
  assert.equal(findProgram("codex", [], env), file);
  assert.equal(findProgram("claude", [], env), null);
});

test("a script that starts an agent program needs that program installed", () => {
  const dir = mkdtempSync(join(tmpdir(), "trynket-agents-"));
  const file = program(dir, "claude");
  const spec: AgentSpec = { id: "a", name: "A", script: "a.js", program: "claude", programEnv: "CLAUDE_CODE_EXECUTABLE" };
  assert.equal(installed(spec, { PATH: "/nowhere" }), false);
  assert.equal(installed(spec, { PATH: dir }), true);
  assert.equal(installed({ ...spec, path: [dir] }, { PATH: "/nowhere" }), true);
  assert.equal(installed(spec, { PATH: "/nowhere", CLAUDE_CODE_EXECUTABLE: file }), true);
  assert.equal(installed(spec, { PATH: dir, CLAUDE_CODE_EXECUTABLE: join(dir, "missing") }), false);
  assert.equal(installed(spec, { PATH: dir, CLAUDE_CODE_EXECUTABLE: dir }), false);
  assert.equal(installed({ ...spec, env: { CLAUDE_CODE_EXECUTABLE: file } }, { PATH: "/nowhere" }), true);
  assert.equal(findProgram("claude", [dir], { PATH: "/nowhere" }), file);
  assert.equal(findProgram("claude", [], { PATH: "/nowhere" }), null);
});

test("npm start puts the adapter on PATH without shadowing the user's Codex", () => {
  const own = join(import.meta.dirname, "../node_modules/.bin");
  const dir = mkdtempSync(join(tmpdir(), "trynket-agents-"));
  const bin = join(dir, "node_modules", ".bin");
  mkdirSync(bin, { recursive: true });
  const file = program(bin, "codex");
  assert.equal(findProgram("codex", [], { PATH: own }), null);
  assert.equal(findProgram("codex", [], { PATH: [own, bin].join(delimiter) }), file);
  assert.equal(findProgram("codex", [bin], { PATH: own }), file);
  assert.ok(findProgram("codex-acp", [], { PATH: own }));
});

test("a script receives the checked program and the same extra folders on PATH", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "trynket agents-"));
  const file = program(dir, "codex", "codex-cli 0.166.0");
  const spec = {
    ...codex, script: "adapter.mjs", path: [dir],
    env: { PATH: "/nowhere", CODEX_PATH: "", FAKE_STORE: join(dir, "store.json") },
  };
  copyFileSync(join(import.meta.dirname, "fake-agent.ts"), join(dir, "fake-agent.mts"));
  writeFileSync(join(dir, spec.script), `
    import { writeFileSync } from "node:fs";
    writeFileSync(new URL("./env.json", import.meta.url), JSON.stringify([process.env.CODEX_PATH, process.env.PATH]));
    await import("./fake-agent.mts");
  `);
  const session = new AgentSession(spec, dir);
  t.after(() => session.stop());
  await session.connect();
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "env.json"), "utf8")), [file, [spec.env.PATH, dir].join(delimiter)]);
});

test("a first chat can set up VS Code when no local agent works", () => {
  const agent = { id: "codex", name: "Codex", problem: "Missing", checking: false, lastUsed: false, localDefault: true };
  const home = { name: "Home", folder: "/home", server: null };
  const server = { name: "Project", folder: "/project", server: { id: "ssh-remote+lab", name: "lab" } };
  assert.equal(offerSetup([agent], [home]), true);
  assert.equal(offerSetup([{ ...agent, problem: "Too old" }], [home]), true);
  assert.equal(offerSetup([{ ...agent, checking: true }], [home]), false);
  assert.equal(offerSetup([agent, { ...agent, id: "local", problem: null }], [home]), false);
  assert.equal(offerSetup([agent], [home, { ...home, folder: null }]), false);
  assert.equal(offerSetup([agent], [home, server]), false);
});

test("a server folder restores the last agent even if it cannot run locally", () => {
  const local = { id: "claude", name: "Claude", problem: null, checking: false, lastUsed: false, localDefault: true };
  const remote = { id: "codex", name: "Codex", problem: "Missing", checking: false, lastUsed: true, localDefault: false };
  const choices = [local, remote];
  assert.equal(selectedAgent(choices, null, true), remote);
  assert.equal(selectedAgent(choices, null, false), local);
  assert.equal(selectedAgent(choices, null, true), remote);
  assert.equal(selectedAgent(choices, "claude", true), local);
  assert.equal(selectedAgent(choices, "codex", false), local);
  assert.equal(selectedAgent(choices, "codex", true), remote);
  assert.equal(selectedAgent([local], null, true), local);
});

test("a command runs the checked npm launcher and passes arguments through to ACP", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "trynket agents & tools-"));
  const bin = join(dir, "node_modules", ".bin");
  mkdirSync(bin, { recursive: true });
  const file = program(bin, "example-acp");
  const script = join(dir, "fake & test.mts");
  copyFileSync(join(import.meta.dirname, "fake-agent.ts"), script);
  const windows = process.platform === "win32";
  writeFileSync(file, windows
    ? '@echo off\r\nif "%~1"=="--version" (echo 2.0.0 & exit /b 0)\r\n"%TEST_NODE%" %*\r\n'
    : '#!/bin/sh\nif [ "$1" = "--version" ]; then echo 2.0.0; exit 0; fi\nexec "$TEST_NODE" "$@"\n');
  const spec = {
    id: "fake", name: "Fake", command: "example-acp", minVersion: "2.0.0",
    args: [script],
    env: { PATH: [dir, bin].join(delimiter), TEST_NODE: process.execPath, FAKE_STORE: join(dir, "store.json") },
  };
  assert.equal(installed(spec), true);
  assert.equal(await checkVersion(spec), null);
  const session = new AgentSession(spec, dir);
  t.after(() => session.stop());
  await session.connect();
  assert.deepEqual(await session.listSessions(), []);

  // A different program now wins on PATH. The first check no longer applies.
  program(dir, "example-acp", "1.0.0");
  const next = new AgentSession(spec, dir);
  t.after(() => next.stop());
  await assert.rejects(next.connect(), /version 1\.0\.0/);
});

test("Claude and Codex use the programs installed on this computer", () => {
  assert.deepEqual([claude.program, claude.programEnv], ["claude", "CLAUDE_CODE_EXECUTABLE"]);
  assert.deepEqual([codex.program, codex.programEnv], ["codex", "CODEX_PATH"]);
});

test("versions are compared part by part", () => {
  assert.equal(older("2.1.114", "2.1.327"), true);
  assert.equal(older("2.1.327", "2.1.327"), false);
  assert.equal(older("2.10.0", "2.9.9"), false);
  assert.equal(older("0.99", "0.166.0"), true);
  assert.equal(older("0.166.0-alpha.2", "0.166.0-alpha.10"), true);
  assert.equal(older("0.166.0+build.1", "0.166.0"), false);
  assert.equal(older("0.167.0-alpha.1", "0.166.0"), false);
});

test("the prerelease of the minimum CLI version is too old to start a chat", async () => {
  const dir = mkdtempSync(join(tmpdir(), "trynket-agents-"));
  const file = program(dir, "codex", "codex-cli 0.166.0-alpha.1");
  const spec = { ...codex, minVersion: "0.166.0", env: { CODEX_PATH: file } };
  assert.match((await checkVersion(spec))!, /version 0\.166\.0-alpha\.1\. trynket needs 0\.166\.0/);
  await assert.rejects(new AgentSession(spec, dir).connect(), /0\.166\.0-alpha\.1/);
});

test("a program older than its minVersion is reported, with how to update it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "trynket agents & tools-"));
  program(dir, "claude", "2.1.114 (Claude Code)");
  program(dir, "codex", "codex-cli 0.180.0");
  program(dir, "quiet", "no version here");
  const env = { PATH: dir };
  const spec: AgentSpec = { id: "a", name: "A", script: "a.js", program: "claude", minVersion: "2.1.327", update: "claude update" };
  assert.equal(await checkVersion(spec, env), 'Your claude is version 2.1.114. trynket needs 2.1.327 or newer. Run "claude update", then restart trynket.');
  assert.match((await checkVersion({ ...spec, update: undefined }, env))!, /see docs\/agents\.md/);
  assert.equal(await checkVersion({ ...spec, minVersion: "2.1.100" }, env), null);
  assert.equal(await checkVersion({ id: "a", name: "A", command: "codex", minVersion: codex.minVersion }, env), null);
  assert.equal(await checkVersion({ id: "a", name: "A", command: "quiet", minVersion: "1.0.0" }, env), null); // cannot tell
  assert.equal(await checkVersion({ ...spec, program: "none" }, env), null); // not installed is said elsewhere
  assert.equal(await checkVersion({ ...spec, minVersion: undefined }, env), null);
  // the one the user named wins over the one on PATH
  const newer = program(dir, "new-claude", "2.1.400 (Claude Code)");
  const named = { ...spec, programEnv: "CLAUDE_CODE_EXECUTABLE" };
  assert.equal(await checkVersion(named, { ...env, CLAUDE_CODE_EXECUTABLE: newer }), null);
  assert.match((await checkVersion(named, env))!, /2\.1\.114/);
});

test("a local chat waits for the startup version check and rejects an old CLI", async () => {
  const dir = mkdtempSync(join(tmpdir(), "trynket agents-"));
  const spec = { ...codex, env: { CODEX_PATH: program(dir, "codex", "codex-cli 0.100.0") } };
  const check = checkVersion(spec);
  const session = new AgentSession(spec, dir);
  await assert.rejects(session.connect(), /version 0\.100\.0/);
  assert.equal(checkVersion(spec), check);
});

// When an adapter is updated, it may need a newer program. These fail until
// agents.json says so too.
test("minVersion in agents.json matches what the adapters need", () => {
  const adapter = (file: string) => readFileSync(new URL(`../node_modules/@agentclientprotocol/${file}`, import.meta.url), "utf8");
  const claudeNeeds = adapter("claude-agent-acp/dist/claude-cli.js").match(/Update it to (\d+\.\d+\.\d+) or newer/)?.[1];
  assert.equal(claude.minVersion, claudeNeeds);
  const codexNeeds = JSON.parse(adapter("codex-acp/package.json")).minimumCodexVersion;
  assert.equal(codex.minVersion, codexNeeds);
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
