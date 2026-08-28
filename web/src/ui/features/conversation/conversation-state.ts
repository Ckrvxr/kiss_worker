import type { AgentSessionHistory } from "../../../bridge/agent-contract";

export type ConversationRole = "user" | "assistant";
export type ExecutionStepKind = "thinking" | "execution" | "tool";
export type ExecutionStatus = "running" | "completed" | "error";

export type ExecutionStep = {
  id: string;
  kind: ExecutionStepKind;
  label: string;
  detail: string;
  isError?: boolean;
  error?: string;
};

export type ExecutionProcess = {
  status: ExecutionStatus;
  isExpanded: boolean;
  steps: ExecutionStep[];
  summary: string;
};

export type ConversationMessage = {
  id: string;
  role: ConversationRole;
  content: string;
  error?: string;
  execution?: ExecutionProcess;
};

function executionSummary(status: ExecutionStatus, stepCount: number): string {
  if (status === "running") return `正在执行 · ${stepCount} 个步骤`;
  if (status === "error") return `执行失败 · ${stepCount} 个步骤`;
  return `已完成 · ${stepCount} 个步骤`;
}

export function createLiveConversation(
  prompt: string,
  idPrefix = "live",
): ConversationMessage[] {
  return [
    {
      id: `${idPrefix}-user`,
      role: "user",
      content: prompt,
    },
    {
      id: `${idPrefix}-assistant`,
      role: "assistant",
      content: "",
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
      };
    }

    const steps: ExecutionStep[] = message.tools.map((tool) => ({
      id: tool.id,
      kind: "tool",
      label: tool.name,
      detail: tool.output,
      ...(tool.isError
        ? { isError: true, error: tool.output || undefined }
        : {}),
    }));

    return {
      id: `history-${message.id}`,
      role: "assistant",
      content: message.content,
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
