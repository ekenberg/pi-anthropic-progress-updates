/**
 * Decides when the model should have the `send_user_message` tool.
 *
 * The tool is for Claude models in the interactive terminal UI. Other models do not summarize
 * text before tool calls. Other modes (print, JSON, RPC, and with them subagent children) have
 * no terminal transcript where this extension could show the message.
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

/**
 * The exposure the tool should have. It is always registered, so that its earlier calls in a
 * transcript keep their rendering, but only Claude in the terminal UI gets to see it.
 */
export function messageToolExposure(mode: string, model: ModelRef | undefined): MessageToolExposure {
	return mode === "tui" && isClaudeModel(model) ? "model-only" : "hidden";
}
