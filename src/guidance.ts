/**
 * The text that tells the model when to use `send_user_message`.
 *
 * Why the tool exists: on current Claude models, text written in a reply that also calls a tool
 * can come back from the API as a one- or two-sentence summary. The original text is never sent
 * to the client, so no client can show it. Text in a tool argument is not summarized.
 */

export const SEND_USER_MESSAGE = "send_user_message";

/** What the model gets back. It has to be short: the model already knows the message. */
export const CONFIRMATION = "Shown to the user in full.";

export const DESCRIPTION = [
	"Shows the user a Markdown message in full, exactly as written.",
	"Text that you write in a reply that also calls tools may reach the user only as a summary of one or two sentences, without its lists, commands and code.",
	`A message sent with ${SEND_USER_MESSAGE} always arrives complete.`,
	"Use it when the user must read the text in full or act on it: instructions, commands to run, lists, findings, or the answer to a question they asked.",
	"Call it in the same reply as the tool calls that follow, and before them.",
	"Do not use it for short progress notes or for the final reply of a turn: write those as normal text.",
].join(" ");

export const PROMPT_SNIPPET = "Show the user a message in full when the same reply also calls other tools";

/** Pi adds these to the system prompt rules without a tool name prefix, so each one names the tool. */
export const PROMPT_GUIDELINES: readonly string[] = [
	`Text you write in a reply that also calls a tool may reach the user only as a one- or two-sentence summary: lists, commands, code and exact wording can be lost. If the user must read such text in full or act on it (instructions, commands to run, findings, an answer to their question), send it with ${SEND_USER_MESSAGE} in the same reply, before the other tool calls.`,
	`Before a tool that waits for the user, such as a question dialog, first send every explanation or instruction the user needs with ${SEND_USER_MESSAGE}: the user must be able to read it before answering.`,
	`Do not use ${SEND_USER_MESSAGE} for short progress notes or for the final reply of a turn (a reply without tool calls). Write those as normal text: a final reply always arrives in full.`,
];

export const MESSAGE_PARAMETER_DESCRIPTION = "The message in Markdown, written as you would write a normal reply.";

/** The trimmed message from tool arguments, which are partial while the call streams. Empty when absent. */
export function messageOf(args: unknown): string {
	const message = (args as { message?: unknown } | null | undefined)?.message;
	return typeof message === "string" ? message.trim() : "";
}
