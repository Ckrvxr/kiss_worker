import { Value } from "typebox/value";
import { describe, expect, it } from "vitest";

import {
  AppSnapshotSchema,
  AgentProviderSchema,
  ApiSuccessSchema,
  CommandEnvelopeSchema,
  CommandReceiptSchema,
  ContextSnapshotSchema,
  EnvironmentIntegrityResponseSchema,
  ErrorEnvelopeSchema,
  FolderSuggestionSchema,
  HealthResponseSchema,
  McpServerConfigSchema,
  McpOAuthSnapshotSchema,
  McpSnapshotSchema,
  McpToolSchema,
  OfficialCommandSchema,
  PI_BUILTIN_TOOLS,
  ServerEventSchema,
  SessionHistorySchema,
  SessionPromptDispatchSchema,
  SessionPromptQueueItemSchema,
  SessionQueueUpdatedPayloadSchema,
  SessionSnapshotSchema,
  SkillCatalogSchema,
  getEnabledPiBuiltinTools,
} from "../src/index.js";

const snapshot = {
  serverInstanceId: "server-1",
  stateRevision: 0,
  eventSequence: 0,
  recentSessions: { items: [], nextCursor: null },
  settings: {},
  modelCatalog: {
    providers: [],
    providerPresets: [],
    models: [],
    availableModels: [],
  },
  runtime: { activeSessionIds: [] },
};

describe("official protocol schemas", () => {
  it("derives Pi built-in tools from independent boolean settings", () => {
    expect(PI_BUILTIN_TOOLS.map((tool) => tool.name)).toEqual([
      "read",
      "bash",
      "powershell",
      "edit",
      "write",
      "grep",
      "find",
      "ls",
    ]);
    expect(getEnabledPiBuiltinTools({})).toEqual([
      "read",
      "bash",
      "edit",
      "write",
    ]);
    expect(
      getEnabledPiBuiltinTools({
        "pi-tool-read": false,
        "pi-tool-grep": true,
        "pi-tool-write": false,
      }),
    ).toEqual(["bash", "edit", "grep"]);
  });

  it("ignores malformed values and unknown tool settings", () => {
    expect(
      getEnabledPiBuiltinTools({
        "pi-tool-read": "disabled",
        "pi-tool-bash": "enabled",
        "pi-tool-edit": 1 as never,
        "unknown-setting": true,
      }),
    ).toEqual(["read", "bash", "edit", "write"]);
  });

  it("accepts legacy string booleans for persisted tool settings", () => {
    expect(
      getEnabledPiBuiltinTools({
        "pi-tool-read": "false",
        "pi-tool-bash": "true",
        "pi-tool-edit": "false",
        "pi-tool-grep": "true",
      }),
    ).toEqual(["bash", "write", "grep"]);
  });

  it("restricts prompt dispatch results to direct or queued", () => {
    expect(Value.Check(SessionPromptDispatchSchema, "direct")).toBe(true);
    expect(Value.Check(SessionPromptDispatchSchema, "queued")).toBe(true);
    expect(Value.Check(SessionPromptDispatchSchema, "interrupt")).toBe(false);
  });

  it("wraps successful responses with request metadata", () => {
    const response = {
      data: {
        status: "ok",
        serverInstanceId: "server-1",
        version: "0.1.0",
        uptimeSeconds: 0,
      },
      meta: { requestId: "request-1" },
    };

    expect(Value.Check(ApiSuccessSchema(HealthResponseSchema), response)).toBe(
      true,
    );
    expect(
      Value.Check(ApiSuccessSchema(HealthResponseSchema), {
        ...response,
        meta: { requestId: "request-1", extra: true },
      }),
    ).toBe(false);
  });

  it("accepts the minimal health and application snapshots", () => {
    expect(
      Value.Check(HealthResponseSchema, {
        status: "ok",
        serverInstanceId: "server-1",
        version: "0.1.0",
        uptimeSeconds: 0,
      }),
    ).toBe(true);
    expect(
      Value.Check(McpOAuthSnapshotSchema, { clientSecret: "not-allowed" }),
    ).toBe(false);
    expect(Value.Check(AppSnapshotSchema, snapshot)).toBe(true);
  });

  it("validates context snapshots and context update commands", () => {
    expect(
      Value.Check(ContextSnapshotSchema, {
        agentsFile: {
          path: "/Users/me/.config/kiss_worker/AGENTS.md",
          exists: false,
          content: "",
        },
        promptAssembly: {
          mode: "default",
          modules: Array.from(
            [
              "custom-base",
              "identity",
              "tools",
              "guidelines",
              "documentation",
              "append",
              "project-context",
              "skills",
              "cwd",
            ],
            (id, order) => ({
              id,
              order,
              content: "",
              defaultContent: "",
              editable: false,
              generated: true,
              active: id !== "custom-base",
              included: false,
              status: id === "custom-base" ? "inactive" : "readonly",
            }),
          ),
        },
      }),
    ).toBe(true);
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "context.update-agents",
        content: "# Project instructions",
      }),
    ).toBe(true);
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "context.update-system-prompt",
        content: "Be concise.",
      }),
    ).toBe(true);
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "context.update-prompt-module",
        moduleId: "documentation",
        content: "Read Pi docs when needed.",
      }),
    ).toBe(true);
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "context.restore-prompt-module",
        moduleId: "documentation",
      }),
    ).toBe(true);
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "context.restore-all-prompt-modules",
      }),
    ).toBe(true);
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "context.set-prompt-module-enabled",
        moduleId: "append",
        enabled: false,
      }),
    ).toBe(false);
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "context.update-agents",
        content: "# Project instructions",
        unexpected: true,
      }),
    ).toBe(false);
  });

  it("validates MCP management payloads and keeps credentials out of snapshots", () => {
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "mcp.auth.complete",
        serverName: "remote-tools",
        input: "http://127.0.0.1:43123/callback?code=temporary",
      }),
    ).toBe(true);
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "mcp.server.replace-json",
        json: '{"paper-search":{"command":"uvx"}}',
      }),
    ).toBe(true);
    expect(
      Value.Check(McpServerConfigSchema, {
        name: "local-tools",
        transport: "stdio",
        enabled: true,
        command: "npx",
        args: ["-y", "example-mcp"],
        env: { API_REGION: "test" },
        auth: "none",
        directTools: ["search"],
      }),
    ).toBe(true);
    expect(
      Value.Check(McpServerConfigSchema, {
        name: "remote-tools",
        transport: "streamable-http",
        enabled: true,
        url: "https://mcp.example.com/mcp",
        headers: { Authorization: "Bearer secret" },
        auth: "bearer",
        oauth: { clientSecret: "oauth-secret" },
      }),
    ).toBe(true);
    expect(
      Value.Check(McpSnapshotSchema, {
        version: 1,
        configPath: "/tmp/mcp.json",
        servers: [
          {
            name: "remote-tools",
            transport: "streamable-http",
            enabled: true,
            lifecycle: "lazy",
            status: "needs-auth",
            auth: "bearer",
            authStatus: "missing",
            toolCount: 1,
            resourceCount: 0,
            url: "https://mcp.example.com/mcp",
            headerNames: ["Authorization"],
            envKeys: [],
            hasBearerToken: false,
            directTools: false,
            includeTools: [],
            excludeTools: [],
            tools: [
              {
                serverName: "remote-tools",
                name: "remote-tools_search",
                originalName: "search",
                description: "Search",
                inputSchema: { type: "object" },
                enabled: true,
                exposure: "proxy",
              },
            ],
          },
        ],
        pendingApprovals: [],
        totalTools: 1,
        totalResources: 0,
        connectedServers: 0,
        updatedAt: "2026-09-01T00:00:00.000Z",
      }),
    ).toBe(true);
    expect(
      Value.Check(McpToolSchema, {
        serverName: "remote-tools",
        name: "remote-tools_search",
        originalName: "search",
        description: "Search",
        enabled: true,
        exposure: "proxy",
        token: "must-not-be-accepted",
      }),
    ).toBe(false);
  });

  it("accepts MCP commands while rejecting unsafe command shapes at the protocol boundary", () => {
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "mcp.server.upsert",
        config: {
          name: "local-tools",
          transport: "stdio",
          enabled: true,
          command: "npx",
        },
      }),
    ).toBe(true);
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "mcp.tool.set-exposure",
        serverName: "local-tools",
        toolName: "search",
        exposure: "direct",
      }),
    ).toBe(true);
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "mcp.approval.respond",
        requestId: "approval-1",
        decision: "allow_once",
      }),
    ).toBe(true);
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "mcp.server.upsert",
        config: {
          name: "../escape",
          transport: "stdio",
          enabled: true,
          command: "npx",
        },
      }),
    ).toBe(false);
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "mcp.server.replace-json",
        json: "",
      }),
    ).toBe(false);
  });

  it("validates folder suggestions as a strict response", () => {
    expect(
      Value.Check(FolderSuggestionSchema, {
        suggestedFolder: "/tmp/project",
      }),
    ).toBe(true);
    expect(Value.Check(FolderSuggestionSchema, { suggestedFolder: "" })).toBe(
      false,
    );
    expect(
      Value.Check(FolderSuggestionSchema, {
        suggestedFolder: "/tmp/project",
        extra: true,
      }),
    ).toBe(false);
  });

  it("accepts provider availability counts and an explicit provider order command", () => {
    expect(
      Value.Check(AgentProviderSchema, {
        id: "openrouter",
        name: "OpenRouter",
        alias: "",
        isBuiltin: true,
        enabled: true,
        auth: { apiKey: true, oauth: false },
        status: "ready",
        credentialType: "api_key",
        modelCount: 3,
        availableModelCount: 2,
        enabledModelCount: 1,
      }),
    ).toBe(true);
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "model.provider.set_order",
        providerIds: ["openrouter", "ollama"],
      }),
    ).toBe(true);
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "model.provider.set_order",
        providerIds: ["openrouter", "openrouter"],
      }),
    ).toBe(false);
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "model.provider.delete_builtin",
        providerId: "openrouter",
      }),
    ).toBe(true);
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "model.provider.get_api_key",
        providerId: "custom",
      }),
    ).toBe(true);
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "model.provider.get_api_key_length",
        providerId: "custom",
      }),
    ).toBe(true);
  });

  it("accepts providerId when saving a custom provider", () => {
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "model.provider.save_custom",
        config: {
          providerId: "custom",
          name: "Custom provider",
          baseUrl: "https://custom.example.com/v1",
          apiFormat: "openai-completions",
        },
      }),
    ).toBe(true);
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "model.provider.save_custom",
        config: {
          id: "custom",
          name: "Custom provider",
          baseUrl: "https://custom.example.com/v1",
          apiFormat: "openai-completions",
        },
      }),
    ).toBe(false);
  });

  it("accepts a complete model order command and rejects duplicate IDs", () => {
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "model.provider.set_model_order",
        providerId: "openrouter",
        mode: "manual",
        manual: ["gpt-2", "gpt-10"],
        automatic: ["gpt-2", "gpt-10"],
      }),
    ).toBe(true);
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "model.provider.set_model_order",
        providerId: "openrouter",
        mode: "manual",
        manual: ["gpt-2", "gpt-2"],
        automatic: ["gpt-2", "gpt-10"],
      }),
    ).toBe(false);
  });

  it("accepts deleting a model", () => {
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "model.delete_model",
        providerId: "openrouter",
        modelId: "gpt-2",
      }),
    ).toBe(true);
  });

  it("accepts optional message creation timestamps", () => {
    expect(
      Value.Check(SessionHistorySchema, {
        messages: [
          {
            role: "user",
            content: "hello",
            createdAt: "2026-08-29T03:32:00.000Z",
          },
        ],
      }),
    ).toBe(true);
    expect(
      Value.Check(SessionHistorySchema, {
        messages: [{ role: "user", content: "hello", createdAt: "" }],
      }),
    ).toBe(false);
  });

  it("accepts session execution and attention state in snapshots", () => {
    expect(
      Value.Check(SessionSnapshotSchema, {
        id: "session-running",
        title: "Running session",
        cwd: "/tmp/project",
        history: { messages: [] },
        model: null,
        thinkingLevel: null,
        isStreaming: true,
        updatedAt: "2026-08-31T00:00:00.000Z",
        queue: [],
        executionState: "running",
        attentionState: "none",
        activeTurnId: "turn-1",
        liveTurn: {
          turnId: "turn-1",
          prompt: "Do the work",
          status: "running",
          content: "Partial output",
          thinking: "Partial thinking",
          tools: [
            {
              id: "tool-1",
              name: "read",
              output: "partial file output",
              isError: false,
            },
          ],
        },
      }),
    ).toBe(true);
    expect(
      Value.Check(SessionSnapshotSchema, {
        id: "session-error",
        title: "Error session",
        cwd: "/tmp/project",
        history: { messages: [] },
        model: null,
        thinkingLevel: null,
        isStreaming: false,
        updatedAt: "2026-08-31T00:00:00.000Z",
        queue: [],
        executionState: "idle",
        attentionState: "error",
        liveTurn: {
          turnId: "turn-2",
          prompt: "Fail",
          status: "error",
          content: "",
          thinking: "",
          tools: [],
          error: "Model failed",
        },
      }),
    ).toBe(true);
  });

  it("accepts an ordered execution timeline in session snapshots", () => {
    expect(
      Value.Check(SessionSnapshotSchema, {
        id: "session-timeline",
        title: "Timeline session",
        cwd: "/tmp/project",
        history: {
          messages: [
            {
              role: "assistant",
              content: "done",
              timeline: [
                { type: "thinking", content: "先分析" },
                {
                  type: "tool",
                  tool: {
                    id: "tool-1",
                    name: "read",
                    output: "ok",
                    isError: false,
                  },
                },
                { type: "text", content: "done" },
              ],
            },
          ],
        },
        model: null,
        thinkingLevel: null,
        isStreaming: true,
        updatedAt: "2026-08-31T00:00:00.000Z",
        queue: [],
        executionState: "running",
        attentionState: "none",
        activeTurnId: "turn-1",
        liveTurn: {
          turnId: "turn-1",
          prompt: "Do the work",
          status: "running",
          content: "done",
          thinking: "先分析",
          tools: [],
          timeline: [
            { type: "thinking", content: "先分析" },
            { type: "text", content: "done" },
          ],
        },
      }),
    ).toBe(true);
  });

  it("accepts the idempotent session mark-read command", () => {
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "session.mark-read",
        sessionId: "session-1",
        turnId: "turn-1",
      }),
    ).toBe(true);
  });

  it("validates prompt queue items, commands, and update payloads", () => {
    const item = {
      sessionId: "session-queue",
      turnId: "turn-1",
      message: "先执行这个操作",
      mode: "interrupt",
      status: "queued",
      createdAt: "2026-08-31T00:00:00.000Z",
      updatedAt: "2026-08-31T00:00:00.000Z",
    };

    expect(Value.Check(SessionPromptQueueItemSchema, item)).toBe(true);
    expect(
      Value.Check(SessionPromptQueueItemSchema, {
        ...item,
        status: "not-a-status",
      }),
    ).toBe(false);
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "session.prompt.enqueue",
        sessionId: "session-queue",
        turnId: "turn-1",
        message: "先执行这个操作",
        mode: "interrupt",
      }),
    ).toBe(true);
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "session.prompt.delete",
        sessionId: "session-queue",
        turnId: "turn-1",
      }),
    ).toBe(true);
    expect(
      Value.Check(SessionQueueUpdatedPayloadSchema, {
        sessionId: "session-queue",
        items: [item],
      }),
    ).toBe(true);
  });

  it("accepts environment integrity results and rejects malformed reasons", () => {
    expect(
      Value.Check(EnvironmentIntegrityResponseSchema, {
        checkedAt: "2026-08-29T00:00:00.000Z",
        items: [
          { id: "node", status: "available", version: "v24.0.1" },
          { id: "pi", status: "available", version: "v0.84.3" },
          {
            id: "rg",
            status: "invalid",
            reasonCode: "not-found",
            version: "v15.2.0",
          },
          { id: "fd", status: "invalid", reasonCode: "timeout" },
        ],
      }),
    ).toBe(true);
    expect(
      Value.Check(EnvironmentIntegrityResponseSchema, {
        checkedAt: "2026-08-29T00:00:00.000Z",
        items: [
          {
            id: "node",
            status: "invalid",
            reasonCode: "unknown",
          },
          { id: "pi", status: "available", version: "v0.84.3" },
          { id: "rg", status: "available", version: "v15.2.0" },
          { id: "fd", status: "available", version: "v10.4.2" },
        ],
      }),
    ).toBe(false);
    expect(
      Value.Check(EnvironmentIntegrityResponseSchema, {
        checkedAt: "2026-08-29T00:00:00.000Z",
        items: [
          {
            id: "node",
            status: "available",
            reasonCode: "not-found",
          },
          { id: "pi", status: "available", version: "v0.84.3" },
          { id: "rg", status: "available", version: "v15.2.0" },
          { id: "fd", status: "available", version: "v10.4.2" },
        ],
      }),
    ).toBe(false);
  });

  it("rejects unknown fields and invalid revision counters", () => {
    expect(Value.Check(AppSnapshotSchema, { ...snapshot, extra: true })).toBe(
      false,
    );
    expect(
      Value.Check(AppSnapshotSchema, { ...snapshot, stateRevision: -1 }),
    ).toBe(false);
    expect(
      Value.Check(AppSnapshotSchema, { ...snapshot, eventSequence: 1.5 }),
    ).toBe(false);
  });

  it("accepts known server events and rejects unknown variants", () => {
    expect(
      Value.Check(ServerEventSchema, {
        serverInstanceId: "server-1",
        stateRevision: 1,
        sequence: 1,
        eventId: "event-1",
        type: "runtime.updated",
        payload: { activeSessionIds: [] },
      }),
    ).toBe(true);
    expect(
      Value.Check(ServerEventSchema, {
        serverInstanceId: "server-1",
        stateRevision: 1,
        sequence: 1,
        eventId: "event-1",
        type: "unknown.event",
        payload: {},
      }),
    ).toBe(false);
    expect(
      Value.Check(ServerEventSchema, {
        serverInstanceId: "server-1",
        stateRevision: 2,
        sequence: 2,
        eventId: "event-2",
        type: "skills.updated",
        payload: {
          groups: [
            { scope: "user", rootPath: "/user/skills", skills: [] },
            { scope: "application", rootPath: "/app/skills", skills: [] },
          ],
        },
      }),
    ).toBe(true);
  });

  it("validates the two-scope installed skill catalog", () => {
    const userSkill = {
      id: "skill:user:interview-me",
      scope: "user",
      name: "interview-me",
      description: "Clarifies the user's intent one question at a time.",
      filePath: "/Users/test/.agents/skills/interview-me/SKILL.md",
      enabled: true,
    };
    const catalog = {
      groups: [
        {
          scope: "user",
          rootPath: "/Users/test/.agents/skills",
          skills: [userSkill],
        },
        {
          scope: "application",
          rootPath: "/Users/test/.pi/agent/skills",
          skills: [],
        },
      ],
    };

    expect(Value.Check(SkillCatalogSchema, catalog)).toBe(true);
    expect(
      Value.Check(SkillCatalogSchema, {
        ...catalog,
        groups: [
          {
            ...catalog.groups[0],
            skills: [{ ...userSkill, enabled: "yes" }],
          },
          catalog.groups[1],
        ],
      }),
    ).toBe(false);
    expect(
      Value.Check(SkillCatalogSchema, {
        ...catalog,
        groups: [{ ...catalog.groups[0], unexpected: true }, catalog.groups[1]],
      }),
    ).toBe(false);
  });

  it("keeps public errors bounded and rejects internal details", () => {
    expect(
      Value.Check(ErrorEnvelopeSchema, {
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid request",
          requestId: "request-1",
        },
      }),
    ).toBe(true);
    expect(
      Value.Check(ErrorEnvelopeSchema, {
        error: {
          code: "INTERNAL_ERROR",
          message: "Failure",
          requestId: "request-1",
          stack: "secret path",
        },
      }),
    ).toBe(false);
  });

  it("validates official commands and receipts", () => {
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "session.create",
        title: "Test Session",
        cwd: "/path/to/project",
      }),
    ).toBe(true);

    expect(
      Value.Check(OfficialCommandSchema, {
        type: "session.prompt.enqueue",
        sessionId: "session-1",
        turnId: "turn-1",
        message: "hello",
      }),
    ).toBe(true);

    expect(
      Value.Check(OfficialCommandSchema, {
        type: "skill.set-enabled",
        skillId: "skill:user:interview-me",
        enabled: false,
      }),
    ).toBe(true);
    expect(
      Value.Check(OfficialCommandSchema, {
        type: "skill.set-enabled",
        skillId: "../../outside-root",
        enabled: false,
      }),
    ).toBe(false);

    expect(
      Value.Check(CommandEnvelopeSchema, {
        clientCommandId: "cmd-1",
        command: {
          type: "session.abort",
          sessionId: "session-1",
        },
      }),
    ).toBe(true);

    expect(
      Value.Check(CommandReceiptSchema, {
        clientCommandId: "cmd-1",
        status: "succeeded",
        stateRevision: 1,
        result: { ok: true },
      }),
    ).toBe(true);
  });
});
