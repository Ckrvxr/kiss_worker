import { fireEvent, screen } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import { SettingsView } from "../src/ui/features/settings/SettingsView";

describe("SettingsView", () => {
  it("renders all non-collapsible groups and the default detail entry", () => {
    render(() => <SettingsView entryId="general" onEntrySelect={vi.fn()} />);

    expect(screen.getByRole("heading", { name: "设置 · 常规" })).toBeTruthy();
    expect(
      screen.getByRole("navigation", { name: "Settings navigation" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("region", { name: "用户界面 USER INTERFACE" }),
    ).toBeTruthy();
    expect(screen.getByRole("region", { name: "模型 MODEL" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "能力 Power" })).toBeTruthy();
    expect(
      screen.getByRole("region", { name: "环境 ENVIRONMENT" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "上下文管理" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "组合技" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "工具" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "拓展包" })).toBeNull();
    expect(screen.queryByRole("button", { name: "MCP" })).toBeNull();
    expect(screen.getByRole("button", { name: "模型接入" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "API" })).toBeNull();
    expect(screen.queryByRole("button", { name: "OAuth" })).toBeNull();
    expect(
      Array.from(
        screen
          .getByRole("region", { name: "环境 ENVIRONMENT" })
          .querySelectorAll("button"),
      ).map((button) => button.textContent),
    ).toEqual(["存储", "环境完整性", "迁移与修复", "调试", "反馈"]);
    expect(screen.queryByRole("button", { name: "提示词" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Browser Use" })).toBeNull();
    expect(
      screen.getByRole("searchbox", { name: "Search settings" }),
    ).toBeTruthy();
  });

  it("filters the internal navigation as the user types", async () => {
    render(() => <SettingsView entryId="general" onEntrySelect={vi.fn()} />);

    await fireEvent.input(
      screen.getByRole("searchbox", { name: "Search settings" }),
      {
        target: { value: "模型" },
      },
    );

    expect(screen.getByRole("button", { name: "模型接入" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "API" })).toBeNull();
    expect(screen.queryByText("没有匹配的设置")).toBeNull();
  });

  it("does not repeat the settings header above model access", () => {
    render(() => <SettingsView entryId="oauth-api" onEntrySelect={vi.fn()} />);

    expect(
      screen.queryByRole("heading", { name: "设置 · 模型接入" }),
    ).toBeNull();
    expect(screen.getByRole("heading", { name: "模型接入" })).toBeTruthy();
  });

  it("renders home, sidebar, and conversation as appearance sections", () => {
    render(() => <SettingsView entryId="appearance" onEntrySelect={vi.fn()} />);

    for (const label of ["主页", "侧栏", "对话页"]) {
      expect(screen.queryByRole("button", { name: label })).toBeNull();
      expect(screen.getByRole("heading", { name: label })).toBeTruthy();
    }
  });

  it("keeps each setting row's control inside one dedicated layout area", () => {
    const view = render(() => (
      <SettingsView entryId="appearance" onEntrySelect={vi.fn()} />
    ));

    const rows = view.container.querySelectorAll(".settings-control-row");
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.querySelector(".settings-control-row__control")).toBeTruthy();
    }
  });

  it("renders detail content inside a centered content column", () => {
    const view = render(() => (
      <SettingsView entryId="appearance" onEntrySelect={vi.fn()} />
    ));

    expect(
      view.container.querySelector(".settings-detail__content"),
    ).toBeTruthy();
  });

  it("renders 组合技 presets as independent mock toggles on the detail page", async () => {
    render(() => <SettingsView entryId="pack" onEntrySelect={vi.fn()} />);

    expect(screen.getByRole("heading", { name: "设置 · 组合技" })).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "内置预设组合技" }),
    ).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "组合包状态" })).toBeNull();
    expect(screen.queryByRole("button", { name: "组合包管理" })).toBeNull();

    const browserUse = screen.getByRole("checkbox", {
      name: "启用 Browser Use",
    });
    const computerUse = screen.getByRole("checkbox", {
      name: "启用 Computer Use",
    });
    expect((browserUse as HTMLInputElement).checked).toBe(false);
    expect((computerUse as HTMLInputElement).checked).toBe(false);

    await fireEvent.click(browserUse);
    await fireEvent.click(computerUse);

    expect((browserUse as HTMLInputElement).checked).toBe(true);
    expect((computerUse as HTMLInputElement).checked).toBe(true);
    expect(
      screen.getByRole("status", { name: "Settings feedback" }).textContent,
    ).toContain("Computer Use：已开启");
  });

  it("shows an accessible empty state when no entry matches", async () => {
    render(() => <SettingsView entryId="general" onEntrySelect={vi.fn()} />);

    await fireEvent.input(
      screen.getByRole("searchbox", { name: "Search settings" }),
      {
        target: { value: "does-not-exist" },
      },
    );

    expect(
      screen.getByRole("status", { name: "Settings search" }).textContent,
    ).toContain("没有匹配的设置");
  });

  it("reports entry selection and gives immediate mock feedback for controls", async () => {
    const onEntrySelect = vi.fn();
    render(() => (
      <SettingsView entryId="general" onEntrySelect={onEntrySelect} />
    ));

    await fireEvent.click(screen.getByRole("button", { name: "外观" }));
    expect(onEntrySelect).toHaveBeenCalledWith("appearance");

    await fireEvent.click(
      screen.getByRole("checkbox", { name: "显示操作提示" }),
    );
    expect(
      screen.getByRole("status", { name: "Settings feedback" }).textContent,
    ).toContain("显示操作提示：已关闭");
  });

  it("renders select controls as accessible custom listboxes", async () => {
    render(() => <SettingsView entryId="general" onEntrySelect={vi.fn()} />);

    const trigger = screen.getByRole("combobox", { name: "语言" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    await fireEvent.click(trigger);
    expect(screen.getByRole("listbox", { name: "语言" })).toBeTruthy();
    expect(
      screen
        .getByRole("option", { name: "演示状态" })
        .getAttribute("aria-selected"),
    ).toBe("true");

    await fireEvent.click(screen.getByRole("option", { name: "简体中文" }));
    expect(trigger.textContent).toContain("简体中文");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(
      screen.getByRole("status", { name: "Settings feedback" }).textContent,
    ).toContain("语言：简体中文");
  });

  it("supports keyboard navigation and escape for custom listboxes", async () => {
    render(() => <SettingsView entryId="general" onEntrySelect={vi.fn()} />);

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
});
