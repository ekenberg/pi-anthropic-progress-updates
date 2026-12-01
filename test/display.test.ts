import assert from "node:assert/strict";
import { test } from "node:test";
import { plain, SKIP_WITHOUT_HOST } from "./helpers.ts";

const theme = { fg: (_color: string, text: string) => text };

test("draws a progress update as reply text with the summary label below", { skip: SKIP_WITHOUT_HOST }, async () => {
	const { initTheme } = await import("@earendil-works/pi-coding-agent");
	const { renderProgressUpdate, SUMMARY_LABEL } = await import("../src/display.ts");
	initTheme("dark");

	const text = "The build passed.\n\n- run `make test`\n- then **deploy**\n";
	const view = renderProgressUpdate({ text }, 1, theme);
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

	const view = renderProgressUpdate({ text: "Checking the log." }, 0, theme);
	assert.deepEqual(plain(view?.render(60) ?? []), ["Checking the log.", SUMMARY_LABEL]);
});

test("draws nothing for an entry without text", { skip: SKIP_WITHOUT_HOST }, async () => {
	const { renderProgressUpdate } = await import("../src/display.ts");
	for (const data of [undefined, null, {}, { text: "" }, { text: "  \n" }, { text: 4 }, "text"]) {
		assert.equal(renderProgressUpdate(data, 1, theme), undefined, JSON.stringify(data));
	}
});
