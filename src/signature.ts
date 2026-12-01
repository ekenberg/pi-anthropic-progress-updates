/**
 * Reads the block kind from the signature of an Anthropic `thinking` block.
 *
 * The API returns two kinds of `thinking` block. One holds a summary of the model's reasoning.
 * The other holds a summary of a progress update: text the model wrote for the user before a
 * tool call (https://platform.claude.com/docs/en/build-with-claude/thinking#progress-updates).
 * With `thinking.display: "summarized"` the text does not tell the two apart. The signature does.
 *
 * A signature is a base64 protobuf message:
 *
 *   signature { 1: version, 2: envelope, ... }
 *   envelope  { 1: header, 2..5: nonce, key data and ciphertext }
 *   header    { ..., 8: block kind }
 *
 * The header is not encrypted. Its field 8 is `thinking` for reasoning and `narration` for a
 * progress update. Both envelope versions seen so far (2 and 4) use field 8 for it, so the
 * version is not checked. Anthropic does not document this layout: everything here treats a
 * signature it cannot read as "kind unknown" and never throws. Other clients read the same
 * field, for example oh-my-pi (commit 50ec66f).
 */

import { Buffer } from "node:buffer";

/** The block kind Anthropic gives a progress update. */
export const PROGRESS_UPDATE_KIND = "narration";

const SIGNATURE_ENVELOPE_FIELD = 2;
const ENVELOPE_HEADER_FIELD = 1;
const HEADER_KIND_FIELD = 8;

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
/** A plausible kind name. Anything else in field 8 means the layout is not the one described above. */
const KIND_NAME = /^[a-z][a-z0-9_]{0,31}$/;

const WIRE_VARINT = 0;
const WIRE_FIXED64 = 1;
const WIRE_LENGTH_DELIMITED = 2;
const WIRE_FIXED32 = 5;
/** A protobuf varint is at most 10 bytes long. */
const MAX_VARINT_BYTES = 10;

/** Offset after the varint that starts at `offset`, or undefined when it runs past the buffer or is too long. */
function varintEnd(bytes: Uint8Array, offset: number): number | undefined {
	const limit = Math.min(bytes.length, offset + MAX_VARINT_BYTES);
	for (let index = offset; index < limit; index++) {
		if ((bytes[index] & 0x80) === 0) return index + 1;
	}
	return undefined;
}

/** Reads a varint used as a field tag or a length. Values outside the safe integer range are rejected. */
function readVarint(bytes: Uint8Array, offset: number): { value: number; end: number } | undefined {
	const end = varintEnd(bytes, offset);
	if (end === undefined) return undefined;
	let value = 0;
	let scale = 1;
	for (let index = offset; index < end; index++) {
		value += (bytes[index] & 0x7f) * scale;
		scale *= 128;
	}
	return Number.isSafeInteger(value) ? { value, end } : undefined;
}

/**
 * Returns the first length-delimited field numbered `wanted` in a protobuf message.
 * Walks the whole message: a message that is malformed anywhere yields undefined.
 */
export function lengthDelimitedField(message: Uint8Array, wanted: number): Uint8Array | undefined {
	let found: Uint8Array | undefined;
	let offset = 0;
	while (offset < message.length) {
		const tag = readVarint(message, offset);
		if (!tag) return undefined;
		const field = Math.floor(tag.value / 8);
		if (field === 0) return undefined;
		offset = tag.end;

		switch (tag.value % 8) {
			case WIRE_VARINT: {
				const end = varintEnd(message, offset);
				if (end === undefined) return undefined;
				offset = end;
				break;
			}
			case WIRE_FIXED64:
				offset += 8;
				break;
			case WIRE_FIXED32:
				offset += 4;
				break;
			case WIRE_LENGTH_DELIMITED: {
				const length = readVarint(message, offset);
				if (!length) return undefined;
				const end = length.end + length.value;
				if (end > message.length) return undefined;
				if (field === wanted) found ??= message.subarray(length.end, end);
				offset = end;
				break;
			}
			default:
				// Groups (wire types 3 and 4) and the unassigned types 6 and 7 do not occur in signatures.
				return undefined;
		}
		if (offset > message.length) return undefined;
	}
	return found;
}

/**
 * The block kind named in an Anthropic thinking signature, such as `thinking` or `narration`.
 * Undefined when `signature` is not a readable Anthropic signature.
 */
export function signatureBlockKind(signature: unknown): string | undefined {
	if (typeof signature !== "string" || !BASE64.test(signature)) return undefined;
	const envelope = lengthDelimitedField(Buffer.from(signature, "base64"), SIGNATURE_ENVELOPE_FIELD);
	const header = envelope && lengthDelimitedField(envelope, ENVELOPE_HEADER_FIELD);
	const kind = header && lengthDelimitedField(header, HEADER_KIND_FIELD);
	if (!kind) return undefined;
	const name = Buffer.from(kind).toString("latin1");
	return KIND_NAME.test(name) ? name : undefined;
}

/** Whether the signature marks its thinking block as a progress update. */
export function isProgressUpdateSignature(signature: unknown): boolean {
	return signatureBlockKind(signature) === PROGRESS_UPDATE_KIND;
}
