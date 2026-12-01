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

The repository has no dependencies and no `node_modules`. Tests that need pi's packages, and the type check,
borrow them from the pi installed on this machine (`scripts/host.mjs` finds it; set `PI_HOST_DIR` to
override). Without an installed pi those tests are skipped and the type check fails. `REQUIRE_PI_HOST=1 npm
test` fails where it would skip; use it before a release, and expect `skipped 0`.

`test/integration.test.ts` runs the extension in a real pi session (`createAgentSession`) with pi's scripted
test provider as the model. It covers what a fake of pi's API cannot: that pi stores the entry before its
message, that the model gets its thinking blocks back unchanged and never sees the entry, and that pi declares
the tool as the mode, the model, the conversation and `--exclude-tools` require, without a change to the tools
of a running conversation. It writes only to a temporary directory and makes no network request.

`npm run check:sessions` is also the check for the signature layout: every thinking block should have the kind
`thinking` or `narration`. A count under `unreadable` for a current model means the layout changed.

## What the tests do not cover

The integration tests have no terminal. These points were checked by hand on pi 1.7.0 in a terminal (tmux)
and need a new check when pi changes how the transcript is drawn:

| Check | How |
| :--- | :--- |
| The entry is drawn above `Thinking...` and the tool rows, live and after `pi --session <file>` | Look at the transcript. |
| `send_user_message` text is drawn above an `ask_user_question` dialog | Ask for instructions followed by a question. |
| Earlier `send_user_message` rows keep their rendering after resume, after `/reload` and with a non-Claude model | Scroll up. A row drawn as raw JSON means the tool was not registered when pi drew the transcript. |
| The prompt cache survives a reopened session from before the install, and a switch from Claude to another model and back | See "Measuring the prompt cache" below. |
| A real API response is handled like the scripted one | Run a prompt that produces a progress update with a `before_provider_request` handler that logs the payload: the thinking block goes back unchanged. |

### Measuring the prompt cache

The scripted provider has no cache, so this needs the real API. Every assistant message in a session file
records `usage.cacheRead` and `usage.cacheWrite`. In a healthy conversation `cacheRead` grows with every
request and `cacheWrite` stays small. A request that rewrites the cache shows a `cacheRead` of only the tool
list (about 10,000 tokens with the default tools) or 0, and a `cacheWrite` of everything after it. The session
file also gets a second `system` entry when pi records a change of tools.

Cases to run, each with a few one-word prompts and requests less than five minutes apart:

1. Start a session without the extension, send two prompts, then reopen it with the extension (or `/reload`)
   and send another. To start without the extension while it is installed, put
   `{"packages":[{"source":"git:github.com/ekenberg/pi-anthropic-progress-updates@live","extensions":[]}]}`
   into `.pi/settings.json` of a scratch directory and start pi there with `-a`.
2. Start a session with the extension, send two prompts, switch to a non-Claude model, send one, switch back
   and send two.

Version 0.1.0 failed both: `cacheRead` fell to the tool list and the conversation was written again.

A prompt that reliably produces a progress update on Fable 5.2: call a tool first, then ask for a status note
of three sentences "as normal text" followed by another tool call in the same reply.

## Design decisions

- **Custom entries, not a patched message component.** Drawing the progress update in place would need a
  patch of pi's `AssistantMessageComponent`. Entries use the documented API only. The cost: the `Thinking...`
  label stays, sessions recorded earlier are not covered, and all entries of a message are drawn above the
  whole message. The last point has no visible effect so far: in about 1,200 recorded messages with a progress
  update, none also had a text block.
- **Never turn the block into a `text` block.** The API checks the history against what it produced and
  drops later thinking blocks on a mismatch.
- **`thinking.display` stays `"summarized"`.** `"updates"` would tell the kinds apart without reading the
  signature, but it changes every request, needs a beta header and removes the reasoning summaries.
- **The tool is registered at load as `hidden`.** Pi needs the renderer to draw earlier calls in a transcript.
  It draws a resumed or reloaded transcript before `session_start`, and a tool that is never declared would
  otherwise never be registered. Exposure is the switch, not the active tool set: removing a tool from a
  restored tool set makes pi drop tools that have not registered yet (MCP). The extension never calls
  `setActiveTools`.
- **The transcript decides whether a conversation has the tool.** Pi records the declared tools in the
  session's system messages. Reading them makes the rule hold across `/reload`, resume, fork and tree
  navigation without state of its own.
- **A tool never joins or leaves a conversation that Claude replied in.** In pi 1.7.0 a tool that appears when
  a session is reopened is folded into the request's tool list and system prompt, and a tool removed and added
  again around a model change did not restore the earlier prefix either. Both rewrote the cache of the whole
  conversation. The cost of the rule: sessions from before the install do not get the tool.
- **`model-only` exposure.** A call from a codemode script adds no transcript row, so the message would not
  be shown while the tool reports that it was.
- **For Claude, terminal UI only.** Other models do not summarize text before tool calls, so a conversation
  that never involves Claude does not get the tool. A conversation that has it keeps it while another model is
  selected; that model then sees a tool it does not need, which is cheaper than a rewritten Claude cache. Other
  modes have no transcript where the message is drawn. The model rule (provider `anthropic` or `claude` in the
  id) includes older Claude models that never summarize; a list of affected models would need an update with
  every release.
- **Entries are stored in every mode.** A print or JSON session can be opened in the terminal UI later. The
  cost is one `entry_appended` event per progress update in JSON and RPC streams.
