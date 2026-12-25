// Starts trynket, and connects the parts: what each message from the pages does.
//
//   chat/      one chat, and the agent program behind it
//   app/       the windows, the list of chats, trynket's commands, restart, other programs
//   pages/     what you see: the conversation (panel/) and the corner (scene/)
//   remote/    the part that runs on a server, next to the files
//   files.ts   finding the files a chat names; here and on a server
//   types.ts   what the parts send each other

import { app, clipboard, ClipboardItem, ipcMain, nativeTheme } from "electron";
import { addSlot, newChat, pastChats, removeChat, reopenChat } from "./app/chats.ts";
import { findAgain } from "./app/comeback.ts";
import { COMMANDS, runCommand } from "./app/commands.ts";
import { openFile, openPicture, servePictures } from "./app/open.ts";
import { editorFile, editorLabel, projects, startServer } from "./app/listen.ts";
import { agentChoices, agents, appRoot, before, checkVersions, currentTheme, type Restart, saveState, serverKey, slots, state, themes } from "./app/state.ts";
import { installVsCodeSupport } from "./app/vscode.ts";
import {
  active, closePanel, createWindows, currentSizes, enter, entrance, hideFolded, lastSlot, listed, openSlot, panel, panelVisible, PANEL_MIN, PANEL_WIDTH, setGlassPlace, setTheme,
  showList, SIZES, stepSize, strip, toPanel, watching,
} from "./app/windows.ts";
import type { Slot } from "./chat/slots.ts";
import type { Asks, ToMain } from "./types.ts";

// ---------------------------------------------------------------- messages from the pages

// Answer a question from a page.
function answer<C extends keyof Asks>(channel: C, give: () => Asks[C] | Promise<Asks[C]>): void {
  ipcMain.handle(channel, give);
}

function onMessage<C extends keyof ToMain>(channel: C, handler: (payload: ToMain[C]) => void): void {
  ipcMain.on(channel, (_event, payload) => handler(payload));
}

// A message about a chat that is off the list by now does nothing.
function onSlotMessage<C extends keyof ToMain>(channel: C, handler: (slot: Slot, payload: ToMain[C] & { slot: number }) => void): void {
  ipcMain.on(channel, (_event, payload) => {
    const slot = slots.get(payload.slot);
    if (slot) handler(slot, payload);
  });
}

answer("scene:init", () => ({
  theme: currentTheme(), themes, chats: listed(), projects: projects(), size: currentSizes(), sizes: SIZES,
  agents: agentChoices(),
}));
answer("scene:past", pastChats);
answer("scene:install-vscode", () => installVsCodeSupport(appRoot, serverKey()).then(
  () => null, (err: Error) => err.message,
));
onMessage("scene:interactive", (interactive) => {
  entrance?.setIgnoreMouseEvents(!interactive, { forward: true });
});
onMessage("scene:click", () => {
  if (slots.size || agents.length > 1 || projects().length > 1) enter();
  else newChat(); // nothing to choose from
});
onMessage("scene:list-open", (menu) => toPanel("panel:menu", menu));
onMessage("scene:back", () => {
  if (panelVisible()) panel?.focus();
});
onMessage("scene:quit", () => app.quit());
onMessage("scene:open", openSlot);
onMessage("scene:new", newChat);
onMessage("scene:remove", removeChat);
onMessage("scene:reopen", reopenChat);
onMessage("scene:size", ({ what, step }) => stepSize(what, step));
onMessage("scene:theme", (key) => {
  const theme = themes.find((t) => t.key === key);
  if (theme) setTheme(theme);
});

answer("panel:init", () => ({
  open: panelVisible(),
  theme: currentTheme(),
  active,
  slots: [...slots].map(([i, slot]) => ({ slot: i, view: slot.view() })),
  commands: COMMANDS,
  editor: editorLabel(),
  height: state.panelHeight ?? 1,
  width: state.panelWidth ?? PANEL_WIDTH,
  normal: PANEL_WIDTH,
  min: PANEL_MIN,
  strip: strip(),
}));
// The renderer reports whether the mouse is over the chat. Only then does the
// window take clicks; elsewhere they fall through to the apps behind.
onMessage("panel:interactive", (interactive) => {
  panel?.setIgnoreMouseEvents(!interactive, { forward: true });
});
onMessage("panel:collapse", () => closePanel());
onMessage("panel:folded", hideFolded);
onSlotMessage("panel:send", (slot, { text, images, files, withFile }) => slot.send(text, images, withFile ? editorFile : null, files));
onMessage("panel:focus", () => panel?.focus());
onMessage("panel:cancel", (i) => slots.get(i)?.cancel());
onSlotMessage("panel:take-back", (slot, { id }) => slot.takeBack(id));
onSlotMessage("panel:setting", (slot, { id, value }) => {
  slot.setSetting(id, value).catch((err: Error) => {
    slot.add({ kind: "error", text: err.message ?? String(err) });
  });
});
onMessage("panel:menu", ({ menu, above }) => showList(menu, above));
onMessage("panel:release", (i) => slots.get(i)?.release());
onSlotMessage("panel:permission", (slot, { id, optionId }) => slot.approve(id, optionId));
onSlotMessage("panel:reply", (slot, { id, answers }) => slot.reply(id, answers));
onSlotMessage("panel:load", (slot, { sessionId, cwd }) => slot.switchTo(sessionId, cwd));
onSlotMessage("panel:open-file", (slot, { file }) => openFile(slot, file));
onSlotMessage("panel:open-picture", (slot, { file }) => openPicture(slot, file));
onMessage("panel:copy", (text) => {
  clipboard.writeText(text).catch((err: Error) => console.error(`Not copied: ${err.message}`));
});
onMessage("panel:copy-picture", (png) => {
  const picture = new ClipboardItem({ "image/png": new Blob([png], { type: "image/png" }) });
  clipboard.write([picture]).catch((err: Error) => console.error(`Not copied: ${err.message}`));
});
onSlotMessage("panel:command", (slot, { name, arg }) => {
  runCommand(slot, name, arg).catch((err: Error) => {
    slot.add({ kind: "error", text: err.message ?? String(err) });
  });
});
onSlotMessage("theme:set", (slot, { id, key }) => {
  const theme = themes.find((t) => t.key === key);
  if (!theme) return;
  setTheme(theme);
  const card = slot.find(id);
  if (card?.kind === "themes") slot.update(card, { answer: `Theme: ${theme.name}` });
});

// The chat's size lives inside the window (see panel/window.ts); the window
// itself never resizes while you drag, which is what used to make it shake.
onMessage("panel:set-width", (width) => {
  state.panelWidth = width;
  saveState();
});

onMessage("panel:set-height", (height) => {
  state.panelHeight = height;
  saveState();
});

onMessage("panel:place", setGlassPlace);

// ---------------------------------------------------------------- start and stop

if (!app.requestSingleInstanceLock()) app.quit();

// Starting trynket again (Spotlight, Start menu) brings up the chat.
app.on("second-instance", () => {
  const last = lastSlot();
  if (last === undefined) newChat();
  else if (!watching(last)) openSlot(last);
});

app.whenReady().then(() => {
  if (process.platform === "darwin") app.dock?.hide();
  checkVersions(() => entrance?.webContents.send("scene:agents", agentChoices()));
  servePictures();
  nativeTheme.themeSource = currentTheme().dark ? "dark" : "light";
  createWindows();
  // A chat gets trynket's tools when it opens, so open it after the server.
  startServer(() => {
    if (before) comeBack(before);
  });
});

// After a restart: the same chat, as it was.
function comeBack({ open, focused, ...chat }: Restart): void {
  saveState(); // forget it: the next start is a normal one
  if (!open || (chat.agentId && !agents.some((a) => a.id === chat.agentId))) return;
  const i = findAgain(chat, slots, addSlot);
  if (i === undefined) return;
  openSlot(i, focused);
  slots.get(i)!.add({ kind: "note", text: "trynket restarted." });
}

app.on("window-all-closed", () => {});
app.on("before-quit", () => {
  for (const slot of slots.values()) slot.stop();
});
