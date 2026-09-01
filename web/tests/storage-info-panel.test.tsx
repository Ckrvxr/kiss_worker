import { fireEvent, screen, waitFor } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";

import type {
  AgentClient,
  StorageInfoResponse,
} from "../src/client/agent-contract";
import { I18nProvider } from "../src/i18n/i18n";
import { StorageInfoPanel } from "../src/ui/features/settings/StorageInfoPanel";
import { createExplicitTestBridge } from "./support/test-agent-client";

const response: StorageInfoResponse = {
  checkedAt: "2026-09-01T00:00:00.000Z",
  locations: [
    {
      kind: "database",
      path: "/private/app.sqlite3",
      exists: true,
      sizeBytes: 2048,
      fileCount: 1,
      directoryCount: 0,
    },
    {
      kind: "pi-agent",
      path: "/private/pi",
      exists: true,
      sizeBytes: 0,
      fileCount: 0,
      directoryCount: 1,
    },
    {
      kind: "sessions",
      path: "/private/sessions",
      exists: false,
      sizeBytes: 0,
      fileCount: 0,
      directoryCount: 0,
    },
    {
      kind: "context",
      path: "/private/context",
      exists: true,
      sizeBytes: 1024,
      fileCount: 1,
      directoryCount: 1,
    },
  ],
};

function renderPanel(agentBridge: AgentClient) {
  return render(() => (
    <I18nProvider initialPreference="zh-CN">
      <StorageInfoPanel agentBridge={agentBridge} />
    </I18nProvider>
  ));
}

describe("StorageInfoPanel", () => {
  it("loads real location metadata and refreshes on demand", async () => {
    const bridge = createExplicitTestBridge();
    bridge.getStorageInfo = vi.fn(async () => response);
    renderPanel(bridge);

    await waitFor(() => expect(screen.getByText("应用数据库")).toBeTruthy());
    expect(bridge.getStorageInfo).toHaveBeenCalledOnce();
    expect(screen.getByText("/private/app.sqlite3")).toBeTruthy();
    expect(screen.getAllByText("已存在")).toHaveLength(3);
    expect(screen.getByText("尚未创建")).toBeTruthy();

    await fireEvent.click(screen.getByRole("button", { name: "刷新" }));
    await waitFor(() => expect(bridge.getStorageInfo).toHaveBeenCalledTimes(2));
  });

  it("shows a truthful error when the bridge is unavailable", async () => {
    renderPanel(createExplicitTestBridge());

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        "无法读取应用存储信息",
      ),
    );
    expect(screen.queryByText("/private/app.sqlite3")).toBeNull();
  });
});
