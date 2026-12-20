// Files the agent talks about: the links that open them in VS Code, and the
// pictures the chat can show.

import { statSync } from "node:fs";
import { homedir } from "node:os";
import { extname, resolve } from "node:path";

export interface Place {
  path: string;
  line: number | null;
}

// A file as it is written in a chat: "src/a.ts", "src/a.ts:42", "src/a.ts:42-51",
// "src/a.ts#L42" or "~/a.ts". Null if there is no such file.
export function findFile(text: string, cwd: string): Place | null {
  for (const name of [text, decoded(text)]) {
    const [, path, line] = /^(.*?)(?:(?::|#L)(\d+)(?:[-:]L?\d+)?)?$/s.exec(name)!;
    const full = resolve(cwd, path.replace(/^~(?=$|\/|\\)/, homedir()));
    if (isFile(full)) return { path: full, line: line ? Number(line) : null };
  }
  return null;
}

// The folder a chat names, or null if there is none.
export function findFolder(text: string, cwd: string): string | null {
  const full = resolve(cwd, text);
  return statSync(full, { throwIfNoEntry: false })?.isDirectory() ? full : null;
}

// Links write a space as %20.
function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

function isFile(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
}

// The kinds of pictures the chat can show.
const PICTURES: Record<string, string> = {
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
};

// The picture a chat names, or null if there is none.
export function findPicture(file: string, cwd: string): { path: string; mimeType: string } | null {
  const path = findFile(file, cwd)?.path;
  const mimeType = path && PICTURES[extname(path).toLowerCase()];
  return mimeType ? { path, mimeType } : null;
}

// The address that makes VS Code open a file, at a line if there is one. server:
// the id of the server it is on.
export function vsCodeLink({ path, line }: Place, server: string | null = null): string {
  const parts = path.replaceAll("\\", "/").split("/").map((part) => encodeURIComponent(part).replace(/^([a-z])%3A$/i, "$1:"));
  return `vscode://${server ? `vscode-remote/${server}` : "file"}/${parts.join("/").replace(/^\//, "")}${line ? `:${line}` : ""}`;
}
