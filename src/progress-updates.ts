/**
 * Finds the progress updates in an assistant message as pi stores it.
 *
 * Pi stores every Anthropic `thinking` block as `{ type: "thinking", thinking, thinkingSignature }`,
 * reasoning and progress update alike. Only the signature tells which one a block is.
 */

import { isProgressUpdateSignature } from "./signature.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

/**
 * The text of each progress update in `message`, in order and trimmed.
 * Empty for anything that is not an assistant message with progress updates.
 */
export function progressUpdateTexts(message: unknown): string[] {
	if (!isRecord(message) || message.role !== "assistant" || !Array.isArray(message.content)) return [];
	const texts: string[] = [];
	for (const block of message.content) {
		// A redacted block keeps an opaque payload, not a signature, in `thinkingSignature`.
		if (!isRecord(block) || block.type !== "thinking" || block.redacted === true) continue;
		if (typeof block.thinking !== "string") continue;
		const text = block.thinking.trim();
		// The API can return a progress update with empty text; there is nothing to show then.
		if (text && isProgressUpdateSignature(block.thinkingSignature)) texts.push(text);
	}
	return texts;
}
