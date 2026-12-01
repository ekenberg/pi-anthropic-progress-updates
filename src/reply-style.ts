/**
 * The settings that decide how pi draws a reply, so that this extension draws its text the same way.
 * Pi does not pass them to entry renderers, and passes only the padding to tool renderers.
 */

import { type ExtensionAPI, getMarkdownTheme } from "@earendil-works/pi-coding-agent";
import type { MarkdownTheme } from "@earendil-works/pi-tui";

export interface ReplyStyle {
	/** Horizontal padding of transcript text: the `outputPad` setting. */
	outputPad: 0 | 1;
	/** Indentation of code blocks: the `markdown.codeBlockIndent` setting. */
	codeBlockIndent: string;
}

/** Pi's defaults. */
const DEFAULT_STYLE: ReplyStyle = { outputPad: 1, codeBlockIndent: "  " };

/**
 * Returns a function that reads the current style. It reads the settings on each call, so that
 * a change in /settings applies. `pi` throws once its runtime is replaced (reload, new session);
 * a row drawn by the old runtime then keeps the last style until pi rebuilds the transcript.
 */
export function createReplyStyleReader(pi: Pick<ExtensionAPI, "getSettings">): () => ReplyStyle {
	let style = DEFAULT_STYLE;
	return () => {
		try {
			const settings = pi.getSettings();
			style = {
				// Pi treats every value other than 0 as 1.
				outputPad: settings.outputPad === 0 ? 0 : 1,
				codeBlockIndent: settings.markdown?.codeBlockIndent ?? DEFAULT_STYLE.codeBlockIndent,
			};
		} catch {
			// Stale runtime: keep the last style.
		}
		return style;
	};
}

/** The Markdown theme pi uses for replies. Its colors follow the active theme. */
export function replyMarkdownTheme(codeBlockIndent: string): MarkdownTheme {
	return { ...getMarkdownTheme(), codeBlockIndent };
}
