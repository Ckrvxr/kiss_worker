import { fireEvent, screen, waitFor } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import type {
  AgentClient,
  ScheduledTask,
  ScheduledTasksResponse,
} from "../src/client/agent-contract";
import { ScheduledView } from "../src/ui/features/scheduled/ScheduledView";
import { createExplicitTestBridge } from "./support/test-agent-client";

const emptySnapshot: ScheduledTasksResponse = {
  tasks: [],
  executions: {},
};

describe("ScheduledView", () => {
  it("creates a natural-language interval task through the client", async () => {
    const createdTask: ScheduledTask = {
      id: "scheduled-ui-1" as never,
      title: "整理资料",
      instruction: "整理今天的研究资料",
      cwd: "/Users/me/project",
      schedule: {
        kind: "interval",
        intervalMinutes: 60,
        timeZone: "Asia/Shanghai",
      },
      status: "active",
      nextRunAt: "2026-09-01T01:00:00.000Z",
      lastRunAt: null,
      createdAt: "2026-09-01T00:00:00.000Z",
      updatedAt: "2026-09-01T00:00:00.000Z",
    };
    const createScheduledTask = vi.fn(async () => createdTask);
    const bridge: AgentClient = {
      ...createExplicitTestBridge(),
      getScheduledTasks: vi.fn(async () => emptySnapshot),
      createScheduledTask,
    };

    render(() => <ScheduledView agentBridge={bridge} />);
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: "新建计划任务" }),
      ).toBeTruthy(),
    );

    await fireEvent.input(screen.getByRole("textbox", { name: "标题" }), {
      target: { value: "整理资料" },
    });
    await fireEvent.input(
      screen.getByRole("textbox", { name: "自然语言指令" }),
      { target: { value: "整理今天的研究资料" } },
    );
    await fireEvent.input(screen.getByRole("textbox", { name: "工作目录" }), {
      target: { value: "/Users/me/project" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "创建任务" }));

    await waitFor(() => expect(createScheduledTask).toHaveBeenCalledOnce());
    expect(createScheduledTask).toHaveBeenCalledWith({
      title: "整理资料",
      instruction: "整理今天的研究资料",
      cwd: "/Users/me/project",
      schedule: {
        kind: "interval",
        intervalMinutes: 60,
        timeZone: expect.any(String),
      },
    });
    expect(screen.getByRole("heading", { name: "已有计划任务" })).toBeTruthy();
  });

  it("shows persisted tasks and exposes pause, run, and delete actions", async () => {
    const task: ScheduledTask = {
      id: "scheduled-ui-2" as never,
      title: "每日检查",
      instruction: "检查项目状态",
      cwd: "/Users/me/project",
      schedule: {
        kind: "daily",
        timeOfDay: "09:00",
        timeZone: "Asia/Shanghai",
      },
      status: "active",
      nextRunAt: "2026-09-01T01:00:00.000Z",
      lastRunAt: null,
      createdAt: "2026-09-01T00:00:00.000Z",
      updatedAt: "2026-09-01T00:00:00.000Z",
    };
    const snapshot = { tasks: [task], executions: {} };
    const setStatus = vi.fn(async () => ({
      ...task,
      status: "paused" as const,
    }));
    const runNow = vi.fn(async () => ({
      id: "execution-ui-2" as never,
      taskId: task.id,
      status: "succeeded" as const,
      startedAt: "2026-09-01T00:00:00.000Z",
      finishedAt: "2026-09-01T00:00:01.000Z",
    }));
    const deleteTask = vi.fn(async () => undefined);
    const bridge: AgentClient = {
      ...createExplicitTestBridge(),
      getScheduledTasks: vi.fn(async () => snapshot),
      setScheduledTaskStatus: setStatus,
      runScheduledTask: runNow,
      deleteScheduledTask: deleteTask,
    };
    vi.spyOn(window, "confirm").mockReturnValue(true);

    render(() => <ScheduledView agentBridge={bridge} />);
    await waitFor(() => expect(screen.getByText("每日检查")).toBeTruthy());
    await fireEvent.click(screen.getByRole("button", { name: "暂停" }));
    await fireEvent.click(screen.getByRole("button", { name: "立即执行" }));
    await fireEvent.click(screen.getByRole("button", { name: "删除" }));

    expect(setStatus).toHaveBeenCalledWith({
      taskId: task.id,
      status: "paused",
    });
    expect(runNow).toHaveBeenCalledWith(task.id);
    expect(deleteTask).toHaveBeenCalledWith(task.id);
    vi.restoreAllMocks();
  });

  it("creates a trigger-bound task and can send its trigger", async () => {
    const triggerTask: ScheduledTask = {
      id: "scheduled-ui-trigger" as never,
      title: "资料更新后整理",
      instruction: "整理刚更新的研究资料",
      cwd: "/Users/me/project",
      schedule: {
        kind: "trigger",
        trigger: "research.updated",
        timeZone: "Asia/Shanghai",
      },
      status: "active",
      nextRunAt: null,
      lastRunAt: null,
      createdAt: "2026-09-01T00:00:00.000Z",
      updatedAt: "2026-09-01T00:00:00.000Z",
    };
    const triggerScheduledTasks = vi.fn(async () => []);
    const bridge: AgentClient = {
      ...createExplicitTestBridge(),
      getScheduledTasks: vi.fn(async () => ({
        tasks: [triggerTask],
        executions: {},
      })),
      triggerScheduledTasks,
    };

    render(() => <ScheduledView agentBridge={bridge} />);
    await waitFor(() =>
      expect(screen.getByText("资料更新后整理")).toBeTruthy(),
    );
    await fireEvent.click(screen.getByRole("button", { name: "发送触发" }));

    expect(triggerScheduledTasks).toHaveBeenCalledWith("research.updated");
  });
});
