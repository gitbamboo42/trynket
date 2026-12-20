// Tests for finding files named in a chat, and for showing what changed in them.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { changesOf } from "../src/chat/agent.ts";
import { findFile, findPicture, vsCodeLink } from "../src/files.ts";

const diff = (oldText: string | null, newText: string) => [{ type: "diff" as const, path: "/a.txt", oldText, newText }];

test("a file is found however the chat writes it", () => {
  const cwd = mkdtempSync(join(tmpdir(), "trynket-test-"));
  mkdirSync(join(cwd, "src"));
  const path = join(cwd, "src", "my file.ts");
  writeFileSync(path, "");
  for (const text of ["src/my file.ts", "src/my%20file.ts", "./src/my file.ts", path]) {
    assert.deepEqual(findFile(text, cwd), { path, line: null }, text);
  }
  for (const text of ["src/my file.ts:42", "src/my file.ts:42-51", "src/my file.ts:42:7", "src/my%20file.ts#L42", "src/my file.ts#L42-L51"]) {
    assert.deepEqual(findFile(text, cwd), { path, line: 42 }, text);
  }
  assert.equal(findFile("src/other.ts", cwd), null);
  assert.equal(findFile("src", cwd), null); // a folder
  assert.equal(findFile("100%", cwd), null); // not a valid link
});

test("only pictures count as pictures", () => {
  const cwd = mkdtempSync(join(tmpdir(), "trynket-test-"));
  for (const name of ["my plot.SVG", "plot.png", "run.command", "png"]) writeFileSync(join(cwd, name), "");
  mkdirSync(join(cwd, "app.png"));
  assert.deepEqual(findPicture("my%20plot.SVG", cwd), { path: join(cwd, "my plot.SVG"), mimeType: "image/svg+xml" });
  assert.deepEqual(findPicture(join(cwd, "plot.png"), "/"), { path: join(cwd, "plot.png"), mimeType: "image/png" });
  for (const name of ["run.command", "png", "app.png", "other.png", ""]) assert.equal(findPicture(name, cwd), null, name);
});

test("the address for VS Code", () => {
  assert.equal(vsCodeLink({ path: "/a b/c#1?.ts", line: 4 }), "vscode://file/a%20b/c%231%3F.ts:4");
  assert.equal(vsCodeLink({ path: "C:\\a\\b.ts", line: null }), "vscode://file/C:/a/b.ts");
});

test("a new file is all new lines", () => {
  const [change] = changesOf(diff(null, "one\ntwo\n"), null);
  assert.deepEqual(change, { file: "/a.txt", added: 2, removed: 0, parts: [["+one", "+two"]], hidden: 0 });
});

test("far apart changes are separate parts", () => {
  const lines = Array.from({ length: 40 }, (_, i) => `line ${i}`);
  const [change] = changesOf(diff(lines.join("\n"), lines.with(2, "x").with(30, "y").join("\n")), null);
  assert.equal(change.parts.length, 2);
  assert.deepEqual([change.added, change.removed], [2, 2]);
});

test("a huge change is cut, and says so", () => {
  const [change] = changesOf(diff(null, "x\n".repeat(3000)), null);
  assert.deepEqual([change.added, change.parts[0].length, change.hidden], [3000, 1000, 2000]);
  assert.equal(change.all?.[0].length, 3000); // to copy
});

test("the same text is no change", () => {
  const [change] = changesOf(diff("a\r\nb\r\n", "a\nb\n"), null);
  assert.deepEqual([change.added, change.removed, change.parts], [0, 0, []]);
});
