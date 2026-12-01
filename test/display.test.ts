import assert from "node:assert/strict";
import { test } from "node:test";
import { plain, SKIP_WITHOUT_HOST } from "./helpers.ts";

const theme = { fg: (_color: string, text: string) => text };
const style = { outputPad: 1, codeBlockIndent: "  " } as const;

test("draws a progress update as reply text with the summary label below", { skip: SKIP_WITHOUT_HOST }, async () => {
	const { initTheme } = await import("@earendil-works/pi-coding-agent");
	const { renderProgressUpdate, SUMMARY_LABEL } = await import("../src/display.ts");
	initTheme("dark");

	const text = "The build passed.\n\n- run `make test`\n- then **deploy**\n";
	const view = renderProgressUpdate({ text }, style, theme);
	assert.ok(view);
	assert.deepEqual(plain(view.render(60)), [
		" The build passed.",
		"",
		" - run make test",
		" - then deploy",
		` ${SUMMARY_LABEL}`,
	]);
});

test("applies the output padding setting", { skip: SKIP_WITHOUT_HOST }, async () => {
	const { initTheme } = await import("@earendil-works/pi-coding-agent");
	const { renderProgressUpdate, SUMMARY_LABEL } = await import("../src/display.ts");
	initTheme("dark");

	const view = renderProgressUpdate({ text: "Checking the log." }, { ...style, outputPad: 0 }, theme);
	assert.deepEqual(plain(view?.render(60) ?? []), ["Checking the log.", SUMMARY_LABEL]);
});

test("draws nothing for an entry without text", { skip: SKIP_WITHOUT_HOST }, async () => {
	const { renderProgressUpdate } = await import("../src/display.ts");
	for (const data of [undefined, null, {}, { text: "" }, { text: "  \n" }, { text: 4 }, "text"]) {
		assert.equal(renderProgressUpdate(data, style, theme), undefined, JSON.stringify(data));
	}
});

test("indents code blocks as the markdown.codeBlockIndent setting says", { skip: SKIP_WITHOUT_HOST }, async () => {
	const { initTheme } = await import("@earendil-works/pi-coding-agent");
	const { renderProgressUpdate } = await import("../src/display.ts");
	initTheme("dark");

	const view = renderProgressUpdate({ text: "```sh\nmake\n```" }, { outputPad: 1, codeBlockIndent: "" }, theme);
	assert.deepEqual(plain(view?.render(60) ?? []).slice(0, 3), [" ```sh", " make", " ```"]);
});

test("reads the style from pi's settings and keeps the last one when pi's runtime is stale", { skip: SKIP_WITHOUT_HOST }, async () => {
	const { createReplyStyleReader } = await import("../src/reply-style.ts");
	let settings: unknown = {};
	const read = createReplyStyleReader({
		getSettings: () => {
			if (settings === "stale") throw new Error("This extension ctx is stale");
			return settings as never;
		},
	});
	assert.deepEqual(read(), { outputPad: 1, codeBlockIndent: "  " }, "pi's defaults");
	settings = { outputPad: 0, markdown: { codeBlockIndent: "    " } };
	assert.deepEqual(read(), { outputPad: 0, codeBlockIndent: "    " });
	settings = "stale";
	assert.deepEqual(read(), { outputPad: 0, codeBlockIndent: "    " });
	settings = { outputPad: 2 };
	assert.deepEqual(read(), { outputPad: 1, codeBlockIndent: "  " }, "like pi, every padding other than 0 is 1");
});
