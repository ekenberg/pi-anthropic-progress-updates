/**
 * Runs the extension inside a real pi session, with pi's scripted test provider as the model.
 * These tests check what a fake of pi's API cannot: where pi stores an entry, what pi sends back
 * to the model, and how pi activates a tool that changes its exposure.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { SEND_USER_MESSAGE } from "../src/guidance.ts";
import { signature, SKIP_WITHOUT_HOST } from "./helpers.ts";

const NOTE = "The capture is done. Unplug the device next.";
const REASONING = "Decide what to tell the user.";

/** A session with the extension, a scripted provider with a Claude-named and another model, and one harmless tool. */
async function startSession(options: {
	mode: "tui" | "print";
	model?: "claude" | "other";
	excludeTools?: string[];
	/** Reopen the conversation of an earlier session of this test, in its directory. */
	reopen?: { sessionManager: unknown; dir: string };
}) {
	const { createAgentSession, DefaultResourceLoader, SessionManager, SettingsManager } = await import(
		"@earendil-works/pi-coding-agent"
	);
	const { fauxProvider } = await import("@earendil-works/pi-ai");
	const { Type } = await import("typebox");
	const { default: extension } = await import("../index.ts");

	const dir = options.reopen?.dir ?? mkdtempSync(join(tmpdir(), "pi-progress-updates-test-"));
	const faux = fauxProvider({ provider: "scripted", models: [{ id: "claude-scripted" }, { id: "other-scripted" }] });
	const settingsManager = SettingsManager.inMemory({});
	const resourceLoader = new DefaultResourceLoader({
		cwd: dir,
		agentDir: dir,
		settingsManager,
		noSkills: true,
		noPromptTemplates: true,
		noThemes: true,
		noContextFiles: true,
		extensionFactories: [
			(pi) => {
				pi.registerProvider(faux.provider);
				pi.registerTool({
					name: "probe",
					label: "Probe",
					description: "Returns ok.",
					parameters: Type.Object({}),
					execute: async () => ({ content: [{ type: "text", text: "ok" }], details: undefined }),
				});
			},
			extension,
		],
	});
	await resourceLoader.reload();

	const models = { claude: faux.getModel("claude-scripted"), other: faux.getModel("other-scripted") };
	const { session } = await createAgentSession({
		cwd: dir,
		agentDir: dir,
		model: models[options.model ?? "claude"],
		resourceLoader,
		settingsManager,
		sessionManager:
			(options.reopen?.sessionManager as ReturnType<typeof SessionManager.inMemory>) ?? SessionManager.inMemory(dir),
		noTools: "builtin",
		excludeTools: options.excludeTools,
	});
	const errors: string[] = [];
	await session.bindExtensions({ mode: options.mode, onError: (error) => errors.push(error.error) });

	return {
		session,
		faux,
		models,
		errors,
		dir,
		close: () => {
			session.dispose();
			rmSync(dir, { recursive: true, force: true });
		},
	};
}

test("pi stores a progress update before its message and sends nothing of it to the model", { skip: SKIP_WITHOUT_HOST }, async () => {
	const { fauxAssistantMessage, fauxToolCall } = await import("@earendil-works/pi-ai");
	const { ENTRY_TYPE } = await import("../src/display.ts");
	const { session, faux, errors, close } = await startSession({ mode: "print" });
	try {
		const progressUpdate = { type: "thinking" as const, thinking: NOTE, thinkingSignature: signature("narration") };
		const reasoning = { type: "thinking" as const, thinking: REASONING, thinkingSignature: signature("thinking") };
		let secondRequest: unknown;
		faux.setResponses([
			fauxAssistantMessage([reasoning, progressUpdate, fauxToolCall("probe", {})], { stopReason: "toolUse" }),
			(context) => {
				secondRequest = structuredClone(context.messages);
				return fauxAssistantMessage("Done.");
			},
		]);
		await session.prompt("Go.");
		assert.deepEqual(errors, []);

		// One entry, directly before the assistant message that holds the progress update, and its parent.
		const entries = session.sessionManager.getBranch();
		const custom = entries.filter((entry) => entry.type === "custom" && entry.customType === ENTRY_TYPE);
		assert.equal(custom.length, 1);
		assert.deepEqual((custom[0] as { data?: unknown }).data, { text: NOTE });
		const next = entries[entries.indexOf(custom[0]) + 1];
		assert.equal(next.type, "message");
		assert.equal(next.parentId, custom[0].id);
		const stored = (next as { message: { role: string; content: unknown[] } }).message;
		assert.equal(stored.role, "assistant");
		assert.deepEqual(stored.content.slice(0, 2), [reasoning, progressUpdate], "the stored message is unchanged");

		// The model gets its own blocks back unchanged, and the note only inside its thinking block.
		const messages = secondRequest as Array<{ role: string; content: unknown }>;
		const assistant = messages.find((message) => message.role === "assistant");
		assert.deepEqual((assistant?.content as unknown[]).slice(0, 2), [reasoning, progressUpdate]);
		const serialized = JSON.stringify(messages);
		assert.equal(serialized.split(NOTE).length - 1, 1, "the note occurs once, in the thinking block");
		assert.ok(!serialized.includes(ENTRY_TYPE));
	} finally {
		close();
	}
});

test("pi declares the tool to a Claude model in the terminal UI, with its rules", { skip: SKIP_WITHOUT_HOST }, async () => {
	const { fauxAssistantMessage, getCurrentTools } = await import("@earendil-works/pi-ai");
	const { session, faux, errors, close } = await startSession({ mode: "tui" });
	try {
		assert.deepEqual(session.getActiveToolNames(), ["probe", SEND_USER_MESSAGE]);
		assert.ok(session.systemPrompt.includes(SEND_USER_MESSAGE), "the prompt rules name the tool");

		let declared: string[] = [];
		faux.setResponses([
			(context) => {
				declared = getCurrentTools(context.messages).map((tool) => tool.name);
				return fauxAssistantMessage("Done.");
			},
		]);
		await session.prompt("Go.");
		assert.deepEqual(declared, ["probe", SEND_USER_MESSAGE]);
		assert.deepEqual(errors, []);
	} finally {
		close();
	}
});

test("pi runs the tool and returns the confirmation to the model", { skip: SKIP_WITHOUT_HOST }, async () => {
	const { fauxAssistantMessage, fauxToolCall } = await import("@earendil-works/pi-ai");
	const { session, faux, errors, close } = await startSession({ mode: "tui" });
	try {
		let toolResult: unknown;
		faux.setResponses([
			fauxAssistantMessage([fauxToolCall(SEND_USER_MESSAGE, { message: "1. Unplug the device." })], { stopReason: "toolUse" }),
			(context) => {
				toolResult = context.messages.find((message) => message.role === "toolResult");
				return fauxAssistantMessage("Done.");
			},
		]);
		await session.prompt("Go.");
		const result = toolResult as { toolName: string; isError: boolean; content: unknown };
		assert.equal(result.toolName, SEND_USER_MESSAGE);
		assert.equal(result.isError, false);
		assert.deepEqual(result.content, [{ type: "text", text: "Shown to the user in full." }]);
		assert.deepEqual(errors, []);
	} finally {
		close();
	}
});

test("a conversation that has the tool keeps it when the model changes, and its tools never change", { skip: SKIP_WITHOUT_HOST }, async () => {
	const { fauxAssistantMessage, getCurrentTools } = await import("@earendil-works/pi-ai");
	const { session, faux, models, errors, close } = await startSession({ mode: "tui" });
	try {
		assert.ok(models.claude && models.other);
		const declared: string[][] = [];
		const record = (context: { messages: Parameters<typeof getCurrentTools>[0] }) => {
			declared.push(getCurrentTools(context.messages).map((tool) => tool.name));
			return fauxAssistantMessage("Done.");
		};
		faux.setResponses([record, record, record]);

		await session.prompt("One.");
		await session.setModel(models.other);
		await session.prompt("Two.");
		await session.setModel(models.claude);
		await session.prompt("Three.");

		assert.deepEqual(declared, Array(3).fill(["probe", SEND_USER_MESSAGE]));
		// One system message, the initial one: no tool was added or removed along the way.
		const systemEntries = session.sessionManager
			.getBranch()
			.filter((entry) => entry.type === "message" && entry.message.role === "system");
		assert.equal(systemEntries.length, 1);
		assert.deepEqual(errors, []);
	} finally {
		close();
	}
});

test("before the first reply the tool follows the selected model", { skip: SKIP_WITHOUT_HOST }, async () => {
	const { session, models, errors, close } = await startSession({ mode: "tui" });
	try {
		assert.ok(models.claude && models.other);
		assert.deepEqual(session.getActiveToolNames(), ["probe", SEND_USER_MESSAGE]);
		await session.setModel(models.other);
		assert.deepEqual(session.getActiveToolNames(), ["probe"]);
		assert.ok(!session.systemPrompt.includes(SEND_USER_MESSAGE));
		await session.setModel(models.claude);
		assert.deepEqual(session.getActiveToolNames(), ["probe", SEND_USER_MESSAGE]);
		assert.deepEqual(errors, []);
	} finally {
		close();
	}
});

test("a conversation that Claude replied in without the tool does not get it later", { skip: SKIP_WITHOUT_HOST }, async () => {
	const { fauxAssistantMessage, getCurrentTools } = await import("@earendil-works/pi-ai");
	// The conversation starts where the tool is hidden, as a session from before the install would.
	const first = await startSession({ mode: "print" });
	first.faux.setResponses([fauxAssistantMessage("Done.")]);
	await first.session.prompt("One.");
	first.session.dispose();

	const reopen = { sessionManager: first.session.sessionManager, dir: first.dir };
	const { session, faux, models, errors, close } = await startSession({ mode: "tui", reopen });
	try {
		assert.ok(models.claude && models.other);
		assert.deepEqual(session.getActiveToolNames(), ["probe"]);
		await session.setModel(models.other);
		await session.setModel(models.claude);
		let declared: string[] = [];
		faux.setResponses([
			(context) => {
				declared = getCurrentTools(context.messages).map((tool) => tool.name);
				return fauxAssistantMessage("Done.");
			},
		]);
		await session.prompt("Two.");
		assert.deepEqual(declared, ["probe"]);
		const systemEntries = session.sessionManager
			.getBranch()
			.filter((entry) => entry.type === "message" && entry.message.role === "system");
		assert.equal(systemEntries.length, 1, "the prompt and the tools of the conversation are unchanged");
		assert.deepEqual(errors, []);
	} finally {
		close();
	}
});

test("a conversation with another model gets the tool when Claude is selected for the first time", { skip: SKIP_WITHOUT_HOST }, async () => {
	const { fauxAssistantMessage } = await import("@earendil-works/pi-ai");
	const { session, faux, models, errors, close } = await startSession({ mode: "tui", model: "other" });
	try {
		assert.ok(models.claude && models.other);
		faux.setResponses([fauxAssistantMessage("Done.")]);
		await session.prompt("One.");
		assert.deepEqual(session.getActiveToolNames(), ["probe"]);
		await session.setModel(models.claude);
		assert.deepEqual(session.getActiveToolNames(), ["probe", SEND_USER_MESSAGE]);
		assert.deepEqual(errors, []);
	} finally {
		close();
	}
});

test("pi keeps the tool away from the model outside the terminal UI and for other models", { skip: SKIP_WITHOUT_HOST }, async () => {
	for (const options of [{ mode: "print" as const }, { mode: "tui" as const, model: "other" as const }]) {
		const { session, errors, close } = await startSession(options);
		try {
			assert.deepEqual(session.getActiveToolNames(), ["probe"], JSON.stringify(options));
			assert.ok(!session.systemPrompt.includes(SEND_USER_MESSAGE));
			// Registered all the same, so that earlier calls in a transcript keep their rendering.
			assert.ok(session.getToolDefinition(SEND_USER_MESSAGE)?.renderCall);
			assert.deepEqual(errors, []);
		} finally {
			close();
		}
	}
});

test("an excluded tool stays excluded", { skip: SKIP_WITHOUT_HOST }, async () => {
	const { session, models, errors, close } = await startSession({ mode: "tui", excludeTools: [SEND_USER_MESSAGE] });
	try {
		assert.ok(models.claude && models.other);
		await session.setModel(models.other);
		await session.setModel(models.claude);
		assert.deepEqual(session.getActiveToolNames(), ["probe"]);
		assert.deepEqual(errors, []);
	} finally {
		close();
	}
});
