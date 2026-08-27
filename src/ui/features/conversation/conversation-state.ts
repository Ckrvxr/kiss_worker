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

const demoSteps: ExecutionStep[] = [
  {
    id: "understand-request",
    kind: "thinking",
    label: "理解任务",
    detail: "整理目标，确认这次修改需要保持现有的 Home 体验。",
  },
  {
    id: "inspect-project",
    kind: "execution",
    label: "检查项目结构",
    detail: "查看页面、组件和样式 token，寻找可以复用的实现。",
  },
  {
    id: "prepare-plan",
    kind: "tool",
    label: "整理执行计划",
    detail: "准备一个小步、可验证的改进顺序。",
  },
];

function executionSummary(status: ExecutionStatus, stepCount: number): string {
  return status === "running"
    ? `正在执行 · ${stepCount} 个步骤`
    : `已完成 · ${stepCount} 个步骤`;
}

export function createDemoConversation(
  prompt: string,
  idPrefix = "demo",
): ConversationMessage[] {
  const steps = demoSteps.map((step) => ({
    ...step,
    id: `${idPrefix}-${step.id}`,
  }));

  return [
    {
      id: `${idPrefix}-user`,
      role: "user",
      content: prompt,
    },
    {
      id: `${idPrefix}-assistant`,
      role: "assistant",
      content: "我已经梳理好方向，接下来会把改动拆成几个清晰的小步骤。",
      execution: {
        status: "running",
        isExpanded: true,
        steps,
        summary: executionSummary("running", steps.length),
      },
    },
  ];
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
