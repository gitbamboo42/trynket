# Hear from other Claude Code sessions

Claude Code sessions in VS Code or a terminal can tell trynket when they finish or need you. Add this to `~/.claude/settings.json`:

```json
{
  "hooks": {
    "Stop": [
      { "hooks": [{ "type": "command", "command": "curl -s -m 2 -X POST http://127.0.0.1:47321/hook --data-binary @- || true" }] }
    ],
    "Notification": [
      { "hooks": [{ "type": "command", "command": "curl -s -m 2 -X POST http://127.0.0.1:47321/hook --data-binary @- || true" }] }
    ]
  }
}
```

If the chat is in your trynket list, the drawing lights up. Otherwise you get a system notification. This stays on your computer: trynket only listens on `127.0.0.1`.
