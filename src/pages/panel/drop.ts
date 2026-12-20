// What the user drops on the chat or pastes: pictures, files and folders, from the
// Finder, the screenshot preview or the file list of VS Code.

import type { Dropped, Image } from "../../types.ts";

const VS_CODE = "application/vnd.code.uri-list"; // the files, also those on a server
const VS_CODE_FILES = "resourceurls"; // the same without the folders
const IMAGE_SIZE = 2000; // longest side in pixels; larger images are scaled down
// The Mac and Windows keep a file here only for a moment, such as a screenshot's.
const SHORT_LIVED = /^(\/private)?\/var\/folders\/|\\AppData\\Local\\Temp\\/;

// Is there something in it for the chat? While it is dragged, only the kinds are known.
export function canTake({ types }: DataTransfer): boolean {
  return types.includes("Files") || types.includes(VS_CODE);
}

export interface Taken {
  images: Image[];
  files: Dropped[];
}

export async function take(data: DataTransfer): Promise<Taken> {
  // Read everything before the first await: after it, data is empty.
  const list = data.getData(VS_CODE);
  if (list) return { images: [], files: fromVsCode(list, data.getData(VS_CODE_FILES)) };
  const items = [...data.items].filter((item) => item.kind === "file");
  const given = items.flatMap((item) => {
    const file = item.getAsFile();
    return file ? [{ file, path: window.trynket.pathOf(file), folder: item.webkitGetAsEntry()?.isDirectory ?? false }] : [];
  });
  const taken: Taken = { images: [], files: [] };
  for (const { file, path, folder } of given) {
    const lasts = path !== "" && !SHORT_LIVED.test(path);
    const image = !folder && file.type.startsWith("image/") ? await readImage(file) : null;
    if (image) taken.images.push({ ...image, ...(lasts && { path }) });
    else if (path) taken.files.push({ path, folder });
  }
  return taken;
}

// list: one address on each line, such as "file:///a/b.csv" or
// "vscode-remote://ssh-remote%2Blab/data/b.csv". files: the addresses that are no folders, as JSON.
export function fromVsCode(list: string, files: string): Dropped[] {
  const known = parsed(files);
  return list.split(/\r?\n/).flatMap((address) => {
    const [, kind, host, path] = /^(file|vscode-remote):\/\/([^/]*)(\/.*)$/.exec(address) ?? [];
    if (!path) return [];
    return [{
      path: decodeURIComponent(path).replace(/^\/([a-z]:)/i, "$1"), // on Windows: /c:/data
      folder: known !== null && !known.includes(address),
      ...(kind === "vscode-remote" && { server: decodeURIComponent(host) }),
    }];
  });
}

function parsed(json: string): unknown[] | null {
  try {
    const value = JSON.parse(json || "[]");
    return Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

// null if it is of a kind the browser cannot show.
async function readImage(file: File): Promise<Image | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, IMAGE_SIZE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const type = file.type === "image/jpeg" ? "image/jpeg" : "image/png";
    const [head, data] = canvas.toDataURL(type).split(",");
    return { mimeType: head.slice("data:".length, head.indexOf(";")), data };
  } catch {
    return null;
  }
}
