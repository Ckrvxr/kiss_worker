import { fireEvent, screen, waitFor } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import type {
  McpServerSnapshot,
  McpSnapshot,
  SkillCatalog,
} from "@kiss-worker/protocol";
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
    expect(screen.getByRole("heading", { name: "启用工作方式" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "启用资料研究" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "启用项目开发" })).toBeTruthy();
    expect(screen.getByText(/按工作目标一次性配置 Pi 的内置工具/)).toBeTruthy();
    expect(document.querySelector(".settings-view")).toBeNull();
  });

  it("shows context management and an honest analysis state in their respective tabs", async () => {
    renderCapabilities();

    await fireEvent.click(screen.getByRole("tab", { name: "上下文" }));
    expect(screen.getByRole("heading", { name: "上下文管理" })).toBeTruthy();
    expect(screen.getByText("上下文管理暂不可用。")).toBeTruthy();

    await fireEvent.click(screen.getByRole("tab", { name: "分析" }));
    expect(screen.getByRole("heading", { name: "分析" })).toBeTruthy();
    expect(screen.getByText("分析数据暂不可用。")).toBeTruthy();
  });

  it("applies a capability pack through the shared settings bridge", async () => {
    const bridge = createExplicitTestBridge();
    renderCapabilities(bridge);

    await fireEvent.click(screen.getByRole("button", { name: "启用资料研究" }));

    await waitFor(() =>
      expect(bridge.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          "capability-pack": "research",
          "pi-tool-read": true,
          "pi-tool-bash": false,
        }),
      ),
    );
    expect(
      screen.getByRole("status", { name: "能力反馈" }).textContent,
    ).toContain("资料研究已启用");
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

  it("separates MCP management from internal tools and supports adding a server", async () => {
    const emptyMcp: McpSnapshot = {
      version: 1,
      configPath: "/tmp/mcp.json",
      servers: [],
      pendingApprovals: [],
      totalTools: 0,
      totalResources: 0,
      connectedServers: 0,
      updatedAt: "2026-09-01T00:00:00.000Z",
    };
    const bridge = Object.assign(createExplicitTestBridge(), {
      getMcpSnapshot: vi.fn(async () => emptyMcp),
      replaceMcpServerJson: vi.fn(async ({ json }: { json: string }) => ({
        ...emptyMcp,
        servers: [
          {
            name: "filesystem",
            transport: "stdio" as const,
            enabled: true,
            lifecycle: "lazy" as const,
            status: "not-connected" as const,
            auth: "auto" as const,
            authStatus: "unavailable" as const,
            toolCount: 0,
            resourceCount: 0,
            headerNames: [],
            envKeys: [],
            hasBearerToken: false,
            directTools: false,
            includeTools: [],
            excludeTools: [],
            tools: [],
          },
        ],
      })),
      subscribeMcpSnapshot: vi.fn(() => () => undefined),
    }) as unknown as AgentClient;
    renderCapabilities(bridge);

    await fireEvent.click(screen.getByRole("tab", { name: "工具" }));
    await fireEvent.click(screen.getByRole("tab", { name: "MCP" }));
    expect(screen.getByRole("heading", { name: "MCP" })).toBeTruthy();
    expect(screen.getByText("还没有 MCP 服务")).toBeTruthy();

    await fireEvent.click(
      screen.getByRole("button", { name: "添加 MCP 服务" }),
    );
    await fireEvent.input(screen.getByLabelText("MCP 服务 JSON"), {
      target: {
        value:
          '{\n  "filesystem": {\n    "command": "npx",\n    "args": ["-y", "example-mcp"]\n  }\n}',
      },
    });
    await fireEvent.click(screen.getByRole("button", { name: "保存并加载" }));

    await waitFor(() =>
      expect(bridge.replaceMcpServerJson).toHaveBeenCalledWith(
        expect.objectContaining({
          json: expect.stringContaining('"filesystem"'),
        }),
      ),
    );
    expect(screen.getByRole("heading", { name: "filesystem" })).toBeTruthy();
  });

  it("opens the selected server's JSON instead of a combined configuration", async () => {
    const server: McpServerSnapshot = {
      name: "paper-search",
      configJson: '{\n  "paper-search": {\n    "command": "uvx"\n  }\n}',
      transport: "stdio",
      enabled: true,
      lifecycle: "lazy",
      status: "not-connected",
      auth: "auto",
      authStatus: "unavailable",
      toolCount: 0,
      resourceCount: 0,
      headerNames: [],
      envKeys: [],
      hasBearerToken: false,
      directTools: false,
      includeTools: [],
      excludeTools: [],
      tools: [],
    };
    const snapshot: McpSnapshot = {
      version: 1,
      configPath: "/tmp/mcp.json",
      servers: [server],
      pendingApprovals: [],
      totalTools: 0,
      totalResources: 0,
      connectedServers: 0,
      updatedAt: "2026-09-01T00:00:00.000Z",
    };
    const bridge = Object.assign(createExplicitTestBridge(), {
      getMcpSnapshot: vi.fn(async () => snapshot),
      subscribeMcpSnapshot: vi.fn(() => () => undefined),
    }) as unknown as AgentClient;
    renderCapabilities(bridge);

    await fireEvent.click(screen.getByRole("tab", { name: "工具" }));
    await fireEvent.click(screen.getByRole("tab", { name: "MCP" }));
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: "paper-search" }),
      ).toBeTruthy(),
    );
    await fireEvent.click(screen.getByRole("button", { name: "编辑 JSON" }));

    expect(
      (screen.getByLabelText("MCP 服务 JSON") as HTMLTextAreaElement).value,
    ).toContain('"paper-search"');
  });

  it("supports completing OAuth with a pasted callback", async () => {
    const server: McpServerSnapshot = {
      name: "remote-tools",
      transport: "streamable-http",
      enabled: true,
      lifecycle: "lazy",
      status: "needs-auth",
      auth: "oauth",
      authStatus: "needs-auth",
      toolCount: 0,
      resourceCount: 0,
      url: "https://mcp.example.com/mcp",
      headerNames: [],
      envKeys: [],
      hasBearerToken: false,
      directTools: false,
      includeTools: [],
      excludeTools: [],
      tools: [],
    };
    const snapshot: McpSnapshot = {
      version: 1,
      configPath: "/tmp/mcp.json",
      servers: [server],
      pendingApprovals: [],
      totalTools: 0,
      totalResources: 0,
      connectedServers: 0,
      updatedAt: "2026-09-01T00:00:00.000Z",
    };
    const bridge = Object.assign(createExplicitTestBridge(), {
      getMcpSnapshot: vi.fn(async () => snapshot),
      startMcpAuth: vi.fn(async () => ({
        requiresUserAction: true,
        authorizationUrl: "https://login.example.com/authorize",
      })),
      completeMcpAuth: vi.fn(async () => snapshot),
      subscribeMcpSnapshot: vi.fn(() => () => undefined),
    }) as unknown as AgentClient;
    const open = vi.spyOn(window, "open").mockImplementation(() => null);

    renderCapabilities(bridge);
    await fireEvent.click(screen.getByRole("tab", { name: "工具" }));
    await fireEvent.click(screen.getByRole("tab", { name: "MCP" }));
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: "remote-tools" }),
      ).toBeTruthy(),
    );
    await fireEvent.click(screen.getByRole("button", { name: "授权" }));
    expect(
      screen.getByRole("heading", { name: "完成 OAuth 授权" }),
    ).toBeTruthy();
    await fireEvent.input(screen.getByLabelText("粘贴回调 URL 或授权码"), {
      target: { value: "http://127.0.0.1:43123/callback?code=test" },
    });
    await fireEvent.click(screen.getByRole("button", { name: "完成授权" }));

    await waitFor(() =>
      expect(bridge.completeMcpAuth).toHaveBeenCalledWith({
        serverName: "remote-tools",
        input: "http://127.0.0.1:43123/callback?code=test",
      }),
    );
    expect(open).toHaveBeenCalledWith(
      "https://login.example.com/authorize",
      "_blank",
      "noopener,noreferrer",
    );
    open.mockRestore();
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
