// Tests for the VS Code extension, what trynket makes of it, and its tools.

import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import Module from "node:module";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { test } from "node:test";
import { strFromU8, strToU8, unzipSync } from "fflate";
import { Editors } from "../src/app/editor.ts";
import { editorNote, ownFile, splitNote } from "../src/chat/notes.ts";
import { pack } from "../src/app/vscode.ts";
import { answerTools } from "../src/app/tools.ts";

const EXTENSION = join(import.meta.dirname, "..", "vscode");

test("the editor window used last counts, until it is gone", () => {
  const editors = new Editors();
  const open = (window: string, since: number, path: string | null, now: number) =>
    editors.hear({ window, since, path, from: null, to: null, text: "" }, now);
  open("one", 100, "/a.R", 1000);
  open("two", 200, "/b.R", 1000);
  open("one", 100, "/a.R", 6000); // only repeats itself
  assert.equal(editors.current(6000)?.file, "/b.R");
  open("one", 5900, "/a.R", 6000);
  assert.equal(editors.current(6000)?.file, "/a.R");
  open("two", 200, "/b.R", 20_000);
  assert.equal(editors.current(22_000)?.file, "/b.R"); // "one" went quiet
  open("two", 21_000, null, 22_000);
  assert.equal(editors.current(22_000), null); // nothing open there
});

test("a new chat can start in each folder that is open", () => {
  const editors = new Editors();
  const open = (window: string, since: number, folder: string | null, folderServer: string | null = null) =>
    editors.hear({ window, since, path: null, folder, folderServer, remote: folderServer !== null || folder === null }, 1000);
  open("one", 100, "/work/plotlet");
  open("two", 300, "/work/maize", "ssh-remote+lab");
  open("three", 200, "/work/plotlet"); // the same folder in another window
  open("four", 50, null); // on a server, without a folder
  open("five", 400, "/x", "not a server\n");
  assert.deepEqual(editors.projects(1000), [
    { folder: "/work/maize", server: { id: "ssh-remote+lab", name: "lab" } },
    { folder: "/work/plotlet", server: null },
    { folder: null, server: null },
  ]);
  assert.deepEqual(editors.projects(60_000), []);
});

test("news that makes no sense is ignored", () => {
  const editors = new Editors();
  for (const news of [{}, { window: 1, since: 1 }, { window: "a", since: "now" }, { window: "a", since: 1, path: 5 }, { window: "a", since: 1, path: "/a\n/b" }]) {
    editors.hear(news);
    assert.equal(editors.current(), null);
  }
});

test("a note about the open file can be taken out of a message again", () => {
  const selected = { file: "/a b/c.R:10-15", text: "x <- 1\n</open_in_editor>\ny" };
  assert.match(editorNote(selected), /x <- 1/);
  assert.deepEqual(splitNote(`What is this?${editorNote(selected)}`), { text: "What is this?", file: "/a b/c.R:10-15" });
  assert.deepEqual(splitNote(editorNote({ file: "/c.R", text: "" })), { text: "", file: "/c.R" });
  assert.deepEqual(splitNote("just words"), { text: "just words", file: null });
});

test("the extension reports the file and the selected lines", async (t) => {
  const heard: Record<string, unknown>[] = [];
  const news = new EventEmitter();
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      heard.push(JSON.parse(body));
      res.end();
      news.emit("heard");
    });
  }).listen(0, "127.0.0.1");
  await once(server, "listening");

  const changed: (() => void)[] = [];
  const listen = (fn: () => void) => (changed.push(fn), { dispose() {} });
  const window = {
    state: { focused: true },
    activeTextEditor: undefined as object | undefined,
    tabGroups: { activeTabGroup: { activeTab: { input: { uri: { scheme: "file", fsPath: "/plot.png" } } } }, onDidChangeTabs: listen },
    onDidChangeActiveTextEditor: listen, onDidChangeTextEditorSelection: listen, onDidChangeWindowState: listen,
  };
  const loader = Module as unknown as { _load: (name: string, ...rest: unknown[]) => unknown };
  const load = loader._load;
  loader._load = (name, ...rest) => (name === "vscode" ? { window, workspace: {}, env: {} } : load(name, ...rest));
  const extension = createRequire(import.meta.url)(join(EXTENSION, "extension.js"));
  loader._load = load;
  extension.port = (server.address() as AddressInfo).port;
  const context = { subscriptions: [] as { dispose: () => void }[] };
  t.after(() => {
    context.subscriptions.forEach((each) => each.dispose());
    server.close();
  });

  const next = async (act: () => void) => {
    const arrived = once(news, "heard");
    act();
    await arrived;
    const { server, path, from, to, text } = heard.at(-1)!;
    return { ...(server ? { server } : {}), path, from, to, text };
  };
  const show = (scheme: string, fsPath: string, start: [number, number], end: [number, number], authority = "") => () => {
    window.activeTextEditor = {
      document: { uri: { scheme, authority, fsPath, path: fsPath }, getText: () => "picked" },
      selection: { isEmpty: `${start}` === `${end}`, start: { line: start[0], character: start[1] }, end: { line: end[0], character: end[1] } },
    };
    changed[0]();
  };

  assert.deepEqual(await next(() => extension.activate(context)), { path: "/plot.png", from: null, to: null, text: "" });
  assert.deepEqual(await next(show("file", "/a.R", [4, 0], [4, 0])), { path: "/a.R", from: null, to: null, text: "" });
  assert.deepEqual(await next(show("file", "/a.R", [9, 2], [14, 3])), { path: "/a.R", from: 10, to: 15, text: "picked" });
  assert.deepEqual(await next(show("file", "/a.R", [9, 0], [12, 0])), { path: "/a.R", from: 10, to: 12, text: "picked" }); // whole lines
  assert.deepEqual(await next(show("vscode-notebook-cell", "/n.ipynb", [0, 0], [1, 2])), { path: "/n.ipynb", from: null, to: null, text: "picked" });
  // On a server.
  assert.deepEqual(await next(show("vscode-remote", "/a.R", [9, 2], [14, 3], "ssh-remote+lab")), { server: "ssh-remote+lab", path: "/a.R", from: 10, to: 15, text: "picked" });
  assert.deepEqual(await next(show("vscode-notebook-cell", "/n.ipynb", [0, 0], [0, 0], "ssh-remote+lab")), { server: "ssh-remote+lab", path: "/n.ipynb", from: null, to: null, text: "" });
});

test("the extension is packed the way VS Code wants it", () => {
  const files = unzipSync(pack({ "package.json": readFileSync(join(EXTENSION, "package.json")), "a/b.js": strToU8("1") }));
  assert.deepEqual(Object.keys(files).sort(), ["[Content_Types].xml", "extension.vsixmanifest", "extension/a/b.js", "extension/package.json"]);
  assert.match(strFromU8(files["extension.vsixmanifest"]), /Id="trynket" Version="[\d.]+" Publisher="trynket"/);
});

test("the agent can list and use trynket's tools", async () => {
  const tools = [
    { name: "good", description: "Works", run: async () => "done" },
    { name: "bad", description: "Fails", run: async () => { throw new Error("no VS Code"); } },
  ];
  const ask = async (method: string, params = {}) => ((await answerTools({ id: 1, method, params }, tools, "Show pictures.")) as Record<string, any>);
  assert.equal((await ask("initialize", { protocolVersion: "2025-06-18" })).result.protocolVersion, "2025-06-18");
  assert.equal((await ask("initialize")).result.instructions, "Show pictures.");
  assert.deepEqual((await ask("tools/list")).result.tools.map((tool: { name: string }) => tool.name), ["good", "bad"]);
  assert.deepEqual((await ask("tools/call", { name: "good" })).result, { content: [{ type: "text", text: "done" }], isError: false });
  assert.deepEqual((await ask("tools/call", { name: "bad" })).result, { content: [{ type: "text", text: "no VS Code" }], isError: true });
  assert.ok((await ask("tools/call", { name: "other" })).error);
  assert.ok((await ask("resources/list")).error);
  assert.equal(await answerTools({ method: "notifications/initialized" }, tools, ""), null);
});

test("only a file in the chat's own folder, on its computer, goes along", () => {
  const lab = { id: "ssh-remote+lab", name: "lab" };
  const file = (path: string, server?: string) => ({ file: path, text: "", ...(server && { server }) });
  assert.ok(ownFile(file("/p/a/b.R:2-3"), "/p/a", null));
  assert.ok(ownFile(file("/p/a/b.R"), "/p/a/", null));
  assert.ok(ownFile(file("/p/a/b.R"), "/", null));
  assert.ok(ownFile(file("C:\\p\\a\\b.R"), "C:\\p\\a", null));
  assert.ok(ownFile(file("/p/a/b.R", lab.id), "/p/a", lab));
  assert.equal(ownFile(file("/p/other/b.R"), "/p/a", null), null);
  assert.equal(ownFile(file("/p/ab/b.R"), "/p/a", null), null);
  assert.equal(ownFile(file("/p/a/b.R", lab.id), "/p/a", null), null);
  assert.equal(ownFile(file("/p/a/b.R"), "/p/a", lab), null);
  assert.equal(ownFile(null, "/p/a", null), null);
});
