import assert from "node:assert/strict";
import { test } from "node:test";
import { isClaudeModel, messageToolExposure } from "../src/activation.ts";
import { DESCRIPTION, messageOf, PROMPT_GUIDELINES, PROMPT_SNIPPET, SEND_USER_MESSAGE } from "../src/guidance.ts";

test("recognizes Claude on Anthropic and on other providers", () => {
	assert.equal(isClaudeModel({ provider: "anthropic", id: "claude-fable-5-2" }), true);
	assert.equal(isClaudeModel({ provider: "anthropic", id: "some-future-name" }), true);
	assert.equal(isClaudeModel({ provider: "amazon-bedrock", id: "us.anthropic.claude-opus-5-5-v1:0" }), true);
	assert.equal(isClaudeModel({ provider: "openrouter", id: "anthropic/Claude-Sonnet-5.5" }), true);
	assert.equal(isClaudeModel({ provider: "github-copilot", id: "claude-opus-5.5" }), true);
});

test("other models are not Claude", () => {
	assert.equal(isClaudeModel({ provider: "openai", id: "gpt-5.6" }), false);
	assert.equal(isClaudeModel({ provider: "minimax", id: "MiniMax-M3" }), false);
	assert.equal(isClaudeModel({ provider: "local" }), false);
	assert.equal(isClaudeModel({}), false);
	assert.equal(isClaudeModel(undefined), false);
});

test("the tool is declared to Claude in the terminal UI and hidden from other models there", () => {
	const claude = { provider: "anthropic", id: "claude-opus-5-5" };
	const other = { provider: "openai", id: "gpt-5.6" };
	assert.equal(messageToolExposure("tui", claude), "model-only");
	assert.equal(messageToolExposure("tui", other), "hidden");
	assert.equal(messageToolExposure("tui", undefined), "hidden");
});

test("the tool stays hidden outside the terminal UI", () => {
	const claude = { provider: "anthropic", id: "claude-opus-5-5" };
	for (const mode of ["print", "json", "rpc"]) assert.equal(messageToolExposure(mode, claude), "hidden", mode);
});

test("every prompt guideline names the tool, because pi lists guidelines without a tool name", () => {
	assert.ok(PROMPT_GUIDELINES.length > 0);
	for (const guideline of PROMPT_GUIDELINES) assert.ok(guideline.includes(SEND_USER_MESSAGE), guideline);
	assert.ok(DESCRIPTION.includes(SEND_USER_MESSAGE));
	assert.ok(!PROMPT_SNIPPET.includes("\n"));
});

test("messageOf reads complete and partial tool arguments", () => {
	assert.equal(messageOf({ message: "  Run `make`.\n" }), "Run `make`.");
	assert.equal(messageOf({ message: "" }), "");
	for (const args of [undefined, null, {}, { message: 3 }, { message: null }, "text"]) assert.equal(messageOf(args), "");
});
