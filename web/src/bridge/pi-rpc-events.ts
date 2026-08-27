import type { AgentEvent } from "./agent-contract";

export type PiRpcLineResult =
  | { kind: "event"; event: AgentEvent }
  | {
      kind: "ignored";
      reason:
        | "malformed_json"
        | "unknown_event"
        | "unsupported_message_update"
        | "command_response";
    };

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function toolOutput(value: unknown): string {
  if (typeof value === "string") return value;

  if (isRecord(value) && Array.isArray(value.content)) {
    const text = value.content
      .filter(isRecord)
      .map((item) => item.text)
      .filter((item): item is string => typeof item === "string")
      .join("\n");
    if (text) return text;
  }

  try {
    return JSON.stringify(value) ?? "";
  } catch {
    return "[unserializable tool output]";
  }
}

function eventResult(event: AgentEvent): PiRpcLineResult {
  return { kind: "event", event };
}

function ignored(
  reason: Extract<PiRpcLineResult, { kind: "ignored" }>["reason"],
): PiRpcLineResult {
  return { kind: "ignored", reason };
}

export function parsePiRpcLine(
  line: string,
  fallbackSessionId: string,
): PiRpcLineResult {
  let value: unknown;
  try {
    value = JSON.parse(line) as unknown;
  } catch {
    return ignored("malformed_json");
  }

  if (!isRecord(value) || typeof value.type !== "string") {
    return ignored("unknown_event");
  }

  switch (value.type) {
    case "session": {
      const sessionId = stringValue(value.id);
      return sessionId
        ? eventResult({ type: "session_ready", sessionId })
        : ignored("unknown_event");
    }
    case "agent_start":
      return eventResult({ type: "agent_start", sessionId: fallbackSessionId });
    case "message_update": {
      if (!isRecord(value.assistantMessageEvent)) {
        return ignored("unsupported_message_update");
      }

      if (
        value.assistantMessageEvent.type !== "text_delta" &&
        value.assistantMessageEvent.type !== "thinking_delta"
      ) {
        return ignored("unsupported_message_update");
      }

      const delta =
        typeof value.assistantMessageEvent.delta === "string"
          ? value.assistantMessageEvent.delta
          : null;
      return delta === null
        ? ignored("unsupported_message_update")
        : eventResult({
            type:
              value.assistantMessageEvent.type === "thinking_delta"
                ? "thinking_delta"
                : "text_delta",
            sessionId: fallbackSessionId,
            delta,
          });
    }
    case "tool_execution_start": {
      const toolCallId = stringValue(value.toolCallId);
      const toolName = stringValue(value.toolName);
      return toolCallId && toolName
        ? eventResult({
            type: "tool_start",
            sessionId: fallbackSessionId,
            toolCallId,
            toolName,
          })
        : ignored("unknown_event");
    }
    case "tool_execution_update": {
      const toolCallId = stringValue(value.toolCallId);
      const toolName = stringValue(value.toolName);
      return toolCallId && toolName
        ? eventResult({
            type: "tool_update",
            sessionId: fallbackSessionId,
            toolCallId,
            toolName,
            output: toolOutput(value.partialResult),
          })
        : ignored("unknown_event");
    }
    case "tool_execution_end": {
      const toolCallId = stringValue(value.toolCallId);
      const toolName = stringValue(value.toolName);
      return toolCallId && toolName && typeof value.isError === "boolean"
        ? eventResult({
            type: "tool_end",
            sessionId: fallbackSessionId,
            toolCallId,
            toolName,
            output: toolOutput(value.result),
            isError: value.isError,
          })
        : ignored("unknown_event");
    }
    case "agent_end":
      return eventResult({ type: "agent_end", sessionId: fallbackSessionId });
    case "response":
      return ignored("command_response");
    default:
      return ignored("unknown_event");
  }
}
