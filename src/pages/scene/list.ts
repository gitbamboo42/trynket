// The list you get from the gear in the chat, or from the entrance when more chats
// need you. Its pages:
//   chats   every chat, and the buttons New, History, Theme, Size and Quit
//   new     where to start a new chat: the folders open in VS Code, and the usual one
//   past    History: chats that are off the list
//   themes  click one to change the look; the list stays open to try another
//   sizes   how large the text and the icon are
//   quit    asks first, when an agent is still working

import { whereAndWhen } from "../when.ts";
import type { ListedChat, PastChat, Project, SceneInit, Sizes, SlotState, Theme } from "../../types.ts";

const api = window.trynket;
const list = document.getElementById("list")!;
const MARGIN = 10; // to the window's edges
const GAP = 8; // to the input box of the chat

type Page = "chats" | "new" | "past" | "themes" | "sizes" | "quit";

let page: Page = "chats";
let past: PastChat[] | string = ""; // or what to say instead
let chats: ListedChat[] = [];
let projects: Project[] = [];
let themes: Theme[] = [];
let sizes: number[] = [];
let size: Sizes = { text: 100, icon: 100 };
let theme: Theme;
// Where the list belongs, in px of the screen from its bottom: above the input
// box of the chat, or with its middle next to the entrance.
let place = { at: 0, above: false };

export function startList(init: SceneInit): void {
  ({ theme, themes, sizes, chats, projects } = init);
  listSize(init.size);
}

export function listOpen(): boolean {
  return !list.hidden;
}

// above: the height of the input box in the chat, in px of the screen; null for next to
// the entrance, whose middle is at this height in the window.
export function openList(first: "chats" | "new", above: number | null, entrance: number): void {
  place = above === null ? { at: entrance * (size.icon / 100), above: false } : { at: above, above: true };
  list.hidden = false;
  go(first);
}

export function closeList(): void {
  if (list.hidden) return;
  list.hidden = true;
  api.send("scene:list-open", false);
  list.replaceChildren();
}

export function listChats(next: ListedChat[]): void {
  chats = next;
  if (page === "chats" || page === "quit") draw();
}

export function listProjects(next: Project[]): void {
  projects = next;
  if (page === "new") draw();
}

// The list stays where it is, also when the new theme's entrance is somewhere
// else: it must not move away under the mouse.
export function listTheme(next: Theme): void {
  theme = next;
}

// The page is as large as the icon, the list as large as the text.
export function listSize(next: Sizes): void {
  size = next;
  list.style.setProperty("--zoom", String(zoom()));
  if (page === "sizes") draw();
}

function zoom(): number {
  return size.text / size.icon;
}

function go(next: Page): void {
  page = next;
  draw();
}

function draw(): void {
  if (list.hidden) return;
  const scrolled = list.querySelector(".rows")?.scrollTop ?? 0;
  list.replaceChildren(...{ chats: chatsPage, new: newPage, past: pastPage, themes: themesPage, sizes: sizesPage, quit: quitPage }[page]());
  list.querySelector(".rows")!.scrollTop = scrolled;
  placeList();
}

// Above the input box or next to the entrance, as far as it fits. It stays at that height when the icon's
// size changes, or the button you click would move away.
export function placeList(): void {
  const { height } = list.getBoundingClientRect();
  const highest = window.innerHeight - MARGIN - height;
  const at = place.at / (size.icon / 100);
  const bottom = Math.max(MARGIN, Math.min(place.above ? at + GAP * zoom() : at - height / 2, highest));
  list.style.bottom = `${bottom / zoom()}px`; // the list's own zoom scales this too
}

// ---------------------------------------------------------------- the pages

const STATE_NAMES: Record<SlotState, string> = { free: "", working: "Working", needs: "Needs you" };

function chatsPage(): HTMLElement[] {
  return [
    box("rows", ...chats.map(chatRow)),
    box(
      "buttons",
      bigButton(PLUS, "New", () => {
        if (projects.length > 1) go("new");
        else startIn(projects[0]);
      }),
      bigButton(CLOCK, "History", openPast),
      bigButton(icon(theme, "needs"), "Theme", () => go("themes")),
      bigButton("<b>Aa</b>", "Size", () => go("sizes")),
      bigButton(POWER, "Quit", () => (working() ? go("quit") : api.send("scene:quit"))),
    ),
  ];
}

const working = () => chats.filter((chat) => chat.state === "working").length;

function quitPage(): HTMLElement[] {
  const n = working();
  const what = n === 1 ? "A chat is still working. Quitting stops it." : n ? `${n} chats are still working. Quitting stops them.` : "All chats are done.";
  return [back("Quit trynket?"), box("rows", text("p", what), button("sure", "Quit", () => api.send("scene:quit")))];
}

// ---------------------------------------------------------------- a new chat

function newPage(): HTMLElement[] {
  const usual = projects.at(-1)!;
  return [back("New chat in"), box("rows", ...projects.slice(0, -1).map(projectRow), box("usual", projectRow(usual)))];
}

function projectRow(project: Project): HTMLElement {
  const { name, folder, server } = project;
  if (folder === null) return text("p", "Open a folder in your server window to chat there.");
  const made = button("project", "", () => startIn(project));
  made.append(text("span", name), text("small", server?.name ?? THIS));
  made.title = folder;
  return made;
}

const THIS = navigator.platform.startsWith("Mac") ? "this Mac" : "this computer";

function startIn(project: Project): void {
  closeList();
  api.send("scene:new", project);
}

// ---------------------------------------------------------------- more pages

const drawing = (paths: string) => `<svg viewBox="0 0 20 20" aria-hidden="true" class="drawn">${paths}</svg>`;
const PLUS = drawing('<path d="M10 4V16M4 10H16"/>');
const POWER = drawing('<path d="M10 3V9.5M6 5.2a6.5 6.5 0 1 0 8 0"/>');
const CLOCK = drawing('<circle cx="10" cy="10" r="7"/><path d="M10 6V10.3L12.8 12"/>');

function bigButton(picture: string, name: string, onClick: () => void): HTMLElement {
  const made = button("big", "", onClick);
  made.innerHTML = picture;
  made.append(text("span", name));
  return made;
}

function chatRow({ slot, title, where, state, open }: ListedChat): HTMLElement {
  const name = title ?? "New chat";
  const pick = button("pick", "", () => {
    closeList();
    if (open) api.send("scene:back");
    else api.send("scene:open", slot);
  });
  pick.innerHTML = icon(theme, state);
  pick.append(box("two", text("span", name), text("small", where)));
  pick.title = [name, where, STATE_NAMES[state]].filter(Boolean).join("\n");
  const row = box(`row ${state}${open ? " open" : ""}`, pick);
  if (state === "free") {
    const remove = button("remove", "×", () => api.send("scene:remove", slot));
    remove.title = "Take off the list. It stays in History.";
    row.append(remove);
  }
  return row;
}

function sizesPage(): HTMLElement[] {
  return [back("Size"), box("rows", sizeRow("Text", "text"), sizeRow("Icon", "icon"))];
}

function sizeRow(name: string, what: keyof Sizes): HTMLElement {
  const less = stepButton("−", `Smaller ${what}`, what, -1);
  const more = stepButton("+", `Larger ${what}`, what, 1);
  return box("size", text("span", name), less, text("output", `${size[what]}%`), more);
}

function stepButton(sign: string, name: string, what: keyof Sizes, step: number): HTMLButtonElement {
  const made = button("step", sign, () => api.send("scene:size", { what, step }));
  made.disabled = !sizes[sizes.indexOf(size[what]) + step];
  made.title = name;
  made.ariaLabel = name;
  return made;
}

function themesPage(): HTMLElement[] {
  return [back("Theme"), box("rows themes", ...themes.map(themeTile))];
}

function themeTile(choice: Theme): HTMLElement {
  const made = button("tile", "", () => {
    api.send("scene:theme", choice.key);
    for (const tile of list.querySelectorAll(".tile")) tile.classList.toggle("on", tile === made);
  });
  made.classList.toggle("on", choice.key === theme.key);
  made.innerHTML = icon(choice, "needs");
  made.append(text("span", choice.name));
  return made;
}

function openPast(): void {
  const wait = "Looking…";
  past = wait;
  go("past");
  const show = (found: PastChat[] | string) => {
    past = found;
    if (page === "past") draw();
  };
  api.invoke("scene:past").then(
    (found) => show(found.length ? found : "No past chats yet."),
    () => show("Could not get the past chats."),
  );
}

function pastPage(): HTMLElement[] {
  const rows = typeof past === "string" ? [text("p", past)] : past.map(pastRow);
  return [back("History"), box("rows", ...rows)];
}

function pastRow(chat: PastChat): HTMLElement {
  const made = button("past", "", () => {
    closeList();
    api.send("scene:reopen", chat);
  });
  made.title = chat.title;
  made.append(text("span", chat.title), text("small", whereAndWhen(chat)));
  return made;
}

// ---------------------------------------------------------------- pieces

function back(title: string): HTMLElement {
  const made = button("back", title, () => go("chats"));
  made.title = "Back";
  return made;
}

function button(className: string, label: string, onClick: () => void): HTMLButtonElement {
  const made = text("button", label);
  made.type = "button";
  made.className = className;
  made.addEventListener("click", onClick);
  return made;
}

// Titles come from the agent: never as HTML.
function text<K extends keyof HTMLElementTagNameMap>(tag: K, words: string): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  made.textContent = words;
  return made;
}

function box(className: string, ...inside: HTMLElement[]): HTMLElement {
  const made = document.createElement("div");
  made.className = className;
  made.append(...inside);
  return made;
}

function icon({ box: { x, y, size: side }, entrance }: Theme, state: SlotState): string {
  return `<svg viewBox="${x} ${y} ${side} ${side}" aria-hidden="true">${entrance[state]}</svg>`;
}
