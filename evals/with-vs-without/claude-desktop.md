# The spreadsheet comparison in Claude Desktop

The scored runs use local models through a script. This is the same spreadsheet request in the Claude Desktop app, so you can see it in the chat you already use. It takes about five minutes and is one run each side: an illustration, not a score.

## 1. Add ClarifyPrompt

In Claude Desktop: **Settings → Developer → Edit Config**, then add the server.

```json
{
  "mcpServers": {
    "clarifyprompt": {
      "command": "/full/path/to/npx",
      "args": ["-y", "clarifyprompt-mcp"],
      "env": {
        "PATH": "/folder/that/holds/node:/usr/bin:/bin",
        "LLM_API_URL": "http://localhost:11434/v1",
        "LLM_MODEL": "gemma4:31b-mlx",
        "CLARIFYPROMPT_HOME": "/Users/YOU/clarifyprompt-demo"
      }
    }
  }
}
```

- `which npx` and `which node` give the two paths. Apps started from the Dock do not read your shell's `PATH`.
- `LLM_MODEL` is the model ClarifyPrompt uses to build the prompt. Claude still writes the answer. Pick a model that fits in memory: check `ollama ps` after the first call.
- `CLARIFYPROMPT_HOME` keeps the demo facts apart from your real memory.

Quit Claude Desktop fully and open it again.

## 2. Save three facts, once

In a new **incognito** chat, send this and allow the tool calls:

```text
Save these with ClarifyPrompt's memory_remember, subject "user", one call each:
1. predicate "budgets in", object "euros (EUR)"
2. predicate "has a financial year that runs", object "April to March"
3. predicate "wants", object "spreadsheets as one CSV block to paste into Google Sheets, with every total written as a formula"
```

## 3. Without ClarifyPrompt

Open a new incognito chat, turn the ClarifyPrompt connector **off** for it, and send:

```text
make me a budget spreadsheet for our marketing team
```

## 4. With ClarifyPrompt

Open another new incognito chat with the connector on, and send:

```text
Use ClarifyPrompt's optimize_prompt on this request, then do what the optimized prompt says: make me a budget spreadsheet for our marketing team
```

Incognito chats matter: otherwise Claude's own memory of you can supply the currency or the financial year and the comparison means nothing.

## 5. Compare

Check both replies for the same four things: euros, a year that starts in April, totals written as formulas, and a CSV block you can paste. Whatever comes out is the result, including a reply that asks you a question first.

Before sharing screenshots, crop them to the conversation. The sidebar shows your name and chat history.

## Afterwards

Remove the `clarifyprompt` entry from the config (or point `CLARIFYPROMPT_HOME` back at your own folder) and delete `clarifyprompt-demo`.
