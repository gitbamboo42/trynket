// The windows: the corner scene's two layers, with the dialogue between them, and
// frosted glass behind it all. Also what they show: which chat, the list, the theme
// and the sizes.

import { BrowserWindow, nativeTheme, Notification, screen, shell, systemPreferences } from "electron";
import { release } from "node:os";
import { join } from "node:path";
import type { ListedChat, Menu, Place, Project, Sizes, Strip, Theme, ToPage } from "../types.ts";
import { roundGlass } from "./glass.ts";
import { appRoot, lastAgent, projectName, saveState, slots, state } from "./state.ts";

// The drawing in the bottom-right corner is 30 x 300 (scene.css); its window has
// a little more room, for the soft shadow.
const SCENE_WIDTH = 40;
const SCENE_HEIGHT = 310;
// The window in front has the entrance, and room for the list of chats next to it.
const ENTRANCE_WIDTH = 40;
const OVERLAP = 10; // how far the entrance reaches over the edge of the glass, where it has no text
const LIST_WIDTH = 390;
const LIST_HEIGHT = 540;
// The dialogue window is always PANEL_MAX of the screen wide, invisible and
// click-through. The chat column inside it is what you resize.
const PANEL_MAX = 0.75;
export const PANEL_WIDTH = 400; // column width by default
export const PANEL_MIN = 320;
// How large the text and the icon can be, in percent. All sizes in the code are for 100.
export const SIZES = [80, 90, 100, 110, 125, 150];

const GLASS_MIN = 24; // px; a lower one has no room for its round corners
const FOLD_MAX = 1500; // ms; hide the dialogue then, even if its page does not answer

let glass: BrowserWindow | null = null; // blurs the apps behind the dialogue
let glassPlace: Place | null = null; // in the dialogue's window
let scenery: BrowserWindow | null = null; // the drawing, behind the dialogue
export let entrance: BrowserWindow | null = null; // what you click, and the list, in front of it
export let panel: BrowserWindow | null = null;
export let active: number | null = null; // the slot the dialogue shows
let open = false; // the dialogue is there, or on its way; its windows hide a little later
let hiding: NodeJS.Timeout | undefined;

export function createWindows(): void {
  glass = createGlass();
  scenery = createScene("scenery");
  entrance = createScene("entrance");
  placeScene();
  createPanel();
  screen.on("display-added", placeAll);
  screen.on("display-removed", placeAll);
  screen.on("display-metrics-changed", placeAll);
}

// ---------------------------------------------------------------- sizes and theme

// Two numbers scale it all. "text" is the chat and the list, with their spaces and
// buttons; "icon" is the drawing in the corner.
export function currentSizes(): Sizes {
  const known = (size?: number) => (size && SIZES.includes(size) ? size : 100);
  return { text: known(state.size), icon: known(state.iconSize) };
}

function scale(what: keyof Sizes): number {
  return currentSizes()[what] / 100;
}

export function setSize(what: keyof Sizes, size: number): void {
  state[what === "text" ? "size" : "iconSize"] = size;
  saveState();
  for (const win of [glass, panel]) win?.webContents.setZoomFactor(scale("text"));
  for (const win of [scenery, entrance]) win?.webContents.setZoomFactor(scale("icon"));
  placeScene();
  placeGlass();
  toScene("scene:size", currentSizes());
  toPanel("panel:strip", strip());
}

// Step 0 is back to 100.
export function stepSize(what: keyof Sizes, step: number): void {
  const next = step ? SIZES[SIZES.indexOf(currentSizes()[what]) + step] : 100;
  if (next) setSize(what, next);
}

// The space right of the glass, where the drawing stands, in px of the chat's
// page. A larger icon needs more, or it would cover the text.
export function strip(): Strip {
  const [text, icon] = [scale("text"), scale("icon")];
  return { width: (ENTRANCE_WIDTH * icon - OVERLAP * Math.min(text, icon)) / text, scale: icon / text };
}

// Cmd (Ctrl on Windows) with +, - and 0 change the text, as in a browser.
function sizeKeys(win: BrowserWindow): void {
  win.webContents.on("before-input-event", (event, { type, key, meta, control, alt }) => {
    if (type !== "keyDown" || alt || !(process.platform === "darwin" ? meta : control)) return;
    const step = { "+": 1, "=": 1, "-": -1, _: -1, "0": 0 }[key];
    if (step === undefined) return;
    event.preventDefault();
    stepSize("text", step);
  });
}

export function setTheme(theme: Theme): void {
  state.theme = theme.key;
  saveState();
  nativeTheme.themeSource = theme.dark ? "dark" : "light"; // for the glass
  toScene("scene:theme", theme);
  toPanel("panel:theme", theme);
}

// ---------------------------------------------------------------- making them

// The scene and the dialogue share the same right edge and bottom edge. From back
// to front: the glass, the scenery, the dialogue, the entrance.
function workArea() {
  return screen.getPrimaryDisplay().workArea;
}

// The page of a window, built from src/pages/panel or src/pages/scene.
function pagePath(name: "panel" | "scene"): string {
  return join(appRoot, "dist", name, "index.html");
}

function floatOnTop(win: BrowserWindow): void {
  win.setAlwaysOnTop(true, "floating");
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
}

// A crashed page reloads by itself and draws the chats again from slots.ts.
function reloadWhenGone(win: BrowserWindow): void {
  win.webContents.on("render-process-gone", () => {
    if (win.isDestroyed()) return;
    win.setIgnoreMouseEvents(true, { forward: true }); // the new page starts click-through
    win.reload();
  });
}

// Both layers load the same page; scene.css shows only that layer's part.
function createScene(layer: "scenery" | "entrance"): BrowserWindow {
  const win = new BrowserWindow({
    width: SCENE_WIDTH,
    height: SCENE_HEIGHT,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    hasShadow: false,
    skipTaskbar: true,
    webPreferences: { preload: join(import.meta.dirname, "preload.cjs"), zoomFactor: scale("icon") },
  });
  floatOnTop(win);
  if (layer === "scenery") win.setAlwaysOnTop(true, "floating", 1); // just above the glass
  else win.setAlwaysOnTop(true, "pop-up-menu");
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadFile(pagePath("scene"), { query: { layer } });
  reloadWhenGone(win);
  win.showInactive(); // starting trynket leaves the keyboard with the app you are in
  return win;
}

// macOS and Windows 11 (from build 22621) can blur what is behind a window.
const canBlur = process.platform === "darwin" || (process.platform === "win32" && Number(release().split(".")[2]) >= 22621);

// Only the system can blur other apps, and it blurs a whole window. So the glass
// is a window of its own, exactly as large as the chat. Its page is empty; only
// where the system cannot blur does it show the theme's color (see scene.css).
// It never takes the mouse; the dialogue does.
function createGlass(): BrowserWindow {
  const win = new BrowserWindow({
    width: PANEL_WIDTH,
    height: 600,
    show: false,
    frame: false,
    transparent: process.platform === "darwin" || !canBlur, // Windows cannot blur a transparent window
    resizable: false,
    hasShadow: false,
    focusable: false,
    skipTaskbar: true,
    vibrancy: "popover",
    visualEffectState: "active",
    backgroundMaterial: "acrylic", // the same on Windows
    webPreferences: { preload: join(import.meta.dirname, "preload.cjs"), zoomFactor: scale("text") },
  });
  floatOnTop(win);
  win.setIgnoreMouseEvents(true);
  win.loadFile(pagePath("scene"), { query: { layer: canBlur ? "glass" : "glass plain" } });
  reloadWhenGone(win);
  return win;
}

// A see-through window: only the chat is visible. Clicks on the empty parts
// go through to the apps behind it (see "panel:interactive").
function createPanel(): void {
  const win = new BrowserWindow({
    width: PANEL_WIDTH,
    height: 600,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    hasShadow: false,
    skipTaskbar: true,
    webPreferences: { preload: join(import.meta.dirname, "preload.cjs"), zoomFactor: scale("text") },
  });
  panel = win;
  floatOnTop(win);
  win.setAlwaysOnTop(true, "floating", 2); // just above the scenery
  // Windows has no such levels: there, the window used last is in front.
  win.on("focus", () => entrance?.moveTop());
  win.setIgnoreMouseEvents(true, { forward: true });
  // Full size before the page loads: it fits the saved chat width to the window.
  placePanel();
  sizeKeys(win);
  win.loadFile(pagePath("panel"));
  reloadWhenGone(win);

  // Links in replies open in the normal browser, never inside the panel.
  const openOutside = (url: string) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
  };
  win.webContents.setWindowOpenHandler(({ url }) => {
    openOutside(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    event.preventDefault();
    openOutside(url);
  });
}

// ---------------------------------------------------------------- where they stand

function placeScene(): void {
  const area = workArea();
  const [text, icon] = [scale("text"), scale("icon")];
  const corner = (w: number, h: number) => {
    const [width, height] = [Math.round(w), Math.round(h)];
    return { x: area.x + area.width - width, y: area.y + area.height - height, width, height };
  };
  scenery?.setBounds(corner(SCENE_WIDTH * icon, SCENE_HEIGHT * icon));
  entrance?.setBounds(corner(ENTRANCE_WIDTH * icon + LIST_WIDTH * text, Math.max(SCENE_HEIGHT * icon, LIST_HEIGHT * text)));
}

// Full height, reaching the right screen edge.
function placePanel(): void {
  const area = workArea();
  const width = Math.round(area.width * PANEL_MAX);
  panel?.setBounds({ x: area.x + area.width - width, y: area.y, width, height: area.height });
  placeGlass();
}

function placeGlass(): void {
  if (!glassPlace || !panel) return;
  const window = panel.getBounds();
  const px = (length: number) => Math.round(length * scale("text"));
  const place = { x: px(glassPlace.x), y: px(glassPlace.y), width: px(glassPlace.width), height: px(glassPlace.height) };
  if (!glass) return;
  if (!panel.isVisible() || place.height < GLASS_MIN) {
    if (glass.isVisible()) glass.hide();
    return;
  }
  glass.setBounds({ ...place, x: window.x + place.x, y: window.y + place.y });
  roundGlass(glass, place.height, scale("text"));
  if (!glass.isVisible()) glass.showInactive();
}

// The page says where the chat is in its window, also on each frame while it folds
// or unfolds. The glass goes behind it.
export function setGlassPlace(place: Place | null): void {
  glassPlace = place;
  placeGlass();
}

// A monitor unplugged or the resolution changed: back to the corner.
function placeAll(): void {
  placeScene();
  if (panelVisible()) placePanel();
}

// ---------------------------------------------------------------- what they show

export function toPanel<C extends keyof ToPage>(channel: C, payload: ToPage[C]): void {
  panel?.webContents.send(channel, payload);
}

function toScene<C extends keyof ToPage>(channel: C, payload: ToPage[C]): void {
  glass?.webContents.send(channel, payload);
  scenery?.webContents.send(channel, payload);
  entrance?.webContents.send(channel, payload);
}

export function panelVisible(): boolean {
  return open;
}

export function watching(i: number): boolean {
  return panelVisible() && active === i;
}

// Open a chat; if it is open already, close it. focus: false leaves the keyboard
// with the app the user is in.
export function openSlot(i: number, focus = true): void {
  const slot = slots.get(i);
  if (!slot) return; // a notification of a chat that is off the list
  if (watching(i)) {
    closePanel();
    return;
  }
  const unfold = !open;
  active = i;
  open = true;
  clearTimeout(hiding);
  placePanel();
  scenery?.moveTop();
  if (focus) {
    panel?.show();
    panel?.focus();
  } else panel?.showInactive();
  placeGlass();
  slot.look();
  toPanel("panel:show-slot", i);
  if (unfold) toPanel("panel:open", { open: true, atOnce: noMotion() });
  followMouse();
  showChats();
}

// The panel only takes the mouse where the chat is, and its page says when that
// is (see its window.ts). While you drag a file from another app, the page does
// not hear where the mouse is, so nothing could be dropped on it. So tell it.
let following: NodeJS.Timeout | undefined;

function followMouse(): void {
  let last = "";
  clearInterval(following);
  following = setInterval(() => {
    if (!open || !panel || panel.isDestroyed()) return clearInterval(following); // closed, or trynket quits
    const mouse = screen.getCursorScreenPoint();
    const { x, y, width, height } = panel.getBounds();
    const [across, down] = [mouse.x - x, mouse.y - y];
    if (across < 0 || down < 0 || across >= width || down >= height || last === `${across} ${down}`) return;
    last = `${across} ${down}`;
    toPanel("panel:mouse", { x: across / scale("text"), y: down / scale("text") });
  }, 100);
}

// The page has the motion (its window.ts), and says when it is folded.
export function closePanel(now = false): void {
  if (!open) return;
  open = false;
  const atOnce = now || noMotion();
  toPanel("panel:open", { open: false, atOnce });
  panel?.setIgnoreMouseEvents(true, { forward: true }); // clicks go to the app behind at once
  clearTimeout(hiding);
  if (atOnce) hideFolded();
  else hiding = setTimeout(hideFolded, FOLD_MAX);
  showChats();
}

export function hideFolded(): void {
  if (open || !panel || panel.isDestroyed()) return; // opened again, or trynket quit meanwhile
  clearTimeout(hiding);
  glass?.hide();
  panel.hide();
}

// The computer is set to reduce motion.
function noMotion(): boolean {
  return systemPreferences.getAnimationSettings().prefersReducedMotion;
}

// A chat went off the list.
export function forgetSlot(i: number): void {
  if (active === i) active = null;
  toPanel("slot:gone", i);
}

export function listed(): ListedChat[] {
  return [...slots].map(([i, slot]) => {
    const { cwd, server } = slot.status();
    const where = [projectName(cwd), server?.name, slot.spec.name].filter(Boolean).join(" · ");
    return { slot: i, title: slot.title, where, state: slot.state, open: watching(i) };
  });
}

let shownChats = ""; // the list as the scene has it

export function showChats(): void {
  const chats = listed();
  const now = JSON.stringify(chats);
  if (now === shownChats) return;
  shownChats = now;
  toScene("scene:chats", chats);
}

let shownProjects = "";

export function showProjects(projects: Project[]): void {
  const now = JSON.stringify(projects);
  if (now === shownProjects) return;
  shownProjects = now;
  toScene("scene:projects", projects);
}

// The chat you had last, or else the newest.
export function lastSlot(): number | undefined {
  return active ?? [...slots.keys()].at(-1);
}

// A click on the entrance opens and folds the dialogue. But it lights up when
// another chat waits for you, and then the click goes there: to that chat, or to the
// list when more of them wait. Without any chat, the list asks where to start one.
export function enter(): void {
  const needy = [...slots].filter(([i, slot]) => slot.state === "needs" && !watching(i));
  if (needy.length === 1) return openSlot(needy[0][0]);
  if (needy.length) return showList("chats");
  if (open) return closePanel();
  const last = lastSlot();
  if (last === undefined) showList("new");
  else openSlot(last);
}

// above: the height of the chat's input box, in px of the dialogue's page from
// its bottom. The windows share that edge.
export function showList(page: Menu | "new", above: number | null = null): void {
  entrance?.focus(); // the list closes when you click somewhere else
  entrance?.webContents.send("scene:list", { page, lastAgent: lastAgent().id, above: above === null ? null : above * scale("text") });
}

export function notify(title: string, body: string, onClick?: () => void): void {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body });
  if (onClick) n.on("click", onClick);
  n.show();
}
