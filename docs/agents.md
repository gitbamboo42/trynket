# Choose or add an agent

Click the chat bubble, then **New**. Pick an agent at the bottom and click a folder. The selection is remembered only when you start a chat. Reopening an older chat keeps its original agent and leaves the next selection alone. An agent that is missing or too old on this computer is greyed out. If you have folders open on a server, you can still pick it, and only this computer's folders are greyed out: the server uses its own programs.

The choices come from [agents.json](../agents.json). The first entry is used before you have chosen an agent. Give each agent a unique, stable `id` so saved chats can find it after a restart. Restart trynket after editing this file.

An entry runs a Node script (`script`) or a program on your PATH (`command` and `args`). It can also set `env` variables. A script that starts an agent program can name it in `program`. Trynket finds that program like a `command` and passes its full path to the script in the variable named by `programEnv`. Until the program is installed, the agent is greyed out. `minVersion` greys it out too while the program (or `command`) is older than that, and `update` is the command the message suggests for updating it.

## Commands

Type `/` to see trynket's commands and the commands the current chat's agent offers. Trynket handles its own names, such as `/theme` and `/new`, even if an agent offers the same name. Other input goes to the current agent. In Codex, type `$` to narrow the list to skills.

Switching chats or restarting trynket clears unsent text and attachments. Messages already in the queue stay with their chat.

## Claude Code

The [Claude ACP adapter](https://github.com/agentclientprotocol/claude-agent-acp) comes with trynket, but Claude Code itself does not. Trynket uses the `claude` already on your computer. [Install Claude Code](https://code.claude.com/docs/en/setup) if you do not have it yet. Trynket finds `claude` on your PATH, in `~/.local/bin` (the installer's folder), in `~/.claude/local`, or in Homebrew's folders. To use another one, set `CLAUDE_CODE_EXECUTABLE` to its full path before starting trynket. Your existing login works.

The adapter needs Claude Code 2.1.327 or newer. If yours is older, Claude is greyed out. Run `claude update`, then restart trynket.

## Codex

The [Codex ACP adapter](https://github.com/agentclientprotocol/codex-acp) comes with trynket, but the Codex CLI does not. Install it with `npm install -g @openai/codex` or `brew install codex`. Trynket finds `codex` on your PATH or in Homebrew's folders. To use another one, set `CODEX_PATH` to its full path before starting trynket. If you already use the Codex CLI, your existing login works. Otherwise, run `codex login`. The adapter needs Codex 0.166.0 or newer. If yours is older, Codex is greyed out until you update it, with `npm install -g @openai/codex` or `brew upgrade codex`.

The adapters would normally bring their own copies of Claude Code and Codex, about 700 MB. The dependencies and overrides in `package.json` point those packages to an empty local package in `scripts/no-cli`. This keeps both `npm install` and `npm ci` from downloading the CLIs or putting a `codex` launcher ahead of yours on PATH. When you update an adapter, a test checks that `minVersion` in `agents.json` still matches what it needs.

## Antigravity

Google's [Antigravity CLI](https://antigravity.google/docs/getting-started?tab=cli) is not installed with trynket. Install it with Google's installer, or install the Antigravity extension in VS Code, which downloads it too. Trynket finds `agy` on your PATH, in `~/.local/bin` (the installer's folder) or in `~/.gemini/bin` (the extension's folder). If you are not signed in yet, run `agy` once and sign in. Until it is installed, Antigravity is greyed out. Restart trynket after installing it, as for the other agents.

## Other agents

To add another agent, including a local model with an ACP adapter, add an entry to `agents.json`. For example:

```json
{ "id": "my-agent", "name": "My agent", "command": "my-agent", "args": ["--acp"], "path": ["~/my-agent/bin"] }
```

`path` is optional: more folders to look for `command` in, after your PATH. `~` is your home folder.
