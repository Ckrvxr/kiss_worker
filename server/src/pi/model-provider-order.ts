export function normalizeProviderOrder(
  providerIds: readonly string[],
  persistedOrder?: readonly string[],
): string[] {
  const available = new Set(providerIds);
  const result: string[] = [];

  for (const providerId of persistedOrder ?? []) {
    if (available.has(providerId) && !result.includes(providerId)) {
      result.push(providerId);
    }
  }

  for (const providerId of providerIds) {
    if (!result.includes(providerId)) result.push(providerId);
  }

  return result;
}

export function validateProviderOrder(
  providerIds: readonly string[],
  currentProviderIds: readonly string[],
): void {
  if (
    providerIds.length !== currentProviderIds.length ||
    new Set(providerIds).size !== providerIds.length ||
    providerIds.some((providerId) => !currentProviderIds.includes(providerId))
  ) {
    throw new Error("供应商排序必须包含全部已添加供应商且不能重复。");
  }
}

export function orderProviders<T extends { id: string }>(
  providers: readonly T[],
  providerOrder: readonly string[],
): T[] {
  const rank = new Map(
    providerOrder.map((providerId, index) => [providerId, index]),
  );
  return providers
    .map((provider, index) => ({
      provider,
      index,
      rank: rank.get(provider.id) ?? providerOrder.length + index,
    }))
    .sort((left, right) => left.rank - right.rank || left.index - right.index)
    .map(({ provider }) => provider);
}

export function orderModelsByProviderOrder<T extends { providerId: string }>(
  models: readonly T[],
  providerOrder: readonly string[],
): T[] {
  const rank = new Map(
    providerOrder.map((providerId, index) => [providerId, index]),
  );
  return models
    .map((model, index) => ({
      model,
      index,
      rank: rank.get(model.providerId) ?? providerOrder.length,
    }))
    .sort((left, right) => left.rank - right.rank || left.index - right.index)
    .map(({ model }) => model);
}
