// Makes the pictures for the README: docs/images/trynket.png (one chat, as it looks
// on a screen) and docs/images/themes.png (every theme). Run: npm run pictures
//
// It starts trynket in windows that never show, with a stand-in for Claude
// (agent.mjs) and made-up chats, and puts the windows together on a made-up
// desktop. A screenshot cannot catch the frosted glass, so it is drawn here too.

import { app, BrowserWindow } from "electron";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dirname, "..", "..");
const out = join(root, "docs", "images");
const work = mkdtempSync(join(tmpdir(), "trynket-pictures-"));
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// Its own settings, so your own trynket and its chats stay as they are.
app.setPath("userData", join(work, "user"));
app.getAppPath = () => root;
// The windows never show on your screen.
const shown = new WeakSet();
Object.assign(BrowserWindow.prototype, {
  show() { shown.add(this); },
  showInactive() { shown.add(this); },
  hide() { shown.delete(this); },
  isVisible() { return shown.has(this); },
  focus() {},
  moveTop() {},
});
setTimeout(() => (console.error("Took too long."), app.exit(1)), 90_000);

const state = await import(join(root, "src/app/state.ts"));
state.agents[0] = { id: "pictures", name: "Claude", command: process.execPath, args: [join(import.meta.dirname, "agent.mjs")], env: { ELECTRON_RUN_AS_NODE: "1" } };
await import(join(root, "src/main.ts"));
const { newChat } = await import(join(root, "src/app/chats.ts"));
const windows = await import(join(root, "src/app/windows.ts"));

// Electron is only ready once this file has run to its end, so do not wait for it here.
app.whenReady().then(async () => {
  await wait(2000);
  try {
    await makePictures();
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  }
  rmSync(work, { recursive: true, force: true });
  app.exit(process.exitCode ?? 0);
});

// ---------------------------------------------------------------- the chats

const FOLDER = "/Users/you/weekly-report"; // the made-up chat's folder

const PLOT = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="170" font-family="Helvetica, Arial" font-size="11" fill="#666">
<text x="10" y="16" font-size="12" fill="#444">Weekly totals</text>
${[62, 78, 71, 90, 84, 97].map((v, i) => `<rect x="${24 + i * 56}" y="${150 - v * 1.2}" width="36" height="${v * 1.2}" rx="3" fill="#7a9cc6"/><text x="${42 + i * 56}" y="164" text-anchor="middle">W${i + 1}</text>`).join("")}
</svg>`;

async function chat(items) {
  newChat({ folder: work, server: null });
  await wait(1500);
  const i = windows.active;
  const slot = state.slots.get(i);
  slot.cwd = FOLDER;
  slot.emit("reset");
  const at = new Date();
  at.setHours(14, 5, 0, 0);
  for (const item of items) slot.add({ at: at.getTime(), ...item });
  await wait(800);
  return i;
}

const step = (title, toolKind) => ({ kind: "tool", toolId: title, title, toolKind, status: "completed", detail: "", changes: [], file: null, steps: [] });

async function makePictures() {
  writeFileSync(join(work, "totals.svg"), PLOT);
  const long = await chat([
    { kind: "user", text: "Why do the weekly totals look low?" },
    step("Read src/report.ts", "read"),
    step("Run the tests", "execute"),
    step("Edit src/report.ts", "edit"),
    {
      kind: "reply",
      text: `Weeks that cross the end of a month were cut in two, so each half was counted on its own. I fixed the grouping in \`src/report.ts:42\`, and all 18 tests pass. The totals now:\n\n![Weekly totals](${join(work, "totals.svg")})`,
    },
  ]);
  const short = await chat([
    { kind: "user", text: "Are the tests passing?" },
    { kind: "reply", text: "Yes, all 18 pass." },
  ]);

  const lake = state.themes.find((theme) => theme.key === "lake");
  windows.setTheme(lake);
  windows.openSlot(long);
  await wait(1200);
  const screen = await desktop(lake, true);
  writeFileSync(join(out, "trynket.png"), screen.crop.resize({ width: Math.round(screen.crop.getSize().width * 0.75), quality: "best" }).toPNG());

  windows.openSlot(short);
  const tiles = [];
  for (const theme of state.themes) {
    windows.setTheme(theme);
    await wait(900);
    tiles.push({ name: theme.name, png: (await desktop(theme, false)).crop.toDataURL() });
  }
  writeFileSync(join(out, "themes.png"), (await grid(tiles)).toPNG());
}

// ---------------------------------------------------------------- putting it together

function byUrl(part) {
  return BrowserWindow.getAllWindows().find((win) => win.webContents.getURL().includes(part));
}

// The windows as they would be on a screen, from back to front, on a made-up desktop.
// The desktop is light for every theme, so the dark ones are not lost in the dark.
async function desktop(theme, editor) {
  const panel = byUrl("panel/index.html");
  const scenery = byUrl("layer=scenery");
  const entrance = byUrl("layer=entrance");
  const area = { ...panel.getBounds(), x: entrance.getBounds().x + entrance.getBounds().width - panel.getBounds().width };
  const glass = await panel.webContents.executeJavaScript("(() => { const r = document.getElementById('root').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()");
  const layers = [];
  for (const win of [scenery, panel, entrance]) {
    const png = join(work, `${layers.length}.png`);
    writeFileSync(png, (await win.webContents.capturePage()).toPNG());
    const b = win.getBounds();
    layers.push({ png, x: b.x - area.x, y: b.y - area.y, width: b.width, height: b.height });
  }
  const [back, front] = [layers.slice(0, 1), layers.slice(1)];
  const img = ({ png, x, y, width, height }) => `<img src="${png}" style="position:absolute;left:${x}px;top:${y}px;width:${width}px;height:${height}px">`;
  const g = { ...glass, x: glass.x + layers[1].x, y: glass.y + layers[1].y };
  const page = `<!doctype html><html><body style="margin:0;width:${area.width}px;height:${area.height}px;position:relative;overflow:hidden;background:linear-gradient(160deg,#dfe8f2,#efe8de 60%,#e3ece4)">
${editor ? fakeEditor(g, theme.dark) : ""}
${back.map(img).join("")}
<div style="position:absolute;left:${g.x}px;top:${g.y}px;width:${g.width}px;height:${g.height}px;border-radius:10px;backdrop-filter:blur(28px) saturate(1.4);background:${theme.dark ? "rgba(38,38,42,0.72)" : "rgba(246,246,248,0.78)"}"></div>
${front.map(img).join("")}
</body></html>`;
  const file = join(work, "desktop.html");
  writeFileSync(file, page);
  const win = new BrowserWindow({ width: area.width, height: area.height, show: false, frame: false, enableLargerThanScreen: true });
  await win.loadFile(file);
  await wait(500);
  const margin = editor ? 44 : 28;
  const x = Math.max(0, Math.round(g.x - margin));
  const y = Math.max(0, Math.round(g.y - margin - (editor ? 0 : 30)));
  const crop = await win.webContents.capturePage({ x, y, width: area.width - x, height: area.height - y });
  win.destroy();
  return { crop };
}

// A window of code behind the chat, so the glass has something to blur.
function fakeEditor(glass, dark) {
  const colors = dark ? ["#7aa2d6", "#c49a6c", "#8fbf8f", "#b9b9c4"] : ["#3f6fb0", "#a8683a", "#4c8c4c", "#7a7a86"];
  const lines = Array.from({ length: 34 }, (_, i) => {
    const indent = [0, 1, 1, 2, 2, 1, 0][i % 7] * 18;
    const parts = [40 + ((i * 37) % 70), 30 + ((i * 53) % 90), 20 + ((i * 29) % 60)].slice(0, 1 + (i % 3));
    return `<div style="display:flex;gap:8px;margin:0 0 9px ${indent}px">${parts.map((w, k) => `<span style="height:7px;width:${w}px;border-radius:4px;background:${colors[(i + k) % 4]};opacity:.75"></span>`).join("")}</div>`;
  }).join("");
  const left = glass.x - 260;
  return `<div style="position:absolute;left:${left}px;top:${glass.y - 40}px;width:${glass.width + 120}px;height:${glass.height + 200}px;border-radius:10px;background:${dark ? "#1e1f24" : "#ffffff"};box-shadow:0 10px 40px rgba(0,0,0,.18);padding:40px 28px;box-sizing:border-box">
<div style="position:absolute;left:14px;top:12px;display:flex;gap:7px">${["#ec6a5e", "#f4bf4f", "#61c554"].map((c) => `<span style="width:11px;height:11px;border-radius:50%;background:${c}"></span>`).join("")}</div>${lines}</div>`;
}

// Every theme, four in a row, each with its name.
async function grid(tiles) {
  const page = `<!doctype html><html><body style="margin:0;padding:8px;display:grid;grid-template-columns:repeat(4,auto);gap:22px 18px;justify-content:start;background:transparent;font:500 15px -apple-system,Helvetica,Arial;color:#8a8a8a">
${tiles.map(({ name, png }) => `<figure style="margin:0;text-align:center"><img src="${png}" style="display:block;width:330px;border-radius:12px"><figcaption style="margin-top:8px">${name}</figcaption></figure>`).join("")}
</body></html>`;
  const file = join(work, "grid.html");
  writeFileSync(file, page);
  const win = new BrowserWindow({ width: 1460, height: 1200, show: false, frame: false, transparent: true, enableLargerThanScreen: true });
  await win.loadFile(file);
  await wait(500);
  const { width, height } = await win.webContents.executeJavaScript("(() => { const r = [...document.querySelectorAll('figure')].at(-1).getBoundingClientRect(); return { width: Math.ceil(r.right + 8), height: Math.ceil(r.bottom + 8) }; })()");
  const image = await win.webContents.capturePage({ x: 0, y: 0, width, height });
  win.destroy();
  return image;
}
