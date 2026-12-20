// What the panel shows. The chats live in src/chat/slots.ts, in the main process; this
// is only the latest copy, kept up to date by its messages. React draws again
// each time it changes.

import { useSyncExternalStore } from "react";
import type { Draft, EditorLabel, Item, PanelInit, Theme, View } from "../../types.ts";

export const api = window.trynket;

interface State {
  active: number | null; // the slot whose chat is open
  chats: Record<number, View>; // by slot
  commands: Record<string, string>; // trynket's own / commands: name -> description
  menu: boolean; // the list of chats is open
  editor: EditorLabel | null; // the file open in the user's editor
  draft: Draft; // the input box itself knows better while it is on the page
}

let state: State | null = null; // null until the first answer from the main process
const listeners = new Set<() => void>();

function set(changes: Partial<State>): void {
  if (!state) return;
  state = { ...state, ...changes };
  for (const listener of listeners) listener();
}

function setChat(slot: number, change: (chat: View) => Partial<View>): void {
  const chat = state?.chats[slot]; // none yet: panel:init or slot:reset brings everything
  if (chat) set({ chats: { ...state!.chats, [slot]: { ...chat, ...change(chat) } } });
}

// before: the id of the item below the new one, or null for the end.
function putItem(items: Item[], item: Item, before: number | null): Item[] {
  const at = items.findIndex((old) => old.id === item.id);
  if (at >= 0) return items.with(at, item);
  const below = before === null ? -1 : items.findIndex((old) => old.id === before);
  return below < 0 ? [...items, item] : items.toSpliced(below, 0, item);
}

api.on("slot:reset", ({ slot, view }) => set({ chats: { ...state?.chats, [slot]: view } }));
api.on("slot:gone", (slot) => {
  if (!state) return;
  const { [slot]: _gone, ...chats } = state.chats;
  set({ chats, active: state.active === slot ? null : state.active });
});
api.on("slot:item", ({ slot, item, before }) => setChat(slot, (chat) => ({ items: putItem(chat.items, item, before) })));
api.on("slot:status", ({ slot, status }) => setChat(slot, () => status));
api.on("slot:commands", ({ slot, commands }) => setChat(slot, () => ({ commands })));
api.on("slot:waiting", ({ slot, waiting }) => setChat(slot, () => ({ waiting })));
api.on("panel:show-slot", (active) => set({ active }));
api.on("panel:editor", (editor) => set({ editor }));
api.on("panel:menu", (menu) => set({ menu }));
api.on("panel:theme", applyTheme);

function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  for (const [key, value] of Object.entries(theme.chat)) root.style.setProperty(`--${key}`, value);
  root.style.setProperty("--line", theme.line);
  root.style.setProperty("--border-line", theme.border.color);
  root.style.setProperty("--border-foot", String(theme.border.foot));
  for (const [key, value] of Object.entries(theme.button)) root.style.setProperty(`--button-${key}`, value);
  root.style.colorScheme = theme.dark ? "dark" : "light";
  root.classList.toggle("dark", theme.dark);
}

export async function loadStore(): Promise<PanelInit> {
  const init = await api.invoke("panel:init");
  applyTheme(init.theme);
  const chats = Object.fromEntries(init.slots.map(({ slot, view }) => [slot, view]));
  state = { active: init.active, chats, commands: init.commands, menu: false, editor: init.editor, draft: init.draft };
  return init;
}

// Remember what is typed, so it is still there after a restart.
export function keepDraft(draft: Draft): void {
  state!.draft = draft;
  api.send("panel:draft", draft);
}

// Only call this after loadStore().
export function getStore(): State {
  return state!;
}

export function useStore(): State {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getStore,
  );
}
