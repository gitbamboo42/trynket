// A stand-in for Claude in the pictures: it opens a chat and says nothing. The
// messages are put in the chat by main.mjs. It needs no login and no network.

import { createInterface } from "node:readline";

const write = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
const select = (id, category, name, value, label) => ({ id, name, category, type: "select", currentValue: value, options: [{ value, name: label }] });
const settings = [
  select("model", "model", "Model", "opus", "Opus 5.5"),
  select("effort", "thought_level", "Effort", "high", "High"),
  select("mode", "mode", "Mode", "auto", "Auto"),
];

for await (const line of createInterface({ input: process.stdin })) {
  const { id, method } = JSON.parse(line);
  if (method === "initialize") write({ id, result: { protocolVersion: 1, agentCapabilities: { promptCapabilities: { image: true } } } });
  else if (method === "session/new") write({ id, result: { sessionId: "pictures", configOptions: settings } });
  else if (id !== undefined) write({ id, result: {} });
}
