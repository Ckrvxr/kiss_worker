import { fireEvent, screen, waitFor } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import type {
  ContextPromptModule,
  ContextSnapshot,
} from "@kiss-worker/protocol";

import type { AgentClient } from "../src/client/agent-contract";
import { I18nProvider } from "../src/i18n/i18n";
import { ContextManagementPanel } from "../src/ui/features/capabilities/ContextManagementPanel";

const agentsPath = "/Users/me/.config/kiss_worker/AGENTS.md";

function module(
  id: ContextPromptModule["id"],
  order: number,
  content: string,
  options: Partial<ContextPromptModule> = {},
): ContextPromptModule {
  return {
    id,
    order,
    content,
    defaultContent: content,
    editable: false,
    generated: true,
    active: id !== "custom-base",
    included: Boolean(content),
    status: id === "custom-base" ? "inactive" : "readonly",
    ...options,
  };
}

function createSnapshot(): ContextSnapshot {
  return {
    agentsFile: { path: agentsPath, exists: true, content: "# Global rules\n" },
    promptAssembly: {
      mode: "default",
      modules: [
        module("custom-base", 0, "", { editable: true, generated: false }),
        module("identity", 1, "You are Pi's coding assistant.", {
          editable: true,
          generated: false,
          included: true,
          status: "default",
        }),
        module("tools", 2, "Available tools:\n- read: Read files", {
          included: true,
        }),
        module("guidelines", 3, "Guidelines:\n- Be concise", {
          included: true,
        }),
        module("documentation", 4, "Pi documentation\n- Main docs", {
          editable: true,
          generated: false,
          included: true,
          status: "default",
        }),
        module("append", 5, "Use the project language.", {
          editable: true,
          generated: false,
          included: true,
          status: "default",
        }),
        module(
          "project-context",
          6,
          "<project_context>\n# Global rules\n</project_context>",
          {
            included: true,
          },
        ),
        module("skills", 7, "<available_skills>\n</available_skills>", {
          included: true,
        }),
        module("cwd", 8, "Current working directory: /workspace/app", {
          included: true,
        }),
      ],
    },
  };
}

function renderContext(agentBridge: AgentClient) {
  return render(() => (
    <I18nProvider initialPreference="zh-CN">
      <ContextManagementPanel agentBridge={agentBridge} />
    </I18nProvider>
  ));
}

describe("ContextManagementPanel", () => {
  it("shows Pi's fixed assembly order and read-only dynamic modules", async () => {
    const snapshot = createSnapshot();
    const bridge = {
      getContextSnapshot: vi.fn(async () => snapshot),
    } as unknown as AgentClient;

    renderContext(bridge);

    await waitFor(() => expect(screen.getByText("Pi 提示词拼装")).toBeTruthy());
    expect(screen.getByText("1 / 角色定位")).toBeTruthy();
    expect(screen.getByText("2 / 可用工具")).toBeTruthy();
    expect(screen.getByText("3 / Guidelines")).toBeTruthy();
    expect(screen.getByText("4 / Pi 文档")).toBeTruthy();
    expect(screen.getByText("8 / 当前工作目录")).toBeTruthy();
    expect(screen.getByText(/Available tools:/).textContent).toContain(
      "Available tools:\n- read: Read files",
    );
    expect(screen.getAllByText("动态生成，只读").length).toBeGreaterThan(0);
    expect(document.querySelector('[draggable="true"]')).toBeNull();
    expect(
      document.querySelectorAll(".context-management__switch"),
    ).toHaveLength(0);
  });

  it("edits source-backed modules and the global AGENTS file", async () => {
    const snapshot = createSnapshot();
    const bridge = {
      getContextSnapshot: vi.fn(async () => snapshot),
      saveAgentsFile: vi.fn(async ({ content }: { content: string }) => ({
        ...snapshot,
        agentsFile: { ...snapshot.agentsFile, content },
      })),
      savePromptModule: vi.fn(
        async ({
          moduleId,
          content,
        }: {
          moduleId: ContextPromptModule["id"];
          content: string;
        }) => ({
          ...snapshot,
          promptAssembly: {
            ...snapshot.promptAssembly,
            modules: snapshot.promptAssembly.modules.map((item) =>
              item.id === moduleId
                ? {
                    ...item,
                    content,
                    customContent: content,
                    status: "custom" as const,
                  }
                : item,
            ),
          },
        }),
      ),
    } as unknown as AgentClient;

    renderContext(bridge);
    await waitFor(() =>
      expect(screen.getByLabelText("角色定位内容")).toBeTruthy(),
    );

    await fireEvent.change(screen.getByLabelText("角色定位内容"), {
      target: { value: "You are my focused coding partner." },
    });
    await fireEvent.click(screen.getByRole("button", { name: "保存角色定位" }));
    await waitFor(() =>
      expect(bridge.savePromptModule).toHaveBeenCalledWith({
        moduleId: "identity",
        content: "You are my focused coding partner.",
      }),
    );

    await fireEvent.change(screen.getByLabelText("AGENTS.md 内容"), {
      target: { value: "# Updated global rules\n" },
    });
    await fireEvent.click(
      screen.getByRole("button", { name: "保存 AGENTS.md" }),
    );
    await waitFor(() =>
      expect(bridge.saveAgentsFile).toHaveBeenCalledWith({
        content: "# Updated global rules\n",
      }),
    );
  });

  it("restores one module or all modules through explicit actions", async () => {
    const snapshot = createSnapshot();
    const bridge = {
      getContextSnapshot: vi.fn(async () => snapshot),
      restorePromptModule: vi.fn(async () => snapshot),
      restoreAllPromptModules: vi.fn(async () => snapshot),
    } as unknown as AgentClient;

    renderContext(bridge);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "还原角色定位" })).toBeTruthy(),
    );
    await fireEvent.click(screen.getByRole("button", { name: "还原角色定位" }));
    await waitFor(() =>
      expect(bridge.restorePromptModule).toHaveBeenCalledWith("identity"),
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "全部还原" })).toHaveProperty(
        "disabled",
        false,
      ),
    );
    await fireEvent.click(screen.getByRole("button", { name: "全部还原" }));
    expect(bridge.restoreAllPromptModules).toHaveBeenCalledOnce();
  });
});
