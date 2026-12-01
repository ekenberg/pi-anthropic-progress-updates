import assert from "node:assert/strict";
import { test } from "node:test";
import { branchDeclaresTool, branchHasClaudeReply, isClaudeModel, messageToolExposure } from "../src/activation.ts";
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

const CLAUDE = { provider: "anthropic", id: "claude-opus-5-5" };
const OTHER = { provider: "openai", id: "gpt-5.6" };
const TOOL = "send_user_message";

/** Session entries as pi stores them, reduced to what the rules read. */
const system = (added: string[], removed: string[] = []) => ({
	type: "message",
	message: {
		role: "system",
		toolsAdded: added.map((name) => ({ name })),
		toolsRemoved: removed.map((name) => ({ name })),
	},
});
const reply = (model: { provider: string; id: string }) => ({
	type: "message",
	message: { role: "assistant", provider: model.provider, model: model.id, content: [] },
});
const user = { type: "message", message: { role: "user", content: [] } };

test("reads from a transcript whether it declares the tool", () => {
	assert.equal(branchDeclaresTool([], TOOL), false);
	assert.equal(branchDeclaresTool([system(["read", "bash"]), user, reply(CLAUDE)], TOOL), false);
	assert.equal(branchDeclaresTool([system(["read", TOOL]), user, reply(CLAUDE)], TOOL), true);
	assert.equal(branchDeclaresTool([system(["read", TOOL]), system([], [TOOL])], TOOL), false);
	assert.equal(branchDeclaresTool([system(["read"]), system([TOOL]), system([], ["read"])], TOOL), true);
	assert.equal(branchDeclaresTool([system([TOOL]), system([], [TOOL]), system([TOOL])], TOOL), true);
	// One system message can replace a tool: pi removes first, then adds.
	assert.equal(branchDeclaresTool([system([TOOL]), system([TOOL], [TOOL])], TOOL), true);
	// Entries that are not system messages, or are malformed, say nothing.
	const noise = [null, "x", { type: "custom" }, { type: "message" }, { type: "message", message: { role: "system" } }];
	assert.equal(branchDeclaresTool([...noise, { type: "message", message: { role: "user", toolsAdded: [{ name: TOOL }] } }], TOOL), false);
});

test("reads from a transcript whether a Claude model has replied", () => {
	assert.equal(branchHasClaudeReply([]), false);
	assert.equal(branchHasClaudeReply([system(["read"]), user, reply(OTHER)]), false);
	assert.equal(branchHasClaudeReply([system(["read"]), user, reply(OTHER), user, reply(CLAUDE)]), true);
	assert.equal(branchHasClaudeReply([reply({ provider: "amazon-bedrock", id: "us.anthropic.claude-opus-5-5" })]), true);
	assert.equal(branchHasClaudeReply([null, { type: "message", message: { role: "assistant" } }]), false);
});

test("a new conversation with Claude in the terminal UI gets the tool", () => {
	assert.equal(messageToolExposure("tui", CLAUDE, [], TOOL), "model-only");
	// Claude is selected for the first time after another model replied: no Claude cache exists.
	assert.equal(messageToolExposure("tui", CLAUDE, [system(["read"]), user, reply(OTHER)], TOOL), "model-only");
});

test("a conversation with another model does not get the tool", () => {
	assert.equal(messageToolExposure("tui", OTHER, [], TOOL), "hidden");
	assert.equal(messageToolExposure("tui", undefined, [], TOOL), "hidden");
	assert.equal(messageToolExposure("tui", OTHER, [system(["read"]), user, reply(OTHER)], TOOL), "hidden");
});

test("a conversation that has the tool keeps it when another model is selected", () => {
	const withTool = [system(["read", TOOL]), user, reply(CLAUDE)];
	assert.equal(messageToolExposure("tui", OTHER, withTool, TOOL), "model-only");
	assert.equal(messageToolExposure("tui", CLAUDE, [...withTool, user, reply(OTHER)], TOOL), "model-only");
});

test("a conversation with Claude replies that never had the tool does not get it", () => {
	// A session from before the extension was installed: adding the tool would rewrite its cache.
	const before = [system(["read", "bash"]), user, reply(CLAUDE)];
	assert.equal(messageToolExposure("tui", CLAUDE, before, TOOL), "hidden");
	assert.equal(messageToolExposure("tui", OTHER, before, TOOL), "hidden");
	// The same for a conversation that an earlier version of the tool rule took it away from.
	const removed = [system(["read", TOOL]), user, reply(CLAUDE), system([], [TOOL]), user, reply(OTHER)];
	assert.equal(messageToolExposure("tui", CLAUDE, removed, TOOL), "hidden");
});

test("the tool stays hidden outside the terminal UI", () => {
	for (const mode of ["print", "json", "rpc"]) {
		assert.equal(messageToolExposure(mode, CLAUDE, [], TOOL), "hidden", mode);
		assert.equal(messageToolExposure(mode, CLAUDE, [system([TOOL])], TOOL), "hidden", mode);
	}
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
