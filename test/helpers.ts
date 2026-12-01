/** Test helpers: synthetic Anthropic signatures and access to the installed pi. */

import { Buffer } from "node:buffer";
import { findHostDir } from "../scripts/host.mjs";

/** False when pi is not installed; tests that need pi's packages skip then. */
export const hostAvailable: boolean = findHostDir() !== undefined;
// A green run must not hide that most tests were skipped: REQUIRE_PI_HOST=1 turns the skip into a failure.
if (!hostAvailable && process.env.REQUIRE_PI_HOST) throw new Error("REQUIRE_PI_HOST is set, but pi was not found");
export const SKIP_WITHOUT_HOST = hostAvailable ? false : "pi is not installed on this machine";

export function varint(value: number): Buffer {
	const bytes: number[] = [];
	let rest = value;
	while (rest >= 128) {
		bytes.push((rest % 128) | 0x80);
		rest = Math.floor(rest / 128);
	}
	bytes.push(rest);
	return Buffer.from(bytes);
}

export function varintField(field: number, value: number): Buffer {
	return Buffer.concat([varint(field * 8), varint(value)]);
}

export function bytesField(field: number, payload: Uint8Array | string): Buffer {
	const bytes = Buffer.from(payload);
	return Buffer.concat([varint(field * 8 + 2), varint(bytes.length), bytes]);
}

/** A header as observed in real signatures: three small numbers, then the kind in field 8. */
export function header(kind: string): Buffer {
	return Buffer.concat([varintField(1, 20), varintField(3, 2), varintField(7, 1), bytesField(8, kind)]);
}

export function envelope(headerBytes: Uint8Array, ciphertextLength = 64): Buffer {
	return Buffer.concat([
		bytesField(1, headerBytes),
		bytesField(2, Buffer.alloc(12, 0xa1)),
		bytesField(3, Buffer.alloc(12, 0xb2)),
		bytesField(4, Buffer.alloc(48, 0xc3)),
		bytesField(5, Buffer.alloc(ciphertextLength, 0xd4)),
	]);
}

export function signatureBytes(envelopeBytes: Uint8Array): Buffer {
	return Buffer.concat([varintField(1, 4), bytesField(2, envelopeBytes), varintField(3, 1)]);
}

/** A complete synthetic signature with the layout of a real one. It holds no real content. */
export function signature(kind: string, ciphertextLength = 64): string {
	return signatureBytes(envelope(header(kind), ciphertextLength)).toString("base64");
}

export function thinkingBlock(thinking: string, kind: string): Record<string, unknown> {
	return { type: "thinking", thinking, thinkingSignature: signature(kind) };
}

const SGR = /\x1b\[[0-9;]*m/g;
const HYPERLINK = /\x1b\]8;;[^\x07\x1b]*(\x07|\x1b\\)/g;

/** Removes terminal styling, so that tests compare what the user reads. */
export function plain(lines: readonly string[]): string[] {
	return lines.map((line) => line.replace(SGR, "").replace(HYPERLINK, "").trimEnd());
}
