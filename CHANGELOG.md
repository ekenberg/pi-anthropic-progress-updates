# Changelog

## [0.2.0] - 2026-12-01

- `send_user_message` no longer changes the tools of a conversation that a Claude model has already replied in.
  Version 0.1.0 added the tool to existing sessions on `/reload`, and removed and re-added it when the model
  changed. Each of these made the provider write its cache of the whole conversation again.
- A conversation that has the tool now keeps it when another model is selected. A session from before the
  install does not get the tool; it still shows progress updates.
- Code blocks follow the `markdown.codeBlockIndent` setting.

## [0.1.0] - 2026-12-01

First release.

- Progress updates that the Anthropic API returns as `thinking` blocks are shown in the transcript as reply
  text, with the label `↳ summarized by the API`. This also works with `hideThinkingBlock` on.
- New tool `send_user_message`, declared to Claude models in the terminal UI: the model uses it for text the
  user must read in full, which then arrives word for word.
