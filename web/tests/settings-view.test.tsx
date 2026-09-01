import { fireEvent, screen, waitFor, within } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../src/i18n/i18n";
import type { AgentClient, AgentSettings } from "../src/client/agent-contract";
import { SettingsView } from "../src/ui/features/settings/SettingsView";
import { createExplicitTestBridge } from "./support/test-agent-client";

function renderSettings(
  entryId: string,
  onEntrySelect = vi.fn(),
  agentBridge?: AgentClient,
) {
  return render(() => (
    <I18nProvider initialPreference="system">
      <SettingsView
        agentBridge={agentBridge}
        entryId={entryId}
        onEntrySelect={onEntrySelect}
      />
    </I18nProvider>
  ));
}

describe("SettingsView", () => {
  it("renders all non-collapsible groups and the default detail entry", () => {
    renderSettings("general");

    expect(screen.getByRole("heading", { name: "常规" })).toBeTruthy();
    expect(document.querySelector(".settings-view .eyebrow")).toBeNull();
    expect(document.querySelector(".settings-detail__eyebrow")).toBeNull();
    expect(screen.getByRole("navigation", { name: "设置导航" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "用户界面" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "模型" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "能力" })).toBeNull();
    expect(screen.getByRole("region", { name: "环境" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "上下文管理" })).toBeNull();
    expect(screen.queryByRole("button", { name: "连招" })).toBeNull();
    expect(screen.queryByRole("button", { name: "工具" })).toBeNull();
    expect(screen.queryByRole("button", { name: "命令" })).toBeNull();
    expect(screen.queryByRole("button", { name: "拓展包" })).toBeNull();
    expect(screen.queryByRole("button", { name: "MCP" })).toBeNull();
    expect(screen.getByRole("button", { name: "模型接入" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "API" })).toBeNull();
    expect(screen.queryByRole("button", { name: "OAuth" })).toBeNull();
    expect(
      Array.from(
        screen.getByRole("region", { name: "环境" }).querySelectorAll("button"),
      ).map((button) => button.textContent),
    ).toEqual(["存储", "环境完整性", "迁移与修复", "调试", "反馈"]);
    expect(screen.queryByRole("button", { name: "提示词" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Browser Use" })).toBeNull();
    expect(screen.getByRole("searchbox", { name: "搜索设置" })).toBeTruthy();
    expect(screen.queryByText("Pi + 已保存")).toBeNull();
  });

  it("filters the internal navigation as the user types", async () => {
    renderSettings("general");

    await fireEvent.input(screen.getByRole("searchbox", { name: "搜索设置" }), {
      target: { value: "模型" },
    });

    expect(screen.getByRole("button", { name: "模型接入" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "API" })).toBeNull();
    expect(screen.queryByText("没有匹配的设置")).toBeNull();
  });

  it("does not repeat the settings header above model access", () => {
    renderSettings("oauth-api");

    expect(
      screen.queryByRole("heading", { name: "设置 · 模型接入" }),
    ).toBeNull();
    expect(screen.getByRole("heading", { name: "模型接入" })).toBeTruthy();
  });

  it("renders home, sidebar, and conversation as appearance sections", () => {
    renderSettings("appearance");

    for (const label of ["主页", "侧栏", "对话页"]) {
      expect(screen.queryByRole("button", { name: label })).toBeNull();
      expect(screen.getByRole("heading", { name: label })).toBeTruthy();
    }
  });

  it("renders the planned general controls and keeps tips under appearance", async () => {
    renderSettings("general");

    expect(screen.getByRole("combobox", { name: "语言" })).toBeTruthy();
    expect(
      screen.getByRole("combobox", { name: "启动时窗口形态" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("combobox", { name: "启动时默认会话" }),
    ).toBeTruthy();
    expect(screen.getByRole("heading", { name: "应用更新" })).toBeTruthy();
    expect(screen.getByText("当前版本 v0.1.0")).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "检查更新" }));
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain(
        "更新检查服务暂未接入",
      ),
    );
    expect(screen.queryByRole("checkbox", { name: "显示操作提示" })).toBeNull();

    renderSettings("appearance");
    expect(screen.getByRole("checkbox", { name: "显示操作提示" })).toBeTruthy();
    for (const label of [
      "内容密度",
      "启用短动效",
      "启动页",
      "显示欢迎语",
      "默认宽度",
      "显示搜索入口",
      "自动滚动",
    ]) {
      expect(screen.queryByText(label)).toBeNull();
    }
  });

  it("keeps capability management out of settings", () => {
    renderSettings("general");

    expect(screen.queryByText("内置预设连招")).toBeNull();
    expect(screen.queryByText("读取文件内容。")).toBeNull();
    expect(screen.queryByRole("heading", { name: "用户技能" })).toBeNull();
  });

  it("shows deferred pages as being in development without their old controls", () => {
    for (const entryId of [
      "behavior",
      "tray",
      "reverse-proxy",
      "storage",
      "migration-repair",
      "feedback",
    ]) {
      const view = renderSettings(entryId);
      expect(
        within(view.container).getByRole("heading", { name: "开发中" }),
      ).toBeTruthy();
      expect(
        within(view.container).getByText(
          "该设置页面正在开发中，当前没有可用设置。",
        ),
      ).toBeTruthy();
      view.unmount();
    }
  });

  it("keeps each setting row's control inside one dedicated layout area", () => {
    const view = renderSettings("appearance");

    const rows = view.container.querySelectorAll(".settings-control-row");
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.querySelector(".settings-control-row__control")).toBeTruthy();
    }
  });

  it("renders detail content inside a centered content column", () => {
    const view = renderSettings("appearance");

    expect(
      view.container.querySelector(".settings-detail__content"),
    ).toBeTruthy();
  });

  it("shows an accessible empty state when no entry matches", async () => {
    renderSettings("general");

    await fireEvent.input(screen.getByRole("searchbox", { name: "搜索设置" }), {
      target: { value: "does-not-exist" },
    });

    expect(
      screen.getByRole("status", { name: "搜索设置" }).textContent,
    ).toContain("没有匹配的设置");
  });

  it("reports entry selection and gives immediate mock feedback for controls", async () => {
    const onEntrySelect = vi.fn();
    renderSettings("appearance", onEntrySelect);

    await fireEvent.click(screen.getByRole("button", { name: "常规" }));
    expect(onEntrySelect).toHaveBeenCalledWith("general");

    const theme = screen.getByRole("combobox", { name: "主题" });
    await fireEvent.click(theme);
    await fireEvent.click(screen.getByRole("option", { name: "跟随系统" }));
    expect(
      screen.getByRole("status", { name: "设置反馈" }).textContent,
    ).toContain("主题：跟随系统");
  });

  it("renders select controls as accessible custom listboxes", async () => {
    renderSettings("general");

    const trigger = screen.getByRole("combobox", { name: "语言" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    await fireEvent.click(trigger);
    expect(screen.getByRole("listbox", { name: "语言" })).toBeTruthy();
    expect(
      screen
        .getByRole("option", { name: "跟随系统" })
        .getAttribute("aria-selected"),
    ).toBe("true");

    await fireEvent.click(screen.getByRole("option", { name: "简体中文" }));
    expect(trigger.textContent).toContain("简体中文");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(
      screen.getByRole("status", { name: "设置反馈" }).textContent,
    ).toContain("语言：简体中文");
  });

  it("supports keyboard navigation and escape for custom listboxes", async () => {
    renderSettings("general");

    const trigger = screen.getByRole("combobox", { name: "语言" });
    await fireEvent.click(trigger);
    await fireEvent.keyDown(trigger, { key: "ArrowDown" });
    await fireEvent.keyDown(trigger, { key: "Enter" });

    expect(trigger.textContent).toContain("简体中文");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    await fireEvent.click(trigger);
    await fireEvent.keyDown(trigger, { key: "Escape" });
    expect(screen.queryByRole("listbox", { name: "语言" })).toBeNull();

    await fireEvent.click(trigger);
    await fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("listbox", { name: "语言" })).toBeNull();
  });

  it("switches all web copy immediately without restarting", async () => {
    renderSettings("general");

    const language = screen.getByRole("combobox", { name: "语言" });
    await fireEvent.click(language);
    await fireEvent.click(screen.getByRole("option", { name: "English" }));

    expect(
      screen.getByRole("navigation", { name: "Settings navigation" }),
    ).toBeTruthy();
    expect(screen.getByRole("heading", { name: "General" })).toBeTruthy();
    expect(
      screen.getByRole("combobox", { name: "Startup window state" }),
    ).toBeTruthy();
    expect(document.documentElement.lang).toBe("en-US");
  });

  it("restores saved controls and keeps them after the settings page remounts", async () => {
    class StatefulSettingsBridge {
      savedSettings: AgentSettings = {
        theme: "奶油绿",
        "browser-use": true,
      };

      loadSettings() {
        return Promise.resolve({ ...this.savedSettings });
      }

      saveSettings(nextSettings: AgentSettings) {
        this.savedSettings = { ...nextSettings };
        return Promise.resolve();
      }
    }

    const bridge = new StatefulSettingsBridge();
    const loadSettings = vi.spyOn(bridge, "loadSettings");
    const saveSettings = vi.spyOn(bridge, "saveSettings");
    const agentBridge = bridge as unknown as AgentClient;

    const firstView = renderSettings("appearance", vi.fn(), agentBridge);
    const theme = screen.getByRole("combobox", { name: "主题" });
    await fireEvent.click(theme);
    await fireEvent.click(screen.getByRole("option", { name: "跟随系统" }));
    await waitFor(() =>
      expect(saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({ theme: "跟随系统" }),
      ),
    );
    firstView.unmount();

    renderSettings("appearance", vi.fn(), agentBridge);
    await waitFor(() =>
      expect(
        screen.getByRole("combobox", { name: "主题" }).textContent,
      ).toContain("奶油绿"),
    );

    expect(loadSettings).toHaveBeenCalled();
  });
});
