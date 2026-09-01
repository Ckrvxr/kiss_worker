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
  McpServerConfig,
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

function parseStringRecord(value: string): Record<string, string> | undefined {
  if (!value.trim()) return undefined;
  const parsed: unknown = JSON.parse(value);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("必须是 JSON 对象");
  }
  const result: Record<string, string> = {};
  for (const [key, item] of Object.entries(parsed)) {
    if (typeof item !== "string") throw new Error(`字段 ${key} 必须是字符串`);
    result[key] = item;
  }
  return result;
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
  const [showForm, setShowForm] = createSignal(false);
  const [name, setName] = createSignal("");
  const [transport, setTransport] =
    createSignal<McpServerConfig["transport"]>("stdio");
  const [command, setCommand] = createSignal("npx");
  const [args, setArgs] = createSignal("-y example-mcp");
  const [cwd, setCwd] = createSignal("");
  const [url, setUrl] = createSignal("");
  const [auth, setAuth] =
    createSignal<NonNullable<McpServerConfig["auth"]>>("auto");
  const [lifecycle, setLifecycle] =
    createSignal<NonNullable<McpServerConfig["lifecycle"]>>("lazy");
  const [headers, setHeaders] = createSignal("");
  const [env, setEnv] = createSignal("");
  const [token, setToken] = createSignal("");
  const [oauthClientId, setOauthClientId] = createSignal("");
  const [oauthClientSecret, setOauthClientSecret] = createSignal("");
  const [oauthScope, setOauthScope] = createSignal("");
  const [oauthRedirectUri, setOauthRedirectUri] = createSignal("");
  const [oauthMetadataUrl, setOauthMetadataUrl] = createSignal("");
  const [oauthAuthorizationParams, setOauthAuthorizationParams] =
    createSignal("");
  const [editingServerName, setEditingServerName] = createSignal<string>();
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
      setSnapshot(await bridge()!.getMcpSnapshot!());
    } catch {
      setFeedback(t("capabilities.mcp.loadFailed"));
    } finally {
      setLoading(false);
    }
  };

  onMount(() => {
    void load();
    const unsubscribe = bridge()?.subscribeMcpSnapshot?.((next) =>
      setSnapshot(next),
    );
    onCleanup(() => unsubscribe?.());
  });

  const connectedCount = createMemo(() => snapshot().connectedServers);

  const resetForm = () => {
    setName("");
    setTransport("stdio");
    setCommand("npx");
    setArgs("-y example-mcp");
    setCwd("");
    setUrl("");
    setAuth("auto");
    setLifecycle("lazy");
    setHeaders("");
    setEnv("");
    setToken("");
    setOauthClientId("");
    setOauthClientSecret("");
    setOauthScope("");
    setOauthRedirectUri("");
    setOauthMetadataUrl("");
    setOauthAuthorizationParams("");
  };

  const closeForm = () => {
    setShowForm(false);
    setEditingServerName(undefined);
    resetForm();
  };

  const openCreate = () => {
    setEditingServerName(undefined);
    resetForm();
    setShowForm(true);
  };

  const editServer = (server: McpServerSnapshot) => {
    setEditingServerName(server.name);
    setName(server.name);
    setTransport(server.transport);
    setCommand(server.command ?? "npx");
    setArgs(server.args?.join(" ") ?? "");
    setCwd(server.cwd ?? "");
    setUrl(server.url ?? "");
    setAuth(server.auth);
    setLifecycle(server.lifecycle);
    setHeaders("");
    setEnv("");
    setToken("");
    setOauthClientId(server.oauth?.clientId ?? "");
    setOauthClientSecret("");
    setOauthScope(server.oauth?.scope ?? "");
    setOauthRedirectUri(server.oauth?.redirectUri ?? "");
    setOauthMetadataUrl(server.oauth?.authServerMetadataUrl ?? "");
    setOauthAuthorizationParams(
      server.oauth?.authorizationParams
        ? JSON.stringify(server.oauth.authorizationParams, null, 2)
        : "",
    );
    setShowForm(true);
  };

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    const api = bridge();
    if (!api?.upsertMcpServer) return;
    setSaving(true);
    setFeedback("");
    try {
      const config: McpServerConfig = {
        name: name().trim(),
        transport: transport(),
        enabled: true,
        lifecycle: lifecycle(),
        auth: auth(),
        ...(transport() === "stdio"
          ? {
              command: command().trim(),
              ...(args().trim() ? { args: args().trim().split(/\s+/) } : {}),
            }
          : { url: url().trim() }),
        ...(cwd().trim() ? { cwd: cwd().trim() } : {}),
        ...(parseStringRecord(headers())
          ? { headers: parseStringRecord(headers()) }
          : {}),
        ...(parseStringRecord(env()) ? { env: parseStringRecord(env()) } : {}),
        ...(auth() === "oauth"
          ? {
              oauth: {
                ...(oauthClientId().trim()
                  ? { clientId: oauthClientId().trim() }
                  : {}),
                ...(oauthClientSecret().trim()
                  ? { clientSecret: oauthClientSecret().trim() }
                  : {}),
                ...(oauthScope().trim() ? { scope: oauthScope().trim() } : {}),
                ...(oauthRedirectUri().trim()
                  ? { redirectUri: oauthRedirectUri().trim() }
                  : {}),
                ...(oauthMetadataUrl().trim()
                  ? { authServerMetadataUrl: oauthMetadataUrl().trim() }
                  : {}),
                ...(parseStringRecord(oauthAuthorizationParams())
                  ? {
                      authorizationParams: parseStringRecord(
                        oauthAuthorizationParams(),
                      ),
                    }
                  : {}),
              },
            }
          : {}),
      };
      const next = await api.upsertMcpServer(config);
      if (token().trim() && api.setMcpBearerToken) {
        setSnapshot(
          await api.setMcpBearerToken({
            serverName: config.name,
            token: token().trim(),
          }),
        );
      } else {
        setSnapshot(next);
      }
      setFeedback(t("capabilities.mcp.saved"));
      closeForm();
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
          onClick={() => (showForm() ? closeForm() : openCreate())}
        >
          <Icon name="plus" size={15} />
          {showForm()
            ? t("capabilities.mcp.cancel")
            : t("capabilities.mcp.addServer")}
        </button>
      </div>

      <Show when={showForm()}>
        <form class="capability-mcp-form" onSubmit={submit}>
          <div class="capability-mcp-form__grid">
            <label>
              <span>{t("capabilities.mcp.name")}</span>
              <input
                required
                disabled={Boolean(editingServerName())}
                value={name()}
                onInput={(event) => setName(event.currentTarget.value)}
                placeholder="filesystem"
              />
            </label>
            <label>
              <span>{t("capabilities.mcp.transport")}</span>
              <select
                value={transport()}
                onChange={(event) => {
                  const nextTransport = event.currentTarget
                    .value as McpServerConfig["transport"];
                  setTransport(nextTransport);
                  if (nextTransport === "stdio" && auth() === "oauth") {
                    setAuth("auto");
                  }
                }}
              >
                <option value="stdio">stdio</option>
                <option value="streamable-http">Streamable HTTP</option>
              </select>
            </label>
            <label>
              <span>{t("capabilities.mcp.lifecycle")}</span>
              <select
                value={lifecycle()}
                onChange={(event) =>
                  setLifecycle(
                    event.currentTarget.value as NonNullable<
                      McpServerConfig["lifecycle"]
                    >,
                  )
                }
              >
                <option value="lazy">lazy</option>
                <option value="eager">eager</option>
                <option value="keep-alive">keep-alive</option>
                <option value="lazy-keep-alive">lazy-keep-alive</option>
              </select>
            </label>
            <label>
              <span>{t("capabilities.mcp.auth")}</span>
              <select
                value={auth()}
                onChange={(event) =>
                  setAuth(
                    event.currentTarget.value as NonNullable<
                      McpServerConfig["auth"]
                    >,
                  )
                }
              >
                <option value="auto">auto</option>
                <option value="none">none</option>
                <option value="bearer">bearer</option>
                <option value="oauth" disabled={transport() === "stdio"}>
                  OAuth
                </option>
              </select>
            </label>
            <Show when={transport() === "stdio"}>
              <label>
                <span>{t("capabilities.mcp.command")}</span>
                <input
                  required
                  value={command()}
                  onInput={(event) => setCommand(event.currentTarget.value)}
                  placeholder="npx"
                />
              </label>
              <label>
                <span>{t("capabilities.mcp.args")}</span>
                <input
                  value={args()}
                  onInput={(event) => setArgs(event.currentTarget.value)}
                  placeholder="-y @modelcontextprotocol/server-filesystem /tmp"
                />
              </label>
              <label>
                <span>{t("capabilities.mcp.cwd")}</span>
                <input
                  value={cwd()}
                  onInput={(event) => setCwd(event.currentTarget.value)}
                  placeholder="/Users/you/project"
                />
              </label>
            </Show>
            <Show when={transport() === "streamable-http"}>
              <label class="capability-mcp-form__wide">
                <span>{t("capabilities.mcp.url")}</span>
                <input
                  required
                  type="url"
                  value={url()}
                  onInput={(event) => setUrl(event.currentTarget.value)}
                  placeholder="https://mcp.example.com/mcp"
                />
              </label>
            </Show>
            <Show when={auth() === "bearer"}>
              <label class="capability-mcp-form__wide">
                <span>{t("capabilities.mcp.token")}</span>
                <input
                  type="password"
                  value={token()}
                  onInput={(event) => setToken(event.currentTarget.value)}
                  autocomplete="new-password"
                  placeholder={t("capabilities.mcp.tokenPlaceholder")}
                />
              </label>
            </Show>
            <Show
              when={auth() === "oauth" && transport() === "streamable-http"}
            >
              <label>
                <span>{t("capabilities.mcp.oauthClientId")}</span>
                <input
                  value={oauthClientId()}
                  onInput={(event) =>
                    setOauthClientId(event.currentTarget.value)
                  }
                />
              </label>
              <label>
                <span>{t("capabilities.mcp.oauthClientSecret")}</span>
                <input
                  type="password"
                  autocomplete="new-password"
                  value={oauthClientSecret()}
                  onInput={(event) =>
                    setOauthClientSecret(event.currentTarget.value)
                  }
                  placeholder={t(
                    "capabilities.mcp.oauthClientSecretPlaceholder",
                  )}
                />
              </label>
              <label>
                <span>{t("capabilities.mcp.oauthScope")}</span>
                <input
                  value={oauthScope()}
                  onInput={(event) => setOauthScope(event.currentTarget.value)}
                  placeholder="tools"
                />
              </label>
              <label>
                <span>{t("capabilities.mcp.oauthRedirectUri")}</span>
                <input
                  type="url"
                  value={oauthRedirectUri()}
                  onInput={(event) =>
                    setOauthRedirectUri(event.currentTarget.value)
                  }
                  placeholder="http://127.0.0.1:43123/callback"
                />
              </label>
              <label>
                <span>{t("capabilities.mcp.oauthMetadataUrl")}</span>
                <input
                  type="url"
                  value={oauthMetadataUrl()}
                  onInput={(event) =>
                    setOauthMetadataUrl(event.currentTarget.value)
                  }
                  placeholder="https://login.example.com/.well-known/oauth-authorization-server"
                />
              </label>
              <label class="capability-mcp-form__wide">
                <span>{t("capabilities.mcp.oauthAuthorizationParams")}</span>
                <textarea
                  value={oauthAuthorizationParams()}
                  onInput={(event) =>
                    setOauthAuthorizationParams(event.currentTarget.value)
                  }
                  placeholder='{"audience":"mcp"}'
                />
              </label>
            </Show>
            <label class="capability-mcp-form__wide">
              <span>{t("capabilities.mcp.headers")}</span>
              <textarea
                value={headers()}
                onInput={(event) => setHeaders(event.currentTarget.value)}
                placeholder='{"X-Workspace":"demo"}'
              />
            </label>
            <label class="capability-mcp-form__wide">
              <span>{t("capabilities.mcp.environment")}</span>
              <textarea
                value={env()}
                onInput={(event) => setEnv(event.currentTarget.value)}
                placeholder='{"API_REGION":"test"}'
              />
            </label>
          </div>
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
              onEdit={() => editServer(server)}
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
          {t("capabilities.mcp.edit")}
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
