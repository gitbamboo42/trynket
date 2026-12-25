# trynket

A desktop AI agent companion.

- Sits in the corner of your screen, over any app.
- Lights up when the agent is done or needs you.
- Supports Claude Code, Codex and Antigravity, with your existing login.
- Supports VS Code.

<img width="400" src="docs/images/trynket.png" alt="A chat with an agent in trynket, at the bottom right of the screen">

## Installation

You need [Node.js](https://nodejs.org) and at least one agent installed locally or [on a server](docs/servers.md). For local chats, install [Claude Code](https://code.claude.com/docs/en/setup), [Codex](https://github.com/openai/codex) or [Antigravity](https://antigravity.google/docs/getting-started?tab=cli). See [Choose or add an agent](docs/agents.md).

```bash
git clone https://github.com/gitbamboo42/trynket.git
cd trynket
npm install
npm start
```

## Themes

trynket comes with eight themes.

![The eight themes: Grape, Pearl, Winter berry, Lantern plant, Morning glory, Pine and moon, Lake and Campfire](docs/images/themes.png)

## Documentation

- [Choose or add an agent](docs/agents.md)
- [Work on a server](docs/servers.md)
- [Hear from Claude Code sessions in VS Code or a terminal](docs/notifications.md)

## License

MIT
