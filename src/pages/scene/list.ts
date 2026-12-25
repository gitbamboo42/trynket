// The Chats and Settings buttons share the entrance window. New chat holds
// a tentative agent choice until the user picks a folder.

import { offerSetup, selectedAgent } from "./agents.ts";
import { whereAndWhen } from "../when.ts";
import type { AgentChoice, ListedChat, Menu, PastChat, Project, SceneInit, Sizes, SlotState, Theme } from "../../types.ts";

const api = window.trynket;
const list = document.getElementById("list")!;
const MARGIN = 10; // to the window's edges
const GAP = 8; // to the input box of the chat

type Page = Menu | "new" | "past" | "quit";
let agents: SceneInit["agents"] = [];
let selected: string | null = null; // null follows the default until the user picks an agent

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
  ({ theme, themes, sizes, chats, projects, agents } = init);
  listSize(init.size);
}

export function listOpen(): boolean {
  return !list.hidden;
}

// above: the height of the input box in the chat, in px of the screen; null for next to
// the entrance, whose middle is at this height in the window.
export function openList(first: Menu | "new", above: number | null, entrance: number, choices: AgentChoice[]): void {
  agents = choices;
  place = above === null ? { at: entrance * (size.icon / 100), above: false } : { at: above, above: true };
  list.hidden = false;
  go(first);
}

export function closeList(): void {
  if (list.hidden) return;
  list.hidden = true;
  api.send("scene:list-open", null);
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

export function listAgents(next: AgentChoice[]): void {
  agents = next;
  if (page === "new") draw();
}

// The list stays where it is, also when the new theme's entrance is somewhere
// else: it must not move away under the mouse.
export function listTheme(next: Theme): void {
  theme = next;
  if (page === "settings" || page === "chats") draw();
}

// The page is as large as the icon, the list as large as the text.
export function listSize(next: Sizes): void {
  size = next;
  list.style.setProperty("--zoom", String(zoom()));
  if (page === "settings") draw();
}

function zoom(): number {
  return size.text / size.icon;
}

function go(next: Page): void {
  if (next === "new") selected = null;
  page = next;
  list.dataset.page = page;
  list.querySelector(".rows")?.scrollTo(0, 0);
  draw();
}

function draw(): void {
  if (list.hidden) return;
  const scrolled = list.querySelector(".rows")?.scrollTop ?? 0;
  list.replaceChildren(...{ chats: chatsPage, new: newPage, past: pastPage, settings: settingsPage, quit: quitPage }[page]());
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
      bigButton(PLUS, "New", () => go("new")),
      bigButton(CLOCK, "History", openPast),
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

let installing = false;
let setupMessage: string | null = ""; // null once installed

function setupRows(): HTMLElement[] {
  if (setupMessage === null) return [text("p", "VS Code support installed. Open a folder on a server in VS Code to chat there.")];
  const install = button("project", installing ? "Installing VS Code support…" : "Install VS Code support", async () => {
    installing = true;
    setupMessage = "";
    draw();
    try {
      setupMessage = await api.invoke("scene:install-vscode");
    } catch (err) {
      setupMessage = String(err);
    } finally {
      installing = false;
      if (page === "new") draw();
    }
  });
  install.disabled = installing;
  install.insertAdjacentHTML("afterbegin", SERVER);
  return [install, text("p", setupMessage || "Connect VS Code to use an agent installed on a server.")];
}

// An agent that cannot run on this computer can still be picked for a server
// folder: the server has its own programs. Then only this computer's folders are greyed out.
function newPage(): HTMLElement[] {
  const servers = projects.some((project) => project.server && project.folder !== null);
  const agent = selectedAgent(agents, selected, servers);
  const options = agents.map(({ id, name, problem }) => {
    const choice = button("agent", "", () => {
      selected = id;
      draw();
      list.querySelector<HTMLButtonElement>(".agent.on")?.focus({ preventScroll: true });
    });
    const on = agent.id === id;
    choice.classList.toggle("on", on);
    choice.setAttribute("aria-pressed", String(on));
    choice.title = problem === null ? name : servers ? `${problem} Folders on a server still work.` : problem;
    choice.disabled = problem !== null && !servers;
    choice.classList.toggle("problem", problem !== null);
    choice.innerHTML = ICONS[id] ?? "";
    choice.append(text("span", name));
    return choice;
  });
  const rows = projects.map((project) => projectRow(project, agent));
  if (offerSetup(agents, projects)) rows.unshift(...setupRows());
  return [
    back("New chat"),
    text("h3", "Choose a folder to start"),
    box("rows", ...rows),
    box("agents", text("h3", "Agent"), box("choices", ...options)),
  ];
}

function projectRow(project: Project, agent: AgentChoice): HTMLElement {
  const { name, folder, server } = project;
  if (folder === null) return text("p", "Open a folder in your server window to chat there.");
  const made = button("project", "", () => {
    closeList();
    api.send("scene:new", { ...project, agentId: agent.id });
  });
  made.innerHTML = server ? SERVER : FOLDER;
  made.append(text("span", name), text("small", server?.name ?? THIS));
  made.insertAdjacentHTML("beforeend", ARROW);
  const problem = server ? null : agent.problem;
  made.title = problem ?? folder;
  made.disabled = problem !== null;
  return made;
}

const THIS = navigator.platform.startsWith("Mac") ? "this Mac" : "this computer";

// ---------------------------------------------------------------- more pages

const drawing = (paths: string) => `<svg viewBox="0 0 20 20" aria-hidden="true" class="drawn">${paths}</svg>`;
const PLUS = drawing('<path d="M10 4V16M4 10H16"/>');
const POWER = drawing('<path d="M10 3V9.5M6 5.2a6.5 6.5 0 1 0 8 0"/>');
const CLOCK = drawing('<circle cx="10" cy="10" r="7"/><path d="M10 6V10.3L12.8 12"/>');

const FOLDER = drawing('<path d="M2 4h6l2 2h8v10H2z"/>');
const SERVER = drawing('<path d="M2 3h16v6H2zM2 11h16v6H2zM5 6h1m-1 8h1"/>');
const ARROW = drawing('<path d="M8 5l5 5-5 5"/>');
const CODEX = '<svg viewBox="0 0 28 28" aria-hidden="true"><rect width="28" height="28" rx="8" fill="#213937"/><path d="M7 9l5 5-5 5m8 0h6" stroke="white" fill="none" stroke-width="2" stroke-linecap="round"/></svg>';
const CLAUDE = '<svg viewBox="0 0 28 28" aria-hidden="true">' + Array.from({ length: 6 }, (_, i) =>
  `<path d="M14 2v24" transform="rotate(${i * 30} 14 14)" stroke="#cb724e" stroke-width="3" stroke-linecap="round"/>`
).join("") + '</svg>';
const ANTIGRAVITY = '<svg viewBox="0 0 28 28" aria-hidden="true"><path d="M5 24C7 11 10 5 14 5s7 6 9 19" stroke="#4f7fd9" fill="none" stroke-width="3" stroke-linecap="round"/></svg>';
const ICONS: Record<string, string> = { claude: CLAUDE, codex: CODEX, antigravity: ANTIGRAVITY };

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

function settingsPage(): HTMLElement[] {
  const quit = button("quit", "", () => (working() ? go("quit") : api.send("scene:quit")));
  quit.innerHTML = POWER;
  quit.append("Quit trynket");
  return [
    box("rows", text("h3", "Theme"), box("themes", ...themes.map(themeTile)),
      box("sizes", sizeRow("Text size", "text"), sizeRow("Icon size", "icon"))),
    box("footer", quit),
  ];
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

function themeTile(choice: Theme): HTMLElement {
  const made = button("tile", "", () => api.send("scene:theme", choice.key));
  made.classList.toggle("on", choice.key === theme.key);
  made.setAttribute("aria-pressed", String(choice.key === theme.key));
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
  const name = agents.find((agent) => agent.id === chat.agentId)?.name;
  made.append(text("span", chat.title), text("small", [name, whereAndWhen(chat)].filter(Boolean).join(" · ")));
  return made;
}

// ---------------------------------------------------------------- pieces

function back(title: string): HTMLElement {
  const made = button("back", title, () => go(page === "quit" ? "settings" : "chats"));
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
