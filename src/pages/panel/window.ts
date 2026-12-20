// The see-through window around the chat: which parts take the mouse, how large
// the chat is, and where the frosted glass goes.

import type { PanelInit, Strip, Theme, ToPage } from "../../types.ts";
import { api } from "./store.ts";

// The same in panel.css:
const BESIDE = 2; // from the glass to the space for the drawing
const ABOVE = 40; // the least from the glass to the top of the screen: room for the border and the sticker
const BELOW = 18; // from the glass to the bottom of the screen
const HEIGHT_MIN = 0.3;
let sizes: Pick<PanelInit, "normal" | "min">;
let strip = 0; // the space for the drawing
// Dragging the corner or a line: what it changes, where the mouse and the width
// were, and how far the mouse is from the top of the glass.
type Resize = "both" | "width" | "height";
let resizing: { what: Resize; handle: Element; x: number; width: number; above: number } | null = null;
let interactive = false;

// The frame around the chat: its border, the theme's sticker, which you can drag, and the fold button.
// It is not inside #root.
export function startWindow(init: PanelInit): void {
  sizes = { normal: init.normal, min: init.min };
  showStrip(init.strip);
  showWidth(init.width);
  showHeight(init.height);
  const chat = document.getElementById("root")!;
  const frame = document.getElementById("frame")!;
  const sticker = document.querySelector<SVGSVGElement>("#sticker")!;
  // themes.json is our own file, drawn by scripts/themes.py
  const draw = (theme: Theme) => (sticker.innerHTML = theme.sticker);
  const place = () => {
    const { x, y, width, height } = chat.getBoundingClientRect();
    Object.assign(frame.style, { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` });
    const covered = Math.min(roll(height), height);
    api.send("panel:place", { x, y: y + covered, width, height: height - covered });
  };
  placeGlass = place;
  new ResizeObserver(place).observe(chat);
  window.addEventListener("resize", place);
  draw(init.theme);
  api.on("panel:theme", draw);
  api.on("panel:strip", showStrip);

  // The sticker's corner changes both; the left line the width, the top line the height.
  const handles: [string, Resize][] = [["corner", "both"], ["edge-left", "width"], ["edge-top", "height"]];
  for (const [id, what] of handles) {
    const handle = document.getElementById(id)!;
    handle.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      handle.classList.add("dragging");
      resizing = { what, handle, x: e.clientX, width: columnWidth(), above: chat.getBoundingClientRect().top - e.clientY };
    });
    // back to the usual size
    handle.addEventListener("dblclick", () => {
      if (what !== "height") {
        showWidth(sizes.normal);
        api.send("panel:set-width", columnWidth());
      }
      if (what !== "width") api.send("panel:set-height", showHeight(1));
    });
  }
  document.getElementById("fold")!.addEventListener("click", () => api.send("panel:collapse"));
  if (init.open) fold({ open: true, atOnce: matchMedia("(prefers-reduced-motion: reduce)").matches });
}

// ---------------------------------------------------------------- fold and unfold

// The chat folds like a window blind. Its top edge comes down, with the border and
// the sticker on it, and covers the messages, which stay where they are. Then the
// line along the bottom runs back into the tall drawing. Unfolding is the same
// backwards. The glass gets its new size on each frame.
const FOLD = 450; // ms
const UNFOLD = 600;
let folded = 1; // 0 is open, 1 is folded, and between them it moves
let goal = 1;
let frame = 0;
let placeGlass = () => {};

// How far x is on the way from a to b, 0 to 1.
const part = (x: number, a: number, b: number) => Math.min(1, Math.max(0, (x - a) / (b - a)));
const ease = (x: number) => (x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) ** 2);

// How far the top edge is down, in px. A little more than the chat's height, so the
// border's top line meets the bottom one.
function roll(height: number): number {
  return (height + 16) * ease(part(folded, 0, 0.74));
}

function fold({ open, atOnce }: ToPage["panel:open"]): void {
  goal = open ? 0 : 1;
  if (!open) setInteractive(false);
  cancelAnimationFrame(frame);
  if (atOnce) return show(goal);
  let last = performance.now();
  const step = (now: number) => {
    const moved = Math.min(Math.max(now - last, 0), 50) / (open ? UNFOLD : FOLD); // a slow frame makes it wait, not jump
    last = now;
    show(open ? Math.max(0, folded - moved) : Math.min(1, folded + moved));
    if (folded !== goal) frame = requestAnimationFrame(step);
    else if (!open) api.send("panel:folded");
  };
  frame = requestAnimationFrame(step);
}

function show(now: number): void {
  folded = now;
  const { style, classList } = document.documentElement;
  classList.toggle("folded", folded === 1);
  classList.toggle("folding", folded > 0);
  style.setProperty("--roll", `${roll(document.getElementById("root")!.offsetHeight)}px`);
  style.setProperty("--run", String(ease(part(folded, 0.66, 1))));
  style.setProperty("--sticker", String(1 - part(folded, 0.5, 0.74)));
  placeGlass();
}

api.on("panel:open", fold);

// ---------------------------------------------------------------- click-through

// The window only takes the mouse while it is over the chat or a menu. Everywhere else,
// clicks go to the app behind.
const TAKES_MOUSE = "#corner, #fold, .edge, [role=menu], #root";
function setInteractive(value: boolean): void {
  if (value === interactive) return;
  interactive = value;
  api.send("panel:interactive", value);
}

window.addEventListener("mousemove", (e) => {
  if (resizing) {
    if (resizing.what !== "height") showWidth(resizing.width - (e.clientX - resizing.x));
    if (resizing.what !== "width") showHeight((window.innerHeight - BELOW - e.clientY - resizing.above) / (window.innerHeight - ABOVE - BELOW));
  } else if (goal === 1) return; // folded, or about to be
  else if (e.buttons) return; // selecting text, or dragging something in the app behind
  else setInteractive(e.target instanceof Element && !!e.target.closest(TAKES_MOUSE));
});

// This also comes while you drag a file from another app. It only switches the
// window on: a click in that app already belongs to it, so nothing is lost.
api.on("panel:mouse", ({ x, y }) => {
  if (!interactive && goal === 0 && document.elementFromPoint(x, y)?.closest(TAKES_MOUSE)) setInteractive(true);
});

// What is dragged is not over the chat any more: it goes to the app behind.
window.addEventListener("dragover", (e) => {
  if (!(e.target instanceof Element && e.target.closest("#root"))) setInteractive(false);
});
window.addEventListener("dragleave", (e) => {
  if (!e.relatedTarget) setInteractive(false);
});

document.addEventListener("mouseleave", () => {
  if (!resizing) setInteractive(false);
});

// ---------------------------------------------------------------- size

// Only the column's CSS width changes; the window stays still. On a smaller
// screen the column is as wide as fits (panel.css), and keeps its width for later.
function showWidth(width: number): void {
  document.body.style.setProperty("--width", `${Math.round(Math.max(width, sizes.min))}px`);
}

// The space for the drawing is extra, not taken from the chat.
function showStrip({ width, scale }: Strip): void {
  strip = width;
  document.body.style.setProperty("--strip", `${width}px`);
  document.body.style.setProperty("--drawing", String(scale));
}

// How wide it really is now.
function columnWidth(): number {
  return Math.round(document.body.offsetWidth - strip - BESIDE);
}

// How tall the chat can get: 1 is the whole screen. A short chat stays short.
function showHeight(height: number): number {
  const share = Math.min(Math.max(height, HEIGHT_MIN), 1);
  document.body.style.setProperty("--height", String(share));
  return share;
}

window.addEventListener("mouseup", () => {
  if (!resizing) return;
  resizing.handle.classList.remove("dragging");
  if (resizing.what !== "height") api.send("panel:set-width", columnWidth());
  if (resizing.what !== "width") api.send("panel:set-height", heightLetGo());
  resizing = null;
});

// Let go above the top of a short chat: it may grow again, up to the whole screen.
// Below that, it keeps the height it has now. At the lowest height it stays there,
// also if it is shorter: you wanted it small.
function heightLetGo(): number {
  const share = Number(document.body.style.getPropertyValue("--height"));
  const chat = document.getElementById("root")!;
  const short = chat.offsetHeight < parseFloat(getComputedStyle(chat).maxHeight) - 1;
  return short && share > HEIGHT_MIN ? showHeight(1) : share;
}
