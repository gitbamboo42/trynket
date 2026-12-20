// trynket's own tools for the agent, offered over MCP (the standard way to give
// an agent tools). The agent reads the descriptions to know when to use one.
// This answers MCP's messages; listen.ts receives them.

export interface Tool {
  name: string;
  description: string;
  run: () => Promise<string>; // returns what to tell the agent
}

interface Message {
  id?: string | number | null;
  method?: string;
  params?: { name?: string; protocolVersion?: string };
}

// The answer to one message, or null if it needs none. The agent reads the
// instructions at the start of a chat.
export async function answerTools(message: Message, tools: Tool[], instructions: string): Promise<object | null> {
  const { id, method, params } = message;
  if (id === undefined || id === null) return null; // only news, not a question
  const result = (result: object) => ({ jsonrpc: "2.0", id, result });
  const error = (code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });

  switch (method) {
    case "initialize":
      return result({
        protocolVersion: params?.protocolVersion ?? "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "trynket", version: "0.1.0" },
        instructions,
      });
    case "ping":
      return result({});
    case "tools/list":
      return result({
        tools: tools.map(({ name, description }) => ({ name, description, inputSchema: { type: "object", properties: {} } })),
      });
    case "tools/call": {
      const tool = tools.find((each) => each.name === params?.name);
      if (!tool) return error(-32602, `No tool called ${params?.name}`);
      const say = (text: string, isError: boolean) => result({ content: [{ type: "text", text }], isError });
      return tool.run().then((text) => say(text, false), (err: Error) => say(err.message, true));
    }
  }
  return error(-32601, `Unknown method ${method}`);
}
