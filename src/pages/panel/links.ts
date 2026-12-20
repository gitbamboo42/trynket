// File names in the chat open in VS Code. Anything with a data-file works: the
// names above a change (Changes.tsx), and links and `code` in the agent's text
// (Markdown.tsx). Pictures open in their own program. Web links stay normal links.

import { api, getStore } from "./store.ts";

// "src/a.ts", "a.ts:42", "~/a.ts:42-51": an ending, and a folder or a line.
const FILE = /^(?=.*(?:[\\/]|:\d))[^\s:*?"<>|]+\.\w+(?::\d+(?:[-:]\d+)?)?$/;

export function looksLikeFile(text: string): boolean {
  return FILE.test(text) && !text.startsWith("//");
}

window.addEventListener("click", (e) => {
  if (!(e.target instanceof Element)) return;
  const link = e.target.closest("a");
  if (link && !link.dataset.file) return; // a web link, maybe with a file name in it
  const file = (link ?? e.target.closest<HTMLElement>("[data-file]"))?.dataset.file;
  const slot = getStore().active;
  if (!file || slot === null) return;
  e.preventDefault();
  api.send(e.target.matches("img") ? "panel:open-picture" : "panel:open-file", { slot, file });
});
