// Tests for what is dropped on the chat.

import assert from "node:assert/strict";
import { test } from "node:test";
import { droppedNote, splitDropped } from "../src/chat/notes.ts";
import { fromVsCode } from "../src/pages/panel/drop.ts";

test("files dragged from VS Code keep their server, and folders are known", () => {
  const list = ["file:///data/a%20b.csv", "vscode-remote://ssh-remote%2Blab/data/figures", "file:///c%3A/data/x.R", "untitled:one"];
  assert.deepEqual(fromVsCode(list.join("\r\n"), JSON.stringify([list[0], list[2]])), [
    { path: "/data/a b.csv", folder: false },
    { path: "/data/figures", folder: true, server: "ssh-remote+lab" },
    { path: "c:/data/x.R", folder: false },
  ]);
});

test("the agent gets the path of a picture too, but not of a screenshot", () => {
  const note = droppedNote([], [{ mimeType: "image/png", data: "", path: "/data/plot.png" }, { mimeType: "image/png", data: "" }])!;
  assert.match(note, /^picture: \/data\/plot.png$/m);
  assert.deepEqual(splitDropped(`Larger labels${note}`), { text: "Larger labels", files: [] });
  assert.equal(droppedNote([], []), null);
});
