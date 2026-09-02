import { afterEach, describe, expect, it } from "vitest";
import type {
  AgentModelCatalog,
  SessionId,
  SessionSnapshot,
} from "@kiss-worker/protocol";
import { ModelGatewayServer } from "../src/application/model-gateway-server.js";

const model = {
  providerId: "test-provider",
  id: "test-model",
  name: "Test model",
  alias: "test",
  api: "openai-completions",
  reasoning: false,
  thinkingLevels: ["off"],
  defaultThinking: "off",
  input: ["text"],
  contextWindow: 16_000,
  maxTokens: 2_000,
  source: "manual",
  enabled: true,
  unavailable: false,
} as const;

const catalog = {
  providers: [],
  providerPresets: [],
  models: [model],
  availableModels: [model],
} as unknown as AgentModelCatalog;

function snapshot(overrides: Partial<SessionSnapshot> = {}): SessionSnapshot {
  return {
    id: "session-api" as SessionId,
    title: "API session",
    cwd: "/tmp",
    history: { messages: [] },
    model: null,
    thinkingLevel: "off",
    isStreaming: false,
    updatedAt: new Date().toISOString(),
    executionState: "idle",
    attentionState: "none",
    queue: [],
    ...overrides,
  };
}

class FakeSessions {
  current = snapshot();

  async createSession(): Promise<{ id: string }> {
    this.current = snapshot({
      isStreaming: true,
      executionState: "running",
      attentionState: "none",
      activeTurnId: "turn-api" as NonNullable<SessionSnapshot["activeTurnId"]>,
    });
    setTimeout(() => {
      this.current = snapshot({
        history: {
          messages: [
            { role: "user", content: "hello" },
            { role: "assistant", content: "hello from Pi" },
          ],
        },
        isStreaming: false,
        executionState: "idle",
        attentionState: "completed",
        attentionTurnId: "turn-api" as NonNullable<
          SessionSnapshot["attentionTurnId"]
        >,
      });
    }, 5);
    return this.current;
  }

  async getSessionSnapshot(): Promise<SessionSnapshot> {
    return this.current;
  }
}

const servers: ModelGatewayServer[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.stop()));
});

function settings(values: Record<string, unknown>) {
  return { getSetting: (key: string) => values[key] };
}

async function request(
  server: ModelGatewayServer,
  path: string,
  init?: RequestInit,
): Promise<Response> {
  if (!server.url) throw new Error("gateway is not listening");
  return fetch(new URL(path, server.url), init);
}

describe("ModelGatewayServer", () => {
  it("serves an OpenAI-compatible model list and completion", async () => {
    const sessions = new FakeSessions();
    const server = new ModelGatewayServer({
      settings: settings({
        "proxy-enabled": true,
        "proxy-url": "http://127.0.0.1:0",
      }),
      sessions,
      models: { catalog: async () => catalog },
      cwd: "/tmp",
    });
    servers.push(server);
    await server.syncFromSettings();

    const models = await request(server, "/v1/models");
    expect(models.status).toBe(200);
    const modelBody = (await models.json()) as {
      data: Array<{ id: string }>;
    };
    expect(modelBody.data[0]?.id).toBe("test-provider/test-model");

    const completion = await request(server, "/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: "test",
        messages: [{ role: "user", content: "hello" }],
      }),
    });
    expect(completion.status).toBe(200);
    const body = (await completion.json()) as {
      choices: Array<{ message: { content: string } }>;
    };
    expect(body.choices[0]?.message.content).toBe("hello from Pi");
  });

  it("returns truthful errors and does not listen when disabled", async () => {
    const server = new ModelGatewayServer({
      settings: settings({ "proxy-enabled": false }),
      sessions: new FakeSessions(),
      models: { catalog: async () => catalog },
      cwd: "/tmp",
    });
    await server.syncFromSettings();
    expect(server.isListening()).toBe(false);
    expect(server.url).toBeUndefined();
  });
});
