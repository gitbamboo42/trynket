// The corner scene, drawn by the current theme: a tall drawing with one entrance
// on it. The entrance stands for all chats and has three still looks:
//   needs    a chat waits for you
//   working  an agent is busy
//   free     nothing to do
// When you point at it, it moves a little, once; nothing moves by itself.
// A click opens the chat that waits for you, or opens and folds the last one
// (windows.ts decides). The window lets clicks through everywhere else.
//
// The page is open in three windows, two behind the chat and one in front of it:
// ?layer=glass is empty ("glass plain", where the system cannot blur, is a color),
// ?layer=scenery the tall drawing, ?layer=entrance the entrance and the list.

import "./scene.css";
import "./moves.css";
import { closeList, listAgents, listChats, listOpen, listProjects, listSize, listTheme, openList, placeList, startList } from "./list.ts";
import type { ListedChat, Menu, SlotState, Theme } from "../../types.ts";

const api = window.trynket;
const layer = new URLSearchParams(location.search).get("layer") ?? "";
document.documentElement.className = layer;
const scene = document.getElementById("scene")!;
const entrance = document.getElementById("entrance")!;
let theme: Theme;
let chats: ListedChat[] = [];

const SCALE = 1 / 4; // from the drawing's units to px
const REACH = 40; // how far the entrance reaches into the screen, in px
const HEIGHT = 300;
const PAUSE = 120; // ms the mouse must stay before the entrance moves
const PLAY = 1700; // ms: longer than every movement in moves.css

function overall(): SlotState {
  const has = (state: SlotState) => chats.some((chat) => chat.state === state);
  return has("needs") ? "needs" : has("working") ? "working" : "free";
}

let drawn = "";

// themes.json is our own file, drawn by scripts/themes.py
function drawScene(svg: string): void {
  if (svg === drawn) return; // a movement would start again
  scene.classList.remove("play");
  scene.innerHTML = drawn = svg;
}

function draw(): void {
  if (layer === "scenery") drawScene(theme.tall);
  if (layer === "entrance") drawScene(theme.entrance[overall()]);
}

function showTheme(next: Theme): void {
  theme = next;
  const root = document.documentElement.style;
  root.setProperty("--glass", theme.chat.agent);
  root.setProperty("--text", theme.chat.text);
  root.setProperty("--muted", theme.chat.muted);
  root.setProperty("--hover", theme.chat.code);
  root.setProperty("--line", theme.line);
  root.setProperty("--link", theme.chat.link);
  root.setProperty("--user", theme.chat.user);
  const { y, size } = theme.box;
  entrance.style.top = `${window.innerHeight - HEIGHT + y * SCALE}px`;
  entrance.style.height = `${size * SCALE}px`;
  draw();
}

// ---------------------------------------------------------------- the movement

let pause: ReturnType<typeof setTimeout>;
let end: ReturnType<typeof setTimeout>;

// It plays to its end, also when the mouse leaves, and once each time you point at it.
entrance.addEventListener("mouseenter", () => {
  clearTimeout(pause);
  pause = setTimeout(() => {
    if (scene.classList.contains("play")) return;
    scene.classList.add("play");
    clearTimeout(end);
    end = setTimeout(() => scene.classList.remove("play"), PLAY);
  }, PAUSE);
});

entrance.addEventListener("mouseleave", () => clearTimeout(pause));

// ---------------------------------------------------------------- mouse and keys

let interactive = false;

function setInteractive(value: boolean): void {
  if (value === interactive) return;
  interactive = value;
  api.send("scene:interactive", value);
}

window.addEventListener("mousemove", (e) => {
  setInteractive(e.target instanceof Element && !!e.target.closest("#entrance, #list"));
});

document.addEventListener("mouseleave", () => setInteractive(false));

let lastMenu: Menu | null = null;
let hidden = -Infinity; // when the list was closed
const SAME_CLICK = 400; // ms

function hideList(): void {
  if (listOpen()) hidden = performance.now();
  closeList();
  setInteractive(entrance.matches(":hover"));
}

entrance.addEventListener("click", () => {
  if (listOpen()) hideList();
  else api.send("scene:click");
});

// a click anywhere else, also in another app
window.addEventListener("blur", hideList);

window.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !listOpen()) return;
  hideList();
  api.send("scene:back");
});

// ---------------------------------------------------------------- from main

api.on("scene:theme", (next) => {
  showTheme(next);
  listTheme(next);
});
api.on("scene:chats", (next) => {
  if (!theme) return;
  chats = next;
  draw();
  listChats(next);
});
api.on("scene:projects", listProjects);
api.on("scene:agents", listAgents);
api.on("scene:size", listSize);
api.on("scene:list", ({ page, above, agents }) => {
  if (layer !== "entrance") return;
  // Clicking the same button blurs this window first. The other button should switch menus.
  if (above !== null && page === lastMenu && performance.now() - hidden < SAME_CLICK) return;
  lastMenu = page === "settings" ? "settings" : "chats";
  openList(page, above, window.innerHeight - entrance.offsetTop - entrance.offsetHeight / 2, agents);
  api.send("scene:list-open", lastMenu);
});
window.addEventListener("resize", () => {
  if (!theme) return;
  showTheme(theme);
  placeList();
});

api.invoke("scene:init").then((init) => {
  chats = init.chats;
  entrance.style.width = `${REACH}px`;
  startList(init);
  showTheme(init.theme);
});
