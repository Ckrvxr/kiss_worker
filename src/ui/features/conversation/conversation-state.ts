import type { AgentSessionHistory } from "../../../bridge/agent-contract";

export type ConversationRole = "user" | "assistant";
export type ExecutionStepKind = "thinking" | "execution" | "tool";
export type ExecutionStatus = "running" | "completed";

export type ExecutionStep = {
  id: string;
  kind: ExecutionStepKind;
  label: string;
  detail: string;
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
  execution?: ExecutionProcess;
};

function executionSummary(status: ExecutionStatus, stepCount: number): string {
  return status === "running"
    ? `正在执行 · ${stepCount} 个步骤`
    : `已完成 · ${stepCount} 个步骤`;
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
      detail: tool.output || (tool.isError ? "执行失败" : "已完成"),
    }));
    const content = message.error
      ? message.content
        ? `${message.content}\n\n执行失败：${message.error}`
        : `执行失败：${message.error}`
      : message.content;

    return {
      id: `history-${message.id}`,
      role: "assistant",
      content,
      execution: {
        status: "completed",
        isExpanded: false,
        steps,
        summary: executionSummary("completed", steps.length),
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

export function toggleExecutionProcess(
  process: ExecutionProcess,
): ExecutionProcess {
  return {
    ...process,
    isExpanded: !process.isExpanded,
  };
}
