/**
 * Shows progress updates in the transcript.
 *
 * Pi draws a progress update as reasoning, because the API returns it as a `thinking` block.
 * With `hideThinkingBlock` on, the user sees only "Thinking..." where the model wrote to them.
 *
 * When an assistant message ends, this module stores each of its progress updates as a custom
 * session entry and draws that entry as normal reply text. A custom entry is display-only: pi
 * never sends it to the model, and the signed thinking block goes back to the API unchanged.
 */

import { type ExtensionAPI, getMarkdownTheme, type Theme } from "@earendil-works/pi-coding-agent";
import { type Component, Container, Markdown, Text } from "@earendil-works/pi-tui";
import { progressUpdateTexts } from "./progress-updates.ts";

export const ENTRY_TYPE = "anthropic-progress-update";

/** The text the API returns is its own summary of what the model wrote, so the entry says so. */
export const SUMMARY_LABEL = "↳ summarized by the API";

const DEFAULT_OUTPUT_PAD = 1;

export interface ProgressUpdateEntry {
	text: string;
}

/** The entry drawn like a reply, with a dim label below it. Undefined when the entry holds no text. */
export function renderProgressUpdate(
	data: unknown,
	outputPad: number,
	theme: Pick<Theme, "fg">,
): Component | undefined {
	const text = (data as Partial<ProgressUpdateEntry> | null | undefined)?.text;
	if (typeof text !== "string" || !text.trim()) return undefined;
	const view = new Container();
	view.addChild(new Markdown(text.trim(), outputPad, 0, getMarkdownTheme()));
	view.addChild(new Text(theme.fg("dim", SUMMARY_LABEL), outputPad, 0));
	return view;
}

export function registerProgressUpdateDisplay(pi: ExtensionAPI): void {
	// Pi does not pass the `outputPad` setting to entry renderers. Read it on each draw, so that a
	// change in /settings applies. `pi` throws once its runtime is replaced (reload, new session);
	// an entry drawn by the old runtime then keeps the last value until pi rebuilds the transcript.
	let outputPad = DEFAULT_OUTPUT_PAD;
	const currentOutputPad = (): number => {
		try {
			outputPad = pi.getSettings().outputPad ?? DEFAULT_OUTPUT_PAD;
		} catch {
			// Stale runtime: keep the last value.
		}
		return outputPad;
	};

	pi.registerEntryRenderer<ProgressUpdateEntry>(ENTRY_TYPE, (entry, _options, theme) =>
		renderProgressUpdate(entry.data, currentOutputPad(), theme),
	);

	// Handlers for `message_end` run before pi stores the assistant message and while its row is
	// still the newest in the transcript. The entries therefore come before the message: above
	// "Thinking...", above the tool rows, and above a question dialog. A reloaded session shows
	// them in the same place.
	pi.on("message_end", (event) => {
		for (const text of progressUpdateTexts(event.message)) {
			pi.appendEntry<ProgressUpdateEntry>(ENTRY_TYPE, { text });
		}
	});
}
