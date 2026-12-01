import assert from "node:assert/strict";
import { test } from "node:test";
import { CONFIRMATION, DESCRIPTION, PROMPT_GUIDELINES, SEND_USER_MESSAGE } from "../src/guidance.ts";
import { plain, SKIP_WITHOUT_HOST } from "./helpers.ts";

const theme = { fg: (_color: string, text: string) => text };

async function load() {
	const { initTheme } = await import("@earendil-works/pi-coding-agent");
	initTheme("dark");
	return import("../src/send-user-message.ts");
}

test("the tool definition carries the guidance and is declared to the model only", { skip: SKIP_WITHOUT_HOST }, async () => {
	const { createSendUserMessageTool } = await load();
	const tool = createSendUserMessageTool("model-only");
	assert.equal(tool.name, SEND_USER_MESSAGE);
	assert.equal(tool.description, DESCRIPTION);
	assert.deepEqual(tool.promptGuidelines, [...PROMPT_GUIDELINES]);
	assert.equal(tool.exposure, "model-only");
	assert.equal(tool.renderShell, "self");
	assert.deepEqual(tool.parameters.required, ["message"]);
	assert.equal(createSendUserMessageTool("hidden").exposure, "hidden");
});

test("execute confirms a message and rejects an empty one", { skip: SKIP_WITHOUT_HOST }, async () => {
	const { createSendUserMessageTool } = await load();
	const execute = createSendUserMessageTool("model-only").execute as (id: string, params: unknown) => Promise<unknown>;
	assert.deepEqual(await execute("call-1", { message: "Unplug the device." }), {
		content: [{ type: "text", text: CONFIRMATION }],
		details: undefined,
	});
	await assert.rejects(execute("call-2", { message: "  \n" }), /empty/);
});

test("draws the message like a reply, also while its arguments stream in", { skip: SKIP_WITHOUT_HOST }, async () => {
	const { renderMessage } = await load();

	const empty = renderMessage({}, 1);
	assert.deepEqual(plain(empty.render(60)), []);

	const partial = renderMessage({ message: "1. Stop the capt" }, 1, empty);
	assert.equal(partial, empty, "the view of a tool row is reused");
	assert.deepEqual(plain(partial.render(60)), [" 1. Stop the capt"]);

	const message = "1. Stop the capture\n2. Unplug the **Button**\n\n```sh\nsudo pkill -x dumpcap\n```";
	const complete = renderMessage({ message }, 1, partial);
	assert.deepEqual(plain(complete.render(60)), [
		" 1. Stop the capture",
		" 2. Unplug the Button",
		"",
		" ```sh",
		"   sudo pkill -x dumpcap",
		" ```",
	]);
});

test("a changed output padding gets a new view", { skip: SKIP_WITHOUT_HOST }, async () => {
	const { renderMessage } = await load();
	const padded = renderMessage({ message: "Done." }, 1);
	const flush = renderMessage({ message: "Done." }, 0, padded);
	assert.notEqual(flush, padded);
	assert.deepEqual(plain(flush.render(60)), ["Done."]);
});

test("the result row is empty on success and one line on error", { skip: SKIP_WITHOUT_HOST }, async () => {
	const { renderResultLine } = await load();
	assert.deepEqual(renderResultLine(CONFIRMATION, false, 1, theme).render(60), []);
	const failed = renderResultLine("The message is empty. Nothing was shown.\nmore", true, 1, theme);
	assert.deepEqual(plain(failed.render(80)), [` ${SEND_USER_MESSAGE} failed: The message is empty. Nothing was shown.`]);
	assert.deepEqual(plain(renderResultLine(undefined, true, 0, theme).render(80)), [`${SEND_USER_MESSAGE} failed: error`]);
});
