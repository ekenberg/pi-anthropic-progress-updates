/**
 * Decides when the model should have the `send_user_message` tool.
 *
 * The tool is for Claude models in the interactive terminal UI. Other models do not summarize
 * text before tool calls. Other modes (print, JSON, RPC, and with them subagent children) have
 * no terminal transcript where this extension could show the message.
 *
 * A second rule protects the prompt cache. The tool list and the system prompt are the start
 * of every request, so a conversation that gains or loses a tool is sent to a Claude model as
 * a new prefix, and the provider's cache of the whole conversation is written again (measured
 * on pi 1.7.0 with Fable 5.2 and Opus 5.5). The tool therefore joins a conversation only while
 * no Claude model has replied in it, and it is never withdrawn from a conversation that has it.
 */

export interface ModelRef {
	provider?: string;
	id?: string;
}

/** How pi exposes the tool: declared to the model, or registered but unreachable. */
export type MessageToolExposure = "model-only" | "hidden";

/**
 * Whether `model` is a Claude model. Claude is served by Anthropic and by other providers
 * (Bedrock, Vertex, OpenRouter, Copilot), where the model id still contains "claude".
 */
export function isClaudeModel(model: ModelRef | undefined): boolean {
	if (!model) return false;
	return model.provider === "anthropic" || /claude/i.test(model.id ?? "");
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

/** The message of a session entry that holds one with the given role. */
function messageOfEntry(entry: unknown, role: string): Record<string, unknown> | undefined {
	if (!isRecord(entry) || entry.type !== "message" || !isRecord(entry.message)) return undefined;
	return entry.message.role === role ? entry.message : undefined;
}

function namesTool(tools: unknown, name: string): boolean {
	return Array.isArray(tools) && tools.some((tool) => isRecord(tool) && tool.name === name);
}

/**
 * Whether the transcript of a session branch declares the tool to the model at its end.
 * Pi records the tool set in system messages: the first one lists the initial tools, later
 * ones list the tools added and removed since. This replays them the way pi does.
 */
export function branchDeclaresTool(branch: readonly unknown[], name: string): boolean {
	let declared = false;
	for (const entry of branch) {
		const system = messageOfEntry(entry, "system");
		if (!system) continue;
		if (namesTool(system.toolsRemoved, name)) declared = false;
		if (namesTool(system.toolsAdded, name)) declared = true;
	}
	return declared;
}

/** Whether a Claude model has replied on the branch, so that a provider may hold a cache of it. */
export function branchHasClaudeReply(branch: readonly unknown[]): boolean {
	return branch.some((entry) => {
		const reply = messageOfEntry(entry, "assistant");
		if (!reply) return false;
		const provider = typeof reply.provider === "string" ? reply.provider : undefined;
		const id = typeof reply.model === "string" ? reply.model : undefined;
		return isClaudeModel({ provider, id });
	});
}

/**
 * The exposure the tool should have for the conversation on `branch`.
 *
 * - Outside the terminal UI: hidden.
 * - The conversation already has the tool: declared, whatever model is selected now.
 * - A Claude model is selected and none has replied yet: declared. Joining costs nothing here.
 * - Otherwise hidden: another model, or a conversation with Claude replies that never had the
 *   tool, such as a session from before the extension was installed.
 */
export function messageToolExposure(
	mode: string,
	model: ModelRef | undefined,
	branch: readonly unknown[],
	name: string,
): MessageToolExposure {
	if (mode !== "tui") return "hidden";
	if (branchDeclaresTool(branch, name)) return "model-only";
	return isClaudeModel(model) && !branchHasClaudeReply(branch) ? "model-only" : "hidden";
}
