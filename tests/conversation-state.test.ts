import { describe, expect, it } from "vitest";
import {
  completeExecution,
  createDemoConversation,
  toggleExecutionProcess,
  type ExecutionProcess,
} from "../src/ui/features/conversation/conversation-state";

describe("conversation state", () => {
  it("starts a demo assistant response with its execution process open", () => {
    const messages = createDemoConversation("Polish the home experience");
    const assistantMessage = messages.find(({ role }) => role === "assistant");

    expect(messages[0]).toMatchObject({
      role: "user",
      content: "Polish the home experience",
    });
    expect(assistantMessage?.execution).toMatchObject({
      status: "running",
      isExpanded: true,
    });
    expect(assistantMessage?.execution?.steps).toHaveLength(3);
  });

  it("collapses the execution process when the response completes", () => {
    const runningProcess: ExecutionProcess = {
      status: "running",
      isExpanded: true,
      steps: [],
      summary: "正在执行 0 个步骤",
    };

    expect(completeExecution(runningProcess)).toMatchObject({
      status: "completed",
      isExpanded: false,
    });
  });

  it("allows a completed execution process to be opened and closed manually", () => {
    const completedProcess: ExecutionProcess = {
      status: "completed",
      isExpanded: false,
      steps: [],
      summary: "已完成 · 0 个步骤",
    };

    const expanded = toggleExecutionProcess(completedProcess);

    expect(expanded.isExpanded).toBe(true);
    expect(toggleExecutionProcess(expanded).isExpanded).toBe(false);
  });
});
