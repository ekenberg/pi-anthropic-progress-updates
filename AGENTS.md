# AGENTS.md

pi-anthropic-progress-updates is a pi extension. It shows Anthropic progress updates (text before a tool
call that the API returns as a summarized `thinking` block) as reply text, and registers the
`send_user_message` tool for text the user must read in full. README.md explains the problem.

## Orientation

- `index.ts`: entry point. Wires the two parts.
- `src/signature.ts`: reads the block kind from a thinking signature. Pure, no pi imports.
- `src/progress-updates.ts`: finds the progress updates in a stored assistant message. Pure.
- `src/display.ts`: stores each progress update as a custom session entry and draws it.
- `src/reply-style.ts`: reads the settings that decide how pi draws a reply (padding, code block indent).
- `src/guidance.ts`: the tool's name, description and prompt rules. Pure.
- `src/activation.ts`: when the tool is declared to the model, read from the mode, the model and the session
  transcript. Pure.
- `src/send-user-message.ts`: the tool, its rendering and its registration.
- `test/`: `node --test`. `test/host-hooks.mjs` lets tests import pi's packages from the installed pi.
  `test/integration.test.ts` runs the extension in a real pi session with pi's scripted test provider.
- `scripts/`: `host.mjs` locates the installed pi, `typecheck.mjs` type checks against it,
  `check-sessions.ts` counts progress updates in session files.
- `DEV.md`: **read it before changing anything**: branches, install, edit loop, checks.

## Hard rules

- The display part is display-only. Never replace or edit a message, never change a provider request, never
  put a progress update into the model's context. Signed thinking blocks must reach the API unchanged, or the
  API drops the model's reasoning. The only thing the extension adds for the model is the `send_user_message`
  tool: its declaration, its prompt rules and its calls.
- Never change the tools or the prompt of a conversation that a Claude model has replied in. The provider
  would write its cache of the whole conversation again. `src/activation.ts` holds the rule; DEV.md says how
  to measure it.
- Fail closed. A signature that cannot be read is reasoning. The parser must not throw.
- No dependencies. Pi supplies `@earendil-works/*` and `typebox`; they are `peerDependencies` only.
- Use only pi's documented extension API. Do not patch pi's components.
- Relative imports name the real `.ts` file, and the code uses only erasable TypeScript syntax (no enums, no
  parameter properties), so that `node` runs the tests without a build step.
- Tests use synthetic signatures only. Never commit a signature or text from a real session.
- Keep README.md, DEV.md and CHANGELOG.md consistent with the code.
