// Notes that go to the agent after the user's own words: what is open in the
// editor, and the files dropped on the chat. The agent replays old messages with
// the notes in them, so each can be taken out again.

import type { Dropped, EditorFile, Image, Server } from "../types.ts";

// ---------------------------------------------------------------- the editor

export function ownFile<T extends { file: string; server?: string }>(editor: T | null, cwd: string, server: Server | null): T | null {
  const folder = cwd.replace(/[\\/]+$/, "");
  const inside = [`${folder}/`, `${folder}\\`].some((start) => editor?.file.startsWith(start));
  return editor && inside && editor.server === server?.id ? editor : null;
}

// The file open in the editor, and what is selected there.
export function editorNote({ file, text }: EditorFile): string {
  const what = text ? "The user has selected this in their editor:" : "The user has this file open in their editor.";
  return [
    "<open_in_editor>", file, what, ...(text ? [text] : []), "It may or may not be about the message above.", "</open_in_editor>",
  ].join("\n");
}

export function splitNote(said: string): { text: string; file: string | null } {
  const note = /\s*<open_in_editor>\n(.+)\n[\s\S]*<\/open_in_editor>\s*$/.exec(said);
  return note ? { text: said.slice(0, note.index), file: note[1] } : { text: said, file: null };
}

// ---------------------------------------------------------------- dropped files

// The agent gets only the paths, and opens the files itself. For example
// "folder: /data/figures". null if there is nothing to tell. A picture goes along
// by itself; with its path the agent can also change it.
export function droppedNote(files: Dropped[], images: Image[]): string | null {
  const lines = [
    ...files.map(({ path, folder }) => `${folder ? "folder" : "file"}: ${path}`),
    ...images.flatMap(({ path }) => (path ? [`picture: ${path}`] : [])),
  ].filter((line) => !/[\r\n]/.test(line));
  return lines.length ? ["<dropped_files>", ...lines, "The user added these to the message above.", "</dropped_files>"].join("\n") : null;
}

export function splitDropped(said: string): { text: string; files: Dropped[] } {
  const note = /\s*<dropped_files>\n([\s\S]*?)\n<\/dropped_files>\s*$/.exec(said);
  if (!note) return { text: said, files: [] };
  const files = [...note[1].matchAll(/^(file|folder): (.+)$/gm)].map(([, kind, path]) => ({ path, folder: kind === "folder" }));
  return { text: said.slice(0, note.index), files };
}
