import { fireEvent, screen, waitFor } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";

import type {
  AgentBridge,
  EnvironmentIntegrityResponse,
} from "../src/bridge/agent-contract";
import { I18nProvider } from "../src/i18n/i18n";
import { EnvironmentIntegrityPanel } from "../src/ui/features/settings/EnvironmentIntegrityPanel";
import { createExplicitTestBridge } from "./support/test-agent-bridge";

const response: EnvironmentIntegrityResponse = {
  checkedAt: "2026-08-29T00:00:00.000Z",
  items: [
    { id: "node", status: "available", version: "v24.0.1" },
    { id: "pi", status: "invalid", reasonCode: "not-found" },
    { id: "rg", status: "available", version: "v15.2.0" },
    { id: "fd", status: "invalid", reasonCode: "timeout" },
  ],
};

function renderPanel(agentBridge: AgentBridge) {
  return render(() => (
    <I18nProvider initialPreference="zh-CN">
      <EnvironmentIntegrityPanel agentBridge={agentBridge} />
    </I18nProvider>
  ));
}

describe("EnvironmentIntegrityPanel", () => {
  it("checks on mount and allows a manual re-check", async () => {
    const bridge = createExplicitTestBridge();
    bridge.getEnvironmentIntegrity = vi.fn(async () => response);
    renderPanel(bridge);

    const checkButton = screen.getByRole("button", { name: "重新检查" });
    expect(checkButton).toHaveProperty("disabled", true);
    expect(screen.getByRole("status").textContent).toContain("检查中");

    await waitFor(() => expect(screen.getByText("v24.0.1")).toBeTruthy());
    expect(bridge.getEnvironmentIntegrity).toHaveBeenCalledOnce();
    expect(screen.getByText("node.js")).toBeTruthy();
    expect(screen.getByText("v15.2.0")).toBeTruthy();
    expect(screen.queryByText("node --version")).toBeNull();
    expect(screen.getByRole("status").getAttribute("class")).toContain(
      "sr-only",
    );
    expect(screen.getAllByText("可用")).toHaveLength(2);
    expect(screen.getByText("命令未找到")).toBeTruthy();
    expect(checkButton).toHaveProperty("disabled", false);

    await fireEvent.click(checkButton);
    await waitFor(() =>
      expect(bridge.getEnvironmentIntegrity).toHaveBeenCalledTimes(2),
    );
  });

  it("keeps the tool failure reason next to an invalid result", async () => {
    const bridge = createExplicitTestBridge();
    bridge.getEnvironmentIntegrity = vi.fn(async () => response);
    renderPanel(bridge);

    await waitFor(() => expect(screen.getByText("检查超时")).toBeTruthy());
    expect(screen.getAllByText("失效")).toHaveLength(2);
  });

  it("shows a generic error without fabricating per-tool failures", async () => {
    const bridge = createExplicitTestBridge();
    bridge.getEnvironmentIntegrity = vi.fn(async () => {
      throw new Error("request failed");
    });
    renderPanel(bridge);

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        "无法获取环境检查结果",
      ),
    );
    expect(screen.getAllByText("—")).toHaveLength(4);
    expect(screen.queryByText("失效")).toBeNull();
  });
});
