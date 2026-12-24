# Choose or add an agent

Click the chat bubble, then **New**. Pick an agent at the bottom and click a folder. The selection is remembered only when you start a chat. Reopening an older chat keeps its original agent and leaves the next selection alone.

The choices come from [agents.json](../agents.json). The first entry is used before you have chosen an agent. Give each agent a unique, stable `id` so saved chats can find it after a restart. Restart trynket after editing this file.

An entry runs a Node script (`script`) or a program on your PATH (`command` and `args`). It can also set `env` variables.

## Commands

Type `/` to see trynket's commands and the commands the current chat's agent offers. Trynket handles its own names, such as `/theme` and `/new`, even if an agent offers the same name. Other input goes to the current agent. In Codex, type `$` to narrow the list to skills.

Switching chats or restarting trynket clears unsent text and attachments. Messages already in the queue stay with their chat.

## Codex

The [Codex ACP adapter](https://github.com/agentclientprotocol/codex-acp) and a compatible Codex CLI are installed with trynket. If you already use the Codex CLI, your existing login works. Otherwise, sign in from the trynket folder with `npx codex-acp login`.

## Antigravity

Google's [Antigravity CLI](https://antigravity.google/docs/getting-started?tab=cli) is not installed with trynket. Install it with Google's installer, or install the Antigravity extension in VS Code, which downloads it too. Trynket finds `agy` on your PATH, in `~/.local/bin` (the installer's folder) or in `~/.gemini/bin` (the extension's folder). If you are not signed in yet, run `agy` once and sign in. Until it is installed, Antigravity is greyed out. Restart trynket after installing it.

## Other agents

To add another agent, including a local model with an ACP adapter, add an entry to `agents.json`. For example:

```json
{ "id": "my-agent", "name": "My agent", "command": "my-agent", "args": ["--acp"], "path": ["~/my-agent/bin"] }
```

`path` is optional: more folders to look for `command` in, after your PATH. `~` is your home folder.
