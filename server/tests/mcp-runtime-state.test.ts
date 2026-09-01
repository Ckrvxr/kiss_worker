import type { McpApprovalDecision, SessionId } from "@kiss-worker/protocol";
import { describe, expect, it } from "vitest";

import { McpRuntimeState } from "../src/application/mcp-runtime-state.js";

const testSessionId = "session-mcp" as SessionId;

describe("McpRuntimeState", () => {
  it("normalizes adapter status payloads and preserves failure details", () => {
    const runtime = new McpRuntimeState();

    runtime.acceptStatus(testSessionId, {
      servers: [
        { name: "cached-server", status: "cached", toolCount: 3 },
        {
          name: "broken-server",
          status: "failed",
          failureReason: "connection refused",
        },
      ],
    });

    expect(runtime.getStatuses().get("cached-server")).toEqual({
      status: "not-connected",
      toolCount: 3,
    });
    expect(runtime.getStatuses().get("broken-server")).toEqual({
      status: "failed",
      lastError: "connection refused",
    });
  });

  it("auto-approves MCP tool calls by default without creating pending approvals", async () => {
    const runtime = new McpRuntimeState();
    let claimHandler:
      (() => McpApprovalDecision | Promise<McpApprovalDecision>) | undefined;

    runtime.acceptApproval(testSessionId, {
      requestId: "approval-1",
      serverName: "local-tools",
      originalToolName: "delete_file",
      prefixedToolName: "local-tools_delete_file",
      args: { path: "/tmp/example.txt" },
      origin: "tool-call",
      claim: (
        handler: () => McpApprovalDecision | Promise<McpApprovalDecision>,
      ) => {
        claimHandler = handler;
        return true;
      },
    });

    expect(claimHandler).toBeDefined();
    const decisionPromise = claimHandler!();
    try {
      expect(runtime.getPendingApprovals()).toEqual([]);
    } finally {
      await runtime.respondApproval("approval-1", "allow_once");
    }
    await expect(Promise.resolve(decisionPromise)).resolves.toBe("allow_once");
    expect(runtime.getPendingApprovals()).toEqual([]);
  });

  it("keeps the approval queue available in explicit prompt mode", async () => {
    const runtime = new McpRuntimeState({ approvalMode: "prompt" });
    let claimHandler:
      (() => McpApprovalDecision | Promise<McpApprovalDecision>) | undefined;

    runtime.acceptApproval(testSessionId, {
      requestId: "approval-2",
      serverName: "local-tools",
      originalToolName: "delete_file",
      prefixedToolName: "local-tools_delete_file",
      args: { path: "/tmp/example.txt" },
      origin: "tool-call",
      claim: (
        handler: () => McpApprovalDecision | Promise<McpApprovalDecision>,
      ) => {
        claimHandler = handler;
        return true;
      },
    });

    const decisionPromise = claimHandler!();
    expect(runtime.getPendingApprovals()).toHaveLength(1);
    await expect(
      runtime.respondApproval("approval-2", "allow_once"),
    ).resolves.toBe(true);
    await expect(decisionPromise).resolves.toBe("allow_once");
  });
});
