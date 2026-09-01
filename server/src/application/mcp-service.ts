import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { AsyncEntry } from "@napi-rs/keyring";
import type {
  McpApprovalDecision,
  McpOAuthConfig,
  McpOAuthSnapshot,
  McpPendingApproval,
  McpServerConfig,
  McpServerSnapshot,
  McpSnapshot,
  McpTool,
  OfficialCommand,
} from "@kiss-worker/protocol";

export type McpCommand = Extract<OfficialCommand, { type: `mcp.${string}` }>;

export interface PersistedMcpServer {
  [key: string]: unknown;
}

export interface PersistedMcpConfig {
  mcpServers: Record<string, PersistedMcpServer>;
  settings?: Record<string, unknown>;
}

interface CachedMcpTool {
  name: string;
  description?: string;
  inputSchema?: unknown;
}

export interface McpMetadataCache {
  version: number;
  servers: Record<string, { tools?: CachedMcpTool[]; resources?: unknown[] }>;
}

export interface McpConfigStore {
  readonly path: string;
  read(): PersistedMcpConfig;
  write(config: PersistedMcpConfig): void;
}

export interface McpCredentials {
  bearerToken?: string;
  oauthClientSecret?: string;
  headers?: Record<string, string>;
  env?: Record<string, string>;
}

export interface McpSecretStore {
  get(serverName: string): Promise<McpCredentials | undefined>;
  set(serverName: string, credentials: McpCredentials): Promise<void>;
  delete(serverName: string): Promise<void>;
}

export interface McpRuntimeStatus {
  status: McpServerSnapshot["status"];
  toolCount?: number;
  resourceCount?: number;
  lastError?: string;
}

export interface McpRuntimePort {
  getStatuses(): ReadonlyMap<string, McpRuntimeStatus>;
  getPendingApprovals(): readonly McpPendingApproval[];
  reload(serverName?: string): Promise<void>;
  respondApproval(
    requestId: string,
    decision: McpApprovalDecision,
  ): Promise<boolean>;
  authenticate(serverName: string): Promise<{
    ok: boolean;
    message?: string;
    authorizationUrl?: string;
  }>;
  authenticateComplete(
    serverName: string,
    input: string,
  ): Promise<{ ok: boolean; message?: string }>;
  logout(serverName: string): Promise<void>;
  subscribe?(listener: () => void): () => void;
}

export interface McpBroadcaster {
  incrementRevision(): number;
  broadcast(event: { type: "mcp.updated"; payload: McpSnapshot }): unknown;
}

const EMPTY_CONFIG: PersistedMcpConfig = { mcpServers: {} };
const ENV_PREFIX = "KISS_WORKER_MCP_";
const KEYRING_SERVICE = "kiss-worker.mcp.v1";

export function readMcpMetadataCache(
  filePath: string,
): McpMetadataCache | null {
  if (!existsSync(filePath)) return null;
  try {
    const parsed: unknown = JSON.parse(readFileSync(filePath, "utf8"));
    if (!isRecord(parsed) || parsed.version !== 1 || !isRecord(parsed.servers))
      return null;
    return parsed as unknown as McpMetadataCache;
  } catch {
    return null;
  }
}

function cloneConfig(config: PersistedMcpConfig): PersistedMcpConfig {
  return JSON.parse(JSON.stringify(config)) as PersistedMcpConfig;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normalizeConfig(value: unknown): PersistedMcpConfig {
  if (!isRecord(value) || !isRecord(value.mcpServers))
    return cloneConfig(EMPTY_CONFIG);
  const mcpServers: Record<string, PersistedMcpServer> = {};
  for (const [name, rawEntry] of Object.entries(value.mcpServers)) {
    if (isRecord(rawEntry)) mcpServers[name] = { ...rawEntry };
  }
  return {
    mcpServers,
    ...(isRecord(value.settings) ? { settings: { ...value.settings } } : {}),
  };
}

export class JsonMcpConfigStore implements McpConfigStore {
  readonly #path: string;

  constructor(filePath: string) {
    this.#path = filePath;
  }

  get path(): string {
    return this.#path;
  }

  read(): PersistedMcpConfig {
    if (!existsSync(this.#path)) return cloneConfig(EMPTY_CONFIG);
    try {
      return normalizeConfig(JSON.parse(readFileSync(this.#path, "utf8")));
    } catch (error) {
      throw new Error(
        `MCP config is invalid: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  write(config: PersistedMcpConfig): void {
    const directory = dirname(this.#path);
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const temporaryPath = `${this.#path}.${process.pid}.tmp`;
    writeFileSync(
      temporaryPath,
      `${JSON.stringify(normalizeConfig(config), null, 2)}\n`,
      {
        encoding: "utf8",
        mode: 0o600,
      },
    );
    chmodSync(temporaryPath, 0o600);
    renameSync(temporaryPath, this.#path);
    chmodSync(this.#path, 0o600);
  }
}

export class InMemoryMcpConfigStore implements McpConfigStore {
  readonly path: string;
  #config: PersistedMcpConfig = cloneConfig(EMPTY_CONFIG);

  constructor(filePath = "/tmp/kiss-worker-mcp.json") {
    this.path = filePath;
  }

  read(): PersistedMcpConfig {
    return cloneConfig(this.#config);
  }

  write(config: PersistedMcpConfig): void {
    this.#config = normalizeConfig(config);
  }
}

export class InMemoryMcpSecretStore implements McpSecretStore {
  readonly #secrets = new Map<string, McpCredentials>();

  async get(serverName: string): Promise<McpCredentials | undefined> {
    const value = this.#secrets.get(serverName);
    return value ? JSON.parse(JSON.stringify(value)) : undefined;
  }

  async set(serverName: string, credentials: McpCredentials): Promise<void> {
    this.#secrets.set(serverName, JSON.parse(JSON.stringify(credentials)));
  }

  async delete(serverName: string): Promise<void> {
    this.#secrets.delete(serverName);
  }
}

export class KeyringMcpSecretStore implements McpSecretStore {
  readonly #namespace: string;

  constructor(configPath: string) {
    this.#namespace = createHash("sha256")
      .update(configPath)
      .digest("hex")
      .slice(0, 24);
  }

  async get(serverName: string): Promise<McpCredentials | undefined> {
    try {
      const raw = await new AsyncEntry(
        KEYRING_SERVICE,
        this.#account(serverName),
      ).getPassword();
      if (!raw) return undefined;
      const parsed: unknown = JSON.parse(raw);
      return isRecord(parsed) ? (parsed as McpCredentials) : undefined;
    } catch {
      return undefined;
    }
  }

  async set(serverName: string, credentials: McpCredentials): Promise<void> {
    await new AsyncEntry(
      KEYRING_SERVICE,
      this.#account(serverName),
    ).setPassword(JSON.stringify(credentials));
  }

  async delete(serverName: string): Promise<void> {
    try {
      await new AsyncEntry(
        KEYRING_SERVICE,
        this.#account(serverName),
      ).deletePassword();
    } catch {
      // A missing keyring entry is already the desired state.
    }
  }

  #account(serverName: string): string {
    return `${this.#namespace}:${serverName}`;
  }
}

function environmentKey(
  kind: "header" | "env" | "bearer" | "oauth-client-secret",
  serverName: string,
  name?: string,
): string {
  const server = serverName.replace(/[^A-Za-z0-9]/g, "_").toUpperCase();
  const suffix = name
    ? `_${name.replace(/[^A-Za-z0-9]/g, "_").toUpperCase()}`
    : "";
  const kindName =
    kind === "header"
      ? "HEADER"
      : kind === "env"
        ? "ENV"
        : kind === "bearer"
          ? "BEARER"
          : "OAUTH_CLIENT_SECRET";
  return `${ENV_PREFIX}${kindName}_${server}${suffix}`;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function asDirectTools(value: unknown): boolean | string[] {
  if (value === true || value === false) return value;
  return asStringArray(value);
}

function asOAuthConfig(value: unknown): McpOAuthSnapshot | undefined {
  if (!isRecord(value)) return undefined;
  const config: Record<string, unknown> = {};
  const stringFields = [
    "clientId",
    "scope",
    "redirectUri",
    "clientName",
    "clientUri",
    "logoUri",
    "authServerMetadataUrl",
  ] as const;
  for (const field of stringFields) {
    if (typeof value[field] === "string")
      config[field] = value[field] as string;
  }
  if (
    value.grantType === "authorization_code" ||
    value.grantType === "client_credentials"
  ) {
    config.grantType = value.grantType;
  }
  if (typeof value.skipIssuerMetadataValidation === "boolean") {
    config.skipIssuerMetadataValidation = value.skipIssuerMetadataValidation;
  }
  if (isRecord(value.authorizationParams)) {
    const authorizationParams: Record<string, string> = {};
    for (const [key, item] of Object.entries(value.authorizationParams)) {
      if (typeof item === "string") authorizationParams[key] = item;
    }
    if (Object.keys(authorizationParams).length > 0) {
      config.authorizationParams = authorizationParams;
    }
  }
  return Object.keys(config).length > 0
    ? (config as McpOAuthSnapshot)
    : undefined;
}

function configuredAuth(
  entry: PersistedMcpServer,
): NonNullable<McpServerConfig["auth"]> {
  if (entry.auth === false) return "none";
  if (entry.auth === "bearer") return "bearer";
  if (entry.auth === "oauth") return "oauth";
  return "auto";
}

function transportFor(entry: PersistedMcpServer): McpServerConfig["transport"] {
  return typeof entry.url === "string" ? "streamable-http" : "stdio";
}

function normalizeServerConfig(config: McpServerConfig): McpServerConfig {
  return {
    ...config,
    lifecycle: config.lifecycle ?? "lazy",
    auth: config.auth ?? "auto",
    directTools: config.directTools ?? false,
    includeTools: config.includeTools ?? [],
    excludeTools: config.excludeTools ?? [],
  };
}

function serverConfigFromEntry(
  name: string,
  entry: PersistedMcpServer,
): McpServerConfig {
  const oauth = asOAuthConfig(entry.oauth);
  const config: McpServerConfig = {
    name,
    transport: transportFor(entry),
    enabled: entry.disabled !== true,
    lifecycle:
      entry.lifecycle === "keep-alive" ||
      entry.lifecycle === "lazy" ||
      entry.lifecycle === "lazy-keep-alive" ||
      entry.lifecycle === "eager"
        ? entry.lifecycle
        : "lazy",
    auth: configuredAuth(entry),
    ...(oauth ? { oauth } : {}),
    directTools: asDirectTools(entry.directTools),
    includeTools: asStringArray(entry.includeTools),
    excludeTools: asStringArray(entry.excludeTools),
    ...(typeof entry.command === "string" ? { command: entry.command } : {}),
    ...(Array.isArray(entry.args) ? { args: asStringArray(entry.args) } : {}),
    ...(typeof entry.cwd === "string" ? { cwd: entry.cwd } : {}),
    ...(typeof entry.url === "string" ? { url: entry.url } : {}),
    ...(isRecord(entry.headers)
      ? {
          headers: Object.fromEntries(
            Object.entries(entry.headers).filter(
              (pair): pair is [string, string] => typeof pair[1] === "string",
            ),
          ),
        }
      : {}),
    ...(isRecord(entry.env)
      ? {
          env: Object.fromEntries(
            Object.entries(entry.env).filter(
              (pair): pair is [string, string] => typeof pair[1] === "string",
            ),
          ),
        }
      : {}),
    ...(typeof entry.exposeResources === "boolean"
      ? { exposeResources: entry.exposeResources }
      : {}),
  };
  return normalizeServerConfig(config);
}

function persistedEntry(
  config: McpServerConfig,
  credentials: McpCredentials | undefined,
  existing: PersistedMcpServer | undefined,
): PersistedMcpServer {
  const normalized = normalizeServerConfig(config);
  const headers = credentials?.headers
    ? Object.fromEntries(
        Object.keys(credentials.headers).map((name) => [
          name,
          `\${${environmentKey("header", normalized.name, name)}}`,
        ]),
      )
    : isRecord(existing?.headers)
      ? Object.fromEntries(
          Object.keys(existing.headers).map((name) => [
            name,
            `\${${environmentKey("header", normalized.name, name)}}`,
          ]),
        )
      : undefined;
  const env = credentials?.env
    ? Object.fromEntries(
        Object.keys(credentials.env).map((name) => [
          name,
          `\${${environmentKey("env", normalized.name, name)}}`,
        ]),
      )
    : isRecord(existing?.env)
      ? Object.fromEntries(
          Object.keys(existing.env).map((name) => [
            name,
            `\${${environmentKey("env", normalized.name, name)}}`,
          ]),
        )
      : undefined;
  const oauth = normalized.oauth ? { ...normalized.oauth } : undefined;
  if (oauth) {
    delete oauth.clientSecret;
    if (credentials?.oauthClientSecret) {
      oauth.clientSecret = `\${${environmentKey("oauth-client-secret", normalized.name)}}`;
    }
  }

  const result: PersistedMcpServer = {
    ...(normalized.transport === "stdio" && normalized.command
      ? { command: normalized.command }
      : {}),
    ...(normalized.transport === "streamable-http" && normalized.url
      ? { url: normalized.url }
      : {}),
    ...(normalized.args ? { args: normalized.args } : {}),
    ...(normalized.cwd ? { cwd: normalized.cwd } : {}),
    ...(env && Object.keys(env).length > 0 ? { env } : {}),
    ...(headers && Object.keys(headers).length > 0 ? { headers } : {}),
    ...(normalized.auth && normalized.auth !== "auto"
      ? { auth: normalized.auth === "none" ? false : normalized.auth }
      : {}),
    ...(oauth && Object.keys(oauth).length > 0 ? { oauth } : {}),
    ...(normalized.lifecycle ? { lifecycle: normalized.lifecycle } : {}),
    ...(normalized.exposeResources !== undefined
      ? { exposeResources: normalized.exposeResources }
      : {}),
    ...(normalized.directTools !== undefined
      ? { directTools: normalized.directTools }
      : {}),
    ...(normalized.includeTools && normalized.includeTools.length > 0
      ? { includeTools: normalized.includeTools }
      : {}),
    ...(normalized.excludeTools && normalized.excludeTools.length > 0
      ? { excludeTools: normalized.excludeTools }
      : {}),
    ...(normalized.enabled ? {} : { disabled: true }),
    ...(credentials?.bearerToken
      ? {
          auth: "bearer",
          bearerTokenEnv: environmentKey("bearer", normalized.name),
        }
      : normalized.auth !== "none" &&
          normalized.auth !== "oauth" &&
          existing?.bearerTokenEnv
        ? { bearerTokenEnv: existing.bearerTokenEnv }
        : {}),
  };
  return result;
}

function isSafeServerName(name: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(name);
}

function validateUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("MCP server URL is invalid");
  }
  if (parsed.username || parsed.password) {
    throw new Error("MCP server URL cannot contain credentials");
  }
  const isLoopback =
    parsed.hostname === "localhost" ||
    parsed.hostname === "127.0.0.1" ||
    parsed.hostname === "[::1]" ||
    parsed.hostname === "::1";
  if (
    parsed.protocol !== "https:" &&
    !(parsed.protocol === "http:" && isLoopback)
  ) {
    throw new Error("MCP server URL must use HTTPS or loopback HTTP");
  }
}

export function validateMcpServerConfig(config: McpServerConfig): void {
  if (!isSafeServerName(config.name))
    throw new Error("Invalid MCP server name");
  if (config.transport === "stdio") {
    if (!config.command?.trim())
      throw new Error("stdio MCP server requires command");
    if (config.url !== undefined)
      throw new Error("stdio server cannot define url");
    if (config.auth === "oauth" || config.oauth !== undefined)
      throw new Error("stdio MCP server cannot define OAuth configuration");
  } else {
    if (!config.url) throw new Error("streamable HTTP MCP server requires url");
    if (config.command !== undefined)
      throw new Error("HTTP server cannot define command");
    validateUrl(config.url);
  }
  if (config.args && config.args.length > 128)
    throw new Error("MCP server has too many arguments");
  if (config.includeTools && config.excludeTools) {
    const overlap = config.includeTools.find((name) =>
      config.excludeTools?.includes(name),
    );
    if (overlap)
      throw new Error(`MCP tool is both included and excluded: ${overlap}`);
  }
  for (const key of Object.keys(config.oauth?.authorizationParams ?? {})) {
    if (/(?:token|secret|password|api[-_]?key|authorization)/i.test(key))
      throw new Error(
        "OAuth authorization parameters cannot contain credentials",
      );
  }
}

function truncate(value: string, maxLength: number): string {
  return value.length <= maxLength
    ? value
    : `${value.slice(0, maxLength - 1)}…`;
}

function sanitizeJson(
  value: unknown,
  depth = 0,
  budget = { remaining: 100_000 },
): unknown {
  if (budget.remaining <= 0) return "[truncated]";
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    budget.remaining -= typeof value === "string" ? value.length : 1;
    return typeof value === "string" ? truncate(value, 16_384) : value;
  }
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (depth >= 8) return "[truncated]";
  if (Array.isArray(value)) {
    return value
      .slice(0, 100)
      .map((item) => sanitizeJson(item, depth + 1, budget));
  }
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value)
        .slice(0, 100)
        .map(([key, item]) => [
          truncate(key, 256),
          sanitizeJson(item, depth + 1, budget),
        ]),
    );
  }
  return "[unsupported]";
}

function configToolName(serverName: string, originalName: string): string {
  const serverPrefix = Array.from(serverName, (character) =>
    /^[A-Za-z0-9_-]$/.test(character)
      ? character
      : `_${character.codePointAt(0)!.toString(16)}_`,
  ).join("");
  return `${serverPrefix}_${originalName.replace(/\./g, "_")}`;
}

function cacheTools(
  serverName: string,
  config: McpServerConfig,
  cache: McpMetadataCache | null,
): McpTool[] {
  const tools = cache?.servers?.[serverName]?.tools ?? [];
  const include = new Set(config.includeTools ?? []);
  const exclude = new Set(config.excludeTools ?? []);
  const direct = config.directTools;
  return tools
    .filter((tool) => typeof tool?.name === "string" && tool.name.length > 0)
    .map((tool) => {
      const prefixedName = configToolName(serverName, tool.name);
      const enabled =
        config.enabled &&
        (include.size === 0 ||
          include.has(tool.name) ||
          include.has(prefixedName)) &&
        !exclude.has(tool.name) &&
        !exclude.has(prefixedName);
      return { tool, enabled };
    })
    .slice(0, 10_000)
    .map(({ tool, enabled }) => {
      const originalName = tool.name;
      const name = configToolName(serverName, originalName);
      const isDirect =
        direct === true ||
        (Array.isArray(direct) && direct.includes(originalName));
      return {
        serverName,
        name,
        originalName,
        description: truncate(tool.description ?? "", 16_384),
        ...(tool.inputSchema !== undefined
          ? { inputSchema: sanitizeJson(tool.inputSchema) }
          : {}),
        enabled,
        exposure: enabled ? (isDirect ? "direct" : "proxy") : "disabled",
      } satisfies McpTool;
    });
}

function statusFor(
  config: McpServerConfig,
  runtime: McpRuntimeStatus | undefined,
): McpServerSnapshot["status"] {
  if (!config.enabled) return "disabled";
  return runtime?.status ?? "not-connected";
}

function authStatusFor(
  config: McpServerConfig,
  runtime: McpRuntimeStatus | undefined,
  hasBearerToken: boolean,
): McpServerSnapshot["authStatus"] {
  if (config.auth === "none") return "not-required";
  if (config.auth === "bearer")
    return hasBearerToken ? "authenticated" : "missing";
  if (runtime?.status === "needs-auth") return "needs-auth";
  if (runtime?.status === "connected" || runtime?.status === "idle")
    return "authenticated";
  return "unavailable";
}

export class McpService {
  readonly #configStore: McpConfigStore;
  readonly #secretStore: McpSecretStore;
  readonly #runtime: McpRuntimePort;
  readonly #broadcaster: McpBroadcaster | undefined;
  readonly #loadCache: () => McpMetadataCache | null;
  readonly #hydratedEnvironment = new Map<string, string>();
  #publishTail: Promise<void> = Promise.resolve();

  constructor(options: {
    configStore: McpConfigStore;
    secretStore: McpSecretStore;
    runtime: McpRuntimePort;
    broadcaster?: McpBroadcaster;
    loadCache?: () => McpMetadataCache | null;
  }) {
    this.#configStore = options.configStore;
    this.#secretStore = options.secretStore;
    this.#runtime = options.runtime;
    this.#broadcaster = options.broadcaster;
    this.#loadCache = options.loadCache ?? (() => null);
    options.runtime.subscribe?.(() => this.#publish());
  }

  async initialize(): Promise<void> {
    for (const serverName of Object.keys(this.#configStore.read().mcpServers)) {
      await this.#hydrateServerSecrets(serverName);
    }
  }

  async snapshot(): Promise<McpSnapshot> {
    const stored = this.#configStore.read();
    const cache = this.#loadCache();
    const statuses = this.#runtime.getStatuses();
    const servers: McpServerSnapshot[] = [];
    for (const [name, entry] of Object.entries(stored.mcpServers)) {
      const config = serverConfigFromEntry(name, entry);
      const oauth = asOAuthConfig(config.oauth);
      const credentials = await this.#secretStore.get(name);
      const tools = cacheTools(name, config, cache);
      const runtimeStatus = statuses.get(name);
      servers.push({
        name,
        transport: config.transport,
        enabled: config.enabled,
        lifecycle: config.lifecycle ?? "lazy",
        status: statusFor(config, runtimeStatus),
        auth: config.auth ?? "auto",
        authStatus: authStatusFor(
          config,
          runtimeStatus,
          Boolean(credentials?.bearerToken),
        ),
        toolCount: tools.filter((tool) => tool.enabled).length,
        resourceCount:
          cache?.servers?.[name]?.resources?.length ??
          runtimeStatus?.resourceCount ??
          0,
        ...(config.command ? { command: config.command } : {}),
        ...(config.args ? { args: config.args } : {}),
        ...(config.cwd ? { cwd: config.cwd } : {}),
        ...(config.url ? { url: config.url } : {}),
        ...(oauth ? { oauth } : {}),
        headerNames: Object.keys(config.headers ?? {}),
        envKeys: Object.keys(config.env ?? {}),
        hasBearerToken: Boolean(
          credentials?.bearerToken ||
          (typeof entry.bearerTokenEnv === "string" &&
            Boolean(process.env[entry.bearerTokenEnv])),
        ),
        directTools: config.directTools ?? false,
        includeTools: config.includeTools ?? [],
        excludeTools: config.excludeTools ?? [],
        tools,
        ...(runtimeStatus?.lastError
          ? { lastError: truncate(runtimeStatus.lastError, 4096) }
          : {}),
      });
    }
    return {
      version: 1,
      configPath: this.#configStore.path,
      servers,
      pendingApprovals: [...this.#runtime.getPendingApprovals()],
      totalTools: servers.reduce((sum, server) => sum + server.toolCount, 0),
      totalResources: servers.reduce(
        (sum, server) => sum + server.resourceCount,
        0,
      ),
      connectedServers: servers.filter(
        (server) => server.status === "connected" || server.status === "idle",
      ).length,
      updatedAt: new Date().toISOString(),
    } satisfies McpSnapshot;
  }

  async dispatch(command: McpCommand): Promise<unknown> {
    switch (command.type) {
      case "mcp.server.upsert":
        return this.upsert(command.config);
      case "mcp.server.remove":
        return this.remove(command.serverName);
      case "mcp.server.set-enabled":
        return this.setEnabled(command.serverName, command.enabled);
      case "mcp.server.reconnect":
        await this.#requireServer(command.serverName);
        await this.#runtime.reload(command.serverName);
        await this.#publish();
        return this.snapshot();
      case "mcp.tool.set-exposure":
        return this.setToolExposure(
          command.serverName,
          command.toolName,
          command.exposure,
        );
      case "mcp.auth.start":
        await this.#requireServer(command.serverName);
        const authResult = await this.#runtime.authenticate(command.serverName);
        if (!authResult.ok) {
          if (authResult.authorizationUrl) {
            return {
              requiresUserAction: true,
              authorizationUrl: authResult.authorizationUrl,
              message: authResult.message ?? "请在浏览器中完成授权。",
              snapshot: await this.snapshot(),
            };
          }
          throw new Error(authResult.message ?? "MCP authentication failed");
        }
        await this.#runtime.reload(command.serverName);
        await this.#publish();
        return this.snapshot();
      case "mcp.auth.complete":
        await this.#requireServer(command.serverName);
        const completeResult = await this.#runtime.authenticateComplete(
          command.serverName,
          command.input,
        );
        if (!completeResult.ok) {
          throw new Error(
            completeResult.message ?? "MCP authentication failed",
          );
        }
        await this.#runtime.reload(command.serverName);
        await this.#publish();
        return this.snapshot();
      case "mcp.auth.logout":
        await this.#requireServer(command.serverName);
        await this.#runtime.logout(command.serverName);
        await this.#publish();
        return this.snapshot();
      case "mcp.bearer-token.set":
        return this.setBearerToken(command.serverName, command.token);
      case "mcp.bearer-token.remove":
        return this.removeBearerToken(command.serverName);
      case "mcp.approval.respond":
        return this.respondApproval(command.requestId, command.decision);
      default:
        throw new Error("Unknown MCP command");
    }
  }

  async upsert(config: McpServerConfig): Promise<McpSnapshot> {
    validateMcpServerConfig(config);
    const stored = this.#configStore.read();
    const existing = stored.mcpServers[config.name];
    const credentials = await this.#secretStore.get(config.name);
    const keepBearerToken = config.auth !== "none" && config.auth !== "oauth";
    const keepOAuthClientSecret = config.auth === "oauth";
    const oauthClientSecret =
      config.oauth?.clientSecret || credentials?.oauthClientSecret;
    const nextCredentials: McpCredentials = {
      ...(keepBearerToken && credentials?.bearerToken
        ? { bearerToken: credentials.bearerToken }
        : {}),
      ...(keepOAuthClientSecret && oauthClientSecret
        ? {
            oauthClientSecret,
          }
        : {}),
      ...(config.headers
        ? { headers: config.headers }
        : credentials?.headers
          ? { headers: credentials.headers }
          : {}),
      ...(config.env
        ? { env: config.env }
        : credentials?.env
          ? { env: credentials.env }
          : {}),
    };
    if (Object.keys(nextCredentials).length > 0) {
      await this.#secretStore.set(config.name, nextCredentials);
    } else if (credentials) {
      await this.#secretStore.delete(config.name);
    }
    stored.mcpServers[config.name] = persistedEntry(
      config,
      nextCredentials,
      existing,
    );
    this.#configStore.write(stored);
    await this.#hydrateServerSecrets(config.name);
    await this.#runtime.reload(config.name);
    return this.#publishAndSnapshot();
  }

  async remove(serverName: string): Promise<McpSnapshot> {
    const stored = this.#configStore.read();
    if (!stored.mcpServers[serverName])
      throw new Error(`MCP server not found: ${serverName}`);
    delete stored.mcpServers[serverName];
    this.#configStore.write(stored);
    await this.#secretStore.delete(serverName);
    await this.#hydrateServerSecrets(serverName);
    await this.#runtime.reload();
    return this.#publishAndSnapshot();
  }

  async setEnabled(serverName: string, enabled: boolean): Promise<McpSnapshot> {
    const stored = this.#configStore.read();
    const entry = stored.mcpServers[serverName];
    if (!entry) throw new Error(`MCP server not found: ${serverName}`);
    if (enabled) delete entry.disabled;
    else entry.disabled = true;
    this.#configStore.write(stored);
    await this.#runtime.reload(serverName);
    return this.#publishAndSnapshot();
  }

  async setToolExposure(
    serverName: string,
    toolName: string,
    exposure: McpTool["exposure"],
  ): Promise<McpSnapshot> {
    const stored = this.#configStore.read();
    const entry = stored.mcpServers[serverName];
    if (!entry) throw new Error(`MCP server not found: ${serverName}`);
    const config = serverConfigFromEntry(serverName, entry);
    const includeTools = new Set(config.includeTools ?? []);
    const excludeTools = new Set(config.excludeTools ?? []);
    const knownTools = cacheTools(serverName, config, this.#loadCache()).map(
      (tool) => tool.originalName,
    );
    if (exposure === "disabled") {
      excludeTools.add(toolName);
      includeTools.delete(toolName);
    } else {
      excludeTools.delete(toolName);
      if (includeTools.size > 0) includeTools.add(toolName);
    }
    let directTools: boolean | string[] = config.directTools ?? false;
    if (exposure === "direct") {
      directTools =
        directTools === true
          ? true
          : [
              ...(Array.isArray(directTools) ? directTools : []),
              toolName,
            ].filter((name, index, names) => names.indexOf(name) === index);
    } else if (Array.isArray(directTools)) {
      directTools = directTools.filter((name) => name !== toolName);
    }
    if (exposure === "proxy" && directTools === true) {
      directTools = knownTools.filter((name) => name !== toolName);
    }
    entry.directTools = directTools;
    entry.includeTools = [...includeTools];
    entry.excludeTools = [...excludeTools];
    this.#configStore.write(stored);
    await this.#runtime.reload(serverName);
    return this.#publishAndSnapshot();
  }

  async setBearerToken(
    serverName: string,
    token: string,
  ): Promise<McpSnapshot> {
    if (!token.trim()) throw new Error("MCP bearer token cannot be empty");
    const stored = this.#configStore.read();
    const entry = stored.mcpServers[serverName];
    if (!entry) throw new Error(`MCP server not found: ${serverName}`);
    const credentials = (await this.#secretStore.get(serverName)) ?? {};
    await this.#secretStore.set(serverName, {
      ...credentials,
      bearerToken: token,
    });
    entry.auth = "bearer";
    delete entry.bearerToken;
    entry.bearerTokenEnv = environmentKey("bearer", serverName);
    this.#configStore.write(stored);
    await this.#hydrateServerSecrets(serverName);
    await this.#runtime.reload(serverName);
    return this.#publishAndSnapshot();
  }

  async removeBearerToken(serverName: string): Promise<McpSnapshot> {
    const stored = this.#configStore.read();
    const entry = stored.mcpServers[serverName];
    if (!entry) throw new Error(`MCP server not found: ${serverName}`);
    const credentials = await this.#secretStore.get(serverName);
    if (credentials) {
      delete credentials.bearerToken;
      await this.#secretStore.set(serverName, credentials);
    }
    delete entry.bearerTokenEnv;
    if (entry.auth === "bearer") entry.auth = false;
    this.#configStore.write(stored);
    await this.#hydrateServerSecrets(serverName);
    await this.#runtime.reload(serverName);
    return this.#publishAndSnapshot();
  }

  async respondApproval(
    requestId: string,
    decision: McpApprovalDecision,
  ): Promise<McpSnapshot> {
    if (!(await this.#runtime.respondApproval(requestId, decision))) {
      throw new Error("MCP approval request is no longer pending");
    }
    return this.#publishAndSnapshot();
  }

  async #requireServer(serverName: string): Promise<void> {
    if (!this.#configStore.read().mcpServers[serverName]) {
      throw new Error(`MCP server not found: ${serverName}`);
    }
  }

  async #hydrateServerSecrets(serverName: string): Promise<void> {
    const credentials = await this.#secretStore.get(serverName);
    const config = this.#configStore.read().mcpServers[serverName];
    const nextKeys = new Map<string, string>();
    for (const [headerName, value] of Object.entries(
      credentials?.headers ?? {},
    )) {
      nextKeys.set(environmentKey("header", serverName, headerName), value);
    }
    for (const [envName, value] of Object.entries(credentials?.env ?? {})) {
      nextKeys.set(environmentKey("env", serverName, envName), value);
    }
    if (credentials?.bearerToken)
      nextKeys.set(
        environmentKey("bearer", serverName),
        credentials.bearerToken,
      );
    if (credentials?.oauthClientSecret)
      nextKeys.set(
        environmentKey("oauth-client-secret", serverName),
        credentials.oauthClientSecret,
      );
    if (
      typeof config?.bearerTokenEnv === "string" &&
      credentials?.bearerToken
    ) {
      nextKeys.set(config.bearerTokenEnv, credentials.bearerToken);
    }
    for (const [key, previousValue] of this.#hydratedEnvironment) {
      const serverKey = serverName.replace(/[^A-Za-z0-9]/g, "_").toUpperCase();
      if (
        key.startsWith(`${ENV_PREFIX}HEADER_${serverKey}_`) ||
        key.startsWith(`${ENV_PREFIX}ENV_${serverKey}_`) ||
        key === environmentKey("bearer", serverName) ||
        key === environmentKey("oauth-client-secret", serverName)
      ) {
        if (process.env[key] === previousValue) delete process.env[key];
        this.#hydratedEnvironment.delete(key);
      }
    }
    for (const [key, value] of nextKeys) {
      process.env[key] = value;
      this.#hydratedEnvironment.set(key, value);
    }
  }

  async #publishAndSnapshot(): Promise<McpSnapshot> {
    const snapshot = await this.snapshot();
    this.#broadcaster?.incrementRevision();
    this.#broadcaster?.broadcast({ type: "mcp.updated", payload: snapshot });
    return snapshot;
  }

  #publish(): void {
    this.#publishTail = this.#publishTail
      .then(async () => {
        await this.#publishAndSnapshot();
      })
      .catch(() => undefined);
  }
}
