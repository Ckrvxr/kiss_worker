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
import {
  normalizeModelOrder,
  orderModelsByModelOrder,
  validateModelOrder,
  type PersistedModelOrder,
} from "./model-order.js";
import {
  CUSTOM_PROVIDER_CONTEXT_WINDOW,
  fetchOpenRouterModelCatalog,
  resolveOpenRouterMetadata,
  stripOpenRouterProviderPrefix,
} from "./openrouter-model-catalog.js";
import type {
  CustomProviderConfigInput,
  ModelConfigInput,
} from "../application/model-management-port.js";
export type {
  CustomProviderConfigInput,
  ModelConfigInput,
} from "../application/model-management-port.js";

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
const DEFAULT_CUSTOM_MAX_TOKENS = 65_536;
const DEFAULT_CUSTOM_THINKING_LEVELS: ThinkingLevel[] = ["max"];
const MAX_URL_LENGTH = 2048;

interface PersistedState {
  version: number;
  providers: Record<string, any>;
  models: Record<string, any>;
  providerOrder?: string[];
  modelOrderByProvider?: Record<string, PersistedModelOrder>;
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
    modelOrderByProvider: {},
  };
}

function sameStringArray(left: readonly string[], right: readonly string[]) {
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
}

function sameModelOrder(
  left: PersistedModelOrder | undefined,
  right: PersistedModelOrder,
): boolean {
  return Boolean(
    left &&
    left.mode === right.mode &&
    sameStringArray(left.manual, right.manual) &&
    sameStringArray(left.automatic, right.automatic),
  );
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
    normalizeThinkingLevels(levels, true)
      // In Pi, null means that the model cannot disable thinking. Omitting
      // off lets each provider use its native disabled-thinking behavior.
      .filter((level) => level !== "off")
      .map((level) => [level, level]),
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
    await this.#cleanupOrphanedProviderData();

    for (const [providerId, provider] of Object.entries(
      this.#state.providers,
    )) {
      if (provider?.custom) {
        await this.#registerCustomProvider(provider);
      }
    }
  }

  async #cleanupOrphanedProviderData(): Promise<void> {
    const stateProviderIds = new Set(Object.keys(this.#state.providers));
    const orphanedProviderIds = new Set<string>();
    const configuredProviders = isRecord(this.#modelsConfig.providers)
      ? this.#modelsConfig.providers
      : {};

    for (const providerId of Object.keys(configuredProviders)) {
      if (!stateProviderIds.has(providerId)) {
        orphanedProviderIds.add(providerId);
      }
    }
    for (const record of Object.values(this.#state.models)) {
      if (
        record?.providerId &&
        typeof record.providerId === "string" &&
        !stateProviderIds.has(record.providerId)
      ) {
        orphanedProviderIds.add(record.providerId);
      }
    }
    for (const providerId of Object.keys(
      this.#state.modelOrderByProvider ?? {},
    )) {
      if (!stateProviderIds.has(providerId)) {
        orphanedProviderIds.add(providerId);
      }
    }
    if (orphanedProviderIds.size === 0) return;

    for (const [key, record] of Object.entries(this.#state.models)) {
      if (orphanedProviderIds.has(record?.providerId)) {
        delete this.#state.models[key];
      }
    }
    this.#state.providerOrder = (this.#state.providerOrder ?? []).filter(
      (providerId) => !orphanedProviderIds.has(providerId),
    );
    for (const providerId of orphanedProviderIds) {
      delete this.#state.modelOrderByProvider?.[providerId];
      delete configuredProviders[providerId];
      await this.#runtime.logout(providerId).catch(() => undefined);
      this.#customProviders.delete(providerId);
    }

    await writeJson(this.#statePath, {
      ...this.#state,
      version: STATE_VERSION,
    });
    await writeJson(this.#modelsPath, this.#modelsConfig);
    for (const providerId of orphanedProviderIds) {
      this.#runtime.unregisterProvider(providerId);
    }
    await this.#runtime.refresh({ allowNetwork: false });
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
    const modelOrderByProvider: Record<string, PersistedModelOrder> = isRecord(
      this.#state.modelOrderByProvider,
    )
      ? this.#state.modelOrderByProvider
      : {};
    let modelOrderChanged = false;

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
      const modelOrder = normalizeModelOrder(
        publicModels,
        modelOrderByProvider[provider.id],
      );
      if (!sameModelOrder(modelOrderByProvider[provider.id], modelOrder)) {
        modelOrderChanged = true;
      }
      modelOrderByProvider[provider.id] = modelOrder;
      models.push(...orderModelsByModelOrder(publicModels, modelOrder));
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

    const addedProviderIds = new Set(providers.map((provider) => provider.id));
    for (const providerId of Object.keys(modelOrderByProvider)) {
      if (!addedProviderIds.has(providerId)) {
        delete modelOrderByProvider[providerId];
        modelOrderChanged = true;
      }
    }
    this.#state.modelOrderByProvider = modelOrderByProvider;
    if (modelOrderChanged) await this.#persistConfiguration();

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
      modelOrderByProvider,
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

  async getProviderApiKey(providerId: string): Promise<string | undefined> {
    const provider = this.#runtime.getProvider(providerId);
    if (!provider?.auth?.apiKey) {
      throw new Error("该供应商不支持 API Key。");
    }
    const credential = (await this.#runtime.listCredentials()).find(
      (entry: any) => entry.providerId === providerId,
    );
    if (credential?.type !== "api_key") return undefined;
    const resolved = await this.#runtime.getAuth(providerId);
    let apiKey = resolved?.auth?.apiKey;
    if (typeof apiKey !== "string") {
      const headerName = this.#providerIsCustom(providerId)
        ? this.#customProviderConfig(this.#providerState(providerId))
            .authHeaderName
        : "Authorization";
      const header = Object.entries(resolved?.auth?.headers ?? {}).find(
        ([name]) => name.toLowerCase() === headerName.toLowerCase(),
      )?.[1];
      if (typeof header === "string") {
        apiKey =
          headerName.toLowerCase() === "authorization"
            ? header.replace(/^Bearer\s+/iu, "")
            : header;
      }
    }
    if (
      typeof apiKey !== "string" ||
      apiKey.length === 0 ||
      apiKey.length > 8192 ||
      apiKey.includes("\u0000")
    ) {
      return undefined;
    }
    return apiKey;
  }

  async getProviderApiKeyLength(
    providerId: string,
  ): Promise<number | undefined> {
    const apiKey = await this.getProviderApiKey(providerId);
    return apiKey?.length;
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

  async deleteBuiltinProvider(providerId: string): Promise<AgentModelCatalog> {
    const provider = this.#runtime.getProvider(providerId);
    if (!provider || this.#providerIsCustom(providerId)) {
      throw new Error("只能删除内置供应商。");
    }
    if (!this.#providerIsAdded(providerId)) {
      throw new Error("未知的已添加供应商。");
    }

    await this.#runtime.logout(providerId).catch(() => undefined);
    delete this.#state.providers[providerId];
    this.#state.providerOrder = (this.#state.providerOrder ?? []).filter(
      (id) => id !== providerId,
    );
    delete this.#state.modelOrderByProvider?.[providerId];
    for (const key of Object.keys(this.#state.models)) {
      if (this.#state.models[key]?.providerId === providerId) {
        delete this.#state.models[key];
      }
    }
    await this.#persistConfiguration();
    return this.catalog();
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

  async setModelOrder(
    providerId: string,
    mode: "manual" | "automatic",
    manual: readonly string[],
    automatic: readonly string[],
  ): Promise<AgentModelCatalog> {
    this.#state = await readJson(this.#statePath, this.#state);
    if (!this.#providerIsAdded(providerId)) {
      throw new Error("未知的已添加供应商。");
    }

    const publicModels = [...this.#currentModels(providerId).values()]
      .map((base) =>
        this.#modelRecord(
          base,
          this.#state.models[modelKey(providerId, base.id)],
        ),
      )
      .map((model) => {
        const { overrides: _overrides, ...publicRecord } = model;
        return publicRecord as AgentModel;
      });
    const normalized = normalizeModelOrder(
      publicModels,
      this.#state.modelOrderByProvider?.[providerId],
    );
    const modelIds = publicModels.map(({ id }) => id);
    validateModelOrder(manual, automatic, modelIds);
    if (!sameStringArray(automatic, normalized.automatic)) {
      throw new Error("自动排序必须按模型名称排列。");
    }

    this.#state.modelOrderByProvider = isRecord(
      this.#state.modelOrderByProvider,
    )
      ? this.#state.modelOrderByProvider
      : {};
    this.#state.modelOrderByProvider[providerId] = {
      mode,
      manual: [...manual],
      automatic: [...automatic],
    };
    await this.#persistConfiguration();
    return this.catalog();
  }

  async saveCustomProvider(
    input: CustomProviderConfigInput,
  ): Promise<AgentModelCatalog> {
    const id = normalizeProviderId(
      input.providerId || slugifyProviderName(input.name),
    );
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
    delete this.#state.modelOrderByProvider?.[providerId];
    for (const key of Object.keys(this.#state.models)) {
      if (this.#state.models[key]?.providerId === providerId) {
        delete this.#state.models[key];
      }
    }
    if (isRecord(this.#modelsConfig.providers)) {
      delete this.#modelsConfig.providers[providerId];
    }
    this.#customProviders.delete(providerId);
    await this.#persistConfiguration();
    this.#runtime.unregisterProvider(providerId);
    await this.#runtime.refresh({ allowNetwork: false });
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
      deleted: false,
    };
    await this.#persistConfiguration();
    if (this.#providerIsCustom(providerId)) {
      await this.#registerCustomProvider(this.#providerState(providerId));
    }
    return this.catalog();
  }

  async deleteModel(
    providerId: string,
    modelId: string,
  ): Promise<AgentModelCatalog> {
    const normalizedProviderId = normalizeProviderId(providerId);
    const normalizedModelId = normalizeModelId(modelId);
    if (!this.#providerIsAdded(normalizedProviderId)) {
      throw new Error("未知的已添加供应商。");
    }

    const key = modelKey(normalizedProviderId, normalizedModelId);
    const current = this.#state.models[key];
    const runtimeModel = this.#runtime
      .getModels(normalizedProviderId)
      .find((model: any) => model?.id === normalizedModelId);
    if (!current && !runtimeModel) {
      throw new Error("未知的模型。");
    }

    const base =
      current ||
      this.#modelFromPi(
        runtimeModel,
        normalizedProviderId,
        this.#providerIsCustom(normalizedProviderId) ? "remote" : "builtin",
      );
    this.#state.models[key] = {
      ...base,
      providerId: normalizedProviderId,
      id: normalizedModelId,
      deleted: true,
      enabled: false,
      unavailable: true,
    };

    this.#state.modelOrderByProvider = isRecord(
      this.#state.modelOrderByProvider,
    )
      ? this.#state.modelOrderByProvider
      : {};
    const order = this.#state.modelOrderByProvider[normalizedProviderId];
    if (order) {
      this.#state.modelOrderByProvider[normalizedProviderId] = {
        ...order,
        manual: order.manual.filter(
          (candidate) => candidate !== normalizedModelId,
        ),
        automatic: order.automatic.filter(
          (candidate) => candidate !== normalizedModelId,
        ),
      };
    }
    await this.#persistConfiguration();
    if (this.#providerIsCustom(normalizedProviderId)) {
      await this.#registerCustomProvider(
        this.#providerState(normalizedProviderId),
      );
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
      .filter(
        (record: any) =>
          record?.providerId === provider.id && record.id && !record.deleted,
      )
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
    const deletedModelIds = new Set(
      Object.values(this.#state.models)
        .filter(
          (record: any) =>
            record?.providerId === providerId && record.deleted === true,
        )
        .map((record: any) => record.id),
    );
    for (const model of this.#runtime.getModels(providerId)) {
      if (model?.id && !deletedModelIds.has(model.id)) {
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
        record.deleted !== true &&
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
          unavailable:
            record.unavailable === undefined
              ? true
              : Boolean(record.unavailable),
        });
      }
    }
    return byId;
  }

  #mergeRuntimeModels(providerId: string, source: "builtin" | "remote"): void {
    const runtimeModels = new Map<string, any>();
    for (const model of this.#runtime.getModels(providerId)) {
      if (!model?.id) continue;
      const key = modelKey(providerId, model.id);
      const previous = this.#state.models[key];
      if (previous?.deleted === true) continue;
      runtimeModels.set(model.id, this.#modelFromPi(model, providerId, source));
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
        record.deleted !== true &&
        !runtimeModels.has(record.id)
      ) {
        this.#state.models[key] = { ...record, unavailable: true };
      }
    }
  }

  #modelFromPi(model: any, providerId: string, source: string): any {
    const reasoning = Boolean(model?.reasoning);
    const modelName = stringValue(model?.name);
    const displayName = modelName || stringValue(model?.id, "未命名模型");
    return {
      providerId,
      id: stringValue(model?.id),
      name:
        providerId === "openrouter" && modelName
          ? stripOpenRouterProviderPrefix(modelName)
          : displayName,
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
    const effectiveBase = {
      ...base,
      name: stringValue(record.name, base.name),
      api: normalizeApiFormat(record.api, base.api),
      reasoning: record.reasoning ?? base.reasoning,
      thinkingLevels: record.thinkingLevels ?? base.thinkingLevels,
      input: record.input ?? base.input,
      contextWindow: positiveNumber(record.contextWindow, base.contextWindow),
      maxTokens: positiveNumber(record.maxTokens, base.maxTokens),
    };
    const reasoning = record.overrides?.reasoning ?? effectiveBase.reasoning;
    const thinkingLevels = normalizeThinkingLevels(
      record.overrides?.thinkingLevels ?? effectiveBase.thinkingLevels,
      reasoning,
    );
    return {
      ...effectiveBase,
      alias: stringValue(record.alias),
      enabled: record.enabled !== false,
      defaultThinking: THINKING_LEVELS.includes(record.defaultThinking)
        ? record.defaultThinking
        : "off",
      unavailable: Boolean(record.unavailable),
      source: record.source || effectiveBase.source,
      overrides: isRecord(record.overrides) ? record.overrides : {},
      name: stringValue(
        record.overrides?.name || effectiveBase.name,
        effectiveBase.name,
      ),
      reasoning,
      thinkingLevels,
      input: normalizeInput(record.overrides?.input || effectiveBase.input),
      contextWindow: positiveNumber(
        record.overrides?.contextWindow,
        effectiveBase.contextWindow,
      ),
      maxTokens: positiveNumber(
        record.overrides?.maxTokens,
        effectiveBase.maxTokens,
      ),
    };
  }

  #toPiModelDefinition(record: any, providerConfig: any): any {
    const input = normalizeInput(record.input).filter(
      (item) => item !== "video",
    );
    const reasoning =
      record.reasoning === undefined ? true : Boolean(record.reasoning);
    return {
      id: record.id,
      name: record.name || record.id,
      api: record.api || providerConfig.apiFormat,
      baseUrl: providerConfig.baseUrl,
      reasoning,
      thinkingLevelMap: piThinkingMap(
        record.thinkingLevels ?? DEFAULT_CUSTOM_THINKING_LEVELS,
        reasoning,
      ),
      input: input.length > 0 ? input : ["text"],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: positiveNumber(
        record.contextWindow,
        CUSTOM_PROVIDER_CONTEXT_WINDOW,
      ),
      maxTokens: positiveNumber(record.maxTokens, DEFAULT_CUSTOM_MAX_TOKENS),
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

    // OpenRouter is only used as a public metadata catalog. Never forward the
    // custom provider credential to this request, and keep /models usable if
    // the optional enrichment service is unavailable.
    const openRouterAuth = await this.#runtime
      .getAuth("openrouter")
      .catch(() => undefined);
    const authorizationHeader = Object.entries(
      openRouterAuth?.auth?.headers ?? {},
    ).find(([name]) => name.toLowerCase() === "authorization")?.[1];
    const openRouterAuthorization =
      typeof authorizationHeader === "string" && authorizationHeader.length > 0
        ? authorizationHeader
        : typeof openRouterAuth?.auth?.apiKey === "string" &&
            openRouterAuth.auth.apiKey.length > 0
          ? `Bearer ${openRouterAuth.auth.apiKey}`
          : undefined;
    const openRouterModels = await fetchOpenRouterModelCatalog(
      openRouterAuthorization,
    ).catch(() => []);

    const remoteModels = new Map<string, any>();
    for (const item of items) {
      if (!isRecord(item)) continue;
      let id: string;
      try {
        id = normalizeModelId(item.id || item.model || item.name);
      } catch {
        continue;
      }
      const metadata = resolveOpenRouterMetadata(id, openRouterModels);
      const levels =
        item.thinkingLevels || item.thinking_levels || item.reasoningLevels;
      const localReasoning = Boolean(
        item.reasoning ||
        item.thinking ||
        (Array.isArray(levels) && levels.length > 0),
      );
      const hasOpenRouterMatch = Boolean(metadata);
      const reasoning =
        metadata?.reasoning ?? (hasOpenRouterMatch ? localReasoning : true);
      const input = metadata?.input?.length
        ? normalizeInput(metadata.input)
        : normalizeInput(item.input || item.input_types);
      const thinkingLevels = normalizeThinkingLevels(
        metadata?.thinkingLevels ??
          (hasOpenRouterMatch ? levels : DEFAULT_CUSTOM_THINKING_LEVELS),
        reasoning,
      );
      const metadataDefaultThinking = THINKING_LEVELS.includes(
        metadata?.defaultThinking as ThinkingLevel,
      )
        ? (metadata?.defaultThinking as ThinkingLevel)
        : undefined;
      const defaultThinking = metadataDefaultThinking
        ? metadataDefaultThinking
        : hasOpenRouterMatch
          ? (thinkingLevels.find((level) => level !== "off") ?? "off")
          : "max";
      remoteModels.set(id, {
        providerId,
        id,
        name: stringValue(
          item.name || item.display_name || metadata?.name || id,
          id,
        ),
        api: normalizeApiFormat(item.api, config.apiFormat),
        reasoning,
        thinkingLevels,
        input,
        contextWindow:
          metadata?.contextWindow ?? CUSTOM_PROVIDER_CONTEXT_WINDOW,
        maxTokens: positiveNumber(
          metadata?.maxTokens ??
            (hasOpenRouterMatch
              ? (item.maxTokens ?? item.max_tokens)
              : undefined),
          DEFAULT_CUSTOM_MAX_TOKENS,
        ),
        source: "remote",
        unavailable: false,
        enabled: true,
        alias: "",
        defaultThinking,
        overrides: {},
      });
    }
    if (remoteModels.size === 0) {
      throw new Error("模型列表为空或格式不受支持。");
    }

    for (const [id, remote] of remoteModels) {
      const key = modelKey(providerId, id);
      const previous = this.#state.models[key];
      if (previous?.deleted === true) continue;
      this.#state.models[key] = {
        ...(previous || {}),
        ...remote,
        source: previous?.source === "manual" ? "manual" : "remote",
        enabled: previous?.enabled !== false,
        alias: stringValue(previous?.alias),
        defaultThinking: THINKING_LEVELS.includes(previous?.defaultThinking)
          ? previous.defaultThinking
          : remote.defaultThinking,
        overrides: isRecord(previous?.overrides) ? previous.overrides : {},
      };
    }

    for (const [key, record] of Object.entries(this.#state.models)) {
      if (
        record?.providerId === providerId &&
        record.id &&
        record.deleted !== true &&
        !remoteModels.has(record.id) &&
        record.source !== "manual"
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
            .filter(
              (record: any) =>
                record?.providerId === provider.id && !record.deleted,
            )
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
            .filter(
              (record: any) =>
                record?.providerId === settings.id && !record.deleted,
            )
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
