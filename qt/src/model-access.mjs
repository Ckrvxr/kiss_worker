import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

const STATE_VERSION = 1;
const MODEL_INPUTS = ["text", "image", "video"];
const THINKING_LEVELS = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
];
const API_FORMATS = [
  "anthropic-messages",
  "openai-completions",
  "openai-responses",
];
const DEFAULT_CONTEXT_WINDOW = 128000;
const DEFAULT_MAX_TOKENS = 16384;
const MAX_URL_LENGTH = 2048;
const MAX_JSON_BYTES = 4 * 1024 * 1024;

function modelKey(providerId, modelId) {
  return `${providerId}\u0000${modelId}`;
}

function defaultAuthHeader(apiFormat) {
  return apiFormat === "anthropic-messages" ? "x-api-key" : "Authorization";
}

function defaultState() {
  return {
    version: STATE_VERSION,
    providers: {},
    models: {},
    providerOrder: [],
  };
}

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringValue(value, fallback = "") {
  return typeof value === "string" ? value : fallback;
}

function positiveNumber(value, fallback) {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.round(value)
    : fallback;
}

function normalizeThinkingLevels(value, reasoning) {
  if (!reasoning) return [];
  const levels = Array.isArray(value)
    ? value.filter((level) => THINKING_LEVELS.includes(level))
    : [];
  const unique = [...new Set(levels)];
  if (!unique.includes("off")) unique.unshift("off");
  return unique.length > 1 ? unique : ["off", "low", "medium", "high"];
}

function normalizeInput(value) {
  const input = Array.isArray(value)
    ? value.filter((item) => MODEL_INPUTS.includes(item))
    : [];
  return input.length > 0 ? [...new Set(input)] : ["text"];
}

function normalizeApiFormat(value, fallback = "openai-completions") {
  return typeof value === "string" && value.trim() ? value : fallback;
}

function normalizeProviderApiFormat(value) {
  return API_FORMATS.includes(value) ? value : "openai-completions";
}

function normalizeUrl(value, label) {
  if (
    typeof value !== "string" ||
    value.trim().length === 0 ||
    value.length > MAX_URL_LENGTH
  ) {
    throw new Error(`${label} 无效。`);
  }
  let parsed;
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

function defaultModelsUrl(baseUrl) {
  return `${baseUrl.replace(/\/$/u, "")}/models`;
}

function slugifyProviderName(name) {
  const slug = name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 48);
  return slug || "custom-provider";
}

function normalizeProviderId(value) {
  if (
    typeof value !== "string" ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/u.test(value)
  ) {
    throw new Error("供应商 ID 无效，只能使用字母、数字、点、下划线和短横线。");
  }
  return value;
}

function normalizeModelId(value) {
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

function normalizeState(raw) {
  const state = defaultState();
  if (!isRecord(raw)) return state;
  state.providers = isRecord(raw.providers) ? raw.providers : {};
  state.models = isRecord(raw.models) ? raw.models : {};
  state.providerOrder = Array.isArray(raw.providerOrder)
    ? raw.providerOrder.filter((id) => typeof id === "string")
    : [];
  for (const [providerId, provider] of Object.entries(state.providers)) {
    if (!isRecord(provider)) {
      delete state.providers[providerId];
      continue;
    }
    if (!provider.custom && provider.added !== true) {
      delete state.providers[providerId];
    }
  }
  for (const [modelKeyValue, model] of Object.entries(state.models)) {
    if (!isRecord(model) || !isRecord(state.providers[model.providerId])) {
      delete state.models[modelKeyValue];
    }
  }
  return state;
}

function normalizeProviderOrder(providerIds, persistedOrder = []) {
  const known = new Set(providerIds);
  const result = [];
  for (const providerId of persistedOrder) {
    if (known.has(providerId) && !result.includes(providerId))
      result.push(providerId);
  }
  for (const providerId of providerIds) {
    if (!result.includes(providerId)) result.push(providerId);
  }
  return result;
}

function validateProviderOrder(providerIds, currentProviderIds) {
  if (
    !Array.isArray(providerIds) ||
    providerIds.length !== currentProviderIds.length ||
    new Set(providerIds).size !== providerIds.length ||
    providerIds.some((providerId) => !currentProviderIds.includes(providerId))
  ) {
    throw new Error("供应商排序必须包含全部已添加供应商且不能重复。");
  }
}

function orderByProvider(items, providerOrder) {
  const rank = new Map(
    providerOrder.map((providerId, index) => [providerId, index]),
  );
  return items
    .map((item, index) => ({ item, index }))
    .sort(
      (left, right) =>
        (rank.get(left.item.providerId ?? left.item.id) ??
          providerOrder.length) -
          (rank.get(right.item.providerId ?? right.item.id) ??
            providerOrder.length) || left.index - right.index,
    )
    .map(({ item }) => item);
}

async function readJson(filePath, fallback) {
  if (!existsSync(filePath)) return fallback;
  try {
    return JSON.parse(await readFile(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

async function writeJson(filePath, value) {
  const temporaryPath = `${filePath}.${process.pid}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
  await chmod(temporaryPath, 0o600);
  await rename(temporaryPath, filePath);
}

async function responseText(response) {
  if (!response.body) {
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > MAX_JSON_BYTES)
      throw new Error("模型目录响应过大。");
    return text;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      total += next.value.byteLength;
      if (total > MAX_JSON_BYTES) {
        await reader.cancel();
        throw new Error("模型目录响应过大。");
      }
      chunks.push(next.value);
    }
  } finally {
    reader.releaseLock();
  }
  const buffer = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(buffer);
}

function remoteItems(payload) {
  if (Array.isArray(payload)) return payload;
  if (!isRecord(payload)) return [];
  for (const key of ["data", "models", "items"]) {
    if (Array.isArray(payload[key])) return payload[key];
  }
  return [];
}

function remoteModel(item, apiFormat) {
  if (typeof item === "string") return { id: item, name: item };
  if (!isRecord(item)) return undefined;
  const id = stringValue(item.id || item.model || item.name).trim();
  if (!id) return undefined;
  const levels =
    item.thinkingLevels || item.thinking_levels || item.reasoningLevels;
  const reasoning = Boolean(
    item.reasoning ||
    item.thinking ||
    (Array.isArray(levels) && levels.length > 0),
  );
  return {
    id,
    name: stringValue(item.name || item.display_name || id, id),
    api: normalizeApiFormat(item.api, apiFormat),
    reasoning,
    thinkingLevels: normalizeThinkingLevels(levels, reasoning),
    input: normalizeInput(item.input || item.input_types),
    contextWindow: positiveNumber(
      item.contextWindow ||
        item.context_window ||
        item.contextLength ||
        item.context_length,
      DEFAULT_CONTEXT_WINDOW,
    ),
    maxTokens: positiveNumber(
      item.maxTokens ||
        item.max_tokens ||
        item.max_output_tokens ||
        item.output_tokens,
      DEFAULT_MAX_TOKENS,
    ),
  };
}

function modelFromPi(model, providerId, source = "builtin") {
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
    contextWindow: positiveNumber(model?.contextWindow, DEFAULT_CONTEXT_WINDOW),
    maxTokens: positiveNumber(model?.maxTokens, DEFAULT_MAX_TOKENS),
    source,
    unavailable: false,
  };
}

function modelRecord(base, current) {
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

function piThinkingMap(levels, reasoning) {
  if (!reasoning) return undefined;
  return Object.fromEntries(
    normalizeThinkingLevels(levels, true).map((level) => [
      level,
      level === "off" ? null : level,
    ]),
  );
}

function toPiModelDefinition(record, providerConfig) {
  const input = normalizeInput(record.input).filter((item) => item !== "video");
  return {
    id: record.id,
    name: record.name || record.id,
    api: record.api || providerConfig.apiFormat,
    baseUrl: providerConfig.baseUrl,
    reasoning: Boolean(record.reasoning),
    thinkingLevelMap: piThinkingMap(record.thinkingLevels, record.reasoning),
    input: input.length > 0 ? input : ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: positiveNumber(record.contextWindow, DEFAULT_CONTEXT_WINDOW),
    maxTokens: positiveNumber(record.maxTokens, DEFAULT_MAX_TOKENS),
  };
}

function effectiveModel(record) {
  const { overrides: _overrides, ...publicRecord } = record;
  return publicRecord;
}

export function createModelAccessController({
  runtime,
  agentDir,
  piAi,
  apiFactories,
}) {
  const statePath = path.join(agentDir, "kiss-model-access.json");
  const modelsPath = path.join(agentDir, "models.json");
  let state = defaultState();
  let modelsConfig = { providers: {} };
  const customProviders = new Map();

  const providerState = (providerId) => {
    const existing = isRecord(state.providers[providerId])
      ? state.providers[providerId]
      : {};
    const provider = {
      id: providerId,
      alias: stringValue(existing.alias),
      enabled: existing.enabled !== false,
      ...existing,
    };
    state.providers[providerId] = provider;
    return provider;
  };

  const customProviderConfig = (provider) => ({
    baseUrl: normalizeUrl(provider.baseUrl, "供应商地址"),
    modelsUrl: normalizeUrl(
      provider.modelsUrl || defaultModelsUrl(provider.baseUrl),
      "模型列表地址",
    ),
    apiFormat: normalizeProviderApiFormat(provider.apiFormat),
    authHeaderName:
      stringValue(
        provider.authHeaderName,
        defaultAuthHeader(provider.apiFormat),
      ).trim() || defaultAuthHeader(provider.apiFormat),
  });

  const providerIsCustom = (providerId) =>
    Boolean(state.providers[providerId]?.custom);

  const providerIsAdded = (providerId) => {
    const settings = state.providers[providerId];
    return Boolean(settings?.custom || settings?.added === true);
  };

  function createCustomProvider(provider) {
    const config = customProviderConfig(provider);
    const baseApi = apiFactories[config.apiFormat]();
    const authHeaderName = config.authHeaderName;
    const usesStandardAuthorization =
      authHeaderName.toLowerCase() === "authorization";
    const requestOptions = (options = {}) => {
      const next = { ...options, apiKey: options.apiKey || "unused" };
      if (usesStandardAuthorization) return next;
      const upstreamFetch = options.fetch || globalThis.fetch;
      next.fetch = async (input, init = {}) => {
        const headers = new Headers(init.headers);
        headers.delete("authorization");
        return upstreamFetch(input, { ...init, headers });
      };
      return next;
    };
    const api = {
      stream: (model, context, options) =>
        baseApi.stream(model, context, requestOptions(options)),
      streamSimple: (model, context, options) =>
        baseApi.streamSimple(model, context, requestOptions(options)),
      ...(baseApi.fetchDeferred
        ? {
            fetchDeferred: (model, handle, options) =>
              baseApi.fetchDeferred(model, handle, requestOptions(options)),
          }
        : {}),
      ...(baseApi.cancelDeferred
        ? {
            cancelDeferred: (model, handle, options) =>
              baseApi.cancelDeferred(model, handle, requestOptions(options)),
          }
        : {}),
    };
    const models = Object.values(state.models)
      .filter((record) => record?.providerId === provider.id && record.id)
      .map((record) =>
        toPiModelDefinition(modelRecord(record, record), config),
      );
    return piAi.createProvider({
      id: provider.id,
      name: provider.name,
      baseUrl: config.baseUrl,
      auth: {
        apiKey: {
          name: "API key",
          login: async (interaction) => ({
            type: "api_key",
            key: await interaction.prompt({
              type: "secret",
              message: "Enter API key",
            }),
          }),
          resolve: async ({ credential }) => {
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
  }

  async function registerCustomProvider(provider) {
    const native = createCustomProvider(provider);
    customProviders.set(provider.id, native);
    runtime.registerNativeProvider(native);
    await runtime.refresh({ allowNetwork: false, providers: [provider.id] });
  }

  function currentModels(providerId) {
    const byId = new Map();
    for (const model of runtime.getModels(providerId)) {
      if (model?.id)
        byId.set(
          model.id,
          modelFromPi(
            model,
            providerId,
            providerIsCustom(providerId) ? "remote" : "builtin",
          ),
        );
    }
    for (const record of Object.values(state.models)) {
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
            providerState(providerId).apiFormat,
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
            (providerIsCustom(providerId) ? "remote" : "builtin"),
          unavailable: true,
        });
      }
    }
    return byId;
  }

  function mergeRuntimeModels(providerId, source) {
    const runtimeModels = new Map();
    for (const model of runtime.getModels(providerId)) {
      if (!model?.id) continue;
      runtimeModels.set(model.id, modelFromPi(model, providerId, source));
      const key = modelKey(providerId, model.id);
      const previous = state.models[key];
      state.models[key] = {
        ...(previous || {}),
        ...modelFromPi(model, providerId, previous?.source || source),
        unavailable: false,
        enabled: previous?.enabled !== false,
        alias: stringValue(previous?.alias),
        defaultThinking: THINKING_LEVELS.includes(previous?.defaultThinking)
          ? previous.defaultThinking
          : "off",
        overrides: isRecord(previous?.overrides) ? previous.overrides : {},
      };
    }
    for (const [key, record] of Object.entries(state.models)) {
      if (
        record?.providerId === providerId &&
        record.id &&
        !runtimeModels.has(record.id)
      ) {
        state.models[key] = { ...record, unavailable: true };
      }
    }
  }

  function modelOverrides(providerId) {
    const overrides = {};
    for (const record of Object.values(state.models)) {
      if (record?.providerId !== providerId || !isRecord(record.overrides))
        continue;
      const value = {};
      for (const key of [
        "name",
        "reasoning",
        "input",
        "contextWindow",
        "maxTokens",
      ]) {
        if (record.overrides[key] !== undefined)
          value[key] = record.overrides[key];
      }
      if (record.overrides.thinkingLevels !== undefined) {
        value.thinkingLevelMap = piThinkingMap(
          record.overrides.thinkingLevels,
          record.reasoning,
        );
      }
      if (Object.keys(value).length > 0) overrides[record.id] = value;
    }
    return overrides;
  }

  function manualModels(providerId, config) {
    return Object.values(state.models)
      .filter(
        (record) =>
          record?.providerId === providerId && record.source === "manual",
      )
      .map((record) =>
        toPiModelDefinition(modelRecord(record, record), config),
      );
  }

  async function persistConfiguration() {
    const next = isRecord(modelsConfig) ? modelsConfig : { providers: {} };
    next.providers = isRecord(next.providers) ? next.providers : {};
    for (const provider of runtime.getProviders()) {
      if (!providerIsAdded(provider.id)) continue;
      const settings = providerState(provider.id);
      const overrides = modelOverrides(provider.id);
      const manual = manualModels(provider.id, {
        baseUrl: provider.baseUrl || "http://localhost",
        apiFormat:
          settings.apiFormat ||
          runtime.getModels(provider.id)[0]?.api ||
          "openai-completions",
      });
      if (
        !providerIsCustom(provider.id) &&
        Object.keys(overrides).length === 0 &&
        manual.length === 0
      )
        continue;
      const previous = isRecord(next.providers[provider.id])
        ? next.providers[provider.id]
        : {};
      next.providers[provider.id] = {
        ...previous,
        ...(providerIsCustom(provider.id)
          ? {
              name: provider.name,
              baseUrl: customProviderConfig(settings).baseUrl,
              api: customProviderConfig(settings).apiFormat,
              models: Object.values(state.models)
                .filter((record) => record?.providerId === provider.id)
                .map((record) =>
                  toPiModelDefinition(
                    modelRecord(record, record),
                    customProviderConfig(settings),
                  ),
                ),
            }
          : {}),
        ...(Object.keys(overrides).length > 0
          ? { modelOverrides: overrides }
          : {}),
        ...(manual.length > 0
          ? {
              models: [
                ...(previous.models || []).filter(
                  (item) => !manual.some((entry) => entry.id === item.id),
                ),
                ...manual,
              ],
            }
          : {}),
      };
    }
    for (const providerId of Object.keys(next.providers)) {
      if (!runtime.getProvider(providerId) || !providerIsAdded(providerId))
        delete next.providers[providerId];
    }
    await writeJson(statePath, { ...state, version: STATE_VERSION });
    await writeJson(modelsPath, next);
    modelsConfig = next;
  }

  async function refreshCustomProvider(providerId) {
    const provider = providerState(providerId);
    const config = customProviderConfig(provider);
    const auth = await runtime.getAuth(providerId).catch(() => undefined);
    const headers = auth?.auth?.headers ? { ...auth.auth.headers } : {};
    const response = await fetch(config.modelsUrl, {
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok)
      throw new Error(`模型列表请求失败（HTTP ${response.status}）。`);
    let payload;
    try {
      payload = JSON.parse(await responseText(response));
    } catch {
      throw new Error("模型列表不是有效 JSON。");
    }
    const remote = remoteItems(payload)
      .map((item) => remoteModel(item, config.apiFormat))
      .filter(Boolean);
    if (remote.length === 0) throw new Error("模型列表为空或格式不受支持。");
    const remoteIds = new Set(remote.map((model) => model.id));
    for (const model of remote) {
      const key = modelKey(providerId, model.id);
      const previous = state.models[key];
      state.models[key] = {
        ...(previous || {}),
        providerId,
        ...model,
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
    for (const record of Object.values(state.models)) {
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
    await persistConfiguration();
    await registerCustomProvider(provider);
  }

  async function refreshProvider(providerId) {
    if (!providerIsAdded(providerId)) return;
    const provider = providerState(providerId);
    if (!provider.enabled) return;
    try {
      if (providerIsCustom(providerId)) {
        await refreshCustomProvider(providerId);
      } else {
        const result = await runtime.refresh({
          allowNetwork: true,
          force: true,
          providers: [providerId],
        });
        const error = result.errors.get(providerId);
        if (error) throw error;
        mergeRuntimeModels(providerId, "builtin");
        provider.refreshError = "";
        provider.lastRefreshAt = Date.now();
        await persistConfiguration();
      }
    } catch (error) {
      provider.refreshError =
        error instanceof Error ? error.message : String(error);
      await writeJson(statePath, { ...state, version: STATE_VERSION });
    }
  }

  async function catalog() {
    const credentialTypes = new Map(
      (await runtime.listCredentials()).map((credential) => [
        credential.providerId,
        credential.type,
      ]),
    );
    const models = [];
    const providers = [];
    const providerPresets = [];
    for (const provider of runtime.getProviders()) {
      if (!providerIsAdded(provider.id)) {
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
      const settings = providerState(provider.id);
      let status = "not_configured";
      if (!settings.enabled) {
        status = "disabled";
      } else {
        try {
          status = (await runtime.checkAuth(provider.id))
            ? "ready"
            : "not_configured";
        } catch {
          status = "error";
        }
      }
      const providerModels = [...currentModels(provider.id).values()].map(
        (base) =>
          modelRecord(base, state.models[modelKey(provider.id, base.id)]),
      );
      const publicModels = providerModels.map(effectiveModel);
      models.push(...publicModels);
      providers.push({
        id: provider.id,
        name: provider.name,
        alias: stringValue(settings.alias),
        isBuiltin: !providerIsCustom(provider.id),
        enabled: settings.enabled,
        auth: {
          apiKey: Boolean(provider.auth?.apiKey),
          oauth: Boolean(provider.auth?.oauth),
        },
        status: settings.enabled ? status : "disabled",
        credentialType: credentialTypes.get(provider.id) ?? null,
        modelCount: publicModels.length,
        availableModelCount: publicModels.filter((model) => !model.unavailable)
          .length,
        enabledModelCount: publicModels.filter(
          (model) => model.enabled && !model.unavailable,
        ).length,
        ...(providerIsCustom(provider.id)
          ? { config: { ...customProviderConfig(settings) } }
          : {}),
        ...(settings.refreshError
          ? { refreshError: settings.refreshError }
          : {}),
        ...(settings.lastRefreshAt
          ? { lastRefreshAt: settings.lastRefreshAt }
          : {}),
      });
    }
    const providerIds = providers.map((provider) => provider.id);
    state.providerOrder = normalizeProviderOrder(
      providerIds,
      state.providerOrder,
    );
    const orderedProviders = orderByProvider(providers, state.providerOrder);
    const orderedModels = orderByProvider(models, state.providerOrder);
    const availableModels = orderedModels
      .filter((model) => model.enabled && !model.unavailable)
      .filter((model) => {
        const provider = orderedProviders.find(
          (item) => item.id === model.providerId,
        );
        return provider?.enabled && provider.status === "ready";
      })
      .map((model) => ({
        provider: model.providerId,
        id: model.id,
        name: model.name,
        alias: model.alias,
        api: model.api,
        reasoning: model.reasoning,
        thinkingLevels: model.thinkingLevels,
        defaultThinking: model.defaultThinking,
        input: model.input,
        output: ["text"],
        contextWindow: model.contextWindow,
        maxTokens: model.maxTokens,
        enabled: model.enabled,
        availability: "available",
        source: model.source,
      }));
    const serializedModels = orderedModels.map((model) => ({
      provider: model.providerId,
      id: model.id,
      name: model.name,
      alias: model.alias,
      api: model.api,
      reasoning: model.reasoning,
      thinkingLevels: model.thinkingLevels,
      defaultThinking: model.defaultThinking,
      input: model.input,
      output: ["text"],
      contextWindow: model.contextWindow,
      maxTokens: model.maxTokens,
      enabled: model.enabled,
      availability: model.unavailable
        ? "not_found"
        : (() => {
            const provider = orderedProviders.find(
              (item) => item.id === model.providerId,
            );
            return provider?.status === "ready"
              ? "available"
              : "unauthenticated";
          })(),
      source: model.source,
    }));
    return {
      providers: orderedProviders,
      providerPresets,
      models: serializedModels,
      availableModels,
    };
  }

  async function initialize() {
    state = normalizeState(await readJson(statePath, defaultState()));
    modelsConfig = await readJson(modelsPath, { providers: {} });
    await mkdir(agentDir, { recursive: true, mode: 0o700 });
    for (const provider of Object.values(state.providers)) {
      if (
        provider?.custom &&
        provider.id &&
        provider.name &&
        provider.baseUrl
      ) {
        try {
          await registerCustomProvider(provider);
        } catch (error) {
          provider.refreshError =
            error instanceof Error ? error.message : String(error);
        }
      }
    }
    await persistConfiguration();
  }

  async function saveProvider(input) {
    if (!isRecord(input)) throw new Error("自定义供应商配置无效。");
    const name = stringValue(input.name).trim();
    if (!name || name.length > 128) throw new Error("供应商名称无效。");
    const baseUrl = normalizeUrl(input.baseUrl, "供应商地址");
    const apiFormat = normalizeProviderApiFormat(input.apiFormat);
    const modelsUrl = normalizeUrl(
      input.modelsUrl || defaultModelsUrl(baseUrl),
      "模型列表地址",
    );
    const authHeaderName = stringValue(
      input.authHeaderName,
      defaultAuthHeader(apiFormat),
    ).trim();
    if (!/^[A-Za-z0-9-]{1,128}$/u.test(authHeaderName))
      throw new Error("认证请求头名称无效。");
    let providerId = input.providerId
      ? normalizeProviderId(input.providerId)
      : slugifyProviderName(name);
    if (!input.providerId) {
      let suffix = 2;
      while (runtime.getProvider(providerId) && !providerIsCustom(providerId))
        providerId = `${slugifyProviderName(name)}-${suffix++}`;
      while (
        runtime.getProvider(providerId) &&
        providerIsCustom(providerId) &&
        state.providers[providerId]?.name !== name
      )
        providerId = `${slugifyProviderName(name)}-${suffix++}`;
    }
    const existing = runtime.getProvider(providerId);
    if (existing && !providerIsCustom(providerId))
      throw new Error("供应商 ID 与 Pi 内置供应商冲突，请修改 ID。");
    const settings = providerState(providerId);
    Object.assign(settings, {
      id: providerId,
      name,
      custom: true,
      enabled: settings.enabled !== false,
      baseUrl,
      modelsUrl,
      apiFormat,
      authHeaderName,
      refreshError: "",
    });
    state.providerOrder = normalizeProviderOrder(Object.keys(state.providers), [
      ...state.providerOrder,
      providerId,
    ]);
    await persistConfiguration();
    await registerCustomProvider(settings);
    await refreshProvider(providerId);
    return catalog();
  }

  async function addBuiltinProvider(providerId) {
    const provider = runtime.getProvider(providerId);
    if (!provider || providerIsCustom(providerId))
      throw new Error("未知的 Pi 内置供应商。");
    const settings = providerState(providerId);
    Object.assign(settings, {
      added: true,
      enabled: true,
      refreshError: "",
    });
    state.providerOrder = normalizeProviderOrder(
      runtime
        .getProviders()
        .filter(
          (candidate) =>
            providerIsAdded(candidate.id) || candidate.id === providerId,
        )
        .map((candidate) => candidate.id),
      [...state.providerOrder, providerId],
    );
    await writeJson(statePath, { ...state, version: STATE_VERSION });
    await refreshProvider(providerId);
    return catalog();
  }

  async function deleteProvider(providerId) {
    const provider = runtime.getProvider(providerId);
    if (!provider || !providerIsAdded(providerId))
      throw new Error("供应商不存在或尚未添加。");
    const isCustom = providerIsCustom(providerId);
    await runtime.logout(providerId).catch(() => undefined);
    if (isCustom) {
      runtime.unregisterProvider(providerId);
      customProviders.delete(providerId);
    }
    delete state.providers[providerId];
    state.providerOrder = state.providerOrder.filter((id) => id !== providerId);
    for (const [key, record] of Object.entries(state.models)) {
      if (record?.providerId === providerId) delete state.models[key];
    }
    await persistConfiguration();
    return catalog();
  }

  async function saveModel(input) {
    if (!isRecord(input)) throw new Error("模型配置无效。");
    const providerId = normalizeProviderId(input.providerId);
    const modelId = normalizeModelId(input.modelId);
    if (!runtime.getProvider(providerId)) throw new Error("未知的 Pi 供应商。");
    const provider = providerState(providerId);
    const existing = state.models[modelKey(providerId, modelId)];
    const current = currentModels(providerId).get(modelId);
    const reasoning = Boolean(input.reasoning);
    const base = {
      providerId,
      id: modelId,
      name: stringValue(existing?.name || current?.name, modelId),
      api: normalizeApiFormat(
        existing?.api || current?.api || runtime.getModels(providerId)[0]?.api,
        provider.apiFormat,
      ),
      reasoning,
      thinkingLevels: normalizeThinkingLevels(input.thinkingLevels, reasoning),
      input: normalizeInput(input.input),
      contextWindow: positiveNumber(
        input.contextWindow,
        DEFAULT_CONTEXT_WINDOW,
      ),
      maxTokens: positiveNumber(input.maxTokens, DEFAULT_MAX_TOKENS),
      source: existing?.source || "manual",
      unavailable: false,
    };
    const isNew = !existing && !current;
    const record = {
      ...(existing || {}),
      ...base,
      source: isNew ? "manual" : existing?.source || base.source,
      alias: stringValue(input.alias),
      enabled: input.enabled !== false,
      defaultThinking: THINKING_LEVELS.includes(input.defaultThinking)
        ? input.defaultThinking
        : "off",
      overrides: {
        ...(existing?.overrides || {}),
        name: input.name || existing?.overrides?.name,
        reasoning,
        thinkingLevels: base.thinkingLevels,
        input: base.input,
        contextWindow: base.contextWindow,
        maxTokens: base.maxTokens,
      },
    };
    state.models[modelKey(providerId, modelId)] = record;
    await persistConfiguration();
    if (providerIsCustom(providerId)) {
      await registerCustomProvider(provider);
    }
    await runtime.refresh({ allowNetwork: false, providers: [providerId] });
    return catalog();
  }

  async function setProviderEnabled(providerId, enabled) {
    if (!runtime.getProvider(providerId)) throw new Error("未知的 Pi 供应商。");
    providerState(providerId).enabled = Boolean(enabled);
    await writeJson(statePath, { ...state, version: STATE_VERSION });
    return catalog();
  }

  async function setProviderOrder(providerIds) {
    const currentProviderIds = runtime
      .getProviders()
      .filter((provider) => providerIsAdded(provider.id))
      .map((provider) => provider.id);
    validateProviderOrder(providerIds, currentProviderIds);
    state.providerOrder = [...providerIds];
    await persistConfiguration();
    return catalog();
  }

  async function setModelEnabled(providerId, modelId, enabled) {
    const key = modelKey(
      normalizeProviderId(providerId),
      normalizeModelId(modelId),
    );
    if (!state.models[key]) throw new Error("未知的 Pi 模型。");
    state.models[key].enabled = Boolean(enabled);
    await writeJson(statePath, { ...state, version: STATE_VERSION });
    return catalog();
  }

  return {
    initialize,
    catalog,
    refresh: async (providerId) => {
      const providerIds = providerId
        ? providerIsAdded(providerId)
          ? [providerId]
          : []
        : runtime
            .getProviders()
            .map((provider) => provider.id)
            .filter((id) => providerIsAdded(id))
            .filter((id) => providerState(id).enabled);
      for (const id of providerIds) await refreshProvider(id);
      return catalog();
    },
    saveProvider,
    addBuiltinProvider,
    deleteProvider,
    saveModel,
    setProviderEnabled,
    setProviderOrder,
    setModelEnabled,
  };
}
