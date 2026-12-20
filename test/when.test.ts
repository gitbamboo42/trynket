// Tests for how times are written.

import assert from "node:assert/strict";
import { test } from "node:test";
import { whenSaid } from "../src/pages/when.ts";

test("the time of a message names the day, unless it is today", () => {
  const now = new Date(2026, 0, 2, 0, 30);
  const said = (...when: [number, number, number, number, number]) => whenSaid(new Date(...when).getTime(), now);
  assert.match(said(2026, 0, 2, 0, 10), /^\d+:10/);
  assert.match(said(2026, 0, 1, 23, 50), /^Yesterday, \d+:50/);
  assert.match(said(2025, 11, 31, 9, 5), /2025.*, 0?9:05/); // another year
});
