# pi-anthropic-progress-updates

A [pi](https://pi.dev) extension for Claude models. It shows the text that Claude writes before a tool call,
which pi otherwise hides as thinking, and it gives Claude a way to send you text that must arrive in full.

## The problem

When a current Claude model writes a few sentences and then calls a tool in the same reply, the Anthropic API
often does not return those sentences as text. It returns a **summary** of them, one or two sentences long,
inside a `thinking` block. Anthropic calls this a
[progress update](https://platform.claude.com/docs/en/build-with-claude/thinking#progress-updates). It happens
on Claude Fable 5, 5.1 and 5.2, Mythos 5.1 and 5.2, Opus 5.5 and Sonnet 5.5. Short notes of a sentence or so
still arrive as normal text, and so does the final reply of a turn.

Two things go wrong in pi:

1. **Pi shows the summary as thinking.** With `"hideThinkingBlock": true` you see only `Thinking...`. With
   thinking shown, the summary is mixed into the model's reasoning.
2. **The full text never arrives.** A numbered list of instructions or a command to run is reduced to a
   sentence about it. The model gets its full text back on the next request, so it believes you have read it.

A typical result: the model writes "do these three things, then answer", opens a question dialog, and you see
only the dialog.

To see how often this happened to you, run `npm run check:sessions` in a checkout of this repository. It
counts the progress updates in your session files, per model, and reads nothing else.

## What the extension does

**It shows every progress update as reply text**, above the tool call it belongs to and above any dialog the
tool opens:

```text
 The capture is running and the service restarted without errors. Next I'll ask you about the LED.
 ↳ summarized by the API

 Thinking...
```

The label is there because the text is the API's summary, not the model's own words. A command in it may be
paraphrased, and details may be missing.

**It gives Claude a `send_user_message` tool** for text you must read in full or act on: instructions,
commands, lists, findings, the answer to a question you asked. Text in a tool argument is not summarized, so
it arrives word for word. The transcript shows it like any other reply, without a tool box. The tool's
description and three rules in the system prompt tell the model when to use it: for must-read text in a reply
that also calls other tools, and always before a tool that waits for you. Short progress notes and final
replies stay normal text.

In a test with Claude Fable 5.2 (two prompts, two runs each, with and without the extension), instructions of
600 to 850 characters before a tool call arrived as a hidden summary of 176 to 300 characters in 4 of 4 runs
without the extension, and in full through `send_user_message` in 4 of 4 runs with it.

Showing progress updates changes nothing that the model sees: no request and no stored message. The signed
thinking blocks go back to the API unchanged, as Anthropic requires. The tool is declared to the model like
any other tool: its description and three rules are added to the system prompt, and each call is a normal
tool call in the conversation.

## Install

```bash
pi install git:github.com/ekenberg/pi-anthropic-progress-updates@live
```

Then start pi, or run `/reload` in a running session. Developed and tested on pi 1.7.0. The extension has no
dependencies.

To try it for one session without installing: `pi -e git:github.com/ekenberg/pi-anthropic-progress-updates@live`.
Do not combine this with an installed copy: two loaded copies store and show every progress update twice.

To keep the display but not the tool: start pi with `--exclude-tools send_user_message`. Earlier
`send_user_message` rows in a resumed session are then drawn as a plain tool call with its arguments.

## When each part is active

| Part | Active |
| :--- | :--- |
| Progress updates as reply text | Whenever a message contains one. They are stored as display-only session entries when the message ends, in every mode, and drawn in the terminal UI. |
| `send_user_message` | In the terminal UI, for conversations with a Claude model: provider `anthropic`, or a model id that contains `claude` (Bedrock, Vertex, OpenRouter, Copilot). Never in print, JSON and RPC mode, which includes subagent children. |

A conversation gets the tool at its start, and then keeps it:

- **A new session with a Claude model** has the tool from the first request.
- **A session that started with another model** gets it when you select a Claude model for the first time.
- **A conversation that has the tool keeps it** when you switch to another model and back.
- **A session in which Claude already replied without the tool does not get it.** This is the case for every
  session from before you installed the extension. Such a session still shows its progress updates.

The reason is the prompt cache, see below. The model rule itself is deliberately simple. Older Claude models
that never summarize get the tool too, which costs a few prompt tokens and nothing else. A Claude model behind
an id without `claude` in it (an alias, a pi virtual model) does not get the tool.

## Prompt cache

The extension is built so that it never invalidates a provider's cache of a conversation with Claude.

- **Progress updates** are session entries that pi never sends to the model, so requests are byte for byte what
  they would be without the extension.
- **The tool** is part of the tool list and the system prompt, which are the start of every request. Adding or
  removing a tool in the middle of a conversation changes that start, and the provider then writes its cache
  of the whole conversation again. On a long session that costs as much as sending everything uncached once.
  This is why the tool joins a conversation only before a Claude model has replied in it, and is never
  withdrawn afterwards.

Measured on pi 1.7.0 with Claude Fable 5.2: reopening a session from before the install, and switching from
Claude to another model and back, both read the full conversation from the cache, as they do without the
extension.

## Limitations

- **A progress update is a summary.** No client receives the original text. Only `send_user_message` delivers
  full text, and the model decides when to use it. Nothing enforces the rules.
- **`Thinking...` stays.** Pi still draws its label for the hidden thinking block below the progress update.
  With thinking shown, the progress update appears twice: as reply text and inside the thinking.
- **Earlier sessions are not changed.** A progress update is stored when its message ends, so the messages
  recorded before you installed the extension show their progress updates as thinking, as before. New messages
  in such a session are shown, but the session does not get the tool (see "When each part is active").
- **Terminal UI only.** Print mode output is unchanged. JSON and RPC streams get one extra `entry_appended`
  event per progress update, and session files get the entries in every mode, so that a session opened later
  in the terminal UI shows them. HTML export is not tested.
- **Plain Markdown.** Mermaid diagrams and Markdown transformers of other extensions are not applied to
  progress updates and to `send_user_message` text. The `outputPad` and `markdown.codeBlockIndent` settings are.
- **The detection reads an undocumented field.** See below. If Anthropic changes it, progress updates are
  shown as thinking again, as without the extension. `npm run check:sessions` shows whether that happened.

## How it works

The API returns reasoning and progress updates as the same block type, and with the display setting that pi
uses their text does not tell them apart. The block's `signature` does. It is a base64 protobuf message with
an unencrypted header, and header field 8 names the block kind: `thinking` for reasoning, `narration` for a
progress update. `src/signature.ts` reads that field with a strict parser. Anything it cannot read counts as
reasoning. Other clients read the same field: oh-my-pi does, and Claude Code does according to its users.

When an assistant message ends, `src/display.ts` stores each progress update as a custom session entry with
`pi.appendEntry()`, and a registered entry renderer draws it. Pi never sends custom entries to the model. The
handler runs before pi stores the message, so the entry is placed before it, live and after a reload.

`src/send-user-message.ts` registers the tool with `renderShell: "self"`, which lets it draw its argument as
Markdown without the usual tool box. The tool is registered as `hidden` and re-registered as `model-only`
for the conversations described above (`src/activation.ts` reads the session transcript to decide). Pi's
`--tools` and `--exclude-tools` options keep their effect.

## Development

See [DEV.md](DEV.md). In short: `npm test` and `npm run typecheck`. Both borrow pi's packages from the pi
installed on the machine, and the tests include runs of the extension inside a real pi session with a
scripted model. The repository itself has no dependencies.

## Credits

- The signature layout was worked out by others before this extension.
  [oh-my-pi](https://github.com/can1357/oh-my-pi) commit `50ec66f` documents it, and the parser here is
  written from that description.
- The idea of a message tool for must-read text comes from Claude Code users, from Anthropic's
  [prompting guide](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5-5#user-facing-progress-updates),
  and from [pi-visible-claude-narration](https://github.com/GyroZepelix/pi-visible-claude-narration), which
  first built it for pi.
- Upstream report for pi: [earendil-works/pi#11954](https://github.com/earendil-works/pi/issues/11954).

## License

MIT. See [LICENSE](LICENSE).
