// When the messages of an old chat were said. An agent sends an old chat again
// without its times, so they come from the files the agent keeps. An agent with
// no reader here gets no times.

import { readAntigravityTimes } from "./antigravity.ts";
import { readClaudeTimes } from "./claude.ts";
import { readCodexTimes } from "./codex.ts";

// The id the agent gives a message -> its time, in ms.
export type Times = Map<string, number>;

const READERS: Record<string, (sessionId: string) => Promise<Times>> = {
  claude: readClaudeTimes,
  codex: readCodexTimes,
  antigravity: readAntigravityTimes,
};

export async function readTimes(agentId: string, sessionId: string): Promise<Times> {
  return (await READERS[agentId]?.(sessionId)) ?? new Map();
}
