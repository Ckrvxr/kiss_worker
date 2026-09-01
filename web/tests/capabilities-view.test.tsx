import { fireEvent, screen, waitFor } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import type { SkillCatalog } from "@kiss-worker/protocol";
import type { AgentClient } from "../src/client/agent-contract";
import { I18nProvider } from "../src/i18n/i18n";
import { CapabilitiesView } from "../src/ui/features/capabilities/CapabilitiesView";
import { createExplicitTestBridge } from "./support/test-agent-client";

function renderCapabilities(agentBridge?: AgentClient) {
  return render(() => (
    <I18nProvider initialPreference="zh-CN">
      <CapabilitiesView agentBridge={agentBridge} />
    </I18nProvider>
  ));
}

describe("CapabilitiesView", () => {
  it("renders a horizontal capability workspace with the requested tab order", () => {
    renderCapabilities();

    expect(screen.getByRole("heading", { name: "能力" })).toBeTruthy();
    const tabs = screen
      .getByRole("tablist", { name: "能力分类" })
      .querySelectorAll<HTMLButtonElement>("[role='tab']");

    expect(Array.from(tabs).map((tab) => tab.textContent?.trim())).toEqual([
      "连招",
      "上下文",
      "工具",
      "技能",
      "分析",
    ]);
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("heading", { name: "连招即将推出" })).toBeTruthy();
    expect(screen.getByText("即将推出")).toBeTruthy();
    expect(
      screen.getByText(/工具、MCP、系统软件、Skills 与上下文/),
    ).toBeTruthy();
    expect(document.querySelector(".settings-view")).toBeNull();
  });

  it("shows development states for capability areas that are not ready yet", async () => {
    renderCapabilities();

    await fireEvent.click(screen.getByRole("tab", { name: "上下文" }));
    expect(screen.getByRole("heading", { name: "上下文" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "开发中" })).toBeTruthy();

    await fireEvent.click(screen.getByRole("tab", { name: "分析" }));
    expect(screen.getByRole("heading", { name: "分析" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "开发中" })).toBeTruthy();
  });

  it("supports keyboard navigation across the horizontal tabs", async () => {
    renderCapabilities();

    const combos = screen.getByRole("tab", { name: "连招" });
    combos.focus();
    await fireEvent.keyDown(combos, { key: "ArrowRight" });

    const context = screen.getByRole("tab", { name: "上下文" });
    expect(context.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(context);

    await fireEvent.keyDown(context, { key: "ArrowLeft" });
    expect(combos.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(combos);
  });

  it("moves the existing built-in tool management into the tools tab", async () => {
    const bridge = createExplicitTestBridge({
      settings: { "pi-tool-bash": true },
    });
    renderCapabilities(bridge);

    await fireEvent.click(screen.getByRole("tab", { name: "工具" }));
    expect(screen.getByRole("heading", { name: "工具" })).toBeTruthy();
    expect(screen.getByRole("list", { name: "内置工具" })).toBeTruthy();

    const bash = screen.getByRole("checkbox", { name: "bash" });
    await waitFor(() => expect(bash).toHaveProperty("checked", true));
    await fireEvent.click(bash);

    await waitFor(() =>
      expect(bridge.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ "pi-tool-bash": false }),
      ),
    );
    expect(
      screen.getByRole("status", { name: "能力反馈" }).textContent,
    ).toContain("bash：已关闭");
  });

  it("moves the existing skill management into the skills tab", async () => {
    const catalog: SkillCatalog = {
      groups: [
        {
          scope: "user",
          rootPath: "/Users/test/.agents/skills",
          skills: [],
        },
      ],
    };
    const bridge = Object.assign(createExplicitTestBridge(), {
      getSkillCatalog: vi.fn(async () => catalog),
      setSkillEnabled: vi.fn(async () => catalog),
    }) as unknown as AgentClient;
    renderCapabilities(bridge);

    await fireEvent.click(screen.getByRole("tab", { name: "技能" }));
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "用户技能" })).toBeTruthy(),
    );
    expect(screen.queryByText("设置导航")).toBeNull();
  });
});
