import { describe, expect, it } from "vitest";
import {
  completeExecution,
  createConversationFromHistory,
  createLiveConversation,
  failExecution,
  toggleExecutionProcess,
  type ExecutionProcess,
} from "../src/ui/features/conversation/conversation-state";

describe("conversation state", () => {
  it("starts a live assistant response with an empty execution process", () => {
    const messages = createLiveConversation("Polish the home experience");
    const assistantMessage = messages.find(({ role }) => role === "assistant");

    expect(messages[0]).toMatchObject({
      role: "user",
      content: "Polish the home experience",
    });
    expect(assistantMessage?.execution).toMatchObject({
      status: "running",
      isExpanded: true,
    });
    expect(assistantMessage?.execution?.steps).toHaveLength(0);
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

  it("turns persisted Pi messages into displayable conversation messages", () => {
    expect(
      createConversationFromHistory({
        messages: [
          {
            id: "user-1",
            role: "user",
            content: "先检查项目",
            tools: [],
            status: "completed",
          },
          {
            id: "assistant-1",
            role: "assistant",
            content: "我检查好了。",
            tools: [
              {
                id: "tool-1",
                name: "read",
                output: "package.json",
                isError: false,
              },
            ],
            status: "completed",
          },
        ],
      }),
    ).toEqual([
      {
        id: "history-user-1",
        role: "user",
        content: "先检查项目",
      },
      {
        id: "history-assistant-1",
        role: "assistant",
        content: "我检查好了。",
        execution: {
          status: "completed",
          isExpanded: false,
          summary: "已完成 · 1 个步骤",
          steps: [
            {
              id: "tool-1",
              kind: "tool",
              label: "read",
              detail: "package.json",
            },
          ],
        },
      },
    ]);
  });

  it("keeps persisted assistant errors visible", () => {
    const [message] = createConversationFromHistory({
      messages: [
        {
          id: "assistant-error",
          role: "assistant",
          content: "",
          tools: [],
          status: "error",
          error: "模型请求失败",
        },
      ],
    });

    expect(message).toMatchObject({
      role: "assistant",
      content: "",
      error: "模型请求失败",
      execution: {
        status: "error",
        summary: "执行失败 · 0 个步骤",
      },
    });
  });

  it("marks a failed execution separately from a completed execution", () => {
    const process: ExecutionProcess = {
      status: "running",
      isExpanded: true,
      steps: [],
      summary: "正在执行 · 0 个步骤",
    };

    expect(failExecution(process)).toMatchObject({
      status: "error",
      isExpanded: false,
      summary: "执行失败 · 0 个步骤",
    });
  });
});
