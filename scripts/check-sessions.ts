/**
 * Counts progress updates in pi session files. Reads only; prints model names and counts only.
 *
 *   node scripts/check-sessions.ts [sessions directory]
 *
 * The directory defaults to ~/.pi/agent/sessions. Use it to see how often the API turned text
 * before a tool call into a progress update, and to check that the signature layout this
 * extension reads is still the one the API sends: every signature should have a kind.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { PROGRESS_UPDATE_KIND, signatureBlockKind } from "../src/signature.ts";

interface ModelCounts {
	/** Assistant messages with at least one signed thinking block. */
	messages: number;
	/** Thinking blocks per signature kind; "unreadable" for a signature without a readable kind. */
	kinds: Map<string, number>;
	/** Messages with a progress update that also hold a text block. */
	updatesWithText: number;
	/** Messages with a progress update and no text block: the user saw no reply text. */
	updatesWithoutText: number;
}

/** Every .jsonl file under `dir`. Besides sessions, this includes the transcripts that subagents leave there. */
function sessionFiles(dir: string): string[] {
	return readdirSync(dir, { recursive: true, encoding: "utf8" })
		.filter((name) => name.endsWith(".jsonl"))
		.map((name) => join(dir, name));
}

/** The pi APIs that return Anthropic signatures. Other providers' signatures have no kind and are not counted. */
const ANTHROPIC_APIS = new Set(["anthropic-messages", "bedrock-converse-stream"]);

function count(files: string[]): Map<string, ModelCounts> {
	const byModel = new Map<string, ModelCounts>();
	for (const file of files) {
		for (const line of readFileSync(file, "utf8").split("\n")) {
			// Cheap filter: only lines with a signed thinking block are parsed.
			if (!line.includes('"thinkingSignature"')) continue;
			let message: { role?: string; model?: string; api?: string; content?: unknown };
			try {
				message = JSON.parse(line).message ?? {};
			} catch {
				continue;
			}
			if (message.role !== "assistant" || !ANTHROPIC_APIS.has(message.api ?? "")) continue;
			if (!Array.isArray(message.content)) continue;

			const kinds = message.content
				.filter((block) => block?.type === "thinking" && !block.redacted && block.thinkingSignature)
				.map((block) => signatureBlockKind(block.thinkingSignature) ?? "unreadable");
			if (kinds.length === 0) continue;

			const model = message.model ?? "unknown";
			const counts: ModelCounts = byModel.get(model) ?? {
				messages: 0,
				kinds: new Map(),
				updatesWithText: 0,
				updatesWithoutText: 0,
			};
			byModel.set(model, counts);
			counts.messages++;
			for (const kind of kinds) counts.kinds.set(kind, (counts.kinds.get(kind) ?? 0) + 1);
			if (kinds.includes(PROGRESS_UPDATE_KIND)) {
				const hasText = message.content.some((block) => block?.type === "text" && block.text?.trim());
				if (hasText) counts.updatesWithText++;
				else counts.updatesWithoutText++;
			}
		}
	}
	return byModel;
}

const dir = process.argv[2] ?? join(homedir(), ".pi", "agent", "sessions");
if (!existsSync(dir)) {
	console.error(`No such directory: ${dir}`);
	process.exit(1);
}
const files = sessionFiles(dir);
const byModel = count(files);

console.log(`${files.length} .jsonl files in ${dir}\n`);
for (const [model, counts] of [...byModel].sort(([a], [b]) => a.localeCompare(b))) {
	const kinds = [...counts.kinds]
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([kind, n]) => `${kind} ${n}`)
		.join(", ");
	console.log(model);
	console.log(`  messages with signed thinking:        ${counts.messages}`);
	console.log(`  thinking blocks by kind:              ${kinds}`);
	console.log(`  messages with a progress update:      ${counts.updatesWithText + counts.updatesWithoutText}`);
	console.log(`    of those without any reply text:    ${counts.updatesWithoutText}`);
}
