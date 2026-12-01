import assert from "node:assert/strict";
import { test } from "node:test";
import { SEND_USER_MESSAGE } from "../src/guidance.ts";
import { SKIP_WITHOUT_HOST, thinkingBlock } from "./helpers.ts";

type Handler = (event: any, ctx: any) => unknown;

interface RegisteredTool {
	name: string;
	exposure?: string;
}

/**
 * The part of pi's extension API that the extension may use. Any other call fails the test:
 * the extension must not touch requests, stored messages or the set of active tools. How the
 * real pi reacts to these calls is checked in integration.test.ts.
 */
class FakePi {
	readonly handlers = new Map<string, Handler[]>();
	readonly entryRenderers = new Map<string, unknown>();
	readonly entries: Array<{ customType: string; data: unknown }> = [];
	readonly registrations: RegisteredTool[] = [];

	readonly api = new Proxy(
		{
			on: (event: string, handler: Handler) => {
				this.handlers.set(event, [...(this.handlers.get(event) ?? []), handler]);
			},
			registerEntryRenderer: (customType: string, renderer: unknown) => {
				this.entryRenderers.set(customType, renderer);
			},
			appendEntry: (customType: string, data: unknown) => {
				this.entries.push({ customType, data });
			},
			getSettings: () => ({ outputPad: 1 }),
			registerTool: (tool: RegisteredTool) => {
				this.registrations.push({ name: tool.name, exposure: tool.exposure });
			},
		} as Record<string, unknown>,
		{
			get: (target, property: string) => {
				if (property in target) return target[property];
				throw new Error(`The extension must not use pi.${property}`);
			},
		},
	);

	/** The exposure of the tool after everything registered so far. */
	get exposure(): string | undefined {
		return this.registrations.at(-1)?.exposure;
	}

	async emit(event: string, payload: unknown, ctx: unknown = {}): Promise<unknown[]> {
		const results: unknown[] = [];
		for (const handler of this.handlers.get(event) ?? []) results.push(await handler(payload, ctx));
		return results;
	}
}

/** A handler context for a conversation with the given session entries. */
function context(mode: string, model: unknown, branch: unknown[] = []) {
	return { mode, model, sessionManager: { getBranch: () => branch } };
}

/** Session entries as pi stores them, reduced to what the extension reads. */
const systemEntry = (tools: string[]) => ({
	type: "message",
	message: { role: "system", toolsAdded: tools.map((name) => ({ name })) },
});
const replyEntry = (model: { provider: string; id: string }) => ({
	type: "message",
	message: { role: "assistant", provider: model.provider, model: model.id, content: [] },
});

const CLAUDE = { provider: "anthropic", id: "claude-fable-5-2" };
const OTHER = { provider: "openai", id: "gpt-5.6" };

async function loadExtension(): Promise<FakePi> {
	const { default: extension } = await import("../index.ts");
	const pi = new FakePi();
	extension(pi.api as never);
	return pi;
}

test("at load it registers its renderer, its event handlers and the tool, hidden", { skip: SKIP_WITHOUT_HOST }, async () => {
	const pi = await loadExtension();
	assert.deepEqual([...pi.entryRenderers.keys()], ["anthropic-progress-update"]);
	assert.deepEqual([...pi.handlers.keys()].sort(), ["message_end", "model_select", "session_start", "session_tree"]);
	// Hidden until the mode, the model and the conversation are known, but registered: pi needs
	// the renderer for the rows of earlier calls when it draws a restored transcript.
	assert.deepEqual(pi.registrations, [{ name: SEND_USER_MESSAGE, exposure: "hidden" }]);
});

test("stores each progress update of a finished assistant message as a display entry", { skip: SKIP_WITHOUT_HOST }, async () => {
	const pi = await loadExtension();
	const message = {
		role: "assistant",
		content: [
			thinkingBlock("Plan the next step.", "thinking"),
			thinkingBlock("The capture is done. Unplug the device next.", "narration"),
			{ type: "toolCall", id: "t1", name: "bash", arguments: {} },
		],
	};
	const results = await pi.emit("message_end", { type: "message_end", message });

	assert.deepEqual(pi.entries, [
		{ customType: "anthropic-progress-update", data: { text: "The capture is done. Unplug the device next." } },
	]);
	assert.deepEqual(results, [undefined], "the handler must not replace the message");
	assert.equal(message.content.length, 3, "the message is left as it was");
});

test("stores nothing for messages without progress updates", { skip: SKIP_WITHOUT_HOST }, async () => {
	const pi = await loadExtension();
	const reasoningAndText = [thinkingBlock("Reasoning.", "thinking"), { type: "text", text: "Done." }];
	await pi.emit("message_end", { message: { role: "assistant", content: reasoningAndText } });
	await pi.emit("message_end", { message: { role: "user", content: [{ type: "text", text: "narration" }] } });
	await pi.emit("message_end", { message: { role: "toolResult", content: [thinkingBlock("x", "narration")] } });
	assert.deepEqual(pi.entries, []);
});

test("declares the tool for a new conversation with Claude in the terminal UI", { skip: SKIP_WITHOUT_HOST }, async () => {
	const pi = await loadExtension();
	await pi.emit("session_start", { reason: "startup" }, context("tui", CLAUDE));
	assert.deepEqual(pi.registrations.map((tool) => tool.exposure), ["hidden", "model-only"]);
});

test("keeps the tool in a conversation that has it, whatever model is selected", { skip: SKIP_WITHOUT_HOST }, async () => {
	const pi = await loadExtension();
	const branch = [systemEntry(["read", SEND_USER_MESSAGE]), replyEntry(CLAUDE)];
	await pi.emit("session_start", { reason: "resume" }, context("tui", CLAUDE, branch));
	await pi.emit("model_select", { model: OTHER, previousModel: CLAUDE }, context("tui", OTHER, branch));
	await pi.emit("model_select", { model: CLAUDE, previousModel: OTHER }, context("tui", CLAUDE, branch));
	await pi.emit("session_tree", {}, context("tui", OTHER, branch));
	assert.deepEqual(pi.registrations.map((tool) => tool.exposure), ["hidden", "model-only"], "registered once, never withdrawn");
});

test("leaves a conversation alone that Claude replied in without the tool", { skip: SKIP_WITHOUT_HOST }, async () => {
	const pi = await loadExtension();
	const branch = [systemEntry(["read", "bash"]), replyEntry(CLAUDE)];
	await pi.emit("session_start", { reason: "reload" }, context("tui", CLAUDE, branch));
	await pi.emit("model_select", { model: CLAUDE, previousModel: OTHER }, context("tui", CLAUDE, branch));
	assert.equal(pi.registrations.length, 1, "still hidden: declaring the tool now would rewrite the cache");
});

test("follows the conversation when the model changes before the first reply", { skip: SKIP_WITHOUT_HOST }, async () => {
	const pi = await loadExtension();
	await pi.emit("session_start", { reason: "startup" }, context("tui", OTHER));
	assert.equal(pi.exposure, "hidden");
	await pi.emit("model_select", { model: CLAUDE, previousModel: OTHER }, context("tui", CLAUDE));
	assert.equal(pi.exposure, "model-only");
	await pi.emit("model_select", { model: OTHER, previousModel: CLAUDE }, context("tui", OTHER));
	assert.equal(pi.exposure, "hidden", "nothing was sent yet, so nothing is cached");
});

test("declares the tool when Claude is selected for the first time after another model", { skip: SKIP_WITHOUT_HOST }, async () => {
	const pi = await loadExtension();
	const branch = [systemEntry(["read", "bash"]), replyEntry(OTHER)];
	await pi.emit("session_start", { reason: "resume" }, context("tui", OTHER, branch));
	assert.equal(pi.exposure, "hidden");
	await pi.emit("model_select", { model: CLAUDE, previousModel: OTHER }, context("tui", CLAUDE, branch));
	assert.equal(pi.exposure, "model-only");
});

test("after tree navigation the tool follows the branch", { skip: SKIP_WITHOUT_HOST }, async () => {
	const pi = await loadExtension();
	const withTool = [systemEntry(["read", SEND_USER_MESSAGE]), replyEntry(CLAUDE)];
	const without = [systemEntry(["read"]), replyEntry(CLAUDE)];
	await pi.emit("session_start", { reason: "resume" }, context("tui", CLAUDE, withTool));
	await pi.emit("session_tree", {}, context("tui", CLAUDE, without));
	assert.equal(pi.exposure, "hidden");
	await pi.emit("session_tree", {}, context("tui", CLAUDE, withTool));
	assert.equal(pi.exposure, "model-only");
});

test("keeps the tool hidden outside the terminal UI", { skip: SKIP_WITHOUT_HOST }, async () => {
	for (const mode of ["print", "json", "rpc"]) {
		const pi = await loadExtension();
		await pi.emit("session_start", { reason: "startup" }, context(mode, CLAUDE));
		await pi.emit("model_select", { model: CLAUDE }, context(mode, CLAUDE));
		assert.deepEqual(pi.registrations, [{ name: SEND_USER_MESSAGE, exposure: "hidden" }], mode);
	}
});
