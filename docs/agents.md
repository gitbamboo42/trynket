# Use another agent or a local model

trynket uses the first entry in [agents.json](../agents.json). To use another agent, put its entry first and restart trynket.

An entry runs a Node script (`script`) or a program on your PATH (`command` and `args`). It can also set `env` variables.

## Local models

The **Local** entry runs Claude Code with a model from Ollama (version 0.14 or newer). Change the model name to one you have pulled. The model needs a large context window, 64k tokens or more.

## Other agents

Any agent that speaks ACP should work. For example, Gemini CLI:

```json
{ "id": "gemini", "name": "Gemini", "command": "gemini", "args": ["--acp"] }
```
