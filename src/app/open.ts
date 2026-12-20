// Files and pictures from a chat: opening them, and showing the pictures.

import { protocol, shell } from "electron";
import { readFile } from "node:fs/promises";
import type { Slot } from "../chat/slots.ts";
import { findFile, findFolder, findPicture, vsCodeLink } from "../files.ts";
import { findServer } from "./remote.ts";
import { slots } from "./state.ts";

// Opens a file from a chat in VS Code. The name comes from the agent, so never
// run the file: without VS Code, only show where it is.
export async function openFile(slot: Slot, file: string): Promise<void> {
  const { cwd, server } = slot.status();
  if (server) return openOnServer(slot, file);
  const place = findFile(file, cwd);
  if (!place) {
    const folder = findFolder(file, cwd);
    if (folder) shell.showItemInFolder(folder);
    else slot.add({ kind: "note", text: `No file at ${file}` });
    return;
  }
  try {
    await shell.openExternal(vsCodeLink(place));
  } catch {
    shell.showItemInFolder(place.path);
  }
}

// VS Code opens it in its window for that server. Pictures too.
async function openOnServer(slot: Slot, file: string): Promise<void> {
  const { cwd, server } = slot.status();
  const window = findServer(server!.id);
  const place = await window?.find(file, cwd).catch(() => null);
  if (place) await shell.openExternal(vsCodeLink(place, server!.id));
  else slot.add({ kind: "note", text: window ? `No file at ${file}` : `${server!.name} is not open in VS Code.` });
}

// A picture in a chat opens in the program you normally use for it. Never open
// anything else this way: the name comes from the agent, and it could be a program.
export function openPicture(slot: Slot, file: string): void {
  if (slot.server) return void openOnServer(slot, file);
  const picture = findPicture(file, slot.status().cwd);
  if (picture) shell.openPath(picture.path);
  else slot.add({ kind: "note", text: `No picture at ${file}` });
}

// The panel asks for the pictures in a chat as picture:?slot=0&file=plot.png
// (see panel/Markdown.tsx). It cannot read files itself. It may read the pixels
// of a picture, to copy it (see panel/Copy.tsx).
protocol.registerSchemesAsPrivileged([{ scheme: "picture", privileges: { corsEnabled: true } }]);

export function servePictures(): void {
  protocol.handle("picture", async ({ url }) => {
    const ask = new URL(url).searchParams;
    const slot = slots.get(Number(ask.get("slot")));
    const picture = slot && (await readPicture(slot, ask.get("file") ?? "").catch(() => null));
    if (!picture) return new Response(null, { status: 404 });
    return new Response(picture.data, { headers: { "content-type": picture.mimeType, "access-control-allow-origin": "*" } });
  });
}

async function readPicture(slot: Slot, file: string): Promise<{ mimeType: string; data: Uint8Array<ArrayBuffer> } | null> {
  const { cwd, server } = slot.status();
  if (server) {
    const found = await findServer(server.id)?.picture(file, cwd);
    return found ? { mimeType: found.mimeType, data: Buffer.from(found.data, "base64") } : null;
  }
  const picture = findPicture(file, cwd);
  return picture && { mimeType: picture.mimeType, data: await readFile(picture.path) };
}
