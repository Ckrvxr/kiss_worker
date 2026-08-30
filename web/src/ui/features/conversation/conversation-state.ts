import type {
  AgentEvent,
  AgentSessionHistory,
} from "../../../bridge/agent-contract";

export type ConversationRole = "user" | "assistant";
export type ExecutionStepKind = "thinking" | "execution" | "tool";
export type ExecutionStatus = "running" | "completed" | "error";

export type ExecutionStep = {
  id: string;
  kind: ExecutionStepKind;
  label: string;
  detail: string;
  arguments?: string;
  isError?: boolean;
  error?: string;
};

export type ExecutionRetryInfo = {
  attempt: number;
  maxAttempts: number;
  delayMs: number;
  errorMessage: string;
};

export type ExecutionProcess = {
  status: ExecutionStatus;
  isExpanded: boolean;
  steps: ExecutionStep[];
  summary: string;
  retry?: ExecutionRetryInfo;
};

export type ConversationMessage = {
  id: string;
  role: ConversationRole;
  content: string;
  createdAt?: string;
  turnId?: string;
  error?: string;
  execution?: ExecutionProcess;
};

export type ConversationStreamLabels = {
  thinking: string;
  stepRunning: string;
  summary: (status: ExecutionStatus, count: number) => string;
};

export type ConversationStreamState = {
  messages: ConversationMessage[];
  status: ExecutionStatus;
  activeTurnId: string | null;
  activeAssistantId: string | null;
  activeTurnHadError: boolean;
  seenEventIds: ReadonlySet<string>;
  settledTurnIds: ReadonlySet<string>;
  assistantSegmentOwners: ReadonlyMap<string, string>;
  assistantSegmentContents: ReadonlyMap<string, string>;
};

function executionSummary(status: ExecutionStatus, stepCount: number): string {
  if (status === "running") return `正在执行 · ${stepCount} 个步骤`;
  if (status === "error") return `执行失败 · ${stepCount} 个步骤`;
  return `已完成 · ${stepCount} 个步骤`;
}

export function createLiveConversation(
  prompt: string,
  idPrefix = "live",
  turnId?: string,
): ConversationMessage[] {
  const createdAt = new Date().toISOString();
  return [
    {
      id: `${idPrefix}-user`,
      role: "user",
      content: prompt,
      createdAt,
    },
    {
      id: `${idPrefix}-assistant`,
      role: "assistant",
      content: "",
      ...(turnId ? { turnId } : {}),
      execution: {
        status: "running",
        isExpanded: true,
        steps: [],
        summary: executionSummary("running", 0),
      },
    },
  ];
}

export function createConversationFromHistory(
  history: AgentSessionHistory,
): ConversationMessage[] {
  return history.messages.map((message) => {
    if (message.role === "user") {
      return {
        id: `history-${message.id}`,
        role: "user",
        content: message.content,
        ...(message.createdAt ? { createdAt: message.createdAt } : {}),
      };
    }

    const steps: ExecutionStep[] = message.tools.map((tool) => ({
      id: tool.id,
      kind: "tool",
      label: tool.name,
      detail: tool.output,
      ...(tool.arguments ? { arguments: tool.arguments } : {}),
      ...(tool.isError
        ? { isError: true, error: tool.output || undefined }
        : {}),
    }));

    return {
      id: `history-${message.id}`,
      role: "assistant",
      content: message.content,
      ...(message.createdAt ? { createdAt: message.createdAt } : {}),
      ...(message.error ? { error: message.error } : {}),
      execution: {
        status: message.status === "error" ? "error" : "completed",
        isExpanded: false,
        steps,
        summary: executionSummary(
          message.status === "error" ? "error" : "completed",
          steps.length,
        ),
      },
    };
  });
}

export function completeExecution(process: ExecutionProcess): ExecutionProcess {
  return {
    ...process,
    status: "completed",
    isExpanded: false,
    summary: executionSummary("completed", process.steps.length),
  };
}

export function failExecution(process: ExecutionProcess): ExecutionProcess {
  return {
    ...process,
    status: "error",
    isExpanded: false,
    summary: executionSummary("error", process.steps.length),
  };
}

export function toggleExecutionProcess(
  process: ExecutionProcess,
): ExecutionProcess {
  return {
    ...process,
    isExpanded: !process.isExpanded,
  };
}

export function createConversationStreamState(
  messages: ConversationMessage[],
): ConversationStreamState {
  const activeAssistant = [...messages]
    .reverse()
    .find(
      (message) =>
        message.role === "assistant" && message.execution?.status === "running",
    );
  return {
    messages,
    status: activeAssistant ? "running" : "completed",
    activeTurnId: activeAssistant?.turnId ?? null,
    activeAssistantId: activeAssistant?.id ?? null,
    activeTurnHadError: false,
    seenEventIds: new Set(),
    settledTurnIds: new Set(),
    assistantSegmentOwners: new Map(),
    assistantSegmentContents: new Map(),
  };
}

export function appendLiveTurn(
  state: ConversationStreamState,
  prompt: string,
  idPrefix: string,
  turnId?: string,
): ConversationStreamState {
  const nextConversation = createLiveConversation(prompt, idPrefix, turnId);
  return {
    ...state,
    messages: [...state.messages, ...nextConversation],
    status: "running",
    activeTurnId: null,
    activeAssistantId: nextConversation[1]?.id ?? null,
    activeTurnHadError: false,
  };
}

function executionSummaryFor(
  labels: ConversationStreamLabels,
  status: ExecutionStatus,
  steps: ReadonlyArray<ExecutionStep>,
): string {
  return labels.summary(status, steps.length);
}

function isCurrentTurn(
  state: ConversationStreamState,
  event: AgentEvent,
): boolean {
  if (!event.turnId) return true;
  if (state.settledTurnIds.has(event.turnId) && event.type !== "agent_retry") {
    return false;
  }
  return state.activeTurnId === null || state.activeTurnId === event.turnId;
}

function markEventSeen(
  state: ConversationStreamState,
  event: AgentEvent,
): ConversationStreamState {
  if (!event.eventId || state.seenEventIds.has(event.eventId)) return state;
  const seenEventIds = new Set(state.seenEventIds);
  seenEventIds.add(event.eventId);
  return { ...state, seenEventIds };
}

function ensureAssistantForEvent(
  state: ConversationStreamState,
  event: Extract<
    AgentEvent,
    {
      type:
        | "text_delta"
        | "thinking_delta"
        | "assistant_final"
        | "tool_start"
        | "tool_update"
        | "tool_end"
        | "agent_error"
        | "agent_retry";
    }
  >,
): { messages: ConversationMessage[]; assistantId: string } {
  const active = state.activeAssistantId
    ? state.messages.find((message) => message.id === state.activeAssistantId)
    : undefined;

  if (event.turnId) {
    const existingTurnMessage = state.messages.find(
      (message) =>
        message.role === "assistant" && message.turnId === event.turnId,
    );
    if (existingTurnMessage) {
      return {
        messages: state.messages,
        assistantId: existingTurnMessage.id,
      };
    }
  }

  if (event.messageId) {
    const existing = state.messages.find(
      (message) => message.id === event.messageId,
    );
    if (existing) {
      return { messages: state.messages, assistantId: existing.id };
    }
  }

  if (
    active &&
    (!event.turnId || !active.turnId || active.turnId === event.turnId)
  ) {
    return {
      messages: state.messages.map((message) =>
        message.id === active.id
          ? {
              ...message,
              ...(event.turnId ? { turnId: event.turnId } : {}),
            }
          : message,
      ),
      assistantId: active.id,
    };
  }

  const assistantId =
    event.messageId ??
    `${event.turnId ?? state.activeTurnId ?? "live"}-assistant-${state.messages.length}`;
  const messages = [
    ...state.messages,
    {
      id: assistantId,
      role: "assistant" as const,
      content: "",
      createdAt: new Date().toISOString(),
      ...(event.turnId ? { turnId: event.turnId } : {}),
      execution: {
        status: "running" as ExecutionStatus,
        isExpanded: true,
        steps: [],
        summary: executionSummary("running", 0),
      },
    },
  ];
  return { messages, assistantId };
}

type StreamingAssistantEvent = Extract<
  AgentEvent,
  {
    type:
      | "text_delta"
      | "thinking_delta"
      | "assistant_final"
      | "tool_start"
      | "tool_update"
      | "tool_end"
      | "agent_error"
      | "agent_retry";
  }
>;

function updateAssistantMessage(
  messages: ConversationMessage[],
  assistantId: string,
  update: (message: ConversationMessage) => ConversationMessage,
): ConversationMessage[] {
  return messages.map((message) =>
    message.id === assistantId ? update(message) : message,
  );
}

function ensureAssistantTimestamp(
  message: ConversationMessage,
): ConversationMessage {
  return message.createdAt
    ? message
    : { ...message, createdAt: new Date().toISOString() };
}

function updateActiveAssistant(
  state: ConversationStreamState,
  event: StreamingAssistantEvent,
  update: (message: ConversationMessage) => ConversationMessage,
): ConversationStreamState {
  const target = ensureAssistantForEvent(state, event);
  return {
    ...state,
    messages: updateAssistantMessage(
      target.messages,
      target.assistantId,
      (message) => update(ensureAssistantTimestamp(message)),
    ),
    activeAssistantId: target.assistantId,
    ...(event.turnId && state.activeTurnId === null
      ? { activeTurnId: event.turnId }
      : {}),
  };
}

function updateAssistantSegment(
  state: ConversationStreamState,
  event: StreamingAssistantEvent,
  assistantId: string,
  segmentContent: string,
): ConversationStreamState {
  const segmentId = event.messageId ?? assistantId;
  const assistantSegmentOwners = new Map(state.assistantSegmentOwners);
  assistantSegmentOwners.set(segmentId, assistantId);
  const assistantSegmentContents = new Map(state.assistantSegmentContents);
  assistantSegmentContents.set(segmentId, segmentContent);
  const content = Array.from(assistantSegmentContents)
    .filter(([id]) => assistantSegmentOwners.get(id) === assistantId)
    .map(([, value]) => value)
    .join("");

  return {
    ...state,
    messages: updateAssistantMessage(
      state.messages,
      assistantId,
      (message) => ({
        ...ensureAssistantTimestamp(message),
        content,
        turnId: event.turnId ?? message.turnId,
        ...(message.execution
          ? { execution: { ...message.execution, retry: undefined } }
          : {}),
      }),
    ),
    assistantSegmentOwners,
    assistantSegmentContents,
    activeAssistantId: assistantId,
    ...(event.turnId && state.activeTurnId === null
      ? { activeTurnId: event.turnId }
      : {}),
  };
}

function updateAssistantExecution(
  state: ConversationStreamState,
  assistantId: string,
  labels: ConversationStreamLabels,
): ConversationStreamState {
  return {
    ...state,
    messages: updateAssistantMessage(state.messages, assistantId, (message) =>
      message.execution
        ? {
            ...message,
            execution: {
              ...message.execution,
              status: "running",
              retry: undefined,
              summary: executionSummaryFor(
                labels,
                "running",
                message.execution.steps,
              ),
            },
          }
        : message,
    ),
  };
}

export function reduceConversationEvent(
  input: ConversationStreamState,
  event: AgentEvent,
  labels: ConversationStreamLabels,
): ConversationStreamState {
  if (event.eventId && input.seenEventIds.has(event.eventId)) return input;
  let state = markEventSeen(input, event);
  if (!isCurrentTurn(state, event)) return state;

  if (event.type === "agent_start") {
    const activeAssistantId = state.activeAssistantId;
    const messages = activeAssistantId
      ? state.messages.map((message) =>
          message.id === activeAssistantId
            ? {
                ...ensureAssistantTimestamp(message),
                ...(event.turnId ? { turnId: event.turnId } : {}),
                execution: message.execution
                  ? {
                      ...message.execution,
                      status: "running" as ExecutionStatus,
                      summary: executionSummaryFor(
                        labels,
                        "running",
                        message.execution.steps,
                      ),
                    }
                  : message.execution,
              }
            : message,
        )
      : state.messages;
    return {
      ...state,
      messages,
      status: "running",
      activeTurnId: event.turnId ?? state.activeTurnId,
      activeTurnHadError: false,
    };
  }

  if (event.type === "agent_end") {
    const turnId = event.turnId ?? state.activeTurnId;
    if (turnId && state.settledTurnIds.has(turnId)) return state;
    const matchesTurn = (message: ConversationMessage) =>
      message.role === "assistant" &&
      message.execution &&
      (turnId
        ? message.turnId === turnId
        : message.id === state.activeAssistantId);
    const status: ExecutionStatus = state.activeTurnHadError
      ? "error"
      : "completed";
    const messages = state.messages.map((message) =>
      matchesTurn(message)
        ? {
            ...message,
            execution: message.execution
              ? {
                  ...message.execution,
                  status,
                  isExpanded: false,
                  summary: executionSummaryFor(
                    labels,
                    status,
                    message.execution.steps,
                  ),
                }
              : message.execution,
          }
        : message,
    );
    const settledTurnIds = new Set(state.settledTurnIds);
    if (turnId) settledTurnIds.add(turnId);
    return {
      ...state,
      messages,
      status,
      activeTurnId: null,
      activeAssistantId: null,
      activeTurnHadError: false,
      settledTurnIds,
    };
  }

  if (event.type === "agent_error") {
    const next = updateActiveAssistant(state, event, (message) => ({
      ...message,
      error: event.message,
      execution: message.execution
        ? {
            ...message.execution,
            status: "error" as ExecutionStatus,
            isExpanded: false,
            summary: executionSummaryFor(
              labels,
              "error",
              message.execution.steps,
            ),
          }
        : message.execution,
    }));
    const settledTurnIds = new Set(next.settledTurnIds);
    const turnId = event.turnId ?? next.activeTurnId;
    if (turnId) settledTurnIds.add(turnId);
    return {
      ...next,
      status: "error",
      activeTurnId: null,
      activeAssistantId: null,
      activeTurnHadError: true,
      settledTurnIds,
    };
  }

  if (event.type === "agent_retry") {
    const next = updateActiveAssistant(state, event, (message) => ({
      ...message,
      error: undefined,
      execution: message.execution
        ? {
            ...message.execution,
            status: "running" as ExecutionStatus,
            retry: {
              attempt: event.attempt,
              maxAttempts: event.maxAttempts,
              delayMs: event.delayMs,
              errorMessage: event.errorMessage,
            },
            summary: `正在自动重试 (${event.attempt}/${event.maxAttempts})...`,
          }
        : message.execution,
    }));
    const settledTurnIds = new Set(next.settledTurnIds);
    if (event.turnId) settledTurnIds.delete(event.turnId);
    return {
      ...next,
      status: "running",
      activeTurnId: event.turnId ?? next.activeTurnId,
      activeTurnHadError: false,
      settledTurnIds,
    };
  }

  if (event.type === "text_delta") {
    if (!event.delta) return state;
    const target = ensureAssistantForEvent(state, event);
    const segmentId = event.messageId ?? target.assistantId;
    const currentSegment =
      state.assistantSegmentContents.get(segmentId) ??
      (event.messageId
        ? ""
        : (target.messages.find((message) => message.id === target.assistantId)
            ?.content ?? ""));
    const next = updateAssistantSegment(
      state,
      event,
      target.assistantId,
      currentSegment + event.delta,
    );
    return updateAssistantExecution(next, target.assistantId, labels);
  }

  if (event.type === "assistant_final") {
    if (!event.content) return state;
    const target = ensureAssistantForEvent(state, event);
    return updateAssistantSegment(
      state,
      event,
      target.assistantId,
      event.content,
    );
  }

  if (event.type === "thinking_delta") {
    if (!event.delta) return state;
    return updateActiveAssistant(state, event, (message) => {
      if (!message.execution) return message;
      const thinkingStepId = `thinking-${message.id}`;
      const existing = message.execution.steps.find(
        (step) => step.id === thinkingStepId,
      );
      const steps = existing
        ? message.execution.steps.map((step) =>
            step.id === thinkingStepId
              ? { ...step, detail: step.detail + event.delta }
              : step,
          )
        : [
            {
              id: thinkingStepId,
              kind: "thinking" as const,
              label: labels.thinking,
              detail: event.delta,
            },
            ...message.execution.steps,
          ];
      return {
        ...message,
        turnId: event.turnId ?? message.turnId,
        execution: {
          ...message.execution,
          status: "running",
          retry: undefined,
          steps,
          summary: executionSummaryFor(labels, "running", steps),
        },
      };
    });
  }

  if (event.type === "tool_start") {
    return updateActiveAssistant(state, event, (message) => {
      if (!message.execution) return message;
      const existing = message.execution.steps.find(
        (step) => step.id === event.toolCallId,
      );
      const steps = existing
        ? message.execution.steps.map((step) =>
            step.id === event.toolCallId
              ? {
                  ...step,
                  label: event.toolName,
                  ...(event.arguments !== undefined
                    ? { arguments: event.arguments }
                    : {}),
                  detail: step.detail || labels.stepRunning,
                }
              : step,
          )
        : [
            ...message.execution.steps,
            {
              id: event.toolCallId,
              kind: "tool" as const,
              label: event.toolName,
              detail: labels.stepRunning,
              ...(event.arguments !== undefined
                ? { arguments: event.arguments }
                : {}),
            },
          ];
      return {
        ...message,
        turnId: event.turnId ?? message.turnId,
        execution: {
          ...message.execution,
          status: "running",
          retry: undefined,
          steps,
          summary: executionSummaryFor(labels, "running", steps),
        },
      };
    });
  }

  if (event.type === "tool_update" || event.type === "tool_end") {
    return updateActiveAssistant(state, event, (message) => {
      if (!message.execution) return message;
      const existing = message.execution.steps.find(
        (step) => step.id === event.toolCallId,
      );
      const steps = existing
        ? message.execution.steps.map((step) =>
            step.id === event.toolCallId
              ? {
                  ...step,
                  label: event.toolName,
                  ...(event.arguments !== undefined
                    ? { arguments: event.arguments }
                    : {}),
                  detail:
                    event.type === "tool_end"
                      ? event.output
                      : event.output || step.detail,
                  ...(event.type === "tool_end"
                    ? event.isError
                      ? { isError: true, error: event.output || undefined }
                      : { isError: undefined, error: undefined }
                    : {}),
                }
              : step,
          )
        : [
            ...message.execution.steps,
            {
              id: event.toolCallId,
              kind: "tool" as const,
              label: event.toolName,
              detail:
                event.type === "tool_end"
                  ? event.output
                  : event.output || labels.stepRunning,
              ...(event.arguments !== undefined
                ? { arguments: event.arguments }
                : {}),
              ...(event.type === "tool_end" && event.isError
                ? { isError: true, error: event.output || undefined }
                : {}),
            },
          ];
      return {
        ...message,
        turnId: event.turnId ?? message.turnId,
        execution: {
          ...message.execution,
          status: "running",
          retry: undefined,
          steps,
          summary: executionSummaryFor(labels, "running", steps),
        },
      };
    });
  }

  return state;
}
