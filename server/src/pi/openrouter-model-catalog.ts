export const OPENROUTER_MODELS_URL =
  "https://openrouter.ai/api/v1/models?output_modalities=all&limit=1000";
export const CUSTOM_PROVIDER_CONTEXT_WINDOW = 262_144;

const SUPPORTED_INPUT_MODALITIES = new Set(["text", "image", "video"]);
const MAX_MODEL_STRING_LENGTH = 256;
const MAX_CATALOG_RESPONSE_BYTES = 10_000_000;
const MAX_CATALOG_MODELS = 10_000;
const SUPPORTED_THINKING_LEVELS = new Set([
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
]);

export type OpenRouterModel = {
  id: string;
  canonicalSlug?: string;
  name?: string;
  contextLength?: number;
  maxCompletionTokens?: number;
  inputModalities: string[];
  reasoning?: boolean;
  thinkingLevels?: string[];
  defaultThinking?: string;
};

export type OpenRouterModelMetadata = {
  name?: string;
  contextWindow: number;
  maxTokens?: number;
  input?: string[];
  reasoning?: boolean;
  thinkingLevels?: string[];
  defaultThinking?: string;
};

export function stripOpenRouterProviderPrefix(name: string): string {
  const normalized = name.trim();
  const separator = normalized.indexOf(": ");
  if (separator <= 0) return name.trim();
  const modelName = normalized.slice(separator + 2).trim();
  return modelName || normalized;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringValue(
  value: unknown,
  maxLength = MAX_MODEL_STRING_LENGTH,
): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim();
  return normalized && normalized.length <= maxLength ? normalized : undefined;
}

function positiveNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.round(value)
    : undefined;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function normalizeThinkingLevel(value: string): string | undefined {
  if (value === "none") return "off";
  return SUPPORTED_THINKING_LEVELS.has(value) ? value : undefined;
}

function parseModel(value: unknown): OpenRouterModel | undefined {
  if (!isRecord(value)) return undefined;
  const id = stringValue(value.id);
  if (!id) return undefined;

  const architecture = isRecord(value.architecture)
    ? value.architecture
    : undefined;
  const reasoningInfo = isRecord(value.reasoning) ? value.reasoning : undefined;
  const supportedParameters = stringList(value.supported_parameters);
  const rawThinkingLevels = stringList(reasoningInfo?.supported_efforts)
    .map(normalizeThinkingLevel)
    .filter((level): level is string => Boolean(level));
  const thinkingLevels = [...new Set(rawThinkingLevels)];
  if (thinkingLevels.includes("off")) {
    thinkingLevels.splice(thinkingLevels.indexOf("off"), 1);
    thinkingLevels.unshift("off");
  }
  const hasReasoningMetadata = Boolean(
    reasoningInfo ||
    supportedParameters.some((parameter) =>
      ["reasoning", "reasoning_effort", "include_reasoning"].includes(
        parameter,
      ),
    ),
  );
  const topProvider = isRecord(value.top_provider)
    ? value.top_provider
    : undefined;
  const canonicalSlug = stringValue(value.canonical_slug);
  const name = stringValue(value.name);
  const contextLength = positiveNumber(value.context_length);
  const maxCompletionTokens = positiveNumber(
    topProvider?.max_completion_tokens ?? value.max_completion_tokens,
  );
  const defaultThinking = normalizeThinkingLevel(
    stringValue(reasoningInfo?.default_effort) ?? "",
  );

  return {
    id,
    ...(canonicalSlug ? { canonicalSlug } : {}),
    ...(name ? { name } : {}),
    ...(contextLength ? { contextLength } : {}),
    ...(maxCompletionTokens ? { maxCompletionTokens } : {}),
    inputModalities: stringList(architecture?.input_modalities),
    ...(hasReasoningMetadata ? { reasoning: true } : {}),
    ...(thinkingLevels.length > 0 ? { thinkingLevels } : {}),
    ...(defaultThinking ? { defaultThinking } : {}),
  };
}

export function parseOpenRouterModelCatalog(
  payload: unknown,
): OpenRouterModel[] {
  const items =
    isRecord(payload) && Array.isArray(payload.data)
      ? payload.data
      : Array.isArray(payload)
        ? payload
        : [];
  return items
    .slice(0, MAX_CATALOG_MODELS)
    .map(parseModel)
    .filter((model): model is OpenRouterModel => Boolean(model));
}

function modelAliases(model: OpenRouterModel): string[] {
  return [model.id, model.canonicalSlug].filter((value): value is string =>
    Boolean(value),
  );
}

export function findOpenRouterModel(
  modelId: string,
  models: readonly OpenRouterModel[],
): OpenRouterModel | undefined {
  const exact = models.find((model) => modelAliases(model).includes(modelId));
  if (exact) return exact;

  const suffixMatches = models.filter((model) =>
    modelAliases(model).some((alias) => alias.endsWith(`/${modelId}`)),
  );
  return suffixMatches.length === 1 ? suffixMatches[0] : undefined;
}

export function resolveOpenRouterMetadata(
  modelId: string,
  models: readonly OpenRouterModel[],
): OpenRouterModelMetadata | undefined {
  const model = findOpenRouterModel(modelId, models);
  if (!model) return undefined;

  const input = [
    ...new Set(
      model.inputModalities.filter((item) =>
        SUPPORTED_INPUT_MODALITIES.has(item),
      ),
    ),
  ];
  return {
    ...(model.name ? { name: stripOpenRouterProviderPrefix(model.name) } : {}),
    contextWindow: Math.min(
      model.contextLength ?? CUSTOM_PROVIDER_CONTEXT_WINDOW,
      CUSTOM_PROVIDER_CONTEXT_WINDOW,
    ),
    ...(model.maxCompletionTokens
      ? { maxTokens: model.maxCompletionTokens }
      : {}),
    ...(input.length > 0 ? { input } : {}),
    ...(model.reasoning !== undefined ? { reasoning: model.reasoning } : {}),
    ...(model.thinkingLevels ? { thinkingLevels: model.thinkingLevels } : {}),
    ...(model.defaultThinking
      ? { defaultThinking: model.defaultThinking }
      : {}),
  };
}

export async function fetchOpenRouterModelCatalog(
  authorization?: string,
): Promise<OpenRouterModel[]> {
  const response = await fetch(OPENROUTER_MODELS_URL, {
    headers: {
      Accept: "application/json",
      ...(authorization ? { Authorization: authorization } : {}),
    },
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    throw new Error(`OpenRouter 模型目录请求失败（HTTP ${response.status}）。`);
  }
  const body = await response.text();
  if (body.length > MAX_CATALOG_RESPONSE_BYTES) {
    throw new Error("OpenRouter 模型目录响应过大。");
  }
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    throw new Error("OpenRouter 模型目录格式不受支持。");
  }
  const models = parseOpenRouterModelCatalog(payload);
  if (models.length === 0) {
    throw new Error("OpenRouter 模型目录为空或格式不受支持。");
  }
  return models;
}
