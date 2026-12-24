// A chat database as Antigravity keeps it, for the tests.

import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dirname } from "node:path";

// Each step: its kind (14 is something you said), and when it started and ended.
export function writeSteps(file: string, steps: { type: number; start: number; end?: number }[]): void {
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE steps (idx integer, step_type integer, metadata blob)");
  const add = db.prepare("INSERT INTO steps VALUES (?, ?, ?)");
  steps.forEach(({ type, start, end }, idx) => add.run(idx, type, times(start, end)));
  db.close();
}

// Protobuf timestamps, in seconds and nanoseconds: the start in field 1, the end in field 8.
function times(start: number, end?: number): Uint8Array {
  const number = (n: number): number[] => (n < 128 ? [n] : [(n % 128) | 128, ...number(Math.floor(n / 128))]);
  const stamp = (ms: number) => [8, ...number(Math.floor(ms / 1000)), 16, ...number((ms % 1000) * 1e6)];
  const field = (key: number, ms: number) => [key, stamp(ms).length, ...stamp(ms)];
  return Uint8Array.from([...field(10, start), ...(end === undefined ? [] : field(66, end))]);
}
