import type {
  AgentEvent,
  AgentSessionHistory,
  SessionLiveTurn,
  SessionTimelineItem,
} from "../../../client/agent-contract";

export type ConversationRole = "user" | "assistant";
export type ExecutionStepKind = "thinking" | "execution" | "tool";
export type ExecutionStatus = "running" | "completed" | "interrupted" | "error";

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

export type ConversationActivityItem = {
  type: "activity";
  id: string;
  execution: ExecutionProcess;
};

export type ConversationBodyItem = {
  type: "body" | "final";
  id: string;
  content: string;
};

export type ConversationTurnItem =
  ConversationActivityItem | ConversationBodyItem;

export type ConversationMessage = {
  id: string;
  role: ConversationRole;
  content: string;
  createdAt?: string;
  turnId?: string;
  error?: string;
  execution?: ExecutionProcess;
  turnItems?: ConversationTurnItem[];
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
  activeActivityId: string | null;
  activeBodyId: string | null;
  activeThinkingStepId: string | null;
  activeTurnHadError: boolean;
  seenEventIds: ReadonlySet<string>;
  settledTurnIds: ReadonlySet<string>;
  interruptedTurnIds: ReadonlySet<string>;
  assistantSegmentOwners: ReadonlyMap<string, string>;
  assistantSegmentContents: ReadonlyMap<string, string>;
};

function executionSummary(status: ExecutionStatus, stepCount: number): string {
  if (status === "running") return `正在执行 · ${stepCount} 个步骤`;
  if (status === "interrupted") return `已中断 · ${stepCount} 个步骤`;
  if (status === "error") return `执行失败 · ${stepCount} 个步骤`;
  return `已完成 · ${stepCount} 个步骤`;
}

function toolToExecutionStep(tool: {
  id: string;
  name: string;
  arguments?: string;
  output: string;
  isError: boolean;
}): ExecutionStep {
  return {
    id: tool.id,
    kind: "tool",
    label: tool.name,
    detail: tool.output,
    ...(tool.arguments ? { arguments: tool.arguments } : {}),
    ...(tool.isError ? { isError: true, error: tool.output || undefined } : {}),
  };
}

function createActivityItem(
  id: string,
  status: ExecutionStatus,
  isExpanded: boolean,
  steps: ExecutionStep[] = [],
  retry?: ExecutionRetryInfo,
): ConversationActivityItem {
  return {
    type: "activity",
    id,
    execution: {
      status,
      isExpanded,
      steps,
      summary: executionSummary(status, steps.length),
      ...(retry ? { retry } : {}),
    },
  };
}

function updateActivityItem(
  items: ConversationTurnItem[],
  activityId: string,
  update: (item: ConversationActivityItem) => ConversationActivityItem,
): ConversationTurnItem[] {
  return items.map((item) =>
    item.type === "activity" && item.id === activityId ? update(item) : item,
  );
}

function ensureActivityItem(
  items: ConversationTurnItem[],
  messageId: string,
  status: ExecutionStatus = "running",
): { items: ConversationTurnItem[]; activity: ConversationActivityItem } {
  const last = items[items.length - 1];
  if (last?.type === "activity") return { items, activity: last };
  const activity = createActivityItem(
    `${messageId}-activity-${items.filter((item) => item.type === "activity").length}`,
    status,
    status === "running",
  );
  return { items: [...items, activity], activity };
}

function appendThinkingStep(
  item: ConversationActivityItem,
  delta: string,
  labels?: ConversationStreamLabels,
): ConversationActivityItem {
  const steps = item.execution.steps;
  const last = steps[steps.length - 1];
  const nextSteps =
    last?.kind === "thinking"
      ? [...steps.slice(0, -1), { ...last, detail: last.detail + delta }]
      : [
          ...steps,
          {
            id: `thinking-${item.id}-${steps.filter((step) => step.kind === "thinking").length}`,
            kind: "thinking" as const,
            label: labels?.thinking ?? "Pi 思考",
            detail: delta,
          },
        ];
  return {
    ...item,
    execution: {
      ...item.execution,
      status: "running",
      isExpanded: true,
      retry: undefined,
      steps: nextSteps,
      summary: executionSummary("running", nextSteps.length),
    },
  };
}

function upsertToolStep(
  item: ConversationActivityItem,
  event: Extract<
    AgentEvent,
    { type: "tool_start" | "tool_update" | "tool_end" }
  >,
  labels?: ConversationStreamLabels,
): ConversationActivityItem {
  const existing = item.execution.steps.find(
    (step) => step.id === event.toolCallId,
  );
  const nextStep: ExecutionStep = existing
    ? {
        ...existing,
        label: event.toolName,
        ...(event.arguments !== undefined
          ? { arguments: event.arguments }
          : {}),
        detail:
          event.type === "tool_start"
            ? existing.detail || labels?.stepRunning || "正在运行"
            : event.output ||
              (event.type === "tool_update" ? existing.detail : ""),
        ...(event.type === "tool_end"
          ? event.isError
            ? { isError: true, error: event.output || undefined }
            : { isError: undefined, error: undefined }
          : {}),
      }
    : {
        id: event.toolCallId,
        kind: "tool",
        label: event.toolName,
        detail:
          event.type === "tool_start"
            ? labels?.stepRunning || "正在运行"
            : event.output,
        ...(event.arguments !== undefined
          ? { arguments: event.arguments }
          : {}),
        ...(event.type === "tool_end" && event.isError
          ? { isError: true, error: event.output || undefined }
          : {}),
      };
  const steps = existing
    ? item.execution.steps.map((step) =>
        step.id === event.toolCallId ? nextStep : step,
      )
    : [...item.execution.steps, nextStep];
  return {
    ...item,
    execution: {
      ...item.execution,
      status: "running",
      isExpanded: true,
      retry: undefined,
      steps,
      summary: executionSummary("running", steps.length),
    },
  };
}

function timelineToExecutionSteps(
  timeline: SessionTimelineItem[],
): ExecutionStep[] {
  return timeline.flatMap((item, index) => {
    if (item.type === "thinking") {
      return [
        {
          id: `thinking-${index}`,
          kind: "thinking" as const,
          label: "Pi 思考",
          detail: item.content,
        },
      ];
    }
    if (item.type === "tool") return [toolToExecutionStep(item.tool)];
    return [];
  });
}

function timelineToTurnItems(
  timeline: SessionTimelineItem[],
  messageId: string,
  status: ExecutionStatus,
): ConversationTurnItem[] {
  let items: ConversationTurnItem[] = [];
  for (const [index, item] of timeline.entries()) {
    if (item.type === "thinking") {
      const ensured = ensureActivityItem(items, messageId, status);
      items = updateActivityItem(
        ensured.items,
        ensured.activity.id,
        (activity) => appendThinkingStep(activity, item.content),
      );
      continue;
    }
    if (item.type === "tool") {
      const ensured = ensureActivityItem(items, messageId, status);
      const toolStep = toolToExecutionStep(item.tool);
      items = updateActivityItem(
        ensured.items,
        ensured.activity.id,
        (activity) => {
          const existing = activity.execution.steps.find(
            (step) => step.id === toolStep.id,
          );
          const steps = existing
            ? activity.execution.steps.map((step) =>
                step.id === toolStep.id ? toolStep : step,
              )
            : [...activity.execution.steps, toolStep];
          return {
            ...activity,
            execution: {
              ...activity.execution,
              steps,
              summary: executionSummary(status, steps.length),
            },
          };
        },
      );
      continue;
    }
    items = [
      ...items,
      { type: "body", id: `${messageId}-body-${index}`, content: item.content },
    ];
  }

  const finalBodyIndex =
    status === "running" || items.at(-1)?.type !== "body"
      ? -1
      : items.length - 1;
  return items.map((item, index) => {
    if (item.type === "activity") {
      const steps = item.execution.steps;
      return {
        ...item,
        execution: {
          ...item.execution,
          status,
          isExpanded: status === "running",
          summary: executionSummary(status, steps.length),
        },
      };
    }
    return index === finalBodyIndex
      ? { ...item, type: "final" as const }
      : item;
  });
}

function legacyTurnItems(
  messageId: string,
  content: string,
  tools: ReadonlyArray<{
    id: string;
    name: string;
    arguments?: string;
    output: string;
    isError: boolean;
  }>,
  status: ExecutionStatus,
): ConversationTurnItem[] {
  const steps = tools.map(toolToExecutionStep);
  const items: ConversationTurnItem[] = [
    createActivityItem(
      `${messageId}-activity-0`,
      status,
      status === "running",
      steps,
    ),
  ];
  if (content) {
    items.push({
      type: status === "running" ? "body" : "final",
      id: `${messageId}-body-0`,
      content,
    });
  }
  return items;
}

function turnItemsForMessage(
  message: ConversationMessage,
): ConversationTurnItem[] {
  return (
    message.turnItems ??
    (message.execution
      ? [
          {
            type: "activity" as const,
            id: `${message.id}-activity-0`,
            execution: message.execution,
          },
        ]
      : [])
  );
}

type TurnItemMutation = {
  items: ConversationTurnItem[];
  activityId?: string | null;
  bodyId?: string | null;
  thinkingStepId?: string | null;
};

function appendThinkingToTurn(
  message: ConversationMessage,
  delta: string,
  labels: ConversationStreamLabels,
): TurnItemMutation {
  const ensured = ensureActivityItem(turnItemsForMessage(message), message.id);
  const activity = appendThinkingStep(ensured.activity, delta, labels);
  const items = updateActivityItem(
    ensured.items,
    ensured.activity.id,
    () => activity,
  );
  return {
    items,
    activityId: activity.id,
    bodyId: null,
  };
}

function appendToolToTurn(
  message: ConversationMessage,
  event: Extract<
    AgentEvent,
    { type: "tool_start" | "tool_update" | "tool_end" }
  >,
  labels: ConversationStreamLabels,
): TurnItemMutation {
  const ensured = ensureActivityItem(turnItemsForMessage(message), message.id);
  const activity = upsertToolStep(ensured.activity, event, labels);
  return {
    items: updateActivityItem(
      ensured.items,
      ensured.activity.id,
      () => activity,
    ),
    activityId: activity.id,
    bodyId: null,
    thinkingStepId: null,
  };
}

function appendBodyToTurn(
  message: ConversationMessage,
  content: string,
  activeBodyId: string | null,
  replace: boolean,
): TurnItemMutation {
  const items = turnItemsForMessage(message).map((item, index, allItems) => {
    if (item.type !== "activity" || index !== allItems.length - 1) return item;
    const steps = item.execution.steps;
    return {
      ...item,
      execution: {
        ...item.execution,
        status: "completed" as const,
        isExpanded: false,
        retry: undefined,
        summary: executionSummary("completed", steps.length),
      },
    };
  });
  const bodyId =
    activeBodyId ??
    `${message.id}-body-${items.filter((item) => item.type !== "activity").length}`;
  const existingIndex = items.findIndex(
    (item) =>
      (item.type === "body" || item.type === "final") && item.id === bodyId,
  );
  if (existingIndex >= 0) {
    const existing = items[existingIndex];
    if (existing.type !== "body" && existing.type !== "final") {
      return { items, bodyId };
    }
    const nextContent = replace ? content : existing.content + content;
    return {
      items: items.map((item, index) =>
        index === existingIndex
          ? { ...item, type: "body" as const, content: nextContent }
          : item,
      ),
      activityId: null,
      bodyId,
      thinkingStepId: null,
    };
  }
  return {
    items: [...items, { type: "body", id: bodyId, content }],
    activityId: null,
    bodyId,
    thinkingStepId: null,
  };
}

function updateTurnItemsForEvent(
  state: ConversationStreamState,
  event: StreamingAssistantEvent,
  mutate: (
    message: ConversationMessage,
    state: ConversationStreamState,
  ) => TurnItemMutation,
): ConversationStreamState {
  const target = ensureAssistantForEvent(state, event);
  let mutation: TurnItemMutation | undefined;
  const messages = updateAssistantMessage(
    target.messages,
    target.assistantId,
    (message) => {
      mutation = mutate(message, state);
      return {
        ...message,
        turnItems: mutation.items,
      };
    },
  );
  return {
    ...state,
    messages,
    activeAssistantId: target.assistantId,
    activeActivityId:
      mutation?.activityId !== undefined
        ? mutation.activityId
        : state.activeActivityId,
    activeBodyId:
      mutation?.bodyId !== undefined ? mutation.bodyId : state.activeBodyId,
    activeThinkingStepId:
      mutation?.thinkingStepId !== undefined
        ? mutation.thinkingStepId
        : state.activeThinkingStepId,
    ...(event.turnId && state.activeTurnId === null
      ? { activeTurnId: event.turnId }
      : {}),
  };
}

function finalizeTurnItems(
  items: ConversationTurnItem[],
  status: ExecutionStatus,
): ConversationTurnItem[] {
  const lastBodyIndex = items.at(-1)?.type === "body" ? items.length - 1 : -1;
  return items.map((item, index) => {
    if (item.type === "activity") {
      const steps = item.execution.steps;
      return {
        ...item,
        execution: {
          ...item.execution,
          status,
          isExpanded: false,
          retry: undefined,
          summary: executionSummary(status, steps.length),
        },
      };
    }
    return index === lastBodyIndex ? { ...item, type: "final" as const } : item;
  });
}

function setTurnItemsStatus(
  items: ConversationTurnItem[],
  status: ExecutionStatus,
): ConversationTurnItem[] {
  const lastFinalIndex = items.reduce(
    (lastIndex, item, index) => (item.type === "final" ? index : lastIndex),
    -1,
  );
  return items.map((item, index) => {
    if (item.type === "activity") {
      const isCurrent = status === "running" && index === items.length - 1;
      const itemStatus = isCurrent ? "running" : status;
      return {
        ...item,
        execution: {
          ...item.execution,
          status: itemStatus,
          isExpanded: itemStatus === "running",
          summary: executionSummary(itemStatus, item.execution.steps.length),
        },
      };
    }
    if (status === "running" && index === lastFinalIndex) {
      return { ...item, type: "body" as const };
    }
    return item;
  });
}

function legacyLiveTimeline(liveTurn: SessionLiveTurn): SessionTimelineItem[] {
  return [
    ...(liveTurn.thinking
      ? [{ type: "thinking" as const, content: liveTurn.thinking }]
      : []),
    ...liveTurn.tools.map((tool) => ({ type: "tool" as const, tool })),
    ...(liveTurn.content
      ? [{ type: "text" as const, content: liveTurn.content }]
      : []),
  ];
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
      ...(turnId ? { turnId } : {}),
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
      turnItems: [
        createActivityItem(`${idPrefix}-assistant-activity-0`, "running", true),
      ],
    },
  ];
}

export function createConversationFromHistory(
  history: AgentSessionHistory,
  liveTurn?: SessionLiveTurn,
): ConversationMessage[] {
  const messages: ConversationMessage[] = history.messages.map((message) => {
    if (message.role === "user") {
      return {
        id: `history-${message.id}`,
        role: "user",
        content: message.content,
        ...(message.createdAt ? { createdAt: message.createdAt } : {}),
      };
    }

    const status: ExecutionStatus =
      message.status === "error"
        ? "error"
        : message.status === "interrupted"
          ? "interrupted"
          : "completed";
    const steps = message.timeline?.length
      ? timelineToExecutionSteps(message.timeline)
      : message.tools.map(toolToExecutionStep);

    return {
      id: `history-${message.id}`,
      role: "assistant",
      content: message.content,
      ...(message.createdAt ? { createdAt: message.createdAt } : {}),
      ...(message.error && status === "error" ? { error: message.error } : {}),
      execution: {
        status,
        isExpanded: false,
        steps,
        summary: executionSummary(status, steps.length),
      },
      ...(message.timeline?.length
        ? {
            turnItems: timelineToTurnItems(
              message.timeline,
              `history-${message.id}`,
              status,
            ),
          }
        : {}),
    };
  });

  if (!liveTurn) return messages;

  const liveExecutionStatus: ExecutionStatus =
    liveTurn.status === "running"
      ? "running"
      : liveTurn.status === "completed"
        ? "completed"
        : liveTurn.status === "interrupted"
          ? "interrupted"
          : "error";
  let lastUserIndex = -1;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]?.role === "user") {
      lastUserIndex = index;
      break;
    }
  }
  const hasLiveUser =
    lastUserIndex >= 0 && messages[lastUserIndex]?.content === liveTurn.prompt;
  let assistantAfterLiveUser = -1;
  if (hasLiveUser) {
    for (let index = messages.length - 1; index > lastUserIndex; index -= 1) {
      if (messages[index]?.role === "assistant") {
        assistantAfterLiveUser = index;
        break;
      }
    }
  }

  const restoredAssistant =
    assistantAfterLiveUser >= 0 ? messages[assistantAfterLiveUser] : undefined;
  const liveSteps: ExecutionStep[] = liveTurn.timeline?.length
    ? timelineToExecutionSteps(liveTurn.timeline)
    : restoredAssistant?.execution?.steps.length
      ? restoredAssistant.execution.steps
      : timelineToExecutionSteps(legacyLiveTimeline(liveTurn));
  const liveTurnItems = liveTurn.timeline?.length
    ? timelineToTurnItems(
        liveTurn.timeline,
        `live-${liveTurn.turnId}`,
        liveExecutionStatus,
      )
    : restoredAssistant?.turnItems
      ? setTurnItemsStatus(restoredAssistant.turnItems, liveExecutionStatus)
      : legacyTurnItems(
          `live-${liveTurn.turnId}`,
          liveTurn.content,
          liveTurn.tools,
          liveExecutionStatus,
        );
  const liveContent =
    !liveTurn.content && restoredAssistant
      ? restoredAssistant.content
      : liveTurn.content;
  const liveAssistant: ConversationMessage = {
    id: `live-${liveTurn.turnId}-assistant`,
    role: "assistant",
    content: liveContent,
    turnId: liveTurn.turnId,
    ...(liveTurn.error && liveExecutionStatus === "error"
      ? { error: liveTurn.error }
      : {}),
    execution: {
      status: liveExecutionStatus,
      isExpanded: liveExecutionStatus === "running",
      steps: liveSteps,
      summary: executionSummary(liveExecutionStatus, liveSteps.length),
    },
    turnItems: liveTurnItems,
  };

  if (assistantAfterLiveUser >= 0) {
    return messages.map((message, index) =>
      index === lastUserIndex
        ? { ...message, turnId: liveTurn.turnId }
        : index === assistantAfterLiveUser
          ? liveAssistant
          : message,
    );
  }
  if (hasLiveUser) {
    return [
      ...messages.map((message, index) =>
        index === lastUserIndex
          ? { ...message, turnId: liveTurn.turnId }
          : message,
      ),
      liveAssistant,
    ];
  }
  return [
    ...messages,
    {
      id: `live-${liveTurn.turnId}-user`,
      role: "user",
      content: liveTurn.prompt,
      turnId: liveTurn.turnId,
    },
    liveAssistant,
  ];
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
  const lastTurnItem = activeAssistant?.turnItems?.at(-1);
  const activeActivityId =
    lastTurnItem?.type === "activity" ? lastTurnItem.id : null;
  const activeBodyId = lastTurnItem?.type === "body" ? lastTurnItem.id : null;
  const lastExecutionStep = activeAssistant?.execution?.steps.at(-1);
  const latestAssistant = [...messages]
    .reverse()
    .find((message) => message.role === "assistant" && message.execution);
  return {
    messages,
    status: activeAssistant
      ? "running"
      : (latestAssistant?.execution?.status ?? "completed"),
    activeTurnId: activeAssistant?.turnId ?? null,
    activeAssistantId: activeAssistant?.id ?? null,
    activeActivityId,
    activeBodyId,
    activeThinkingStepId:
      lastTurnItem?.type === "activity" &&
      lastTurnItem.execution.steps.at(-1)?.kind === "thinking" &&
      lastExecutionStep?.kind === "thinking"
        ? lastExecutionStep.id
        : null,
    activeTurnHadError: false,
    seenEventIds: new Set(),
    settledTurnIds: new Set(),
    interruptedTurnIds: new Set(),
    assistantSegmentOwners: new Map(),
    assistantSegmentContents: new Map(),
  };
}

export function interruptActiveTurn(
  state: ConversationStreamState,
): ConversationStreamState {
  const activeAssistant = state.activeAssistantId
    ? state.messages.find((message) => message.id === state.activeAssistantId)
    : undefined;
  const turnId = state.activeTurnId ?? activeAssistant?.turnId;
  if (!activeAssistant && !turnId) return state;

  const isActiveMessage = (message: ConversationMessage) =>
    message.role === "assistant" &&
    ((state.activeAssistantId !== null &&
      message.id === state.activeAssistantId) ||
      (turnId !== undefined && message.turnId === turnId));
  const messages = state.messages.map((message) => {
    if (!isActiveMessage(message)) return message;
    const nextMessage = { ...message };
    delete nextMessage.error;
    if (message.execution) {
      nextMessage.execution = {
        ...message.execution,
        status: "interrupted",
        isExpanded: false,
        retry: undefined,
        summary: executionSummary(
          "interrupted",
          message.execution.steps.length,
        ),
      };
    }
    if (message.turnItems) {
      nextMessage.turnItems = finalizeTurnItems(
        message.turnItems,
        "interrupted",
      );
    }
    return nextMessage;
  });
  const settledTurnIds = new Set(state.settledTurnIds);
  const interruptedTurnIds = new Set(state.interruptedTurnIds);
  if (turnId) settledTurnIds.add(turnId);
  if (turnId) interruptedTurnIds.add(turnId);
  return {
    ...state,
    messages,
    status: "interrupted",
    activeTurnId: null,
    activeAssistantId: null,
    activeActivityId: null,
    activeBodyId: null,
    activeThinkingStepId: null,
    activeTurnHadError: false,
    settledTurnIds,
    interruptedTurnIds,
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
    activeActivityId: `${idPrefix}-assistant-activity-0`,
    activeBodyId: null,
    activeThinkingStepId: null,
    activeTurnHadError: false,
    interruptedTurnIds: new Set(),
  };
}

export function removeLiveTurn(
  state: ConversationStreamState,
  turnId: string,
): ConversationStreamState {
  const messages = state.messages.filter(
    (message) => message.turnId !== turnId,
  );
  const next = createConversationStreamState(messages);
  return {
    ...next,
    seenEventIds: state.seenEventIds,
    settledTurnIds: state.settledTurnIds,
    interruptedTurnIds: state.interruptedTurnIds,
    assistantSegmentOwners: state.assistantSegmentOwners,
    assistantSegmentContents: state.assistantSegmentContents,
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
  if (
    !event.turnId &&
    state.activeAssistantId === null &&
    state.interruptedTurnIds.size > 0
  ) {
    return false;
  }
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
      turnItems: [
        createActivityItem(`${assistantId}-activity-0`, "running", true),
      ],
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
  if (event.type !== "thinking_delta" && event.type !== "session_ready") {
    state =
      state.activeThinkingStepId === null
        ? state
        : { ...state, activeThinkingStepId: null };
  }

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
    const finalizedMessages = messages.map((message) =>
      matchesTurn(message)
        ? {
            ...message,
            turnItems: finalizeTurnItems(turnItemsForMessage(message), status),
          }
        : message,
    );
    const settledTurnIds = new Set(state.settledTurnIds);
    if (turnId) settledTurnIds.add(turnId);
    return {
      ...state,
      messages: finalizedMessages,
      status,
      activeTurnId: null,
      activeAssistantId: null,
      activeActivityId: null,
      activeBodyId: null,
      activeThinkingStepId: null,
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
    const withItems = updateTurnItemsForEvent(next, event, (message) => {
      const ensured = ensureActivityItem(
        turnItemsForMessage(message),
        message.id,
      );
      const steps = ensured.activity.execution.steps;
      return {
        items: updateActivityItem(
          ensured.items,
          ensured.activity.id,
          (item) => ({
            ...item,
            execution: {
              ...item.execution,
              status: "error",
              isExpanded: false,
              retry: undefined,
              summary: executionSummary("error", steps.length),
            },
          }),
        ),
        activityId: ensured.activity.id,
        bodyId: null,
        thinkingStepId: null,
      };
    });
    const settledTurnIds = new Set(withItems.settledTurnIds);
    const turnId = event.turnId ?? next.activeTurnId;
    if (turnId) settledTurnIds.add(turnId);
    return {
      ...withItems,
      status: "error",
      activeTurnId: null,
      activeAssistantId: null,
      activeActivityId: null,
      activeBodyId: null,
      activeThinkingStepId: null,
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
    const withItems = updateTurnItemsForEvent(next, event, (message) => {
      const ensured = ensureActivityItem(
        turnItemsForMessage(message),
        message.id,
      );
      const item = {
        ...ensured.activity,
        execution: {
          ...ensured.activity.execution,
          status: "running" as const,
          isExpanded: true,
          retry: {
            attempt: event.attempt,
            maxAttempts: event.maxAttempts,
            delayMs: event.delayMs,
            errorMessage: event.errorMessage,
          },
          summary: `正在自动重试 (${event.attempt}/${event.maxAttempts})...`,
        },
      };
      return {
        items: updateActivityItem(
          ensured.items,
          ensured.activity.id,
          () => item,
        ),
        activityId: item.id,
        bodyId: null,
        thinkingStepId: null,
      };
    });
    const settledTurnIds = new Set(withItems.settledTurnIds);
    if (event.turnId) settledTurnIds.delete(event.turnId);
    return {
      ...withItems,
      status: "running",
      activeTurnId: event.turnId ?? next.activeTurnId,
      activeAssistantId: withItems.activeAssistantId,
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
    const withItems = updateTurnItemsForEvent(next, event, (message, current) =>
      appendBodyToTurn(message, event.delta, current.activeBodyId, false),
    );
    return updateAssistantExecution(withItems, target.assistantId, labels);
  }

  if (event.type === "assistant_final") {
    if (!event.content) return state;
    const target = ensureAssistantForEvent(state, event);
    const next = updateAssistantSegment(
      state,
      event,
      target.assistantId,
      event.content,
    );
    const withItems = updateTurnItemsForEvent(next, event, (message, current) =>
      appendBodyToTurn(message, event.content, current.activeBodyId, true),
    );
    return {
      ...withItems,
      activeActivityId: null,
      activeBodyId: null,
      activeThinkingStepId: null,
    };
  }

  if (event.type === "thinking_delta") {
    if (!event.delta) return state;
    const target = ensureAssistantForEvent(state, event);
    const targetMessage = target.messages.find(
      (message) => message.id === target.assistantId,
    );
    if (!targetMessage?.execution) return state;

    const existing = state.activeThinkingStepId
      ? targetMessage.execution.steps.find(
          (step) => step.id === state.activeThinkingStepId,
        )
      : undefined;
    const thinkingStepId =
      existing?.id ??
      `thinking-${target.assistantId}-${
        targetMessage.execution.steps.filter((step) => step.kind === "thinking")
          .length
      }`;
    const steps = existing
      ? targetMessage.execution.steps.map((step) =>
          step.id === thinkingStepId
            ? { ...step, detail: step.detail + event.delta }
            : step,
        )
      : [
          ...targetMessage.execution.steps,
          {
            id: thinkingStepId,
            kind: "thinking" as const,
            label: labels.thinking,
            detail: event.delta,
          },
        ];

    const next = {
      ...state,
      messages: updateAssistantMessage(
        target.messages,
        target.assistantId,
        (message) => ({
          ...ensureAssistantTimestamp(message),
          turnId: event.turnId ?? message.turnId,
          execution: message.execution
            ? {
                ...message.execution,
                status: "running",
                retry: undefined,
                steps,
                summary: executionSummaryFor(labels, "running", steps),
              }
            : message.execution,
        }),
      ),
      activeAssistantId: target.assistantId,
      activeThinkingStepId: thinkingStepId,
      ...(event.turnId && state.activeTurnId === null
        ? { activeTurnId: event.turnId }
        : {}),
    };
    return updateTurnItemsForEvent(next, event, (message) =>
      appendThinkingToTurn(message, event.delta, labels),
    );
  }

  if (event.type === "tool_start") {
    const next = updateActiveAssistant(state, event, (message) => {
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
    return updateTurnItemsForEvent(next, event, (message) =>
      appendToolToTurn(message, event, labels),
    );
  }

  if (event.type === "tool_update" || event.type === "tool_end") {
    const next = updateActiveAssistant(state, event, (message) => {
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
    return updateTurnItemsForEvent(next, event, (message) =>
      appendToolToTurn(message, event, labels),
    );
  }

  return state;
}
