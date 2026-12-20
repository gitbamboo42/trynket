// Tells trynket which folder and file are open, and which lines are selected. In a window with
// a folder on a server, it also passes on the messages between trynket and the part
// that runs there (src/remote/ in trynket), so a chat can work on that server. It
// only talks to trynket on this computer, and shows nothing in VS Code.
//
// It repeats itself every few seconds, so trynket also knows after a restart,
// and can tell when a window is gone. trynket believes the window used last.
// (Plain JavaScript, because VS Code runs it as it is.)

const { createHmac, randomBytes, randomUUID } = require("node:crypto");
const { existsSync, readdirSync, readFileSync } = require("node:fs");
const http = require("node:http");
const { basename, dirname, join } = require("node:path");
const vscode = require("vscode");

const REPEAT = 5000; // ms
const SETTLE = 150; // ms to wait while a selection is still growing
const TEXT_SIZE = 20_000; // how much selected text to send, in characters

exports.port = 47321; // trynket listens here, see src/app/listen.ts

exports.activate = (context) => {
  const parts = start();
  const stop = () => (clearInterval(looking), parts.forEach((part) => part.dispose()));
  // VS Code runs an updated extension only after a reload. So look for a newer one
  // next to this one, and go on with that.
  const looking = setInterval(() => {
    const newer = findNewer(__dirname);
    if (!newer) return;
    stop();
    require(join(newer, "extension.js")).activate(context);
  }, REPEAT);
  context.subscriptions.push({ dispose: stop });
};

// VS Code keeps each version in a folder of its own: trynket.trynket-0.2.5
function findNewer(folder) {
  const numbers = (name) => /^trynket\.trynket-(\d+)\.(\d+)\.(\d+)$/.exec(name)?.slice(1).map(Number);
  const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  const own = numbers(basename(folder));
  if (!own) return null;
  const newest = readdirSync(dirname(folder)).filter(numbers).sort((a, b) => compare(numbers(a), numbers(b))).at(-1);
  const path = newest && join(dirname(folder), newest);
  return path && compare(numbers(newest), own) > 0 && existsSync(join(path, "extension.js")) ? path : null;
}

function start() {
  const window = randomUUID();
  let since = vscode.window.state.focused ? Date.now() : 0; // when this window was last used
  let settle;

  const tell = () => post({ window, since, ...folderNow(), ...openNow() });
  const used = () => {
    if (!vscode.window.state.focused) return; // changed by something else, not by the user
    since = Date.now();
    clearTimeout(settle);
    settle = setTimeout(tell, SETTLE);
  };
  const link = linkToServer();
  const repeat = setInterval(() => (tell(), link?.connect()), REPEAT);
  tell();
  link?.connect();

  return [
    vscode.window.onDidChangeActiveTextEditor(used),
    vscode.window.onDidChangeTextEditorSelection(used),
    vscode.window.onDidChangeWindowState(used),
    vscode.window.tabGroups.onDidChangeTabs(used),
    { dispose: () => (clearInterval(repeat), clearTimeout(settle), link?.close()) },
  ];
}

// The first one, if the window has more. remote: the window is on a server, also when
// it has no folder. VS Code tells which server only with a folder or a file.
function folderNow() {
  const uri = vscode.workspace.workspaceFolders?.[0]?.uri;
  const { server, path } = isFile(uri) ? place(uri) : { server: null, path: null };
  return { folder: path, folderServer: server, remote: Boolean(vscode.env.remoteName) };
}

// from and to are line numbers, starting at 1; text is what is selected.
function openNow() {
  const nothing = { server: null, path: null, from: null, to: null, text: "" };
  const editor = vscode.window.activeTextEditor;
  const uri = editor?.document.uri;
  if (isFile(uri) || uri?.scheme === "vscode-notebook-cell") {
    const { selection } = editor;
    const open = { ...nothing, ...place(uri) };
    if (selection.isEmpty) return open;
    open.text = editor.document.getText(selection).slice(0, TEXT_SIZE);
    // Lines inside a notebook cell say nothing about the file.
    if (!isFile(uri)) return open;
    // A selection that ends at the very start of a line does not include that line.
    const { start, end } = selection;
    return { ...open, from: start.line + 1, to: end.character === 0 ? end.line : end.line + 1 };
  }
  // Not text, for example an image or a notebook with no cell in use.
  const tab = vscode.window.tabGroups.activeTabGroup.activeTab?.input?.uri;
  return isFile(tab) ? { ...nothing, ...place(tab) } : nothing;
}

const isFile = (uri) => uri?.scheme === "file" || uri?.scheme === "vscode-remote";

// On a server, the path is as it is written there, whatever computer this is.
function place(uri) {
  const server = uri.scheme === "file" ? null : uri.authority || null;
  return { server, path: server ? uri.path : uri.fsPath };
}

function post(message) {
  const request = http.request({
    host: "127.0.0.1", port: exports.port, path: "/editor", method: "POST", timeout: 2000,
    headers: { "content-type": "application/json" },
  });
  request.on("response", (response) => response.resume());
  request.on("timeout", () => request.destroy());
  request.on("error", () => {}); // trynket is not running
  request.end(JSON.stringify(message));
}

// ---------------------------------------------------------------- a folder on a server

const INSTALL = 60_000; // ms to wait for the part on the server, after installing it

// null in a window without one.
function linkToServer() {
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
  const about = join(__dirname, "trynket.json"); // written when trynket packs this extension
  if (folder?.scheme !== "vscode-remote" || !existsSync(about)) return null;
  const { key, server: wanted } = JSON.parse(readFileSync(about, "utf8"));
  const version = () => vscode.commands.executeCommand("trynket.server.version").then((found) => found, () => null);

  let socket = null; // to trynket
  let connecting = false;
  let ready = null; // the part on the server is there
  let last = Promise.resolve(); // messages go on in the order they came

  const say = (message) => socket?.write(`${JSON.stringify(message)}\n`);
  const back = vscode.commands.registerCommand("trynket.fromServer", say);

  // Only when a chat starts: nothing is put on a server before you ask for it.
  async function prepare() {
    const found = await version();
    if (found === wanted) return;
    await vscode.commands.executeCommand("workbench.extensions.installExtension", vscode.Uri.file(join(__dirname, "server.vsix")));
    if (found) {
      // VS Code still runs the old one there, which can go on with the new one.
      await vscode.commands.executeCommand("trynket.server.update", wanted).then(undefined, () => {});
      if ((await version()) === wanted) return;
    }
    for (const until = Date.now() + INSTALL; !found && Date.now() < until; ) {
      if ((await version()) === wanted) return;
      await new Promise((done) => setTimeout(done, 300));
    }
    throw new Error(found
      ? "trynket was updated on the server. Reload the VS Code window, then try again."
      : "VS Code could not start trynket's extension on the server.");
  }

  async function pass(message) {
    try {
      ready ??= prepare();
      await ready;
      await vscode.commands.executeCommand("trynket.server.do", message);
    } catch (err) {
      ready = null;
      if (message.do !== "write" && message.do !== "stop") say({ id: message.id, failed: err.message });
    }
  }

  function connect() {
    if (socket || connecting) return;
    connecting = true;
    const ask = randomBytes(24).toString("hex");
    const request = http.request({
      host: "127.0.0.1", port: exports.port, path: "/server", timeout: 2000,
      headers: { connection: "Upgrade", upgrade: "trynket", "x-trynket-ask": ask },
    });
    request.on("upgrade", (response, opened) => {
      connecting = false;
      // Another program on this port must not get to run things on the server.
      const answer = createHmac("sha256", key).update(ask).digest("hex");
      if (response.headers["x-trynket-answer"] !== answer) return opened.destroy();
      opened.setTimeout(0);
      opened.setEncoding("utf8");
      socket = opened;
      say({ server: folder.authority });
      let rest = "";
      opened.on("data", (chunk) => {
        const lines = (rest + chunk).split("\n");
        rest = lines.pop();
        for (const line of lines) last = last.then(() => pass(JSON.parse(line)));
      });
      opened.on("error", () => {});
      opened.on("close", () => {
        socket = null;
        if (ready) vscode.commands.executeCommand("trynket.server.stop").then(undefined, () => {});
      });
    });
    request.on("response", (response) => (response.resume(), (connecting = false))); // an older trynket
    request.on("timeout", () => request.destroy());
    request.on("error", () => (connecting = false)); // trynket is not running
    request.end();
  }

  return { connect, close: () => (back.dispose(), socket?.destroy()) };
}
