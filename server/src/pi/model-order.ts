export type ModelOrderMode = "manual" | "automatic";

export type PersistedModelOrder = {
  mode: ModelOrderMode;
  manual: string[];
  automatic: string[];
};

type ModelForOrdering = {
  id: string;
  name: string;
};

const modelNameCollator = new Intl.Collator("en", {
  numeric: true,
  sensitivity: "base",
});

export function orderModelsByName<T extends ModelForOrdering>(
  models: readonly T[],
): T[] {
  return models
    .map((model, index) => ({ model, index }))
    .sort(
      (left, right) =>
        modelNameCollator.compare(left.model.name, right.model.name) ||
        modelNameCollator.compare(left.model.id, right.model.id) ||
        left.index - right.index,
    )
    .map(({ model }) => model);
}

function normalizeOrder(
  order: readonly string[] | undefined,
  modelIds: readonly string[],
): string[] {
  const available = new Set(modelIds);
  const result: string[] = [];

  for (const modelId of order ?? []) {
    if (available.has(modelId) && !result.includes(modelId)) {
      result.push(modelId);
    }
  }

  for (const modelId of modelIds) {
    if (!result.includes(modelId)) result.push(modelId);
  }

  return result;
}

export function normalizeModelOrder<T extends ModelForOrdering>(
  models: readonly T[],
  persisted?: Partial<PersistedModelOrder>,
): PersistedModelOrder {
  const modelIds = models.map(({ id }) => id);
  return {
    mode: persisted?.mode === "automatic" ? "automatic" : "manual",
    manual: normalizeOrder(persisted?.manual, modelIds),
    automatic: orderModelsByName(models).map(({ id }) => id),
  };
}

export function orderModelsByModelOrder<T extends { id: string }>(
  models: readonly T[],
  order: PersistedModelOrder,
): T[] {
  const modelById = new Map(models.map((model) => [model.id, model]));
  const orderedIds =
    order.mode === "automatic" ? order.automatic : order.manual;
  const result: T[] = [];

  for (const modelId of orderedIds) {
    const model = modelById.get(modelId);
    if (model) result.push(model);
  }

  for (const model of models) {
    if (!result.includes(model)) result.push(model);
  }

  return result;
}

export function validateModelOrder(
  manual: readonly string[],
  automatic: readonly string[],
  currentModelIds: readonly string[],
): void {
  const expected = new Set(currentModelIds);
  const isComplete = (order: readonly string[]) =>
    order.length === currentModelIds.length &&
    new Set(order).size === order.length &&
    order.every((modelId) => expected.has(modelId));

  if (!isComplete(manual) || !isComplete(automatic)) {
    throw new Error("模型排序必须包含全部模型且不能重复。");
  }
}
