# Work on a server

trynket can chat about a project on another computer, through VS Code's own connection to it.

1. Type `/ide` in a chat, once, to connect VS Code. If no agent can run on this computer, click the chat bubble and choose **Install VS Code support** in **New chat**.
2. Open the folder on the server in VS Code, for example with Remote - SSH.
3. In a chat, click **Chats → New**, choose the agent at the bottom, then click the server folder. All folders you have open in VS Code are there, on your computer and on servers.

The agent runs on the server next to your files. The first chat installs a small trynket extension there.

- For Claude, install the Claude Code extension on the server in VS Code and log in there.
- For Codex, run `npm install -g @agentclientprotocol/codex-acp` and `codex-acp login` on the server. The server's VS Code extension host must be able to find `codex-acp` on its PATH. You can also set `remoteCommand` in the Codex entry in `agents.json` to the full path on the server.

Keep the VS Code window open while you chat: without it, the agent stops. The chat stays in your list, and goes on when the folder is open again.
