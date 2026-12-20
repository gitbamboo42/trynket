// How the pages write times: under a past chat, and in a message.

import type { PastChat } from "../types.ts";

// Under a past chat: its server and folder, and how long ago it was used.
export function whereAndWhen({ cwd, server, updatedAt }: PastChat): string {
  return [server?.name, lastPart(cwd), ago(updatedAt)].filter(Boolean).join(" · ");
}

function lastPart(folder: string): string {
  return folder.split(/[\\/]/).filter(Boolean).pop() ?? folder;
}

function ago(iso: string): string {
  const ms = Date.now() - Date.parse(iso);
  if (!(ms >= 0)) return "";
  const min = Math.round(ms / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d < 30 ? `${d} d ago` : new Date(iso).toLocaleDateString();
}

// In a message: "10:38 AM", "Yesterday, 4:20 PM" or "Dec 18, 9:05 AM", the way this
// computer writes times.
export function whenSaid(at: number, now = new Date()): string {
  const said = new Date(at);
  const time = said.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const daysAgo = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - days).toDateString();
  if (said.toDateString() === daysAgo(0)) return time;
  if (said.toDateString() === daysAgo(1)) return `Yesterday, ${time}`;
  const year = said.getFullYear() === now.getFullYear() ? undefined : "numeric";
  return `${said.toLocaleDateString([], { month: "short", day: "numeric", year })}, ${time}`;
}
