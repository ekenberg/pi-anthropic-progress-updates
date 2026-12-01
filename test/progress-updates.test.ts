import assert from "node:assert/strict";
import { test } from "node:test";
import { progressUpdateTexts } from "../src/progress-updates.ts";
import { signature, thinkingBlock } from "./helpers.ts";

const toolCall = { type: "toolCall", id: "t1", name: "bash", arguments: { command: "ls" } };

test("finds the progress update next to reasoning, as the API returns them", () => {
	const message = {
		role: "assistant",
		content: [
			thinkingBlock("I should check the log first.", "thinking"),
			thinkingBlock("  The build passed. Checking the log next.\n\n", "narration"),
			toolCall,
		],
	};
	assert.deepEqual(progressUpdateTexts(message), ["The build passed. Checking the log next."]);
});

test("keeps the order of several progress updates", () => {
	const message = {
		role: "assistant",
		content: [thinkingBlock("first", "narration"), toolCall, thinkingBlock("second", "narration"), toolCall],
	};
	assert.deepEqual(progressUpdateTexts(message), ["first", "second"]);
});

test("a message without progress updates yields nothing", () => {
	const reasoningOnly = {
		role: "assistant",
		content: [thinkingBlock("thinking", "thinking"), { type: "text", text: "Done." }],
	};
	assert.deepEqual(progressUpdateTexts(reasoningOnly), []);
	assert.deepEqual(progressUpdateTexts({ role: "assistant", content: [] }), []);
});

test("skips blocks it must not show", () => {
	const narration = signature("narration");
	const message = {
		role: "assistant",
		content: [
			{ type: "thinking", thinking: "", thinkingSignature: narration },
			{ type: "thinking", thinking: "   \n", thinkingSignature: narration },
			{ type: "thinking", thinking: "[Reasoning redacted]", thinkingSignature: narration, redacted: true },
			{ type: "thinking", thinking: "no signature" },
			{ type: "thinking", thinking: "not a signature", thinkingSignature: "{\"id\":\"rs_1\"}" },
			{ type: "thinking", thinking: 7, thinkingSignature: narration },
			{ type: "text", text: "narration", textSignature: narration },
			null,
			"narration",
		],
	};
	assert.deepEqual(progressUpdateTexts(message), []);
});

test("only assistant messages have progress updates", () => {
	const content = [thinkingBlock("note", "narration")];
	assert.deepEqual(progressUpdateTexts({ role: "user", content }), []);
	assert.deepEqual(progressUpdateTexts({ role: "toolResult", content }), []);
	assert.deepEqual(progressUpdateTexts({ role: "assistant", content: "note" }), []);
	for (const value of [undefined, null, "assistant", 3, []]) assert.deepEqual(progressUpdateTexts(value), []);
});
