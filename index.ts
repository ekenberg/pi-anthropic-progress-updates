/**
 * pi-anthropic-progress-updates
 *
 * On current Claude models, text that the model writes before a tool call can come back from the
 * Anthropic API as a signed `thinking` block that holds a short summary ("progress update").
 * Pi draws it as reasoning, so with hidden thinking the user never sees it.
 *
 * This extension does two things about that:
 *
 * 1. It shows each progress update in the transcript as reply text (src/display.ts).
 * 2. It gives Claude a `send_user_message` tool for text the user must read in full, because the
 *    summary is all that any client receives of a progress update (src/send-user-message.ts).
 *
 * The display part changes nothing that the model sees: no request, no stored message. The
 * tool is declared to the model like any other tool, with its description and usage rules.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerProgressUpdateDisplay } from "./src/display.ts";
import { registerSendUserMessage } from "./src/send-user-message.ts";

export default function (pi: ExtensionAPI): void {
	registerProgressUpdateDisplay(pi);
	registerSendUserMessage(pi);
}
