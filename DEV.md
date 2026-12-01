# Development

## Repositories and branches

- Source repository (this directory): `~/projects/pi-anthropic-progress-updates`.
- The clone that pi loads: `~/.pi/agent/git/github.com/ekenberg/pi-anthropic-progress-updates/`.
- Both track `github.com/ekenberg/pi-anthropic-progress-updates`.
- `live` is the development branch and the one pi installs (`...@live`). `main` is a stable snapshot:
  `git push origin live:main`.

## Edit loop

1. Edit here, then run the checks below.
2. Try the change in pi without installing it: `pi -e ~/projects/pi-anthropic-progress-updates/index.ts`.
   If the extension is also installed, pi loads it twice; remove it from `packages` in
   `~/.pi/agent/settings.json` for the test, or edit the clone that pi loads and run `/reload`.
3. Commit and push `live`. Other machines and sessions get it with `pi update --extensions` and `/reload`.

## Checks

```bash
npm test             # node --test; needs Node 22.18 or newer
npm run typecheck    # tsc against the types of the installed pi; downloads typescript through npx
npm run check:sessions [dir]   # counts progress updates in session files, read-only
```

The repository has no dependencies and no `node_modules`. Tests that draw with pi's components, and the type
check, borrow pi's packages from the pi installed on this machine (`scripts/host.mjs` finds it; set
`PI_HOST_DIR` to override). Without an installed pi those tests are skipped and the type check fails.

`npm run check:sessions` is also the check for the signature layout: every thinking block should have the kind
`thinking` or `narration`. A count under `unreadable` for a current model means the layout changed.

## What the tests do not cover

The tests use a fake of pi's extension API. These points were checked by hand on pi 1.7.0 in a terminal
(tmux) and need a new check when pi changes how sessions, tools or the transcript work:

| Check | How |
| :--- | :--- |
| The entry is stored before its assistant message | Run a prompt that produces a progress update, then read the session file: the `custom` entry is the parent of the assistant message. |
| The thinking block goes back unchanged, and no entry text reaches the model | Log the request payload with a `before_provider_request` handler. |
| The entry is drawn above `Thinking...` and the tool rows, live and after `pi --session <file>` | Look at the transcript. |
| `send_user_message` text is drawn above an `ask_user_question` dialog | Ask for instructions followed by a question. |
| Earlier `send_user_message` rows keep their rendering after resume, after `/reload` and with a non-Claude model | Scroll up. A row drawn as raw JSON means the tool was not registered when pi drew the transcript. |
| The tool is declared for Claude only, and other active tools are untouched | Compare `pi.getActiveTools()` before and after `/model`. |
| The tool is not declared in print mode | `pi -p` with a payload log. |
| Resume and model switches add no tool changes to the session and keep the prompt cache | No new `system` entries in the session file, `cacheRead` stays high. |

A prompt that reliably produces a progress update on Fable 5.2: call a tool first, then ask for a status note
of three sentences "as normal text" followed by another tool call in the same reply.

## Design decisions

- **Custom entries, not a patched message component.** Drawing the progress update in place would need a
  patch of pi's `AssistantMessageComponent`. Entries use the documented API only. The cost: the `Thinking...`
  label stays, and sessions recorded earlier are not covered.
- **Never turn the block into a `text` block.** The API checks the history against what it produced and
  drops later thinking blocks on a mismatch.
- **`thinking.display` stays `"summarized"`.** `"updates"` would tell the kinds apart without reading the
  signature, but it changes every request, needs a beta header and removes the reasoning summaries.
- **The tool is registered at load as `hidden`.** Pi draws a restored transcript before `session_start`, and
  the rows of earlier calls need the renderer by then. Exposure is the switch, not the active tool set:
  removing a tool from a restored tool set makes pi drop tools that have not registered yet (MCP).
- **`model-only` exposure.** A call from a codemode script adds no transcript row, so the message would not
  be shown while the tool reports that it was.
- **Claude only, terminal UI only.** Other models do not summarize text before tool calls, and the rules
  would cost them tokens for nothing. Other modes have no transcript where the message is drawn.
