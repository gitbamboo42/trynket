import assert from "node:assert/strict";
import { test } from "node:test";
import { appCommand, suggestions } from "../src/pages/panel/commands.ts";

const own = { theme: "Change the look" };
const claude = [{ name: "mcp:info", description: "Claude tool" }, { name: "compact", description: "Claude summary" }];
const codex = [{ name: "compact", description: "Codex summary" }, { name: "review-branch", description: "Review" }, { name: "$info", description: "Codex skill" }];

test("switching agents uses only the active session's commands and descriptions", () => {
  assert.deepEqual(suggestions("/", own, claude, "Claude").map(c => c.name), ["/theme", "/mcp:info", "/compact"]);
  assert.deepEqual(suggestions("/", own, codex, "Codex").map(c => c.name), ["/theme", "/compact", "/review-branch", "$info"]);
  assert.deepEqual(suggestions("/com", own, codex, "Codex"), [{ group: "Codex", name: "/compact", description: "Codex summary" }]);
  assert.deepEqual(suggestions("/com", own, claude, "Claude"), [{ group: "Claude", name: "/compact", description: "Claude summary" }]);
  assert.deepEqual(suggestions("/review", own, claude, "Claude"), []);
  assert.deepEqual(suggestions("/mcp:", own, codex, "Codex"), []);
});

test("skills keep the prefix advertised by the adapter", () => {
  assert.deepEqual(suggestions("$in", own, codex, "Codex").map(c => c.name), ["$info"]);
  assert.deepEqual(suggestions("$", own, claude, "Claude"), []);
  assert.deepEqual(suggestions("$info read", own, codex, "Codex"), []);
  assert.deepEqual(suggestions("/review-branch main", own, codex, "Codex"), []);
});

test("the menu and dispatch agree on reserved trynket names", () => {
  const duplicate = { name: "Theme", description: "Agent command" };
  assert.deepEqual(suggestions("/THE", own, [duplicate], "Agent"), [{ group: "trynket", name: "/theme", description: own.theme }]);
  assert.deepEqual(appCommand("/THEME lake", own), { name: "theme", arg: "lake" });
  for (const text of ["/compact", "/review-branch main", "/constructor", "/mcp:info", "$info", "hello"]) {
    assert.equal(appCommand(text, own), null);
  }
});
