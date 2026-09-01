import {
  For,
  Show,
  createMemo,
  createSignal,
  onCleanup,
  onMount,
} from "solid-js";
import type {
  AgentClient,
  McpServerSnapshot,
  McpSnapshot,
  McpToolExposure,
} from "../../../client/agent-contract";
import { useI18n } from "../../../i18n/i18n";
import { Icon } from "../../components/Icon";

type McpManagementPanelProps = { agentBridge?: AgentClient };

function emptySnapshot(): McpSnapshot {
  return {
    version: 1,
    configPath: "",
    servers: [],
    pendingApprovals: [],
    totalTools: 0,
    totalResources: 0,
    connectedServers: 0,
    updatedAt: new Date(0).toISOString(),
  };
}

const EMPTY_MCP_SERVER_JSON =
  '{\n  "my-server": {\n    "command": "npx",\n    "args": ["-y", "example-mcp"]\n  }\n}';

function environmentKey(
  kind: "header" | "env",
  serverName: string,
  name: string,
): string {
  const server = serverName.replace(/[^A-Za-z0-9]/g, "_").toUpperCase();
  const suffix = name.replace(/[^A-Za-z0-9]/g, "_").toUpperCase();
  return `\${KISS_WORKER_MCP_${kind === "header" ? "HEADER" : "ENV"}_${server}_${suffix}}`;
}

function serverJsonFromSnapshot(server: McpServerSnapshot): string {
  if (server.configJson) return server.configJson;
  const entry = {
    ...(server.transport === "stdio"
      ? {
          command: server.command ?? "",
          ...(server.args ? { args: server.args } : {}),
          ...(server.cwd ? { cwd: server.cwd } : {}),
        }
      : { url: server.url ?? "" }),
    ...(server.enabled ? {} : { disabled: true }),
    ...(server.lifecycle !== "lazy" ? { lifecycle: server.lifecycle } : {}),
    ...(server.auth === "none" ? { auth: false } : {}),
    ...(server.auth === "bearer" || server.auth === "oauth"
      ? { auth: server.auth }
      : {}),
    ...(server.headerNames.length > 0
      ? {
          headers: Object.fromEntries(
            server.headerNames.map((name) => [
              name,
              environmentKey("header", server.name, name),
            ]),
          ),
        }
      : {}),
    ...(server.envKeys.length > 0
      ? {
          env: Object.fromEntries(
            server.envKeys.map((name) => [
              name,
              environmentKey("env", server.name, name),
            ]),
          ),
        }
      : {}),
    ...(server.directTools !== false
      ? { directTools: server.directTools }
      : {}),
    ...(server.includeTools.length > 0
      ? { includeTools: server.includeTools }
      : {}),
    ...(server.excludeTools.length > 0
      ? { excludeTools: server.excludeTools }
      : {}),
  };
  return JSON.stringify({ [server.name]: entry }, null, 2);
}

function isSingleMcpServerJson(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  const container =
    record.mcpServers &&
    typeof record.mcpServers === "object" &&
    !Array.isArray(record.mcpServers)
      ? (record.mcpServers as Record<string, unknown>)
      : record;
  const entries = Object.entries(container);
  return (
    entries.length === 1 &&
    Boolean(entries[0]?.[1]) &&
    typeof entries[0]?.[1] === "object" &&
    !Array.isArray(entries[0]?.[1])
  );
}

function statusLabel(
  server: McpServerSnapshot,
  t: (key: string) => string,
): string {
  return t(`capabilities.mcp.status.${server.status}`);
}

export function McpManagementPanel(props: McpManagementPanelProps) {
  const { t } = useI18n();
  const [snapshot, setSnapshot] = createSignal<McpSnapshot>(emptySnapshot());
  const [loading, setLoading] = createSignal(true);
  const [saving, setSaving] = createSignal(false);
  const [feedback, setFeedback] = createSignal("");
  const [showEditor, setShowEditor] = createSignal(false);
  const [editingServerName, setEditingServerName] = createSignal<string>();
  const [configJson, setConfigJson] = createSignal(EMPTY_MCP_SERVER_JSON);
  const [authCompletionServer, setAuthCompletionServer] =
    createSignal<string>();
  const [authCompletionInput, setAuthCompletionInput] = createSignal("");

  const bridge = () => props.agentBridge;
  const load = async () => {
    if (!bridge()?.getMcpSnapshot) {
      setLoading(false);
      return;
    }
    try {
      const next = await bridge()!.getMcpSnapshot!();
      setSnapshot(next);
    } catch {
      setFeedback(t("capabilities.mcp.loadFailed"));
    } finally {
      setLoading(false);
    }
  };

  onMount(() => {
    void load();
    const unsubscribe = bridge()?.subscribeMcpSnapshot?.((next) => {
      setSnapshot(next);
    });
    onCleanup(() => unsubscribe?.());
  });

  const connectedCount = createMemo(() => snapshot().connectedServers);

  const closeEditor = () => {
    setShowEditor(false);
    setEditingServerName(undefined);
  };

  const openEditor = (server?: McpServerSnapshot) => {
    setEditingServerName(server?.name);
    setConfigJson(
      server ? serverJsonFromSnapshot(server) : EMPTY_MCP_SERVER_JSON,
    );
    setShowEditor(true);
  };

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    const api = bridge();
    if (!api?.replaceMcpServerJson) return;
    setSaving(true);
    setFeedback("");
    try {
      let parsed: unknown;
      try {
        parsed = JSON.parse(configJson());
      } catch {
        throw new Error(t("capabilities.mcp.invalidServerJson"));
      }
      if (!isSingleMcpServerJson(parsed))
        throw new Error(t("capabilities.mcp.invalidServerJson"));
      const next = await api.replaceMcpServerJson({
        json: configJson(),
        serverName: editingServerName(),
      });
      setSnapshot(next);
      setFeedback(t("capabilities.mcp.saved"));
      closeEditor();
    } catch (error) {
      setFeedback(
        error instanceof Error
          ? error.message
          : t("capabilities.mcp.saveFailed"),
      );
    } finally {
      setSaving(false);
    }
  };

  const updateServer = async (
    serverName: string,
    operation: () => Promise<McpSnapshot>,
  ) => {
    setSaving(true);
    setFeedback("");
    try {
      setSnapshot(await operation());
    } catch (error) {
      setFeedback(
        error instanceof Error
          ? error.message
          : t("capabilities.mcp.actionFailed"),
      );
    } finally {
      setSaving(false);
    }
  };

  const toggleServer = (server: McpServerSnapshot) => {
    const api = bridge();
    if (api?.setMcpServerEnabled) {
      void updateServer(server.name, () =>
        api.setMcpServerEnabled!({
          serverName: server.name,
          enabled: !server.enabled,
        }),
      );
    }
  };

  const removeServer = (server: McpServerSnapshot) => {
    const api = bridge();
    if (
      !api?.removeMcpServer ||
      !window.confirm(
        t("capabilities.mcp.confirmRemove", { name: server.name }),
      )
    )
      return;
    void updateServer(server.name, () => api.removeMcpServer!(server.name));
  };

  const reconnect = (server: McpServerSnapshot) => {
    const api = bridge();
    if (api?.reconnectMcpServer)
      void updateServer(server.name, () =>
        api.reconnectMcpServer!(server.name),
      );
  };

  const setExposure = (
    server: McpServerSnapshot,
    toolName: string,
    exposure: McpToolExposure,
  ) => {
    const api = bridge();
    if (api?.setMcpToolExposure) {
      void updateServer(server.name, () =>
        api.setMcpToolExposure!({
          serverName: server.name,
          toolName,
          exposure,
        }),
      );
    }
  };

  const authenticate = async (server: McpServerSnapshot) => {
    const api = bridge();
    if (!api?.startMcpAuth) return;
    setSaving(true);
    try {
      const result = await api.startMcpAuth(server.name);
      if ("authorizationUrl" in result && result.authorizationUrl) {
        window.open(result.authorizationUrl, "_blank", "noopener,noreferrer");
        setAuthCompletionServer(server.name);
        setAuthCompletionInput("");
        setFeedback(result.message ?? t("capabilities.mcp.authOpened"));
      } else if ("version" in result) {
        setSnapshot(result);
        setAuthCompletionServer(undefined);
        setFeedback(t("capabilities.mcp.authenticated"));
      } else if (result.snapshot) {
        setSnapshot(result.snapshot);
        setAuthCompletionServer(undefined);
        setFeedback(result.message ?? t("capabilities.mcp.authenticated"));
      }
    } catch (error) {
      setFeedback(
        error instanceof Error
          ? error.message
          : t("capabilities.mcp.authFailed"),
      );
    } finally {
      setSaving(false);
    }
  };

  const completeAuth = async (event: SubmitEvent) => {
    event.preventDefault();
    const api = bridge();
    const serverName = authCompletionServer();
    const input = authCompletionInput().trim();
    if (!api?.completeMcpAuth || !serverName || !input) return;
    setSaving(true);
    setFeedback("");
    try {
      setSnapshot(await api.completeMcpAuth({ serverName, input }));
      setAuthCompletionServer(undefined);
      setAuthCompletionInput("");
      setFeedback(t("capabilities.mcp.authenticated"));
    } catch (error) {
      setFeedback(
        error instanceof Error
          ? error.message
          : t("capabilities.mcp.authFailed"),
      );
    } finally {
      setSaving(false);
    }
  };

  const cancelAuthCompletion = () => {
    setAuthCompletionServer(undefined);
    setAuthCompletionInput("");
  };

  const logout = (server: McpServerSnapshot) => {
    const api = bridge();
    if (api?.logoutMcpAuth)
      void updateServer(server.name, () => api.logoutMcpAuth!(server.name));
  };

  const respondApproval = (
    requestId: string,
    decision: "allow_once" | "allow_for_session" | "deny",
  ) => {
    const api = bridge();
    if (api?.respondMcpApproval)
      void updateServer(requestId, () =>
        api.respondMcpApproval!({ requestId, decision }),
      );
  };

  return (
    <section
      aria-labelledby="capabilities-mcp-title"
      class="capability-resource-panel capability-mcp-panel"
    >
      <header class="capability-resource-panel__header capability-mcp-panel__header">
        <div>
          <p class="capability-resource-panel__eyebrow">
            <Icon name="tool" size={15} />
            <span>{t("capabilities.mcp.eyebrow")}</span>
          </p>
          <h2 id="capabilities-mcp-title">{t("capabilities.tools.mcpTab")}</h2>
          <p class="capability-resource-panel__description">
            {t("capabilities.mcp.description")}
          </p>
        </div>
        <div class="capability-mcp-panel__summary">
          <strong>{snapshot().servers.length}</strong>
          <span>{t("capabilities.mcp.servers")}</span>
          <strong>{snapshot().totalTools}</strong>
          <span>{t("capabilities.mcp.tools")}</span>
          <strong>{connectedCount()}</strong>
          <span>{t("capabilities.mcp.connected")}</span>
        </div>
      </header>

      <div class="capability-mcp-actions">
        <span class="capability-mcp-path" title={snapshot().configPath}>
          {snapshot().configPath || t("capabilities.mcp.notReady")}
        </span>
        <button
          class="capability-primary-button"
          type="button"
          onClick={() => (showEditor() ? closeEditor() : openEditor())}
        >
          <Icon name="plus" size={15} />
          {showEditor()
            ? t("capabilities.mcp.cancel")
            : t("capabilities.mcp.addServer")}
        </button>
      </div>

      <Show when={showEditor()}>
        <form class="capability-mcp-form" onSubmit={submit}>
          <div>
            <h3>{t("capabilities.mcp.serverJsonEditorTitle")}</h3>
            <p class="capability-resource-panel__description">
              {t("capabilities.mcp.serverJsonHint")}
            </p>
          </div>
          <label class="capability-mcp-form__wide">
            <span>{t("capabilities.mcp.serverConfigJson")}</span>
            <textarea
              required
              aria-label={t("capabilities.mcp.serverConfigJson")}
              class="capability-mcp-json-editor"
              rows={20}
              spellcheck={false}
              value={configJson()}
              onInput={(event) => setConfigJson(event.currentTarget.value)}
            />
          </label>
          <button
            class="capability-primary-button"
            disabled={saving()}
            type="submit"
          >
            {saving()
              ? t("capabilities.mcp.saving")
              : t("capabilities.mcp.save")}
          </button>
        </form>
      </Show>

      <Show when={authCompletionServer() && bridge()?.completeMcpAuth}>
        <form class="capability-mcp-form" onSubmit={completeAuth}>
          <div>
            <h3>{t("capabilities.mcp.authCompletionTitle")}</h3>
            <p class="capability-resource-panel__description">
              {t("capabilities.mcp.authCompletionHint")}
            </p>
          </div>
          <label>
            <span>{t("capabilities.mcp.authCompletionInput")}</span>
            <textarea
              required
              maxlength="16384"
              value={authCompletionInput()}
              onInput={(event) =>
                setAuthCompletionInput(event.currentTarget.value)
              }
              placeholder="http://127.0.0.1:43123/callback?code=…"
            />
          </label>
          <div class="capability-mcp-server__actions">
            <button
              class="capability-primary-button"
              disabled={saving() || !authCompletionInput().trim()}
              type="submit"
            >
              {saving()
                ? t("capabilities.mcp.saving")
                : t("capabilities.mcp.completeAuth")}
            </button>
            <button
              type="button"
              disabled={saving()}
              onClick={cancelAuthCompletion}
            >
              {t("capabilities.mcp.cancelAuthCompletion")}
            </button>
          </div>
        </form>
      </Show>

      <Show when={snapshot().pendingApprovals.length > 0}>
        <section
          class="capability-mcp-approvals"
          aria-labelledby="mcp-approvals-title"
        >
          <h3 id="mcp-approvals-title">{t("capabilities.mcp.approvals")}</h3>
          <For each={snapshot().pendingApprovals}>
            {(approval) => (
              <article class="capability-mcp-approval">
                <div>
                  <strong>
                    {approval.serverName} · {approval.originalToolName}
                  </strong>
                  <small>{approval.origin}</small>
                  <pre>{JSON.stringify(approval.arguments ?? {}, null, 2)}</pre>
                </div>
                <div class="capability-mcp-approval__actions">
                  <button
                    type="button"
                    onClick={() =>
                      respondApproval(approval.requestId, "allow_once")
                    }
                  >
                    {t("capabilities.mcp.allowOnce")}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      respondApproval(approval.requestId, "allow_for_session")
                    }
                  >
                    {t("capabilities.mcp.allowForSession")}
                  </button>
                  <button
                    type="button"
                    onClick={() => respondApproval(approval.requestId, "deny")}
                  >
                    {t("capabilities.mcp.deny")}
                  </button>
                </div>
              </article>
            )}
          </For>
        </section>
      </Show>

      <div class="capability-mcp-list" aria-busy={loading()}>
        <Show when={!loading() && snapshot().servers.length === 0}>
          <div class="capability-mcp-empty">
            <Icon name="tool" size={22} />
            <strong>{t("capabilities.mcp.emptyTitle")}</strong>
            <span>{t("capabilities.mcp.emptyDescription")}</span>
          </div>
        </Show>
        <For each={snapshot().servers}>
          {(server) => (
            <McpServerCard
              server={server}
              saving={saving()}
              onEdit={() => openEditor(server)}
              onToggle={() => toggleServer(server)}
              onRemove={() => removeServer(server)}
              onReconnect={() => reconnect(server)}
              onExposure={(toolName, exposure) =>
                setExposure(server, toolName, exposure)
              }
              onAuthenticate={() => void authenticate(server)}
              onLogout={() => logout(server)}
              t={t}
            />
          )}
        </For>
      </div>

      <Show when={feedback()}>
        <p class="capability-resource-panel__feedback" role="status">
          {feedback()}
        </p>
      </Show>
    </section>
  );
}

function McpServerCard(props: {
  server: McpServerSnapshot;
  saving: boolean;
  onEdit: () => void;
  onToggle: () => void;
  onRemove: () => void;
  onReconnect: () => void;
  onExposure: (toolName: string, exposure: McpToolExposure) => void;
  onAuthenticate: () => void;
  onLogout: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}) {
  const { server, t } = props;
  return (
    <article
      class="capability-mcp-server"
      classList={{ "capability-mcp-server--disabled": !server.enabled }}
    >
      <header class="capability-mcp-server__header">
        <div class="capability-mcp-server__identity">
          <span class="capability-mcp-server__mark">
            <Icon
              name={server.transport === "stdio" ? "terminal" : "folder-open"}
              size={17}
            />
          </span>
          <div>
            <h3>{server.name}</h3>
            <p>
              {server.transport} · {statusLabel(server, t)}
            </p>
          </div>
        </div>
        <span
          class={`capability-mcp-status capability-mcp-status--${server.status}`}
        >
          {statusLabel(server, t)}
        </span>
      </header>
      <div class="capability-mcp-server__meta">
        <span>
          {t("capabilities.mcp.toolCount", { count: server.toolCount })}
        </span>
        <span>
          {t("capabilities.mcp.resourceCount", { count: server.resourceCount })}
        </span>
        <Show when={server.auth !== "none"}>
          <span>{t(`capabilities.mcp.authStatus.${server.authStatus}`)}</span>
        </Show>
      </div>
      <Show when={server.lastError}>
        <p class="capability-mcp-error">{server.lastError}</p>
      </Show>
      <div class="capability-mcp-server__actions">
        <button type="button" disabled={props.saving} onClick={props.onEdit}>
          {t("capabilities.mcp.editServerJson")}
        </button>
        <button type="button" disabled={props.saving} onClick={props.onToggle}>
          {server.enabled
            ? t("capabilities.mcp.disable")
            : t("capabilities.mcp.enable")}
        </button>
        <button
          type="button"
          disabled={props.saving || !server.enabled}
          onClick={props.onReconnect}
        >
          {t("capabilities.mcp.reconnect")}
        </button>
        <Show when={server.auth === "oauth" || server.auth === "auto"}>
          <button
            type="button"
            disabled={props.saving || !server.enabled}
            onClick={props.onAuthenticate}
          >
            {server.authStatus === "authenticated"
              ? t("capabilities.mcp.reauthorize")
              : t("capabilities.mcp.authorize")}
          </button>
          <Show when={server.authStatus === "authenticated"}>
            <button
              type="button"
              disabled={props.saving}
              onClick={props.onLogout}
            >
              {t("capabilities.mcp.logout")}
            </button>
          </Show>
        </Show>
        <button
          class="capability-mcp-server__remove"
          type="button"
          disabled={props.saving}
          onClick={props.onRemove}
        >
          {t("capabilities.mcp.remove")}
        </button>
      </div>
      <Show when={server.tools.length > 0}>
        <details class="capability-mcp-tools">
          <summary>{t("capabilities.mcp.manageTools")}</summary>
          <div class="capability-mcp-tools__list">
            <For each={server.tools}>
              {(tool) => (
                <div class="capability-mcp-tool">
                  <div>
                    <strong>{tool.originalName}</strong>
                    <small>
                      {tool.description || t("capabilities.mcp.noDescription")}
                    </small>
                    <details>
                      <summary>{t("capabilities.mcp.viewSchema")}</summary>
                      <pre>
                        {JSON.stringify(tool.inputSchema ?? {}, null, 2)}
                      </pre>
                    </details>
                  </div>
                  <select
                    aria-label={t("capabilities.mcp.toolExposure", {
                      name: tool.originalName,
                    })}
                    value={tool.exposure}
                    disabled={props.saving}
                    onChange={(event) =>
                      props.onExposure(
                        tool.originalName,
                        event.currentTarget.value as McpToolExposure,
                      )
                    }
                  >
                    <option value="disabled">
                      {t("capabilities.mcp.exposure.disabled")}
                    </option>
                    <option value="proxy">
                      {t("capabilities.mcp.exposure.proxy")}
                    </option>
                    <option value="direct">
                      {t("capabilities.mcp.exposure.direct")}
                    </option>
                  </select>
                </div>
              )}
            </For>
          </div>
        </details>
      </Show>
    </article>
  );
}
