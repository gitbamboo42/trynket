# trynket

A desktop AI agent companion.

- Sits in the corner of your screen, over any app.
- Lights up when the agent is done or needs you.
- Supports VS Code.

<img width="400" src="docs/images/trynket.png" alt="A chat with an agent in trynket, at the bottom right of the screen">

## Installation

You need [Node.js](https://nodejs.org).

```bash
git clone https://github.com/gitbamboo42/trynket.git
cd trynket
npm install
npm start
```

Open **Chats → New**, choose Claude Code or Codex at the bottom, then click a folder to start. trynket remembers the agent you last started a chat with. Each open chat keeps its own agent.

trynket uses your existing Claude Code or Codex login. To sign in to Codex for the first time, run `npx codex-acp login` from the trynket folder.

## Themes

trynket comes with eight themes.

![The eight themes: Grape, Pearl, Winter berry, Lantern plant, Morning glory, Pine and moon, Lake and Campfire](docs/images/themes.png)

## Documentation

- [Choose or add an agent](docs/agents.md)
- [Work on a server](docs/servers.md)
- [Hear from Claude Code sessions in VS Code or a terminal](docs/notifications.md)

## License

MIT
