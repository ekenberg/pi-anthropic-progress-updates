# Changelog

## [0.1.0] - 2026-12-01

First release.

- Progress updates that the Anthropic API returns as `thinking` blocks are shown in the transcript as reply
  text, with the label `↳ summarized by the API`. This also works with `hideThinkingBlock` on.
- New tool `send_user_message`, declared to Claude models in the terminal UI: the model uses it for text the
  user must read in full, which then arrives word for word.
