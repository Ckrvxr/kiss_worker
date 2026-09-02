import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";
import type {
  ContextPromptAssembly,
  ContextPromptModuleId,
} from "@kiss-worker/protocol";

import { createBootstrapAuthority } from "../src/transport/auth.js";
import { AppDatabase } from "../src/storage/database.js";
import { createTestServer } from "./support/create-test-server.js";

const HOST = "127.0.0.1:4173";
const ORIGIN = `http://${HOST}`;
const apps: Array<Awaited<ReturnType<typeof createTestServer>>> = [];
const promptModuleIds: ContextPromptModuleId[] = [
  "custom-base",
  "identity",
  "tools",
  "guidelines",
  "documentation",
  "append",
  "project-context",
  "skills",
  "cwd",
];
const promptAssembly: ContextPromptAssembly = {
  mode: "default",
  modules: promptModuleIds.map((id, order) => ({
    id,
    order,
    content: id === "documentation" ? "Pi built-in docs" : "",
    defaultContent: id === "documentation" ? "Pi built-in docs" : "",
    editable: id === "documentation",
    generated: !["custom-base", "documentation"].includes(id),
    active: id !== "custom-base",
    included: id === "documentation",
    status:
      id === "custom-base"
        ? "inactive"
        : id === "documentation"
          ? "default"
          : "readonly",
  })),
};

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

async function authenticatedApp(contextDirectory: string) {
  const credentials = createBootstrapAuthority();
  const app = await createTestServer({
    bootstrapAuthority: credentials.authority,
    database: new AppDatabase(":memory:"),
    logger: false,
    serverInstanceId: "server-context",
    contextDirectory,
    promptAssembly,
  });
  apps.push(app);
  const exchange = await app.inject({
    method: "POST",
    url: "/api/auth/bootstrap",
    headers: {
      host: HOST,
      origin: ORIGIN,
      "content-type": "application/json",
    },
    payload: { token: credentials.token },
  });
  return {
    app,
    cookie: String(exchange.headers["set-cookie"]).split(";", 1)[0],
    contextDirectory,
  };
}

describe("context management transport", () => {
  it("reads and updates global context plus the app system prompt", async () => {
    const contextDirectory = await mkdtemp(
      join(tmpdir(), "kiss-worker-context-"),
    );
    const { app, cookie } = await authenticatedApp(contextDirectory);
    const headers = { host: HOST, origin: ORIGIN, cookie };

    const initial = await app.inject({
      method: "GET",
      url: "/api/context",
      headers,
    });
    expect(initial.statusCode).toBe(200);
    expect(initial.json().data).toMatchObject({
      agentsFile: {
        path: join(contextDirectory, "AGENTS.md"),
        exists: false,
        content: "",
      },
      promptAssembly,
    });

    const agentsContent = "# Rules\n- Keep the diff focused\n";
    const agentsUpdate = await app.inject({
      method: "POST",
      url: "/api/commands",
      headers: {
        ...headers,
        "content-type": "application/json",
      },
      payload: {
        clientCommandId: "context-agents-update",
        command: {
          type: "context.update-agents",
          content: agentsContent,
        },
      },
    });
    expect(agentsUpdate.statusCode).toBe(200);
    expect(agentsUpdate.json().data.status).toBe("succeeded");
    expect(await readFile(join(contextDirectory, "AGENTS.md"), "utf8")).toBe(
      agentsContent,
    );

    const documentation = "Read Pi docs only when asked.";
    const promptUpdate = await app.inject({
      method: "POST",
      url: "/api/commands",
      headers: {
        ...headers,
        "content-type": "application/json",
      },
      payload: {
        clientCommandId: "context-system-prompt-update",
        command: {
          type: "context.update-prompt-module",
          moduleId: "documentation",
          content: documentation,
        },
      },
    });
    expect(promptUpdate.statusCode).toBe(200);
    expect(promptUpdate.json().data.result).toEqual({ ok: true });

    const updatedContext = await app.inject({
      method: "GET",
      url: "/api/context",
      headers,
    });
    expect(updatedContext.json().data.promptAssembly).toEqual(promptAssembly);
    expect(updatedContext.json().data.agentsFile.content).toBe(agentsContent);

    const restoreUpdate = await app.inject({
      method: "POST",
      url: "/api/commands",
      headers: {
        ...headers,
        "content-type": "application/json",
      },
      payload: {
        clientCommandId: "context-system-prompt-restore",
        command: {
          type: "context.restore-prompt-module",
          moduleId: "documentation",
        },
      },
    });
    expect(restoreUpdate.statusCode).toBe(200);

    const restoredContext = await app.inject({
      method: "GET",
      url: "/api/context",
      headers,
    });
    expect(restoredContext.json().data.promptAssembly).toEqual(promptAssembly);

    const snapshot = await app.inject({
      method: "GET",
      url: `/api/snapshot`,
      headers,
    });
    expect(snapshot.statusCode).toBe(200);
    expect(snapshot.json().data.settings).not.toHaveProperty(
      "context.system-prompt",
    );

    const projectScopedRequest = await app.inject({
      method: "GET",
      url: "/api/context?projectPath=%2Ftmp",
      headers,
    });
    expect(projectScopedRequest.statusCode).toBe(422);
  });

  it("requires authentication before returning global context", async () => {
    const app = await createTestServer({ logger: false });
    apps.push(app);

    const response = await app.inject({
      method: "GET",
      url: "/api/context",
      headers: { host: HOST },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe("UNAUTHORIZED");
  });
});
