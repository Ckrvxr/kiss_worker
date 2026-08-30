import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { createProvider } from "@earendil-works/pi-ai";
import { anthropicMessagesApi } from "@earendil-works/pi-ai/api/anthropic-messages.lazy";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { openAIResponsesApi } from "@earendil-works/pi-ai/api/openai-responses.lazy";
import type {
  AgentModel,
  AgentModelCatalog,
  AgentProvider,
  AgentProviderPreset,
  ApiFormat,
  ThinkingLevel,
} from "@kiss-worker/protocol";
import {
  normalizeProviderOrder,
  orderModelsByProviderOrder,
  orderProviders,
  validateProviderOrder,
} from "./model-provider-order.js";

const STATE_VERSION = 1;
const MODEL_INPUTS = ["text", "image", "video"] as const;
const THINKING_LEVELS: ThinkingLevel[] = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
];
const API_FORMATS: ApiFormat[] = [
  "anthropic-messages",
  "openai-completions",
  "openai-responses",
];
const DEFAULT_CONTEXT_WINDOW = 128_000;
const DEFAULT_MAX_TOKENS = 16_384;
const MAX_URL_LENGTH = 2048;

export interface CustomProviderConfigInput {
  id?: string;
  name: string;
  alias?: string;
  baseUrl: string;
  modelsUrl?: string;
  apiFormat: ApiFormat;
  authHeaderName?: string;
}

export interface ModelConfigInput {
  providerId: string;
  id: string;
  name?: string;
  alias?: string;
  api?: string;
  reasoning?: boolean;
  thinkingLevels?: ThinkingLevel[];
  defaultThinking?: ThinkingLevel;
  input?: ("text" | "image" | "video")[];
  contextWindow?: number;
  maxTokens?: number;
  enabled?: boolean;
}

interface PersistedState {
  version: number;
  providers: Record<string, any>;
  models: Record<string, any>;
  providerOrder?: string[];
}

function modelKey(providerId: string, modelId: string): string {
  return `${providerId}\u0000${modelId}`;
}

function defaultAuthHeader(apiFormat: ApiFormat): string {
  return apiFormat === "anthropic-messages" ? "x-api-key" : "Authorization";
}

function defaultState(): PersistedState {
  return {
    version: STATE_VERSION,
    providers: {},
    models: {},
    providerOrder: [],
  };
}

function isRecord(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function positiveNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.round(value)
    : fallback;
}

function normalizeThinkingLevels(
  value: unknown,
  reasoning: boolean,
): ThinkingLevel[] {
  if (!reasoning) return [];
  const levels = Array.isArray(value)
    ? value.filter((level): level is ThinkingLevel =>
        THINKING_LEVELS.includes(level as ThinkingLevel),
      )
    : [];
  const unique = [...new Set(levels)];
  if (!unique.includes("off")) unique.unshift("off");
  return unique.length > 1 ? unique : ["off", "low", "medium", "high"];
}

function normalizeInput(value: unknown): ("text" | "image" | "video")[] {
  const input = Array.isArray(value)
    ? value.filter((item): item is "text" | "image" | "video" =>
        MODEL_INPUTS.includes(item as any),
      )
    : [];
  return input.length > 0 ? [...new Set(input)] : ["text"];
}

function normalizeApiFormat(
  value: unknown,
  fallback: ApiFormat = "openai-completions",
): ApiFormat {
  return typeof value === "string" && API_FORMATS.includes(value as ApiFormat)
    ? (value as ApiFormat)
    : fallback;
}

function normalizeUrl(value: unknown, label: string): string {
  if (
    typeof value !== "string" ||
    value.trim().length === 0 ||
    value.length > MAX_URL_LENGTH
  ) {
    throw new Error(`${label} 无效。`);
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${label} 无效。`);
  }
  if (
    !/^https?:$/u.test(parsed.protocol) ||
    parsed.username ||
    parsed.password
  ) {
    throw new Error(`${label} 只支持 http(s) 地址。`);
  }
  return parsed.toString().replace(/\/$/u, "");
}

function defaultModelsUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/$/u, "")}/models`;
}

function slugifyProviderName(name: string): string {
  const slug = name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 48);
  return slug || "custom-provider";
}

function normalizeProviderId(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/u.test(value)
  ) {
    throw new Error("供应商 ID 无效，只能使用字母、数字、点、下划线和短横线。");
  }
  return value;
}

function normalizeModelId(value: unknown): string {
  if (
    typeof value !== "string" ||
    value.trim().length === 0 ||
    value.length > 256 ||
    /[\u0000\s]/u.test(value)
  ) {
    throw new Error("模型 ID 无效。");
  }
  return value;
}

async function readJson<T>(filePath: string, fallback: T): Promise<T> {
  if (!existsSync(filePath)) return fallback;
  try {
    return JSON.parse(await readFile(filePath, "utf8")) as T;
  } catch {
    return fallback;
  }
}

async function writeJson(filePath: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.${process.pid}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
  await chmod(temporaryPath, 0o600);
  await rename(temporaryPath, filePath);
}

function piThinkingMap(
  levels: ThinkingLevel[],
  reasoning: boolean,
): Record<string, string | null> | undefined {
  if (!reasoning) return undefined;
  return Object.fromEntries(
    normalizeThinkingLevels(levels, true).map((level) => [
      level,
      level === "off" ? null : level,
    ]),
  );
}

export class ModelController {
  readonly #runtime: any;
  readonly #agentDir: string;
  readonly #statePath: string;
  readonly #modelsPath: string;
  #state: PersistedState = defaultState();
  #modelsConfig: any = { providers: {} };
  readonly #customProviders = new Map<string, any>();
  readonly #apiFactories: Record<ApiFormat, () => any> = {
    "anthropic-messages": anthropicMessagesApi,
    "openai-completions": openAICompletionsApi,
    "openai-responses": openAIResponsesApi,
  };

  constructor(runtime: any, agentDir: string) {
    this.#runtime = runtime;
    this.#agentDir = agentDir;
    this.#statePath = path.join(agentDir, "kiss-model-access.json");
    this.#modelsPath = path.join(agentDir, "models.json");
  }

  async initialize(): Promise<void> {
    await mkdir(this.#agentDir, { recursive: true });
    this.#state = await readJson(this.#statePath, defaultState());
    this.#modelsConfig = await readJson(this.#modelsPath, { providers: {} });

    for (const [providerId, provider] of Object.entries(
      this.#state.providers,
    )) {
      if (provider?.custom) {
        await this.#registerCustomProvider(provider);
      }
    }
  }

  async catalog(): Promise<AgentModelCatalog> {
    this.#state = await readJson(this.#statePath, this.#state);
    for (const [providerId, provider] of Object.entries(
      this.#state.providers,
    )) {
      if (provider?.custom && !this.#customProviders.has(providerId)) {
        await this.#registerCustomProvider(provider);
      }
    }

    const credentialTypes = new Map(
      (await this.#runtime.listCredentials()).map((credential: any) => [
        credential.providerId,
        credential.type,
      ]),
    );
    const models: AgentModel[] = [];
    const providers: AgentProvider[] = [];
    const providerPresets: AgentProviderPreset[] = [];

    for (const provider of this.#runtime.getProviders()) {
      if (!this.#providerIsAdded(provider.id)) {
        providerPresets.push({
          id: provider.id,
          name: provider.name,
          auth: {
            apiKey: Boolean(provider.auth?.apiKey),
            oauth: Boolean(provider.auth?.oauth),
          },
        });
        continue;
      }
      const settings = this.#providerState(provider.id);
      let status: AgentProvider["status"] = "not_configured";
      if (!settings.enabled) {
        status = "disabled";
      } else {
        try {
          status = (await this.#runtime.checkAuth(provider.id))
            ? "ready"
            : "not_configured";
        } catch {
          status = "error";
        }
      }
      const providerModels = [...this.#currentModels(provider.id).values()].map(
        (base) =>
          this.#modelRecord(
            base,
            this.#state.models[modelKey(provider.id, base.id)],
          ),
      );
      const publicModels: AgentModel[] = providerModels.map((m) => {
        const { overrides: _overrides, ...publicRecord } = m;
        return publicRecord as AgentModel;
      });
      models.push(...publicModels);
      providers.push({
        id: provider.id,
        name: provider.name,
        alias: stringValue(settings.alias),
        isBuiltin: !this.#providerIsCustom(provider.id),
        enabled: settings.enabled,
        auth: {
          apiKey: Boolean(provider.auth?.apiKey),
          oauth: Boolean(provider.auth?.oauth),
        },
        status: settings.enabled ? status : "disabled",
        credentialType: (credentialTypes.get(provider.id) ?? null) as any,
        modelCount: publicModels.length,
        availableModelCount: publicModels.filter((m) => !m.unavailable).length,
        enabledModelCount: publicModels.filter(
          (m) => m.enabled && !m.unavailable,
        ).length,
        ...(this.#providerIsCustom(provider.id)
          ? { config: { ...this.#customProviderConfig(settings) } }
          : {}),
        ...(settings.refreshError
          ? { refreshError: settings.refreshError }
          : {}),
        ...(settings.lastRefreshAt
          ? { lastRefreshAt: settings.lastRefreshAt }
          : {}),
      });
    }

    const providerOrder = normalizeProviderOrder(
      providers.map((provider) => provider.id),
      this.#state.providerOrder,
    );
    this.#state.providerOrder = providerOrder;
    const orderedProviders = orderProviders(providers, providerOrder);
    const orderedModels = orderModelsByProviderOrder(models, providerOrder);
    const availableModels = orderedModels
      .filter((model) => model.enabled && !model.unavailable)
      .filter((model) => {
        const provider = orderedProviders.find(
          (p) => p.id === model.providerId,
        );
        return provider && provider.enabled && provider.status === "ready";
      });

    return {
      providers: orderedProviders,
      providerPresets,
      models: orderedModels,
      availableModels,
    };
  }

  async refresh(providerId?: string): Promise<AgentModelCatalog> {
    this.#state = await readJson(this.#statePath, this.#state);
    this.#modelsConfig = await readJson(this.#modelsPath, this.#modelsConfig);
    for (const [id, provider] of Object.entries(this.#state.providers)) {
      if (provider?.custom && !this.#customProviders.has(id)) {
        await this.#registerCustomProvider(provider);
      }
    }
    if (providerId) {
      await this.#refreshProvider(providerId);
    } else {
      const addedProviders = this.#runtime
        .getProviders()
        .map((p: any) => p.id)
        .filter((id: string) => this.#providerIsAdded(id));
      for (const id of addedProviders) {
        await this.#refreshProvider(id);
      }
    }
    return this.catalog();
  }

  async setProviderApiKey(
    providerId: string,
    apiKey: string,
  ): Promise<AgentModelCatalog> {
    if (
      typeof providerId !== "string" ||
      !this.#runtime.getProvider(providerId)?.auth?.apiKey ||
      typeof apiKey !== "string" ||
      apiKey.length === 0 ||
      apiKey.length > 8192 ||
      apiKey.includes("\u0000")
    ) {
      throw new Error("API Key 无效。");
    }
    await this.#runtime.login(providerId, "api_key", {
      prompt() {
        return apiKey;
      },
      notify() {},
    });
    return this.refresh(providerId);
  }

  async loginProvider(
    providerId: string,
    onPrompt: (promptValue: any) => Promise<string>,
    onNotify: (event: any) => void,
  ): Promise<AgentModelCatalog> {
    const provider = this.#runtime.getProvider(providerId);
    if (!provider || !provider.auth?.oauth) {
      throw new Error("该供应商不支持 OAuth。");
    }
    await this.#runtime.login(providerId, "oauth", {
      prompt: onPrompt,
      notify: onNotify,
    });
    return this.refresh(providerId);
  }

  async logoutProvider(providerId: string): Promise<AgentModelCatalog> {
    const provider = this.#runtime.getProvider(providerId);
    if (!provider) throw new Error("未知的供应商。");
    await this.#runtime.logout(providerId);
    return this.refresh(providerId);
  }

  async addBuiltinProvider(providerId: string): Promise<AgentModelCatalog> {
    const provider = this.#runtime.getProvider(providerId);
    if (!provider) throw new Error("未知的内置供应商。");
    const settings = this.#providerState(providerId);
    settings.added = true;
    settings.enabled = true;
    const existingOrder = this.#state.providerOrder ?? [];
    const currentProviderIds = this.#runtime
      .getProviders()
      .map((provider: any) => provider.id)
      .filter((id: string) => this.#providerIsAdded(id));
    this.#state.providerOrder = normalizeProviderOrder(currentProviderIds, [
      ...existingOrder,
      providerId,
    ]);
    await this.#persistConfiguration();
    return this.refresh(providerId);
  }

  async setProviderOrder(
    providerIds: readonly string[],
  ): Promise<AgentModelCatalog> {
    this.#state = await readJson(this.#statePath, this.#state);
    const currentProviderIds = this.#runtime
      .getProviders()
      .map((provider: any) => provider.id)
      .filter((providerId: string) => this.#providerIsAdded(providerId));
    validateProviderOrder(providerIds, currentProviderIds);
    this.#state.providerOrder = [...providerIds];
    await this.#persistConfiguration();
    return this.catalog();
  }

  async saveCustomProvider(
    input: CustomProviderConfigInput,
  ): Promise<AgentModelCatalog> {
    const id = normalizeProviderId(input.id || slugifyProviderName(input.name));
    const baseUrl = normalizeUrl(input.baseUrl, "供应商地址");
    const modelsUrl = normalizeUrl(
      input.modelsUrl || defaultModelsUrl(baseUrl),
      "模型列表地址",
    );
    const apiFormat = normalizeApiFormat(input.apiFormat);
    const authHeaderName =
      stringValue(input.authHeaderName, defaultAuthHeader(apiFormat)).trim() ||
      defaultAuthHeader(apiFormat);

    const provider = {
      id,
      name: input.name,
      alias: stringValue(input.alias),
      custom: true,
      added: true,
      enabled: true,
      baseUrl,
      modelsUrl,
      apiFormat,
      authHeaderName,
    };
    this.#state.providers[id] = provider;
    const existingOrder = this.#state.providerOrder ?? [];
    this.#state.providerOrder = normalizeProviderOrder(
      [...existingOrder, id],
      existingOrder,
    );
    await this.#registerCustomProvider(provider);
    await this.#persistConfiguration();
    return this.refresh(id);
  }

  async deleteCustomProvider(providerId: string): Promise<AgentModelCatalog> {
    if (!this.#providerIsCustom(providerId)) {
      throw new Error("只能删除自定义供应商。");
    }
    await this.#runtime.logout(providerId).catch(() => undefined);
    delete this.#state.providers[providerId];
    this.#state.providerOrder = (this.#state.providerOrder ?? []).filter(
      (id) => id !== providerId,
    );
    for (const key of Object.keys(this.#state.models)) {
      if (this.#state.models[key]?.providerId === providerId) {
        delete this.#state.models[key];
      }
    }
    this.#customProviders.delete(providerId);
    await this.#persistConfiguration();
    return this.catalog();
  }

  async setProviderEnabled(
    providerId: string,
    enabled: boolean,
  ): Promise<AgentModelCatalog> {
    const settings = this.#providerState(providerId);
    settings.enabled = enabled;
    await this.#persistConfiguration();
    return this.catalog();
  }

  async saveModel(config: ModelConfigInput): Promise<AgentModelCatalog> {
    const providerId = normalizeProviderId(config.providerId);
    const id = normalizeModelId(config.id);
    const key = modelKey(providerId, id);
    const previous = this.#state.models[key] || {};
    const reasoning = Boolean(config.reasoning ?? previous.reasoning);
    const thinkingLevels = normalizeThinkingLevels(
      config.thinkingLevels ?? previous.thinkingLevels,
      reasoning,
    );

    this.#state.models[key] = {
      ...previous,
      providerId,
      id,
      name: stringValue(config.name || previous.name, id),
      alias: stringValue(config.alias ?? previous.alias),
      api: normalizeApiFormat(
        config.api || previous.api,
        this.#providerState(providerId).apiFormat,
      ),
      reasoning,
      thinkingLevels,
      defaultThinking: THINKING_LEVELS.includes(config.defaultThinking as any)
        ? config.defaultThinking
        : previous.defaultThinking || "off",
      input: normalizeInput(config.input ?? previous.input),
      contextWindow: positiveNumber(
        config.contextWindow ?? previous.contextWindow,
        DEFAULT_CONTEXT_WINDOW,
      ),
      maxTokens: positiveNumber(
        config.maxTokens ?? previous.maxTokens,
        DEFAULT_MAX_TOKENS,
      ),
      enabled: config.enabled ?? previous.enabled ?? true,
      source:
        previous.source ||
        (this.#providerIsCustom(providerId) ? "remote" : "manual"),
      unavailable: Boolean(previous.unavailable),
    };
    await this.#persistConfiguration();
    if (this.#providerIsCustom(providerId)) {
      await this.#registerCustomProvider(this.#providerState(providerId));
    }
    return this.catalog();
  }

  async setModelEnabled(
    providerId: string,
    modelId: string,
    enabled: boolean,
  ): Promise<AgentModelCatalog> {
    const key = modelKey(providerId, modelId);
    if (!this.#state.models[key]) {
      const model = this.#runtime.getModel(providerId, modelId);
      if (model) {
        this.#state.models[key] = this.#modelFromPi(
          model,
          providerId,
          this.#providerIsCustom(providerId) ? "remote" : "builtin",
        );
      }
    }
    if (this.#state.models[key]) {
      this.#state.models[key].enabled = enabled;
      await this.#persistConfiguration();
    }
    return this.catalog();
  }

  #providerState(providerId: string): any {
    const existing = isRecord(this.#state.providers[providerId])
      ? this.#state.providers[providerId]
      : {};
    const provider = {
      id: providerId,
      alias: stringValue(existing.alias),
      enabled: existing.enabled !== false,
      ...existing,
    };
    this.#state.providers[providerId] = provider;
    return provider;
  }

  #customProviderConfig(provider: any) {
    return {
      baseUrl: normalizeUrl(provider.baseUrl, "供应商地址"),
      modelsUrl: normalizeUrl(
        provider.modelsUrl || defaultModelsUrl(provider.baseUrl),
        "模型列表地址",
      ),
      apiFormat: normalizeApiFormat(provider.apiFormat),
      authHeaderName:
        stringValue(
          provider.authHeaderName,
          defaultAuthHeader(provider.apiFormat),
        ).trim() || defaultAuthHeader(provider.apiFormat),
    };
  }

  #providerIsCustom(providerId: string): boolean {
    return Boolean(this.#state.providers[providerId]?.custom);
  }

  #providerIsAdded(providerId: string): boolean {
    const settings = this.#state.providers[providerId];
    return Boolean(settings?.custom || settings?.added === true);
  }

  async #registerCustomProvider(provider: any): Promise<void> {
    const config = this.#customProviderConfig(provider);
    const baseApi = this.#apiFactories[config.apiFormat]();
    const authHeaderName = config.authHeaderName;
    const usesStandardAuthorization =
      authHeaderName.toLowerCase() === "authorization";
    const requestOptions = (options: any = {}) => {
      const next = { ...options, apiKey: options.apiKey || "unused" };
      if (usesStandardAuthorization) return next;
      const upstreamFetch = options.fetch || globalThis.fetch;
      next.fetch = async (input: any, init: any = {}) => {
        const headers = new Headers(init.headers);
        headers.delete("authorization");
        return upstreamFetch(input, { ...init, headers });
      };
      return next;
    };
    const api = {
      stream: (model: any, context: any, options: any) =>
        baseApi.stream(model, context, requestOptions(options)),
      streamSimple: (model: any, context: any, options: any) =>
        baseApi.streamSimple(model, context, requestOptions(options)),
      ...(baseApi.fetchDeferred
        ? {
            fetchDeferred: (model: any, handle: any, options: any) =>
              baseApi.fetchDeferred(model, handle, requestOptions(options)),
          }
        : {}),
      ...(baseApi.cancelDeferred
        ? {
            cancelDeferred: (model: any, handle: any, options: any) =>
              baseApi.cancelDeferred(model, handle, requestOptions(options)),
          }
        : {}),
    };

    const models = Object.values(this.#state.models)
      .filter((record: any) => record?.providerId === provider.id && record.id)
      .map((record: any) =>
        this.#toPiModelDefinition(this.#modelRecord(record, record), config),
      );

    const native = createProvider({
      id: provider.id,
      name: provider.name,
      baseUrl: config.baseUrl,
      auth: {
        apiKey: {
          name: "API key",
          login: async (interaction: any) => ({
            type: "api_key",
            key: await interaction.prompt({
              type: "secret",
              message: "Enter API key",
            }),
          }),
          resolve: async ({ credential }: any) => {
            if (!credential?.key) return undefined;
            const value =
              authHeaderName.toLowerCase() === "authorization"
                ? `Bearer ${credential.key}`
                : credential.key;
            return {
              auth: { headers: { [authHeaderName]: value } },
              source: "stored credential",
            };
          },
        },
      },
      models,
      api,
    });
    this.#customProviders.set(provider.id, native);
    this.#runtime.registerNativeProvider(native);
    await this.#runtime.refresh({
      allowNetwork: false,
      providers: [provider.id],
    });
  }

  #currentModels(providerId: string): Map<string, any> {
    const byId = new Map<string, any>();
    for (const model of this.#runtime.getModels(providerId)) {
      if (model?.id) {
        byId.set(
          model.id,
          this.#modelFromPi(
            model,
            providerId,
            this.#providerIsCustom(providerId) ? "remote" : "builtin",
          ),
        );
      }
    }
    for (const record of Object.values(this.#state.models)) {
      if (
        record?.providerId === providerId &&
        record.id &&
        !byId.has(record.id)
      ) {
        byId.set(record.id, {
          providerId,
          id: record.id,
          name: record.name || record.id,
          api: normalizeApiFormat(
            record.api,
            this.#providerState(providerId).apiFormat,
          ),
          reasoning: Boolean(record.reasoning),
          thinkingLevels: normalizeThinkingLevels(
            record.thinkingLevels,
            Boolean(record.reasoning),
          ),
          input: normalizeInput(record.input),
          contextWindow: positiveNumber(
            record.contextWindow,
            DEFAULT_CONTEXT_WINDOW,
          ),
          maxTokens: positiveNumber(record.maxTokens, DEFAULT_MAX_TOKENS),
          source:
            record.source ||
            (this.#providerIsCustom(providerId) ? "remote" : "builtin"),
          unavailable: true,
        });
      }
    }
    return byId;
  }

  #mergeRuntimeModels(providerId: string, source: "builtin" | "remote"): void {
    const runtimeModels = new Map<string, any>();
    for (const model of this.#runtime.getModels(providerId)) {
      if (!model?.id) continue;
      runtimeModels.set(model.id, this.#modelFromPi(model, providerId, source));
      const key = modelKey(providerId, model.id);
      const previous = this.#state.models[key];
      this.#state.models[key] = {
        ...(previous || {}),
        ...this.#modelFromPi(model, providerId, previous?.source || source),
        unavailable: false,
        enabled: previous?.enabled !== false,
        alias: stringValue(previous?.alias),
        defaultThinking: THINKING_LEVELS.includes(previous?.defaultThinking)
          ? previous.defaultThinking
          : "off",
        overrides: isRecord(previous?.overrides) ? previous.overrides : {},
      };
    }
    for (const [key, record] of Object.entries(this.#state.models)) {
      if (
        record?.providerId === providerId &&
        record.id &&
        !runtimeModels.has(record.id)
      ) {
        this.#state.models[key] = { ...record, unavailable: true };
      }
    }
  }

  #modelFromPi(model: any, providerId: string, source: string): any {
    const reasoning = Boolean(model?.reasoning);
    return {
      providerId,
      id: stringValue(model?.id),
      name: stringValue(model?.name || model?.id, "未命名模型"),
      api: normalizeApiFormat(model?.api),
      reasoning,
      thinkingLevels: normalizeThinkingLevels(
        THINKING_LEVELS.filter(
          (level) => model?.thinkingLevelMap?.[level] !== null,
        ),
        reasoning,
      ),
      input: normalizeInput(model?.input),
      contextWindow: positiveNumber(
        model?.contextWindow,
        DEFAULT_CONTEXT_WINDOW,
      ),
      maxTokens: positiveNumber(model?.maxTokens, DEFAULT_MAX_TOKENS),
      source,
      unavailable: false,
    };
  }

  #modelRecord(base: any, current: any): any {
    const record = isRecord(current) ? current : {};
    const reasoning = record.overrides?.reasoning ?? base.reasoning;
    const thinkingLevels = normalizeThinkingLevels(
      record.overrides?.thinkingLevels ?? base.thinkingLevels,
      reasoning,
    );
    return {
      ...base,
      alias: stringValue(record.alias),
      enabled: record.enabled !== false,
      defaultThinking: THINKING_LEVELS.includes(record.defaultThinking)
        ? record.defaultThinking
        : "off",
      unavailable: Boolean(record.unavailable),
      source: record.source || base.source,
      overrides: isRecord(record.overrides) ? record.overrides : {},
      name: stringValue(record.overrides?.name || base.name, base.name),
      reasoning,
      thinkingLevels,
      input: normalizeInput(record.overrides?.input || base.input),
      contextWindow: positiveNumber(
        record.overrides?.contextWindow,
        base.contextWindow,
      ),
      maxTokens: positiveNumber(record.overrides?.maxTokens, base.maxTokens),
    };
  }

  #toPiModelDefinition(record: any, providerConfig: any): any {
    const input = normalizeInput(record.input).filter(
      (item) => item !== "video",
    );
    return {
      id: record.id,
      name: record.name || record.id,
      api: record.api || providerConfig.apiFormat,
      baseUrl: providerConfig.baseUrl,
      reasoning: Boolean(record.reasoning),
      thinkingLevelMap: piThinkingMap(record.thinkingLevels, record.reasoning),
      input: input.length > 0 ? input : ["text"],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: positiveNumber(
        record.contextWindow,
        DEFAULT_CONTEXT_WINDOW,
      ),
      maxTokens: positiveNumber(record.maxTokens, DEFAULT_MAX_TOKENS),
    };
  }

  async #refreshProvider(providerId: string): Promise<void> {
    if (!this.#providerIsAdded(providerId)) return;
    const provider = this.#providerState(providerId);
    if (!provider.enabled) return;
    try {
      if (this.#providerIsCustom(providerId)) {
        await this.#refreshCustomProvider(providerId);
      } else {
        const result = await this.#runtime.refresh({
          allowNetwork: true,
          force: true,
          providers: [providerId],
        });
        const error = result.errors?.get(providerId);
        if (error) throw error;
        this.#mergeRuntimeModels(providerId, "builtin");
        provider.refreshError = "";
        provider.lastRefreshAt = Date.now();
        await this.#persistConfiguration();
      }
    } catch (error) {
      provider.refreshError =
        error instanceof Error ? error.message : String(error);
      await writeJson(this.#statePath, {
        ...this.#state,
        version: STATE_VERSION,
      });
    }
  }

  async #refreshCustomProvider(providerId: string): Promise<void> {
    const provider = this.#providerState(providerId);
    const config = this.#customProviderConfig(provider);
    const auth = await this.#runtime.getAuth(providerId).catch(() => undefined);
    const headers: Record<string, string> = auth?.auth?.headers
      ? { ...auth.auth.headers }
      : {};
    if (auth?.auth?.apiKey) {
      const headerName =
        config.authHeaderName ||
        (config.apiFormat === "anthropic-messages"
          ? "x-api-key"
          : "Authorization");
      headers[headerName] =
        headerName.toLowerCase() === "authorization" &&
        !auth.auth.apiKey.startsWith("Bearer ")
          ? `Bearer ${auth.auth.apiKey}`
          : auth.auth.apiKey;
    }
    const response = await fetch(config.modelsUrl, {
      headers,
      redirect: "follow",
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      throw new Error(`模型列表请求失败（HTTP ${response.status}）。`);
    }
    const payload = (await response.json()) as any;
    const items = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.data)
        ? payload.data
        : Array.isArray(payload?.models)
          ? payload.models
          : [];
    if (items.length === 0) throw new Error("模型列表为空或格式不受支持。");

    const remoteIds = new Set<string>();
    for (const item of items) {
      const id = stringValue(item.id || item.model || item.name).trim();
      if (!id) continue;
      remoteIds.add(id);
      const levels =
        item.thinkingLevels || item.thinking_levels || item.reasoningLevels;
      const reasoning = Boolean(
        item.reasoning ||
        item.thinking ||
        (Array.isArray(levels) && levels.length > 0),
      );
      const key = modelKey(providerId, id);
      const previous = this.#state.models[key];
      this.#state.models[key] = {
        ...(previous || {}),
        providerId,
        id,
        name: stringValue(item.name || item.display_name || id, id),
        api: normalizeApiFormat(item.api, config.apiFormat),
        reasoning,
        thinkingLevels: normalizeThinkingLevels(levels, reasoning),
        input: normalizeInput(item.input || item.input_types),
        contextWindow: positiveNumber(
          item.contextWindow || item.context_window,
          DEFAULT_CONTEXT_WINDOW,
        ),
        maxTokens: positiveNumber(
          item.maxTokens || item.max_tokens,
          DEFAULT_MAX_TOKENS,
        ),
        source: previous?.source === "manual" ? "manual" : "remote",
        unavailable: false,
        enabled: previous?.enabled !== false,
        alias: stringValue(previous?.alias),
        defaultThinking: THINKING_LEVELS.includes(previous?.defaultThinking)
          ? previous.defaultThinking
          : "off",
        overrides: isRecord(previous?.overrides) ? previous.overrides : {},
      };
    }

    for (const record of Object.values(this.#state.models)) {
      if (
        record?.providerId === providerId &&
        record.id &&
        record.source !== "manual" &&
        !remoteIds.has(record.id)
      ) {
        record.unavailable = true;
      }
    }
    provider.refreshError = "";
    provider.lastRefreshAt = Date.now();
    await this.#persistConfiguration();
    await this.#registerCustomProvider(provider);
  }

  async #persistConfiguration(): Promise<void> {
    const next = isRecord(this.#modelsConfig)
      ? this.#modelsConfig
      : { providers: {} };
    next.providers = isRecord(next.providers) ? next.providers : {};
    for (const provider of this.#runtime.getProviders()) {
      if (!this.#providerIsAdded(provider.id)) continue;
      const settings = this.#providerState(provider.id);
      if (this.#providerIsCustom(provider.id)) {
        next.providers[provider.id] = {
          name: settings.name || provider.name,
          baseUrl: this.#customProviderConfig(settings).baseUrl,
          api: this.#customProviderConfig(settings).apiFormat,
          models: Object.values(this.#state.models)
            .filter((record: any) => record?.providerId === provider.id)
            .map((record: any) =>
              this.#toPiModelDefinition(
                this.#modelRecord(record, record),
                this.#customProviderConfig(settings),
              ),
            ),
        };
      }
    }
    for (const settings of Object.values(this.#state.providers)) {
      if (!settings?.custom || !this.#providerIsAdded(settings.id)) continue;
      if (!next.providers[settings.id]) {
        next.providers[settings.id] = {
          name: settings.name,
          baseUrl: this.#customProviderConfig(settings).baseUrl,
          api: this.#customProviderConfig(settings).apiFormat,
          models: Object.values(this.#state.models)
            .filter((record: any) => record?.providerId === settings.id)
            .map((record: any) =>
              this.#toPiModelDefinition(
                this.#modelRecord(record, record),
                this.#customProviderConfig(settings),
              ),
            ),
        };
      }
    }
    await writeJson(this.#statePath, {
      ...this.#state,
      version: STATE_VERSION,
    });
    await writeJson(this.#modelsPath, next);
    this.#modelsConfig = next;
  }
}
