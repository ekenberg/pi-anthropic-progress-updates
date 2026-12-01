/**
 * The `send_user_message` tool: the model passes text the user must read in full as a tool
 * argument, and the transcript shows it like a normal reply.
 *
 * Showing a progress update (see display.ts) can only show the API's summary of it. This tool is
 * the way to deliver the full text, and Anthropic recommends it for that purpose:
 * https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5-5#user-facing-progress-updates
 */

import { defineTool, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { type Component, Container, Markdown, Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { type MessageToolExposure, messageToolExposure, type ModelRef } from "./activation.ts";
import {
	CONFIRMATION,
	DESCRIPTION,
	MESSAGE_PARAMETER_DESCRIPTION,
	messageOf,
	PROMPT_GUIDELINES,
	PROMPT_SNIPPET,
	SEND_USER_MESSAGE,
} from "./guidance.ts";
import { createReplyStyleReader, type ReplyStyle, replyMarkdownTheme } from "./reply-style.ts";

const parameters = Type.Object({
	message: Type.String({ description: MESSAGE_PARAMETER_DESCRIPTION }),
});

/** The message drawn like a normal reply. Markdown takes its style at construction, so the view keeps it. */
export class MessageView extends Markdown {
	readonly style: ReplyStyle;

	constructor(style: ReplyStyle) {
		super("", style.outputPad, 0, replyMarkdownTheme(style.codeBlockIndent));
		this.style = style;
	}
}

/** Draws the message, reusing the previous view of the same tool row while the style is unchanged. */
export function renderMessage(args: unknown, style: ReplyStyle, lastComponent?: Component): MessageView {
	const reusable =
		lastComponent instanceof MessageView &&
		lastComponent.style.outputPad === style.outputPad &&
		lastComponent.style.codeBlockIndent === style.codeBlockIndent;
	const view = reusable ? lastComponent : new MessageView(style);
	view.setText(messageOf(args));
	return view;
}

/** The result row: nothing on success, because the message is the whole row. One line when the call failed. */
export function renderResultLine(
	text: string | undefined,
	isError: boolean,
	outputPad: number,
	theme: { fg(color: "error", text: string): string },
): Component {
	if (!isError) return new Container();
	const reason = text?.trim().split("\n")[0] || "error";
	return new Text(theme.fg("error", `${SEND_USER_MESSAGE} failed: ${reason}`), outputPad, 0);
}

export function createSendUserMessageTool(exposure: MessageToolExposure, readStyle: () => ReplyStyle) {
	return defineTool({
		name: SEND_USER_MESSAGE,
		label: "Send user message",
		description: DESCRIPTION,
		promptSnippet: PROMPT_SNIPPET,
		promptGuidelines: [...PROMPT_GUIDELINES],
		parameters,
		// The model calls it directly. A call from another tool (a codemode script) would add no
		// transcript row, so the message would not be shown.
		exposure,
		// No tool box: the message looks like a reply, because it is one.
		renderShell: "self",
		async execute(_toolCallId, params) {
			if (!messageOf(params)) throw new Error("The message is empty. Nothing was shown.");
			return { content: [{ type: "text", text: CONFIRMATION }], details: undefined };
		},
		renderCall(args, _theme, context) {
			// Pi passes the padding; the rest of the style comes from the settings.
			const outputPad = context.outputPad === 0 ? 0 : 1;
			return renderMessage(args, { ...readStyle(), outputPad }, context.lastComponent);
		},
		renderResult(result, _options, theme, context) {
			const text = result.content.find((part) => part.type === "text")?.text;
			return renderResultLine(text, context.isError, context.outputPad, theme);
		},
	});
}

/**
 * Registers the tool and keeps it declared to Claude models in the terminal UI only.
 * See activation.ts for the rule.
 */
export function registerSendUserMessage(pi: ExtensionAPI): void {
	const readStyle = createReplyStyleReader(pi);

	// Registered at load, hidden. The mode and the model are known only at `session_start`, and
	// with another model the tool would otherwise never be registered. Pi needs its renderer to
	// draw earlier calls in a transcript, and it draws a resumed or reloaded transcript before
	// `session_start`.
	let registered: MessageToolExposure = "hidden";
	pi.registerTool(createSendUserMessageTool(registered, readStyle));

	/** Gives the tool the exposure that fits the mode and the model. */
	const expose = (mode: string, model: ModelRef | undefined): MessageToolExposure => {
		const exposure = messageToolExposure(mode, model);
		if (exposure !== registered) {
			// Tools cannot be unregistered. Registering again as "hidden" withdraws the tool; registering
			// as "model-only" activates it like a new tool.
			pi.registerTool(createSendUserMessageTool(exposure, readStyle));
			registered = exposure;
		}
		return exposure;
	};

	pi.on("session_start", (_event, ctx) => {
		expose(ctx.mode, ctx.model);
	});
	pi.on("model_select", (event, ctx) => {
		expose(ctx.mode, event.model);
	});
	pi.on("session_tree", (_event, ctx) => {
		if (expose(ctx.mode, ctx.model) !== "model-only") return;
		// Pi has just restored the tool set of the target branch. A branch recorded while another
		// model was selected lists the tool as removed, so activate it. Adding a tool keeps the
		// rest of the restored tool set as it is. A tool excluded with --tools or --exclude-tools
		// is not registered and stays out.
		const active = pi.getActiveTools();
		const isRegistered = pi.getAllTools().some((tool) => tool.name === SEND_USER_MESSAGE);
		if (isRegistered && !active.includes(SEND_USER_MESSAGE)) pi.setActiveTools([...active, SEND_USER_MESSAGE]);
	});
}
