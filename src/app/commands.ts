// trynket's own commands, typed in a chat: /theme, /size, /restart and so on.

import { app } from "electron";
import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import type { Slot } from "../chat/slots.ts";
import type { Theme } from "../types.ts";
import { HISTORY_SIZE } from "./chats.ts";
import { askRestart, working } from "./restart.ts";
import { appRoot, currentTheme, defaultCwd, saveState, serverKey, state, themes } from "./state.ts";
import { installVsCodeSupport } from "./vscode.ts";
import { currentSizes, setSize, setTheme, SIZES } from "./windows.ts";

// Only these names belong to trynket. Everything else goes to the current chat's agent.
export const COMMANDS: Record<string, string> = {
  theme: "Change the look",
  size: "Make the text larger or smaller",
  new: "New chat in place of this one",
  history: "Reopen a past chat",
  folder: "Folder for new chats",
  ide: "Connect to VS Code, to see the file you have open",
  restart: "Restart trynket, with its newest code",
  quit: "Quit trynket",
};

// Runs a trynket command typed in a slot's chat. The answer is shown in the chat.
export async function runCommand(slot: Slot, name: string, arg: string): Promise<unknown> {
  slot.add({ kind: "command", text: arg ? `/${name} ${arg}` : `/${name}` });
  const note = (text: string) => slot.add({ kind: "note", text });
  const error = (text: string) => slot.add({ kind: "error", text });

  switch (name) {
    case "theme": {
      if (!arg) {
        const choices = themes.map((t) => ({ key: t.key, name: t.name }));
        slot.add({ kind: "themes", current: currentTheme().key, choices, answer: null });
        return;
      }
      const theme = findTheme(arg);
      if (!theme) return error(`No theme called "${arg}".`);
      setTheme(theme);
      return note(`Theme: ${theme.name}`);
    }
    case "size": {
      const size = Number(arg.replace("%", ""));
      const keys = process.platform === "darwin" ? "Cmd" : "Ctrl";
      if (!arg) return note(`Text size: ${currentSizes().text}%. Change it with ${keys} + and ${keys} -, or type one: ${SIZES.map((s) => `/size ${s}`).join(", ")}. For the icon's size, click the gear.`);
      if (!SIZES.includes(size)) return error(`The size can be ${SIZES.join(", ")}.`);
      setSize("text", size);
      return note(`Text size: ${size}%`);
    }
    case "new": {
      if (slot.server) {
        if (arg) return error("Open that folder in VS Code, then start a new chat there from the list.");
        state.lastAgent = slot.spec.id;
        return slot.switchTo(null, slot.status().cwd);
      }
      const cwd = arg ? expandHome(arg) : defaultCwd();
      if (!isFolder(cwd)) return error(`No folder at ${cwd}`);
      state.cwd = cwd;
      state.lastAgent = slot.spec.id;
      return slot.switchTo(null, cwd);
    }
    case "folder": {
      if (!arg) return note(`New chats start in ${defaultCwd()}`);
      const cwd = expandHome(arg);
      if (!isFolder(cwd)) return error(`No folder at ${cwd}`);
      state.cwd = cwd;
      saveState();
      return note(`New chats will start in ${cwd}`);
    }
    case "history": {
      const chats = (await slot.pastChats()).slice(0, HISTORY_SIZE);
      if (!chats.length) return note("No past chats yet.");
      return slot.add({ kind: "history", chats });
    }
    case "ide": {
      const card = note("Installing VS Code support…");
      const text = await installVsCodeSupport(appRoot, serverKey()).catch((err: Error) => err.message);
      return slot.update(card, { text });
    }
    case "restart":
      note(working() ? "trynket restarts as soon as no agent is working." : "Restarting…");
      return askRestart(slot);
    case "quit":
      return app.quit();
  }
  return error(`Unknown command /${name}`);
}

function expandHome(path: string): string {
  return resolve(path.replace(/^~(?=$|\/|\\)/, homedir()));
}

function isFolder(path: string): boolean {
  return existsSync(path) && statSync(path).isDirectory();
}

function findTheme(name: string): Theme | undefined {
  const want = name.toLowerCase();
  return themes.find((t) => t.key === want || t.name.toLowerCase() === want)
    ?? themes.find((t) => t.key.startsWith(want) || t.name.toLowerCase().startsWith(want));
}
