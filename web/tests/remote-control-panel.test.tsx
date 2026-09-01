import { fireEvent, screen, waitFor } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import type { RemoteStatus } from "../src/client/agent-contract";
import { I18nProvider } from "../src/i18n/i18n";
import { RemoteControlPanel } from "../src/ui/features/settings/RemoteControlPanel";
import { createExplicitTestBridge } from "./support/test-agent-client";

const status: RemoteStatus = {
  enabled: true,
  state: "online",
  easytierAvailable: true,
  configured: true,
  virtualIp: "10.144.144.1",
  port: 4011,
  endpoint: "http://10.144.144.1:4011",
  pairingAvailable: false,
  checkedAt: "2026-09-01T00:00:00.000Z",
  devices: [
    {
      id: "device-1" as never,
      name: "我的手机",
      platform: "pwa",
      status: "online",
      createdAt: "2026-09-01T00:00:00.000Z",
    },
  ],
};

describe("RemoteControlPanel", () => {
  it("renames a paired device through the remote client", async () => {
    const renameRemoteDevice = vi.fn(async ({ name }: { name: string }) => ({
      ...status,
      devices: [{ ...status.devices[0]!, name }],
    }));
    const bridge = {
      ...createExplicitTestBridge(),
      getRemoteStatus: vi.fn(async () => status),
      renameRemoteDevice,
    };

    render(() => (
      <I18nProvider initialPreference="zh-CN">
        <RemoteControlPanel agentBridge={bridge} />
      </I18nProvider>
    ));

    await waitFor(() => expect(screen.getByText("我的手机")).toBeTruthy());
    await fireEvent.click(screen.getByRole("button", { name: "重命名" }));
    await fireEvent.input(screen.getByRole("textbox", { name: "重命名" }), {
      target: { value: "研究手机" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "保存名称" }));

    expect(renameRemoteDevice).toHaveBeenCalledWith({
      deviceId: "device-1",
      name: "研究手机",
    });
    await waitFor(() =>
      expect(screen.getByText("设备名称已更新。")).toBeTruthy(),
    );
  });
});
