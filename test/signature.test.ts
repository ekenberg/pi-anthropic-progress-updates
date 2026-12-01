import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { test } from "node:test";
import { isProgressUpdateSignature, lengthDelimitedField, signatureBlockKind } from "../src/signature.ts";
import { bytesField, envelope, header, signature, signatureBytes, varint, varintField } from "./helpers.ts";

test("reads the block kind from a signature", () => {
	assert.equal(signatureBlockKind(signature("thinking")), "thinking");
	assert.equal(signatureBlockKind(signature("narration")), "narration");
});

test("only the kind narration is a progress update", () => {
	assert.equal(isProgressUpdateSignature(signature("narration")), true);
	assert.equal(isProgressUpdateSignature(signature("thinking")), false);
	assert.equal(isProgressUpdateSignature(signature("narration_v2")), false);
	assert.equal(isProgressUpdateSignature(signature("Narration")), false);
});

test("reads a long signature: the signature grows with the block", () => {
	const long = signature("narration", 12_000);
	assert.ok(long.length > 13_000);
	assert.equal(isProgressUpdateSignature(long), true);
});

test("accepts a signature without base64 padding", () => {
	const padded = [64, 65, 66].map((length) => signature("narration", length)).find((value) => value.endsWith("="));
	assert.ok(padded, "one of three consecutive lengths needs padding");
	assert.equal(isProgressUpdateSignature(padded.replace(/=+$/, "")), true);
});

test("ignores unknown fields around the ones it reads", () => {
	const richHeader = Buffer.concat([varintField(2, 300), bytesField(4, "other"), header("narration"), varintField(9, 1)]);
	const richEnvelope = Buffer.concat([varintField(9, 7), envelope(richHeader)]);
	// A fixed64 and a fixed32 field at the top level.
	const fixed = Buffer.concat([varint(6 * 8 + 1), Buffer.alloc(8), varint(7 * 8 + 5), Buffer.alloc(4)]);
	const bytes = Buffer.concat([fixed, signatureBytes(richEnvelope)]);
	assert.equal(signatureBlockKind(bytes.toString("base64")), "narration");
});

test("a value that is not a signature has no kind", () => {
	for (const value of [undefined, null, 42, {}, "", "   ", "not base64!", "narration", "AAAA", "{\"id\":\"rs_1\"}"]) {
		assert.equal(signatureBlockKind(value), undefined, JSON.stringify(value));
		assert.equal(isProgressUpdateSignature(value), false);
	}
});

test("the word narration outside header field 8 does not count", () => {
	// In the envelope instead of the header.
	const inEnvelope = signatureBytes(Buffer.concat([bytesField(8, "narration"), envelope(header("thinking"))]));
	assert.equal(signatureBlockKind(inEnvelope.toString("base64")), "thinking");
	// In another header field.
	const otherField = Buffer.concat([varintField(1, 20), bytesField(7, "narration")]);
	assert.equal(signatureBlockKind(signatureBytes(envelope(otherField)).toString("base64")), undefined);
	// As raw bytes of the ciphertext.
	const inCiphertext = signatureBytes(Buffer.concat([envelope(header("thinking")), bytesField(5, "narration")]));
	assert.equal(isProgressUpdateSignature(inCiphertext.toString("base64")), false);
});

test("a signature cut inside its envelope has no kind", () => {
	const bytes = Buffer.from(signature("narration"), "base64");
	// The envelope is followed by one two-byte field. Any shorter cut breaks the envelope.
	const envelopeEnd = bytes.length - varintField(3, 1).length;
	for (let length = 1; length < envelopeEnd; length++) {
		const cut = bytes.subarray(0, length).toString("base64");
		assert.equal(signatureBlockKind(cut), undefined, `cut at ${length} of ${bytes.length} bytes`);
	}
	assert.equal(signatureBlockKind(bytes.subarray(0, envelopeEnd).toString("base64")), "narration");
});

test("a malformed message has no kind", () => {
	const good = envelope(header("narration"));
	const cases: Record<string, Buffer> = {
		"field number zero": Buffer.concat([varint(2), varint(1), Buffer.from("x"), signatureBytes(good)]),
		"group wire type": Buffer.concat([signatureBytes(good), varint(4 * 8 + 3)]),
		"length past the end": Buffer.concat([signatureBytes(good), varint(4 * 8 + 2), varint(100)]),
		"varint without an end": Buffer.concat([signatureBytes(good), varint(4 * 8), Buffer.alloc(12, 0xff)]),
		"fixed64 cut short": Buffer.concat([signatureBytes(good), varint(4 * 8 + 1), Buffer.alloc(3)]),
		"kind is not a name": signatureBytes(envelope(Buffer.concat([varintField(1, 20), bytesField(8, "narr ation")]))),
		"kind is empty": signatureBytes(envelope(Buffer.concat([varintField(1, 20), bytesField(8, "")]))),
		"kind is a number field": signatureBytes(envelope(Buffer.concat([varintField(1, 20), varintField(8, 9)]))),
	};
	for (const [name, bytes] of Object.entries(cases)) {
		assert.equal(signatureBlockKind(bytes.toString("base64")), undefined, name);
	}
});

test("lengthDelimitedField returns the first match and rejects a broken tail", () => {
	const message = Buffer.concat([bytesField(3, "first"), bytesField(3, "second"), varintField(1, 5)]);
	assert.equal(Buffer.from(lengthDelimitedField(message, 3) ?? []).toString(), "first");
	assert.equal(lengthDelimitedField(message, 4), undefined);
	assert.equal(lengthDelimitedField(Buffer.concat([message, Buffer.from([0x1a, 0x05, 0x61])]), 3), undefined);
	assert.equal(lengthDelimitedField(Buffer.alloc(0), 3), undefined);
});

test("never throws and finds no kind in random bytes", () => {
	// A small deterministic generator, so that a failure can be reproduced.
	let seed = 0x2f6e2b1;
	const next = () => {
		seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
		return seed;
	};
	for (let round = 0; round < 200_000; round++) {
		const bytes = Buffer.alloc(1 + (next() % 200));
		for (let index = 0; index < bytes.length; index++) bytes[index] = next() >>> 24;
		assert.equal(signatureBlockKind(bytes.toString("base64")), undefined, `round ${round}`);
	}
});

test("never throws on a valid signature with one corrupted byte", () => {
	const good = Buffer.from(signature("narration"), "base64");
	for (let index = 0; index < good.length; index++) {
		for (const value of [0x00, 0x7f, 0x80, 0xff]) {
			const bytes = Buffer.from(good);
			bytes[index] = value;
			const kind = signatureBlockKind(bytes.toString("base64"));
			assert.ok(kind === undefined || /^[a-z][a-z0-9_]*$/.test(kind), `byte ${index} = ${value}`);
		}
	}
});
