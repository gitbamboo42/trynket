// What trynket needs to know about Antigravity itself, like claude.ts for Claude Code.

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Times } from "./times.ts";

// ---------------------------------------------------------------- questions

// Antigravity asks its questions as a form, and also shows the asking as a step.
export function isQuestion(u: object): boolean {
  return "name" in u && u.name === "ask_question";
}

// ---------------------------------------------------------------- times

// When each message of an old chat was said. Antigravity keeps each chat in a
// database, conversations/<chat id>.db, with one row for each step. The agent
// calls its messages by their step ("step-5"). Yours come without a name, so
// they are called by their place: "said-1" is the first thing you said.
const USER_STEP = 14; // the kind of step for what you said

export async function readAntigravityTimes(sessionId: string, folder = join(homedir(), ".gemini", "antigravity-cli")): Promise<Times> {
  const times: Times = new Map();
  const file = join(folder, "conversations", `${sessionId}.db`);
  if (!/^[\w-]+$/.test(sessionId) || !existsSync(file)) return times;
  try {
    const { DatabaseSync } = await import("node:sqlite"); // not in the Node of every server
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      let said = 0;
      for (const row of db.prepare("SELECT idx, step_type, metadata FROM steps ORDER BY idx").all()) {
        const id = row.step_type === USER_STEP ? `said-${++said}` : `step-${row.idx}`;
        const at = row.metadata instanceof Uint8Array ? endOf(row.metadata) : null;
        if (at) times.set(id, at);
      }
    } finally {
      db.close();
    }
  } catch {
    // The chat matters more than its times.
  }
  return times;
}

// A step's metadata says when the step began (field 1) and ended (field 8).
function endOf(metadata: Uint8Array): number | null {
  const fields = fieldsOf(metadata);
  const stamp = fields.get(8) ?? fields.get(1);
  if (!(stamp instanceof Uint8Array)) return null;
  const time = fieldsOf(stamp); // seconds (field 1) and nanoseconds (field 2)
  const seconds = time.get(1);
  const nanos = time.get(2);
  return typeof seconds === "number" ? seconds * 1000 + Math.floor((typeof nanos === "number" ? nanos : 0) / 1e6) : null;
}

// The fields of a protobuf message, the binary form Antigravity stores things in:
// a number, or the bytes of a nested message. Only the first of each is kept.
function fieldsOf(bytes: Uint8Array): Map<number, number | Uint8Array> {
  const fields = new Map<number, number | Uint8Array>();
  let at = 0;
  const number = () => {
    let value = 0;
    for (let scale = 1; at < bytes.length; scale *= 128) {
      const byte = bytes[at++];
      value += (byte & 0x7f) * scale;
      if (byte < 0x80) return value;
    }
    throw new Error("A number runs past the end.");
  };
  while (at < bytes.length) {
    const key = number();
    const field = Math.floor(key / 8);
    let value: number | Uint8Array;
    switch (key % 8) {
      case 0:
        value = number();
        break;
      case 1:
        value = bytes.subarray(at, (at += 8));
        break;
      case 2: {
        const size = number();
        value = bytes.subarray(at, (at += size));
        break;
      }
      case 5:
        value = bytes.subarray(at, (at += 4));
        break;
      default:
        return fields; // a kind we do not read; stop here
    }
    if (!fields.has(field)) fields.set(field, value);
  }
  return fields;
}
