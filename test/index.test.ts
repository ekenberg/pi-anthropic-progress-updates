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
 * the extension must not touch requests or stored messages. How the real pi reacts to these
 * calls is checked in integration.test.ts.
 */
class FakePi {
	readonly handlers = new Map<string, Handler[]>();
	readonly entryRenderers = new Map<string, unknown>();
	readonly entries: Array<{ customType: string; data: unknown }> = [];
	readonly registrations: RegisteredTool[] = [];
	readonly setActiveCalls: string[][] = [];
	active: string[] = ["read", "bash"];
	/** True when the user excluded the tool: pi then does not register it. */
	excluded = false;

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
			// Like pi: a declared tool is activated when it is registered, a hidden one is withdrawn.
			registerTool: (tool: RegisteredTool) => {
				this.registrations.push({ name: tool.name, exposure: tool.exposure });
				this.active = this.active.filter((name) => name !== tool.name);
				if (tool.exposure !== "hidden" && !this.excluded) this.active.push(tool.name);
			},
			getAllTools: () => (this.excluded ? [] : this.registrations.slice(-1)),
			getActiveTools: () => [...this.active],
			setActiveTools: (names: string[]) => {
				this.setActiveCalls.push(names);
				this.active = [...names];
			},
		} as Record<string, unknown>,
		{
			get: (target, property: string) => {
				if (property in target) return target[property];
				throw new Error(`The extension must not use pi.${property}`);
			},
		},
	);

	async emit(event: string, payload: unknown, ctx: unknown = {}): Promise<unknown[]> {
		const results: unknown[] = [];
		for (const handler of this.handlers.get(event) ?? []) results.push(await handler(payload, ctx));
		return results;
	}
}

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
	// Hidden until the mode and the model are known, but registered: pi needs the renderer for
	// the rows of earlier calls when it draws a restored transcript.
	assert.deepEqual(pi.registrations, [{ name: SEND_USER_MESSAGE, exposure: "hidden" }]);
	assert.deepEqual(pi.active, ["read", "bash"]);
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

test("declares the tool to Claude in the terminal UI", { skip: SKIP_WITHOUT_HOST }, async () => {
	const pi = await loadExtension();
	await pi.emit("session_start", { reason: "startup" }, { mode: "tui", model: CLAUDE });
	assert.deepEqual(pi.registrations.map((tool) => tool.exposure), ["hidden", "model-only"]);
	assert.deepEqual(pi.active, ["read", "bash", SEND_USER_MESSAGE]);
	assert.deepEqual(pi.setActiveCalls, [], "registering the tool activates it");
});

test("withdraws the tool for another model and restores it for Claude", { skip: SKIP_WITHOUT_HOST }, async () => {
	const pi = await loadExtension();
	await pi.emit("session_start", { reason: "startup" }, { mode: "tui", model: CLAUDE });
	await pi.emit("model_select", { model: OTHER, previousModel: CLAUDE }, { mode: "tui", model: OTHER });
	assert.deepEqual(pi.active, ["read", "bash"]);
	await pi.emit("model_select", { model: OTHER, previousModel: OTHER }, { mode: "tui", model: OTHER });
	await pi.emit("model_select", { model: CLAUDE, previousModel: OTHER }, { mode: "tui", model: CLAUDE });
	assert.deepEqual(pi.active, ["read", "bash", SEND_USER_MESSAGE]);
	assert.deepEqual(pi.registrations.map((tool) => tool.exposure), ["hidden", "model-only", "hidden", "model-only"]);
});

test("a session that starts with another model keeps the tool hidden", { skip: SKIP_WITHOUT_HOST }, async () => {
	const pi = await loadExtension();
	await pi.emit("session_start", { reason: "startup" }, { mode: "tui", model: OTHER });
	await pi.emit("session_start", { reason: "startup" }, { mode: "tui", model: undefined });
	assert.equal(pi.registrations.length, 1, "nothing is registered again");
	assert.deepEqual(pi.active, ["read", "bash"]);
});

test("keeps the tool hidden outside the terminal UI", { skip: SKIP_WITHOUT_HOST }, async () => {
	for (const mode of ["print", "json", "rpc"]) {
		const pi = await loadExtension();
		await pi.emit("session_start", { reason: "startup" }, { mode, model: CLAUDE });
		await pi.emit("model_select", { model: CLAUDE }, { mode, model: CLAUDE });
		assert.deepEqual(pi.registrations, [{ name: SEND_USER_MESSAGE, exposure: "hidden" }], mode);
		assert.deepEqual(pi.active, ["read", "bash"], mode);
		assert.deepEqual(pi.setActiveCalls, [], mode);
	}
});

test("after tree navigation it activates the tool again if the restored branch left it inactive", { skip: SKIP_WITHOUT_HOST }, async () => {
	const pi = await loadExtension();
	await pi.emit("session_start", { reason: "startup" }, { mode: "tui", model: CLAUDE });
	// Pi restores the tool set of a branch that was recorded while another model was selected.
	pi.active = ["read", "bash", "edit"];
	await pi.emit("session_tree", {}, { mode: "tui", model: CLAUDE });
	assert.deepEqual(pi.setActiveCalls, [["read", "bash", "edit", SEND_USER_MESSAGE]]);
	assert.equal(pi.registrations.length, 2, "the tool is not registered again");
});

test("it changes the active tools only after tree navigation, and only when needed", { skip: SKIP_WITHOUT_HOST }, async () => {
	const pi = await loadExtension();
	await pi.emit("session_start", { reason: "startup" }, { mode: "tui", model: CLAUDE });
	// Something else deactivated the tool. A model change must not put it back.
	pi.active = ["read", "bash"];
	await pi.emit("model_select", { model: CLAUDE, previousModel: CLAUDE }, { mode: "tui", model: CLAUDE });
	await pi.emit("session_start", { reason: "startup" }, { mode: "tui", model: CLAUDE });
	assert.deepEqual(pi.setActiveCalls, []);

	pi.active = ["read", "bash", SEND_USER_MESSAGE];
	await pi.emit("session_tree", {}, { mode: "tui", model: CLAUDE });
	await pi.emit("session_tree", {}, { mode: "tui", model: OTHER });
	assert.deepEqual(pi.setActiveCalls, [], "already active, or not wanted");
});

test("it never activates a tool that the user excluded", { skip: SKIP_WITHOUT_HOST }, async () => {
	const pi = await loadExtension();
	pi.excluded = true;
	await pi.emit("session_start", { reason: "startup" }, { mode: "tui", model: CLAUDE });
	await pi.emit("session_tree", {}, { mode: "tui", model: CLAUDE });
	assert.deepEqual(pi.setActiveCalls, []);
	assert.deepEqual(pi.active, ["read", "bash"]);
});
