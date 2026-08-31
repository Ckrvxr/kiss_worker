import type {
  AgentEvent,
  SessionAttentionState,
  SessionExecutionState,
  SessionId,
  SessionLiveTurn,
  SessionSummary,
  SessionTimelineItem,
  SessionToolCall,
  TurnId,
} from "@kiss-worker/protocol";

import type { EventBroadcaster } from "./event-broadcaster.js";
import type {
  SessionRuntimeRecord,
  SessionStateStore,
} from "./storage-ports.js";

const now = () => new Date().toISOString();

function defaultRuntime(sessionId: SessionId): SessionRuntimeRecord {
  return {
    sessionId,
    executionState: "idle",
    attentionState: "none",
    activeTurnId: null,
    liveTurn: null,
    updatedAt: now(),
  };
}

function createLiveTurn(
  turnId: string,
  prompt: string,
  status: SessionLiveTurn["status"] = "running",
): SessionLiveTurn {
  return {
    turnId: turnId as SessionLiveTurn["turnId"],
    prompt,
    status,
    content: "",
    thinking: "",
    tools: [],
    timeline: [],
  };
}

function interruptedLiveTurn(
  liveTurn: SessionLiveTurn | null,
): SessionLiveTurn | null {
  if (!liveTurn) return liveTurn;
  const next = { ...liveTurn };
  delete next.error;
  return { ...next, status: "interrupted" };
}

function updateTool(
  tools: SessionToolCall[],
  tool: SessionToolCall,
): SessionToolCall[] {
  const index = tools.findIndex((item) => item.id === tool.id);
  if (index < 0) return [...tools, tool];
  return tools.map((item, itemIndex) =>
    itemIndex === index ? { ...item, ...tool } : item,
  );
}

function appendTimelineText(
  timeline: SessionTimelineItem[],
  type: "thinking" | "text",
  content: string,
): SessionTimelineItem[] {
  if (!content) return timeline;
  const last = timeline[timeline.length - 1];
  if (last?.type === type) {
    return [
      ...timeline.slice(0, -1),
      { ...last, content: last.content + content },
    ];
  }
  return [...timeline, { type, content }];
}

function setTimelineText(
  timeline: SessionTimelineItem[],
  content: string,
): SessionTimelineItem[] {
  if (!content) return timeline;
  const last = timeline[timeline.length - 1];
  if (last?.type === "text") {
    return [...timeline.slice(0, -1), { ...last, content }];
  }
  return [...timeline, { type: "text", content }];
}

function upsertTimelineTool(
  timeline: SessionTimelineItem[],
  tool: SessionToolCall,
): SessionTimelineItem[] {
  const index = timeline.findIndex(
    (item) => item.type === "tool" && item.tool.id === tool.id,
  );
  if (index < 0) return [...timeline, { type: "tool", tool }];
  return timeline.map((item, itemIndex) =>
    itemIndex === index && item.type === "tool"
      ? { ...item, tool: { ...item.tool, ...tool } }
      : item,
  );
}

function legacyTimeline(current: SessionLiveTurn): SessionTimelineItem[] {
  return [
    ...(current.thinking
      ? [{ type: "thinking" as const, content: current.thinking }]
      : []),
    ...current.tools.map((tool) => ({ type: "tool" as const, tool })),
    ...(current.content
      ? [{ type: "text" as const, content: current.content }]
      : []),
  ];
}

export class SessionStateService {
  readonly #store: SessionStateStore;
  readonly #broadcaster: EventBroadcaster;

  constructor(store: SessionStateStore, broadcaster: EventBroadcaster) {
    this.#store = store;
    this.#broadcaster = broadcaster;
  }

  getState(sessionId: SessionId): SessionRuntimeRecord {
    return (
      this.#store.getSessionRuntime(sessionId) ?? defaultRuntime(sessionId)
    );
  }

  getSummary(
    sessionId: SessionId,
    task = this.#store.getTask(sessionId),
  ): SessionSummary {
    if (!task) throw new Error(`Session not found: ${sessionId}`);
    const state = this.getState(sessionId);
    return {
      id: task.id as SessionId,
      title: task.title,
      cwd: task.cwd,
      updatedAt: task.updatedAt,
      isStreaming: state.executionState !== "idle",
      executionState: state.executionState,
      attentionState: state.attentionState,
      ...(state.activeTurnId
        ? { activeTurnId: state.activeTurnId as TurnId }
        : {}),
      ...(state.attentionTurnId
        ? { attentionTurnId: state.attentionTurnId as TurnId }
        : {}),
    };
  }

  resetSession(sessionId: SessionId): void {
    this.#store.deleteSessionRuntime(sessionId);
  }

  deleteSession(sessionId: SessionId): void {
    this.#store.deleteSessionRuntime(sessionId);
  }

  startTurn(sessionId: SessionId, turnId: string, prompt: string): void {
    const record: SessionRuntimeRecord = {
      sessionId,
      executionState: "running",
      attentionState: "none",
      activeTurnId: turnId,
      liveTurn: createLiveTurn(turnId, prompt),
      updatedAt: now(),
    };
    this.#store.upsertSessionRuntime(record);
    this.#publishIfPossible(record);
  }

  beginAbort(sessionId: SessionId): void {
    const current = this.getState(sessionId);
    if (current.executionState !== "running") return;
    const next = {
      ...current,
      executionState: "aborting" as const,
      updatedAt: now(),
    };
    this.#store.upsertSessionRuntime(next);
    this.#publishIfPossible(next);
  }

  markInterrupted(sessionId: SessionId, turnId?: string): void {
    const current = this.getState(sessionId);
    if (current.executionState !== "aborting") return;
    if (turnId && current.activeTurnId && current.activeTurnId !== turnId) {
      return;
    }
    const resolvedTurnId =
      turnId ?? current.activeTurnId ?? current.liveTurn?.turnId;
    const next: SessionRuntimeRecord = {
      ...current,
      executionState: "idle",
      attentionState: "interrupted",
      activeTurnId: null,
      attentionTurnId: resolvedTurnId ?? null,
      attentionOccurredAt: now(),
      liveTurn: interruptedLiveTurn(current.liveTurn),
      updatedAt: now(),
    };
    this.#store.upsertSessionRuntime(next);
    this.#publishIfPossible(next);
  }

  markError(
    sessionId: SessionId,
    turnId: string | undefined,
    message: string,
  ): void {
    const current = this.getState(sessionId);
    if (turnId && current.activeTurnId && current.activeTurnId !== turnId) {
      return;
    }
    const resolvedTurnId =
      turnId ?? current.activeTurnId ?? current.liveTurn?.turnId;
    const liveTurn =
      current.liveTurn ??
      (resolvedTurnId ? createLiveTurn(resolvedTurnId, "") : null);
    const next: SessionRuntimeRecord = {
      ...current,
      executionState: "idle",
      attentionState: "error",
      activeTurnId: null,
      attentionTurnId: resolvedTurnId ?? null,
      attentionOccurredAt: now(),
      liveTurn: liveTurn
        ? { ...liveTurn, status: "error", error: message }
        : null,
      updatedAt: now(),
    };
    this.#store.upsertSessionRuntime(next);
    this.#publishIfPossible(next);
  }

  applyAgentEvent(event: AgentEvent): void {
    const sessionId = event.sessionId as SessionId;
    const current = this.#store.getSessionRuntime(sessionId);
    if (!current) return;
    if (
      current.executionState === "idle" &&
      current.attentionState !== "none"
    ) {
      return;
    }
    if (
      current.activeTurnId &&
      event.turnId &&
      current.activeTurnId !== event.turnId
    ) {
      return;
    }

    const turnId = event.turnId ?? current.activeTurnId;
    let next: SessionRuntimeRecord = { ...current, updatedAt: now() };
    let liveTurn = current.liveTurn;
    if (turnId && !liveTurn) {
      liveTurn = createLiveTurn(turnId, "");
    }

    if (liveTurn) {
      liveTurn = this.#applyEventToLiveTurn(liveTurn, event);
    }

    switch (event.type) {
      case "agent_start":
      case "message_update":
      case "assistant_message_end":
      case "tool_execution_start":
      case "tool_execution_update":
      case "tool_execution_end":
      case "agent_retry":
        next = {
          ...next,
          executionState: "running",
          attentionState: "none",
          activeTurnId: turnId,
          liveTurn,
        };
        break;
      case "agent_error":
        if (current.executionState === "aborting") {
          next = {
            ...next,
            executionState: "idle",
            attentionState: "interrupted",
            activeTurnId: null,
            attentionTurnId: turnId,
            attentionOccurredAt: now(),
            liveTurn: interruptedLiveTurn(liveTurn),
          };
        } else {
          next = {
            ...next,
            executionState: "idle",
            attentionState: "error",
            activeTurnId: null,
            attentionTurnId: turnId,
            attentionOccurredAt: now(),
            liveTurn: liveTurn
              ? { ...liveTurn, status: "error", error: event.message }
              : liveTurn,
          };
        }
        break;
      case "agent_end": {
        const interrupted = current.executionState === "aborting";
        const attentionState: SessionAttentionState = interrupted
          ? "interrupted"
          : "completed";
        const status: SessionLiveTurn["status"] = interrupted
          ? "interrupted"
          : "completed";
        next = {
          ...next,
          executionState: "idle",
          attentionState,
          activeTurnId: null,
          attentionTurnId: turnId,
          attentionOccurredAt: now(),
          liveTurn: liveTurn ? { ...liveTurn, status } : liveTurn,
        };
        break;
      }
    }

    this.#store.upsertSessionRuntime(next);
    if (
      current.executionState !== next.executionState ||
      current.attentionState !== next.attentionState
    ) {
      this.#publishIfPossible(next);
    }
  }

  markRead(sessionId: SessionId, turnId?: string): boolean {
    const changed = this.#store.markSessionAttentionRead(
      sessionId,
      turnId,
      now(),
    );
    if (changed) this.#publishIfPossible(this.getState(sessionId));
    return changed;
  }

  recoverStaleActivity(updatedAt = now()): void {
    for (const current of this.#store.listSessionRuntimes()) {
      if (current.executionState === "idle") continue;
      const liveTurn = current.liveTurn
        ? { ...current.liveTurn, status: "unknown" as const }
        : current.liveTurn;
      const next: SessionRuntimeRecord = {
        ...current,
        executionState: "idle",
        attentionState: "unknown",
        activeTurnId: null,
        attentionTurnId:
          current.activeTurnId ?? current.liveTurn?.turnId ?? null,
        attentionOccurredAt: updatedAt,
        liveTurn,
        updatedAt,
      };
      this.#store.upsertSessionRuntime(next);
    }
  }

  #applyEventToLiveTurn(
    current: SessionLiveTurn,
    event: AgentEvent,
  ): SessionLiveTurn {
    const timeline = current.timeline ?? legacyTimeline(current);
    switch (event.type) {
      case "message_update": {
        const inner = event.assistantMessageEvent;
        if (inner.type === "text_delta") {
          return {
            ...current,
            content: current.content + inner.delta,
            timeline: appendTimelineText(timeline, "text", inner.delta),
          };
        }
        return {
          ...current,
          thinking: current.thinking + inner.delta,
          timeline: appendTimelineText(timeline, "thinking", inner.delta),
        };
      }
      case "assistant_message_end":
        return {
          ...current,
          content: event.content,
          timeline: setTimelineText(timeline, event.content),
        };
      case "tool_execution_start": {
        const tool = {
          id: event.toolCallId,
          name: event.toolName,
          ...(event.arguments !== undefined
            ? { arguments: event.arguments }
            : {}),
          output: "",
          isError: false,
        } satisfies SessionToolCall;
        return {
          ...current,
          tools: updateTool(current.tools, tool),
          timeline: upsertTimelineTool(timeline, tool),
        };
      }
      case "tool_execution_update": {
        const tool = {
          id: event.toolCallId,
          name: event.toolName,
          ...(event.arguments !== undefined
            ? { arguments: event.arguments }
            : {}),
          output: event.partialResult,
          isError: false,
        } satisfies SessionToolCall;
        return {
          ...current,
          tools: updateTool(current.tools, tool),
          timeline: upsertTimelineTool(timeline, tool),
        };
      }
      case "tool_execution_end": {
        const tool = {
          id: event.toolCallId,
          name: event.toolName,
          ...(event.arguments !== undefined
            ? { arguments: event.arguments }
            : {}),
          output: event.result,
          isError: event.isError,
        } satisfies SessionToolCall;
        return {
          ...current,
          tools: updateTool(current.tools, tool),
          timeline: upsertTimelineTool(timeline, tool),
        };
      }
      case "agent_retry":
        return { ...current, status: "running" };
      default:
        return current;
    }
  }

  #publishIfPossible(record: SessionRuntimeRecord): void {
    const task = this.#store.getTask(record.sessionId);
    if (!task) return;
    this.#broadcaster.incrementRevision();
    this.#broadcaster.broadcast({
      type: "session.updated",
      payload: {
        id: record.sessionId as SessionId,
        title: task.title,
        cwd: task.cwd,
        updatedAt: task.updatedAt,
        isStreaming: record.executionState !== "idle",
        executionState: record.executionState,
        attentionState: record.attentionState,
        ...(record.activeTurnId
          ? { activeTurnId: record.activeTurnId as TurnId }
          : {}),
        ...(record.attentionTurnId
          ? { attentionTurnId: record.attentionTurnId as TurnId }
          : {}),
      },
    });
  }
}
