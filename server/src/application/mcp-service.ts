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
} from "@kiss-worker/protocol";
import type {
  CommandDispatchResult,
  McpCommand,
  McpCommandPort,
} from "./command-ports.js";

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
const MAX_MCP_CONFIG_JSON_LENGTH = 1_000_000;
const SENSITIVE_KEY_PATTERN =
  /(?:token|secret|password|api[-_]?key|authorization|credential)/i;
const MCP_ENTRY_KEYS = new Set([
  "command",
  "args",
  "cwd",
  "url",
  "headers",
  "env",
  "auth",
  "oauth",
  "disabled",
  "lifecycle",
  "exposeResources",
  "directTools",
  "includeTools",
  "excludeTools",
  "bearerToken",
  "bearerTokenEnv",
]);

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
  if (entry.auth === false || entry.auth === "none") return "none";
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
  return (
    !["__proto__", "constructor", "prototype"].includes(name) &&
    /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(name)
  );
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

function isEnvironmentPlaceholder(value: string): boolean {
  return /^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/.test(value);
}

function validateStringRecord(
  value: unknown,
  fieldName: string,
  maxValueLength: number,
): asserts value is Record<string, string> {
  if (!isRecord(value)) throw new Error(`MCP ${fieldName} must be an object`);
  for (const [key, item] of Object.entries(value)) {
    if (
      !isSafeObjectKey(key) ||
      key.length > 256 ||
      typeof item !== "string" ||
      item.length > maxValueLength
    ) {
      throw new Error(`MCP ${fieldName} contains an invalid entry: ${key}`);
    }
  }
}

function isSafeObjectKey(key: string): boolean {
  return (
    !["__proto__", "constructor", "prototype"].includes(key) &&
    /^[A-Za-z_][A-Za-z0-9_.-]*$/.test(key)
  );
}

function validateStringArray(
  value: unknown,
  fieldName: string,
  maxItems: number,
  maxItemLength: number,
): asserts value is string[] {
  if (
    !Array.isArray(value) ||
    value.length > maxItems ||
    value.some(
      (item) => typeof item !== "string" || item.length > maxItemLength,
    )
  ) {
    throw new Error(`MCP ${fieldName} must be an array of strings`);
  }
}

function validateRawMcpEntry(name: string, entry: PersistedMcpServer): void {
  if (entry.command !== undefined && typeof entry.command !== "string")
    throw new Error(`MCP server ${name} command must be a string`);
  if (entry.args !== undefined)
    validateStringArray(entry.args, "args", 128, 4096);
  if (entry.cwd !== undefined && typeof entry.cwd !== "string")
    throw new Error(`MCP server ${name} cwd must be a string`);
  if (entry.url !== undefined && typeof entry.url !== "string")
    throw new Error(`MCP server ${name} url must be a string`);
  if (entry.headers !== undefined)
    validateStringRecord(entry.headers, "headers", 8192);
  if (entry.env !== undefined) validateStringRecord(entry.env, "env", 8192);
  if (
    entry.auth !== undefined &&
    entry.auth !== false &&
    entry.auth !== "none" &&
    entry.auth !== "bearer" &&
    entry.auth !== "oauth"
  ) {
    throw new Error(`MCP server ${name} auth is invalid`);
  }
  if (entry.disabled !== undefined && typeof entry.disabled !== "boolean")
    throw new Error(`MCP server ${name} disabled must be a boolean`);
  if (
    entry.lifecycle !== undefined &&
    entry.lifecycle !== "keep-alive" &&
    entry.lifecycle !== "lazy" &&
    entry.lifecycle !== "lazy-keep-alive" &&
    entry.lifecycle !== "eager"
  ) {
    throw new Error(`MCP server ${name} lifecycle is invalid`);
  }
  if (
    entry.exposeResources !== undefined &&
    typeof entry.exposeResources !== "boolean"
  )
    throw new Error(`MCP server ${name} exposeResources must be a boolean`);
  if (entry.directTools !== undefined) {
    if (typeof entry.directTools !== "boolean")
      validateStringArray(entry.directTools, "directTools", 1000, 256);
  }
  if (entry.includeTools !== undefined)
    validateStringArray(entry.includeTools, "includeTools", 1000, 256);
  if (entry.excludeTools !== undefined)
    validateStringArray(entry.excludeTools, "excludeTools", 1000, 256);
  if (entry.bearerToken !== undefined) {
    if (
      typeof entry.bearerToken !== "string" ||
      !entry.bearerToken.trim() ||
      entry.bearerToken.length > 8192
    )
      throw new Error(`MCP server ${name} bearerToken is invalid`);
    if (entry.auth === false || entry.auth === "none")
      throw new Error(
        `MCP server ${name} cannot use bearerToken with auth none`,
      );
  }
  if (entry.bearerTokenEnv !== undefined) {
    if (
      typeof entry.bearerTokenEnv !== "string" ||
      !/^[A-Za-z_][A-Za-z0-9_]*$/.test(entry.bearerTokenEnv)
    ) {
      throw new Error(`MCP server ${name} bearerTokenEnv is invalid`);
    }
  }
  if (entry.oauth !== undefined) {
    if (!isRecord(entry.oauth))
      throw new Error(`MCP server ${name} oauth must be an object`);
    for (const field of [
      "clientId",
      "clientSecret",
      "scope",
      "redirectUri",
      "clientName",
      "clientUri",
      "logoUri",
      "authServerMetadataUrl",
    ]) {
      if (
        entry.oauth[field] !== undefined &&
        typeof entry.oauth[field] !== "string"
      )
        throw new Error(`MCP server ${name} oauth.${field} must be a string`);
    }
    if (
      entry.oauth.grantType !== undefined &&
      entry.oauth.grantType !== "authorization_code" &&
      entry.oauth.grantType !== "client_credentials"
    ) {
      throw new Error(`MCP server ${name} oauth.grantType is invalid`);
    }
    if (entry.oauth.authorizationParams !== undefined)
      validateStringRecord(
        entry.oauth.authorizationParams,
        "oauth.authorizationParams",
        2048,
      );
    if (
      entry.oauth.skipIssuerMetadataValidation !== undefined &&
      typeof entry.oauth.skipIssuerMetadataValidation !== "boolean"
    ) {
      throw new Error(
        `MCP server ${name} oauth.skipIssuerMetadataValidation must be a boolean`,
      );
    }
  }
}

function copyWithoutSensitiveFields(value: unknown, depth = 0): unknown {
  if (depth > 8) return "[truncated]";
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (Array.isArray(value)) {
    return value
      .slice(0, 100)
      .map((item) => copyWithoutSensitiveFields(item, depth + 1));
  }
  if (!isRecord(value)) return undefined;
  return Object.fromEntries(
    Object.entries(value)
      .slice(0, 100)
      .filter(([key]) => !SENSITIVE_KEY_PATTERN.test(key))
      .map(([key, item]) => [
        truncate(key, 256),
        copyWithoutSensitiveFields(item, depth + 1),
      ])
      .filter(([, item]) => item !== undefined),
  );
}

function editorEntry(
  name: string,
  entry: PersistedMcpServer,
  credentials: McpCredentials | undefined,
): PersistedMcpServer {
  const result =
    (copyWithoutSensitiveFields(entry) as PersistedMcpServer | undefined) ?? {};
  delete result.bearerToken;
  if (isRecord(entry.headers)) {
    result.headers = Object.fromEntries(
      Object.entries(entry.headers).map(([key, value]) => [
        key,
        credentials?.headers?.[key] !== undefined ||
        typeof value !== "string" ||
        !isEnvironmentPlaceholder(value)
          ? `\${${environmentKey("header", name, key)}}`
          : value,
      ]),
    );
  }
  if (isRecord(entry.env)) {
    result.env = Object.fromEntries(
      Object.entries(entry.env).map(([key, value]) => [
        key,
        credentials?.env?.[key] !== undefined ||
        typeof value !== "string" ||
        !isEnvironmentPlaceholder(value)
          ? `\${${environmentKey("env", name, key)}}`
          : value,
      ]),
    );
  }
  if (isRecord(entry.oauth)) {
    result.oauth =
      (copyWithoutSensitiveFields(entry.oauth) as Record<string, unknown>) ??
      {};
    delete (result.oauth as Record<string, unknown>).clientSecret;
    if (credentials?.oauthClientSecret) {
      (result.oauth as Record<string, unknown>).clientSecret =
        `\${${environmentKey("oauth-client-secret", name)}}`;
    } else if (typeof entry.oauth.clientSecret === "string") {
      (result.oauth as Record<string, unknown>).clientSecret =
        isEnvironmentPlaceholder(entry.oauth.clientSecret)
          ? entry.oauth.clientSecret
          : `\${${environmentKey("oauth-client-secret", name)}}`;
    }
  }
  if (credentials?.bearerToken || typeof entry.bearerToken === "string") {
    result.bearerTokenEnv = environmentKey("bearer", name);
  } else if (typeof entry.bearerTokenEnv === "string") {
    result.bearerTokenEnv = entry.bearerTokenEnv;
  }
  return result;
}

type ReconciledSecretRecord = {
  credentials: Record<string, string>;
  persisted: Record<string, string>;
};

function reconcileSecretRecord(
  raw: unknown,
  existing: Record<string, string> | undefined,
  kind: "header" | "env",
  serverName: string,
): ReconciledSecretRecord {
  const credentials: Record<string, string> = {};
  const persisted: Record<string, string> = {};
  if (!isRecord(raw)) return { credentials, persisted };
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value !== "string")
      throw new Error(`MCP ${kind} contains an invalid entry: ${key}`);
    const expected = `\${${environmentKey(kind, serverName, key)}}`;
    if (value === expected && existing?.[key] !== undefined) {
      credentials[key] = existing[key];
      persisted[key] = expected;
    } else if (isEnvironmentPlaceholder(value)) {
      persisted[key] = value;
    } else {
      credentials[key] = value;
      persisted[key] = expected;
    }
  }
  return { credentials, persisted };
}

function reconcileBearerToken(
  entry: PersistedMcpServer,
  existing: McpCredentials | undefined,
  serverName: string,
): { token?: string; environmentKey?: string } {
  const expected = environmentKey("bearer", serverName);
  if (typeof entry.bearerToken === "string") {
    if (entry.bearerToken === `\${${expected}}` && existing?.bearerToken) {
      return { token: existing.bearerToken, environmentKey: expected };
    }
    if (isEnvironmentPlaceholder(entry.bearerToken)) {
      return { environmentKey: entry.bearerToken.slice(2, -1) };
    }
    return { token: entry.bearerToken, environmentKey: expected };
  }
  if (typeof entry.bearerTokenEnv === "string") {
    if (entry.bearerTokenEnv === expected && existing?.bearerToken) {
      return { token: existing.bearerToken, environmentKey: expected };
    }
    return { environmentKey: entry.bearerTokenEnv };
  }
  return {};
}

function parseMcpServerJson(json: string): {
  name: string;
  entry: PersistedMcpServer;
} {
  if (json.length > MAX_MCP_CONFIG_JSON_LENGTH) {
    throw new Error("MCP 服务 JSON 过大");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error("MCP 服务必须是有效 JSON");
  }
  if (!isRecord(parsed)) throw new Error("MCP 服务 JSON 必须是对象");
  const container = isRecord(parsed.mcpServers) ? parsed.mcpServers : parsed;
  const entries = Object.entries(container);
  if (entries.length !== 1) {
    throw new Error("MCP 服务 JSON 必须只包含一个服务");
  }
  const [name, rawEntry] = entries[0]!;
  if (!isRecord(rawEntry))
    throw new Error(`MCP server ${name} must be an object`);
  return { name, entry: rawEntry as PersistedMcpServer };
}

function remapServerSecretPlaceholders(
  entry: PersistedMcpServer,
  previousName: string,
  nextName: string,
): PersistedMcpServer {
  const result = JSON.parse(JSON.stringify(entry)) as PersistedMcpServer;
  for (const kind of ["header", "env"] as const) {
    const values = result[kind === "header" ? "headers" : "env"];
    if (!isRecord(values)) continue;
    for (const [key, value] of Object.entries(values)) {
      if (value === `\${${environmentKey(kind, previousName, key)}}`) {
        values[key] = `\${${environmentKey(kind, nextName, key)}}`;
      }
    }
  }
  if (isRecord(result.oauth)) {
    const oldPlaceholder = `\${${environmentKey(
      "oauth-client-secret",
      previousName,
    )}}`;
    if (result.oauth.clientSecret === oldPlaceholder) {
      result.oauth.clientSecret = `\${${environmentKey(
        "oauth-client-secret",
        nextName,
      )}}`;
    }
  }
  const oldBearerPlaceholder = `\${${environmentKey("bearer", previousName)}}`;
  if (result.bearerToken === oldBearerPlaceholder) {
    result.bearerToken = `\${${environmentKey("bearer", nextName)}}`;
  }
  if (result.bearerTokenEnv === environmentKey("bearer", previousName)) {
    result.bearerTokenEnv = environmentKey("bearer", nextName);
  }
  return result;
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

export class McpService implements McpCommandPort {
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
        configJson: JSON.stringify(
          { [name]: editorEntry(name, entry, credentials) },
          null,
          2,
        ),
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

  async dispatch(
    command: McpCommand,
  ): Promise<CommandDispatchResult<McpCommand>> {
    switch (command.type) {
      case "mcp.server.upsert":
        return this.upsert(command.config);
      case "mcp.server.replace-json":
        return this.replaceMcpServerJson(command);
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

  async replaceMcpServerJson(input: {
    json: string;
    serverName?: string;
  }): Promise<McpSnapshot> {
    const parsed = parseMcpServerJson(input.json);
    if (input.serverName && !isSafeServerName(input.serverName)) {
      throw new Error("Invalid MCP server name");
    }
    const stored = this.#configStore.read();
    const previousName = input.serverName;
    const entry =
      previousName && previousName !== parsed.name
        ? remapServerSecretPlaceholders(parsed.entry, previousName, parsed.name)
        : parsed.entry;
    const mcpServers: Record<string, PersistedMcpServer> = {
      ...stored.mcpServers,
      [parsed.name]: entry,
    };
    if (previousName && previousName !== parsed.name)
      delete mcpServers[previousName];
    const credentialAliases = new Map<string, McpCredentials>();
    if (previousName && previousName !== parsed.name) {
      const credentials = await this.#secretStore.get(previousName);
      if (credentials) credentialAliases.set(parsed.name, credentials);
    }
    return this.replaceConfig(
      JSON.stringify({
        mcpServers,
        ...(stored.settings ? { settings: stored.settings } : {}),
      }),
      credentialAliases,
    );
  }

  async replaceConfig(
    json: string,
    credentialAliases = new Map<string, McpCredentials>(),
  ): Promise<McpSnapshot> {
    if (json.length > MAX_MCP_CONFIG_JSON_LENGTH) {
      throw new Error("MCP 配置 JSON 过大");
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch {
      throw new Error("MCP 配置必须是有效 JSON");
    }
    if (!isRecord(parsed) || !isRecord(parsed.mcpServers)) {
      throw new Error("MCP 配置必须包含 mcpServers 对象");
    }
    if (parsed.settings !== undefined && !isRecord(parsed.settings)) {
      throw new Error("MCP 配置 settings 必须是对象");
    }
    const serverEntries = Object.entries(parsed.mcpServers);
    if (serverEntries.length > 1000) {
      throw new Error("MCP 服务数量不能超过 1000");
    }

    const stored = this.#configStore.read();
    const nextEntries: Record<string, PersistedMcpServer> = {};
    const nextCredentials = new Map<string, McpCredentials>();

    for (const [name, rawValue] of serverEntries) {
      if (!isSafeServerName(name))
        throw new Error(`Invalid MCP server name: ${name}`);
      if (!isRecord(rawValue))
        throw new Error(`MCP server ${name} must be an object`);
      const rawEntry = rawValue as PersistedMcpServer;
      validateRawMcpEntry(name, rawEntry);
      const config = serverConfigFromEntry(name, rawEntry);
      validateMcpServerConfig(config);

      const existing = stored.mcpServers[name];
      const existingCredentials =
        (await this.#secretStore.get(name)) ?? credentialAliases.get(name);
      const headerValues = reconcileSecretRecord(
        rawEntry.headers,
        existingCredentials?.headers,
        "header",
        name,
      );
      const envValues = reconcileSecretRecord(
        rawEntry.env,
        existingCredentials?.env,
        "env",
        name,
      );
      const bearer = reconcileBearerToken(rawEntry, existingCredentials, name);
      if (bearer.token && (config.auth === "none" || config.auth === "oauth")) {
        throw new Error(
          `MCP server ${name} cannot combine this auth mode with bearerToken`,
        );
      }

      const rawOauth = isRecord(rawEntry.oauth) ? rawEntry.oauth : undefined;
      let oauthClientSecret: string | undefined;
      let persistedOauthClientSecret: string | undefined;
      if (rawOauth && rawOauth.clientSecret !== undefined) {
        const expected = `\${${environmentKey("oauth-client-secret", name)}}`;
        if (
          rawOauth.clientSecret === expected &&
          existingCredentials?.oauthClientSecret
        ) {
          oauthClientSecret = existingCredentials.oauthClientSecret;
          persistedOauthClientSecret = expected;
        } else if (isEnvironmentPlaceholder(rawOauth.clientSecret as string)) {
          persistedOauthClientSecret = rawOauth.clientSecret as string;
        } else {
          oauthClientSecret = rawOauth.clientSecret as string;
          persistedOauthClientSecret = expected;
        }
      }

      const credentials: McpCredentials = {
        ...(bearer.token ? { bearerToken: bearer.token } : {}),
        ...(oauthClientSecret ? { oauthClientSecret } : {}),
        ...(Object.keys(headerValues.credentials).length > 0
          ? { headers: headerValues.credentials }
          : {}),
        ...(Object.keys(envValues.credentials).length > 0
          ? { env: envValues.credentials }
          : {}),
      };
      if (Object.keys(credentials).length > 0) {
        nextCredentials.set(name, credentials);
      }

      const safeExtras =
        (copyWithoutSensitiveFields(rawEntry) as
          PersistedMcpServer | undefined) ?? {};
      for (const key of MCP_ENTRY_KEYS) delete safeExtras[key];
      const nextEntry: PersistedMcpServer = {
        ...safeExtras,
        ...persistedEntry(config, credentials, existing),
      };
      if (rawEntry.headers !== undefined) {
        if (Object.keys(headerValues.persisted).length > 0)
          nextEntry.headers = headerValues.persisted;
        else delete nextEntry.headers;
      } else {
        delete nextEntry.headers;
      }
      if (rawEntry.env !== undefined) {
        if (Object.keys(envValues.persisted).length > 0)
          nextEntry.env = envValues.persisted;
        else delete nextEntry.env;
      } else {
        delete nextEntry.env;
      }
      delete nextEntry.bearerToken;
      delete nextEntry.bearerTokenEnv;
      if (bearer.environmentKey) {
        nextEntry.bearerTokenEnv = bearer.environmentKey;
      }
      if (rawOauth) {
        const nextOauth = isRecord(nextEntry.oauth)
          ? { ...nextEntry.oauth }
          : { ...rawOauth };
        delete nextOauth.clientSecret;
        if (persistedOauthClientSecret) {
          nextOauth.clientSecret = persistedOauthClientSecret;
        }
        nextEntry.oauth = nextOauth;
      }
      nextEntries[name] = nextEntry;
    }

    const previousNames = new Set(Object.keys(stored.mcpServers));
    for (const name of Object.keys(nextEntries)) previousNames.delete(name);
    for (const name of previousNames) await this.#secretStore.delete(name);
    for (const name of Object.keys(nextEntries)) {
      const credentials = nextCredentials.get(name);
      if (credentials) await this.#secretStore.set(name, credentials);
      else await this.#secretStore.delete(name);
    }

    const nextSettings =
      parsed.settings !== undefined
        ? (copyWithoutSensitiveFields(parsed.settings) as Record<
            string,
            unknown
          >)
        : undefined;
    this.#configStore.write({
      mcpServers: nextEntries,
      ...(nextSettings ? { settings: nextSettings } : {}),
    });
    for (const name of new Set([
      ...Object.keys(stored.mcpServers),
      ...Object.keys(nextEntries),
    ])) {
      await this.#hydrateServerSecrets(name);
    }
    await this.#runtime.reload();
    return this.#publishAndSnapshot();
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
