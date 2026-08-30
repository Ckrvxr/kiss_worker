import {
  For,
  Show,
  createEffect,
  createSignal,
  onCleanup,
  onMount,
} from "solid-js";
import type {
  AgentBridge,
  AgentModel,
  AgentModelCatalog,
  AgentModelOrder,
  AgentModelOrderMode,
  AgentProvider,
} from "../../../bridge/agent-contract";
import { useI18n } from "../../../i18n/i18n";
import { Icon } from "../../components/Icon";
import { ModelConfigDialog } from "./ModelConfigDialog";
import { ProviderCard } from "./ProviderCard";
import { ProviderConfigDialog } from "./ProviderConfigDialog";

export type ModelAccessPanelProps = {
  agentBridge?: AgentBridge;
  onCatalogChange?: (catalog: AgentModelCatalog) => void;
  onFeedback?: (message: string | undefined) => void;
};

const emptyCatalog: AgentModelCatalog = {
  providers: [],
  providerPresets: [],
  models: [],
  availableModels: [],
};

const modelNameCollator = new Intl.Collator("en", {
  numeric: true,
  sensitivity: "base",
});

function modelProviderId(model: AgentModel): string {
  return model.providerId ?? model.provider ?? "";
}

function modelIds(models: readonly AgentModel[]): string[] {
  return models.map((model) => model.id);
}

function orderedModelIds(
  models: readonly AgentModel[],
  order: readonly string[],
): string[] {
  const available = new Set(modelIds(models));
  const result: string[] = [];
  for (const modelId of order) {
    if (available.has(modelId) && !result.includes(modelId)) {
      result.push(modelId);
    }
  }
  for (const modelId of modelIds(models)) {
    if (!result.includes(modelId)) result.push(modelId);
  }
  return result;
}

function automaticModelIds(models: readonly AgentModel[]): string[] {
  return [...models]
    .sort(
      (left, right) =>
        modelNameCollator.compare(left.name, right.name) ||
        modelNameCollator.compare(left.id, right.id),
    )
    .map((model) => model.id);
}

function normalizeModelOrder(
  models: readonly AgentModel[],
  persisted?: AgentModelOrder,
): AgentModelOrder {
  return {
    mode: persisted?.mode === "automatic" ? "automatic" : "manual",
    manual: orderedModelIds(models, persisted?.manual ?? []),
    automatic: automaticModelIds(models),
  };
}

function normalizeCatalogModelOrders(
  next: AgentModelCatalog,
): AgentModelCatalog {
  const existing = next.modelOrderByProvider ?? {};
  const modelOrderByProvider: Record<string, AgentModelOrder> = {};
  for (const provider of next.providers) {
    const models = next.models.filter(
      (model) => modelProviderId(model) === provider.id,
    );
    modelOrderByProvider[provider.id] = normalizeModelOrder(
      models,
      existing[provider.id],
    );
  }
  return { ...next, modelOrderByProvider };
}

export function ModelAccessPanel(props: ModelAccessPanelProps) {
  const { t } = useI18n();
  const [catalog, setCatalog] = createSignal<AgentModelCatalog>(emptyCatalog);
  const [expandedProviderIds, setExpandedProviderIds] = createSignal<string[]>(
    [],
  );
  const [modelQueries, setModelQueries] = createSignal<Record<string, string>>(
    {},
  );
  const [apiKeys, setApiKeys] = createSignal<Record<string, string>>({});
  const [busy, setBusy] = createSignal(false);
  const [feedback, setFeedback] = createSignal<string>();
  const [catalogLoaded, setCatalogLoaded] = createSignal(false);
  const [addProviderOpen, setAddProviderOpen] = createSignal(false);
  const [providerDialogOpen, setProviderDialogOpen] = createSignal(false);
  const [modelDialogOpen, setModelDialogOpen] = createSignal(false);
  const [editingProvider, setEditingProvider] = createSignal<AgentProvider>();
  const [editingModel, setEditingModel] = createSignal<AgentModel>();
  const [editingModelProviderId, setEditingModelProviderId] =
    createSignal<string>();
  const [draggedProviderId, setDraggedProviderId] = createSignal<string>();
  const [dragOriginProviderIds, setDragOriginProviderIds] = createSignal<
    string[]
  >([]);
  const [dropIndicator, setDropIndicator] = createSignal<{
    providerId: string;
    position: "before" | "after";
  }>();
  const [draggedModel, setDraggedModel] = createSignal<{
    providerId: string;
    modelId: string;
  }>();
  const [dragOriginModelOrder, setDragOriginModelOrder] =
    createSignal<AgentModelOrder>();
  const [modelDropIndicator, setModelDropIndicator] = createSignal<{
    providerId: string;
    modelId: string;
    position: "before" | "after";
  }>();
  const apiKeySaveTimers = new Map<string, number>();
  const apiKeySaveVersions = new Map<string, number>();
  let dragPreview: HTMLDivElement | undefined;
  let dragDropHandled = false;
  let modelDragDropHandled = false;

  createEffect(() => {
    props.onFeedback?.(feedback());
  });

  const applyCatalog = (next: AgentModelCatalog) => {
    const normalized = normalizeCatalogModelOrders(next);
    setCatalog(normalized);
    props.onCatalogChange?.(normalized);
    const providerIds = new Set(
      normalized.providers.map((provider) => provider.id),
    );
    setExpandedProviderIds((current) =>
      current.filter((providerId) => providerIds.has(providerId)),
    );
  };

  const setExpanded = (providerId: string, expanded: boolean) => {
    setExpandedProviderIds((current) => {
      if (expanded) {
        return current.includes(providerId)
          ? current
          : [...current, providerId];
      }
      return current.filter((id) => id !== providerId);
    });
  };

  const reload = async (providerId?: string, message?: string) => {
    if (!props.agentBridge?.getModelCatalog) {
      setFeedback(t("modelAccess.noHost"));
      setCatalogLoaded(true);
      return;
    }
    setBusy(true);
    setFeedback(undefined);
    try {
      applyCatalog(await props.agentBridge.getModelCatalog(providerId));
      if (message) setFeedback(message);
    } catch (error: unknown) {
      setFeedback(
        error instanceof Error
          ? t("modelAccess.refreshFailed", { error: error.message })
          : t("modelAccess.catalogUnavailable"),
      );
    } finally {
      setBusy(false);
      setCatalogLoaded(true);
    }
  };

  const addBuiltinProvider = async (providerId: string) => {
    if (!props.agentBridge?.addBuiltinProvider) {
      setFeedback(t("modelAccess.noHost"));
      return;
    }
    const preset = catalog().providerPresets.find(
      (candidate) => candidate.id === providerId,
    );
    setBusy(true);
    setFeedback(undefined);
    try {
      const next = await props.agentBridge.addBuiltinProvider(providerId);
      applyCatalog(next);
      setExpanded(providerId, true);
      setAddProviderOpen(false);
      setFeedback(
        t("modelAccess.providerAdded", { name: preset?.name ?? providerId }),
      );
    } catch (error: unknown) {
      setFeedback(
        error instanceof Error
          ? error.message
          : t("modelAccess.providerAddFailed"),
      );
    } finally {
      setBusy(false);
    }
  };

  const saveApiKey = async (providerId: string, value: string) => {
    const provider = catalog().providers.find(
      (candidate) => candidate.id === providerId,
    );
    if (!provider || !value || !props.agentBridge?.setProviderApiKey) return;
    const saveVersion = apiKeySaveVersions.get(providerId) ?? 0;
    setBusy(true);
    try {
      applyCatalog(
        await props.agentBridge.setProviderApiKey({
          providerId,
          apiKey: value,
        }),
      );
      if (
        saveVersion === (apiKeySaveVersions.get(providerId) ?? 0) &&
        apiKeys()[providerId] === value
      ) {
        setApiKeys((current) => {
          const next = { ...current };
          delete next[providerId];
          return next;
        });
        setFeedback(t("modelAccess.apiKeySaved", { name: provider.name }));
      }
    } catch (error: unknown) {
      if (saveVersion === (apiKeySaveVersions.get(providerId) ?? 0)) {
        setFeedback(
          error instanceof Error
            ? error.message
            : t("modelAccess.apiKeySaveFailed"),
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const scheduleApiKeySave = (providerId: string, value: string) => {
    setApiKeys((current) => ({ ...current, [providerId]: value }));
    const timer = apiKeySaveTimers.get(providerId);
    if (timer !== undefined) window.clearTimeout(timer);
    apiKeySaveTimers.delete(providerId);
    apiKeySaveVersions.set(
      providerId,
      (apiKeySaveVersions.get(providerId) ?? 0) + 1,
    );
    if (!value) return;
    const nextTimer = window.setTimeout(() => {
      apiKeySaveTimers.delete(providerId);
      void saveApiKey(providerId, value);
    }, 400);
    apiKeySaveTimers.set(providerId, nextTimer);
  };

  onCleanup(() => {
    for (const timer of apiKeySaveTimers.values()) window.clearTimeout(timer);
    dragPreview?.remove();
  });

  const login = async (provider: AgentProvider) => {
    if (!props.agentBridge?.loginProvider) return;
    setBusy(true);
    setFeedback(t("modelAccess.oauthInProgress"));
    try {
      applyCatalog(await props.agentBridge.loginProvider(provider.id));
      setFeedback(t("modelAccess.oauthCompleted", { name: provider.name }));
    } catch (error: unknown) {
      setFeedback(
        error instanceof Error ? error.message : t("modelAccess.oauthFailed"),
      );
    } finally {
      setBusy(false);
    }
  };

  const logout = async (provider: AgentProvider) => {
    if (!props.agentBridge?.logoutProvider) return;
    setBusy(true);
    try {
      applyCatalog(await props.agentBridge.logoutProvider(provider.id));
      setFeedback(t("modelAccess.credentialsRemoved", { name: provider.name }));
    } catch (error: unknown) {
      setFeedback(
        error instanceof Error
          ? error.message
          : t("modelAccess.credentialsRemoveFailed"),
      );
    } finally {
      setBusy(false);
    }
  };

  const toggleProvider = async (provider: AgentProvider) => {
    if (!props.agentBridge?.setProviderEnabled) return;
    setBusy(true);
    try {
      applyCatalog(
        await props.agentBridge.setProviderEnabled({
          providerId: provider.id,
          enabled: !provider.enabled,
        }),
      );
    } catch (error: unknown) {
      setFeedback(
        error instanceof Error
          ? error.message
          : t("modelAccess.providerSaveFailed"),
      );
    } finally {
      setBusy(false);
    }
  };

  const toggleModel = async (model: AgentModel, providerId: string) => {
    if (!props.agentBridge?.setModelEnabled) return;
    setBusy(true);
    try {
      applyCatalog(
        await props.agentBridge.setModelEnabled({
          providerId,
          modelId: model.id,
          enabled: !model.enabled,
        }),
      );
    } catch (error: unknown) {
      setFeedback(
        error instanceof Error
          ? error.message
          : t("modelAccess.modelUpdateFailed"),
      );
    } finally {
      setBusy(false);
    }
  };

  const saveProvider = async (
    input: Parameters<NonNullable<AgentBridge["saveCustomProvider"]>>[0],
    apiKey?: string,
  ) => {
    if (!props.agentBridge?.saveCustomProvider) return;
    setBusy(true);
    try {
      let next = await props.agentBridge.saveCustomProvider(input);
      const saved = next.providers.find(
        (provider) =>
          provider.id === input.providerId || provider.name === input.name,
      );
      if (apiKey && saved && props.agentBridge.setProviderApiKey) {
        next = await props.agentBridge.setProviderApiKey({
          providerId: saved.id,
          apiKey,
        });
      }
      applyCatalog(next);
      setProviderDialogOpen(false);
      setEditingProvider(undefined);
      const savedProvider = next.providers.find(
        (provider) =>
          provider.id === input.providerId || provider.name === input.name,
      );
      if (savedProvider) setExpanded(savedProvider.id, true);
      setFeedback(t("modelAccess.providerSaved", { name: input.name }));
    } catch (error: unknown) {
      setFeedback(
        error instanceof Error
          ? error.message
          : t("modelAccess.providerSaveFailed"),
      );
    } finally {
      setBusy(false);
    }
  };

  const revealProviderApiKey = async (providerId: string) => {
    if (!props.agentBridge?.getProviderApiKey) {
      throw new Error(t("modelAccess.apiKeyRevealUnavailable"));
    }
    return props.agentBridge.getProviderApiKey(providerId);
  };

  const revealProviderApiKeyLength = async (providerId: string) => {
    if (!props.agentBridge?.getProviderApiKeyLength) {
      throw new Error(t("modelAccess.apiKeyRevealUnavailable"));
    }
    return props.agentBridge.getProviderApiKeyLength(providerId);
  };

  const deleteProvider = async (provider: AgentProvider) => {
    if (!props.agentBridge?.deleteCustomProvider) return;
    if (
      !window.confirm(
        t("modelAccess.confirmDeleteProvider", { name: provider.name }),
      )
    )
      return;
    setBusy(true);
    try {
      applyCatalog(await props.agentBridge.deleteCustomProvider(provider.id));
      setFeedback(t("modelAccess.providerDeleted"));
    } catch (error: unknown) {
      setFeedback(
        error instanceof Error
          ? error.message
          : t("modelAccess.providerUpdateFailed"),
      );
    } finally {
      setBusy(false);
    }
  };

  const saveModel = async (
    input: Parameters<NonNullable<AgentBridge["saveModel"]>>[0],
    providerId: string,
  ) => {
    if (!props.agentBridge?.saveModel) return;
    setBusy(true);
    try {
      applyCatalog(
        await props.agentBridge.saveModel({
          ...input,
          providerId,
        }),
      );
      setModelDialogOpen(false);
      setEditingModel(undefined);
      setEditingModelProviderId(undefined);
      setFeedback(t("modelAccess.modelSaved", { name: input.modelId }));
    } catch (error: unknown) {
      setFeedback(
        error instanceof Error
          ? error.message
          : t("modelAccess.modelSaveFailed"),
      );
    } finally {
      setBusy(false);
    }
  };

  const deleteModel = async (model: AgentModel, providerId: string) => {
    if (!props.agentBridge?.deleteModel) return;
    const label = model.alias || model.name;
    if (!window.confirm(t("modelAccess.confirmDeleteModel", { name: label })))
      return;
    setBusy(true);
    try {
      applyCatalog(
        await props.agentBridge.deleteModel({
          providerId,
          modelId: model.id,
        }),
      );
      setFeedback(t("modelAccess.modelDeleted", { name: label }));
    } catch (error: unknown) {
      setFeedback(
        error instanceof Error
          ? error.message
          : t("modelAccess.modelDeleteFailed"),
      );
    } finally {
      setBusy(false);
    }
  };

  const updateCatalogModelOrder = (
    providerId: string,
    modelOrder: AgentModelOrder,
  ) => {
    const next = {
      ...catalog(),
      modelOrderByProvider: {
        ...(catalog().modelOrderByProvider ?? {}),
        [providerId]: modelOrder,
      },
    };
    setCatalog(next);
    props.onCatalogChange?.(next);
  };

  const persistModelOrder = async (
    providerId: string,
    modelOrder: AgentModelOrder,
    rollbackOrder: AgentModelOrder,
  ) => {
    if (!props.agentBridge?.setModelOrder) {
      updateCatalogModelOrder(providerId, rollbackOrder);
      setFeedback(t("modelAccess.noHost"));
      return;
    }
    setBusy(true);
    try {
      applyCatalog(
        await props.agentBridge.setModelOrder({
          providerId,
          mode: modelOrder.mode,
          manual: [...modelOrder.manual],
          automatic: [...modelOrder.automatic],
        }),
      );
    } catch (error: unknown) {
      updateCatalogModelOrder(providerId, rollbackOrder);
      setFeedback(
        error instanceof Error
          ? error.message
          : t("modelAccess.modelOrderFailed"),
      );
    } finally {
      setBusy(false);
    }
  };

  const changeModelOrderMode = (
    providerId: string,
    mode: AgentModelOrderMode,
  ) => {
    const current = catalog().modelOrderByProvider?.[providerId];
    if (!current || current.mode === mode) return;
    const next = { ...current, mode };
    updateCatalogModelOrder(providerId, next);
    void persistModelOrder(providerId, next, current);
  };

  const setProviderOrder = async (
    providerIds: string[],
    rollbackOrder?: string[],
  ) => {
    if (!props.agentBridge?.setProviderOrder) {
      if (rollbackOrder) reorderCatalogProviders(rollbackOrder);
      setFeedback(t("modelAccess.noHost"));
      return;
    }
    setBusy(true);
    try {
      applyCatalog(await props.agentBridge.setProviderOrder(providerIds));
    } catch (error: unknown) {
      setFeedback(
        error instanceof Error
          ? error.message
          : t("modelAccess.providerOrderFailed"),
      );
      if (rollbackOrder) reorderCatalogProviders(rollbackOrder);
    } finally {
      setBusy(false);
    }
  };

  const reorderCatalogProviders = (providerIds: string[]) => {
    const current = catalog();
    const providerById = new Map(
      current.providers.map((provider) => [provider.id, provider]),
    );
    const providers = providerIds
      .map((providerId) => providerById.get(providerId))
      .filter((provider): provider is AgentProvider => Boolean(provider));
    if (providers.length !== current.providers.length) return;

    const providerPositions = new Map(
      providers.map((provider, index) => [provider.id, index]),
    );
    const availableModels = [...current.availableModels].sort(
      (left, right) =>
        (providerPositions.get(left.providerId ?? left.provider ?? "") ?? 0) -
        (providerPositions.get(right.providerId ?? right.provider ?? "") ?? 0),
    );
    const next = { ...current, providers, availableModels };
    setCatalog(next);
    props.onCatalogChange?.(next);
  };

  const reorderProvider = (providerId: string, direction: -1 | 1) => {
    const providerIds = catalog().providers.map((provider) => provider.id);
    const index = providerIds.indexOf(providerId);
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= providerIds.length) return;
    [providerIds[index], providerIds[nextIndex]] = [
      providerIds[nextIndex],
      providerIds[index],
    ];
    void setProviderOrder(providerIds);
  };

  const handleProviderDragStart = (providerId: string, event: DragEvent) => {
    const provider = catalog().providers.find(
      (candidate) => candidate.id === providerId,
    );
    setDragOriginProviderIds(
      catalog().providers.map((candidate) => candidate.id),
    );
    dragDropHandled = false;
    setDraggedProviderId(providerId);
    setDropIndicator(undefined);
    event.dataTransfer?.setData("text/plain", providerId);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
    if (dragPreview && provider) {
      dragPreview.textContent = provider.alias || provider.name;
      event.dataTransfer?.setDragImage(dragPreview, 18, 18);
    }
  };

  const providerIdFromDrag = (event: DragEvent) =>
    event.dataTransfer?.getData?.("text/plain") || draggedProviderId();

  const handleProviderDragOver = (
    targetProviderId: string,
    event: DragEvent,
  ) => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    const sourceProviderId = providerIdFromDrag(event);
    if (!sourceProviderId) return;

    const target = event.currentTarget as HTMLElement;
    const bounds = target.getBoundingClientRect();
    const position =
      event.clientY < bounds.top + bounds.height / 2 ? "before" : "after";
    setDropIndicator({ providerId: targetProviderId, position });

    if (sourceProviderId === targetProviderId) return;
    const providerIds = catalog().providers.map((provider) => provider.id);
    const sourceIndex = providerIds.indexOf(sourceProviderId);
    const targetIndex = providerIds.indexOf(targetProviderId);
    if (sourceIndex < 0 || targetIndex < 0) return;
    providerIds.splice(sourceIndex, 1);
    const insertionIndex =
      targetIndex -
      (sourceIndex < targetIndex ? 1 : 0) +
      (position === "after" ? 1 : 0);
    providerIds.splice(insertionIndex, 0, sourceProviderId);
    reorderCatalogProviders(providerIds);
  };

  const handleProviderDragOverEnd = (event: DragEvent) => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    const sourceProviderId = providerIdFromDrag(event);
    const lastProviderId = catalog().providers.at(-1)?.id;
    if (!sourceProviderId || !lastProviderId) return;
    setDropIndicator({ providerId: lastProviderId, position: "after" });
    if (sourceProviderId === lastProviderId) return;

    const providerIds = catalog().providers.map((provider) => provider.id);
    const sourceIndex = providerIds.indexOf(sourceProviderId);
    if (sourceIndex < 0) return;
    providerIds.splice(sourceIndex, 1);
    providerIds.push(sourceProviderId);
    reorderCatalogProviders(providerIds);
  };

  const persistDraggedOrder = () => {
    const providerIds = catalog().providers.map((provider) => provider.id);
    if (
      providerIds.length === dragOriginProviderIds().length &&
      providerIds.every(
        (providerId, index) => providerId === dragOriginProviderIds()[index],
      )
    )
      return;
    void setProviderOrder(providerIds, dragOriginProviderIds());
  };

  const handleProviderDrop = (event: DragEvent) => {
    event.preventDefault();
    if (!providerIdFromDrag(event)) return;
    dragDropHandled = true;
    persistDraggedOrder();
    setDropIndicator(undefined);
  };

  const handleProviderDragEnd = () => {
    const currentProviderIds = catalog().providers.map(
      (provider) => provider.id,
    );
    const originProviderIds = dragOriginProviderIds();
    if (
      !dragDropHandled &&
      originProviderIds.length > 0 &&
      currentProviderIds.length === originProviderIds.length &&
      currentProviderIds.some(
        (providerId, index) => providerId !== originProviderIds[index],
      )
    ) {
      reorderCatalogProviders(originProviderIds);
    }
    setDraggedProviderId(undefined);
    setDragOriginProviderIds([]);
    setDropIndicator(undefined);
    dragDropHandled = false;
  };

  const modelsForProvider = (providerId: string) => {
    const normalized = (modelQueries()[providerId] ?? "").trim().toLowerCase();
    const providerModels = catalog().models.filter(
      (model) => modelProviderId(model) === providerId,
    );
    const order = catalog().modelOrderByProvider?.[providerId];
    const orderIds = order
      ? order.mode === "automatic"
        ? order.automatic
        : order.manual
      : modelIds(providerModels);
    const modelById = new Map(providerModels.map((model) => [model.id, model]));
    const orderedModels = orderedModelIds(providerModels, orderIds).map(
      (modelId) => modelById.get(modelId)!,
    );
    return orderedModels.filter(
      (model) =>
        !normalized ||
        `${model.name} ${model.alias} ${model.id}`
          .toLowerCase()
          .includes(normalized),
    );
  };

  const handleModelDragStart = (
    providerId: string,
    model: AgentModel,
    event: DragEvent,
  ) => {
    const order = catalog().modelOrderByProvider?.[providerId];
    if (!order || order.mode !== "manual" || busy()) return;
    modelDragDropHandled = false;
    setDraggedModel({ providerId, modelId: model.id });
    setDragOriginModelOrder({
      mode: order.mode,
      manual: [...order.manual],
      automatic: [...order.automatic],
    });
    setModelDropIndicator(undefined);
    event.dataTransfer?.setData(
      "text/plain",
      JSON.stringify({ providerId, modelId: model.id }),
    );
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
    if (dragPreview) {
      dragPreview.textContent = model.alias || model.name;
      event.dataTransfer?.setDragImage(dragPreview, 18, 18);
    }
  };

  const handleModelDragOver = (
    providerId: string,
    targetModelId: string,
    event: DragEvent,
  ) => {
    const source = draggedModel();
    const order = catalog().modelOrderByProvider?.[providerId];
    if (
      !source ||
      source.providerId !== providerId ||
      !order ||
      order.mode !== "manual"
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";

    const target = event.currentTarget as HTMLElement;
    const bounds = target.getBoundingClientRect();
    const position =
      event.clientY < bounds.top + bounds.height / 2 ? "before" : "after";
    setModelDropIndicator({ providerId, modelId: targetModelId, position });
    if (source.modelId === targetModelId) return;

    const modelIdsInOrder = [...order.manual];
    const sourceIndex = modelIdsInOrder.indexOf(source.modelId);
    const targetIndex = modelIdsInOrder.indexOf(targetModelId);
    if (sourceIndex < 0 || targetIndex < 0) return;
    modelIdsInOrder.splice(sourceIndex, 1);
    const insertionIndex =
      targetIndex -
      (sourceIndex < targetIndex ? 1 : 0) +
      (position === "after" ? 1 : 0);
    modelIdsInOrder.splice(insertionIndex, 0, source.modelId);
    if (
      modelIdsInOrder.every((modelId, index) => modelId === order.manual[index])
    )
      return;
    updateCatalogModelOrder(providerId, {
      ...order,
      manual: modelIdsInOrder,
    });
  };

  const persistDraggedModelOrder = () => {
    const source = draggedModel();
    const origin = dragOriginModelOrder();
    const current = source
      ? catalog().modelOrderByProvider?.[source.providerId]
      : undefined;
    if (!source || !origin || !current) return;
    if (
      current.manual.length === origin.manual.length &&
      current.manual.every((modelId, index) => modelId === origin.manual[index])
    )
      return;
    void persistModelOrder(source.providerId, current, origin);
  };

  const handleModelDrop = (event: DragEvent) => {
    if (!draggedModel()) return;
    event.preventDefault();
    event.stopPropagation();
    modelDragDropHandled = true;
    persistDraggedModelOrder();
    setModelDropIndicator(undefined);
  };

  const handleModelDragEnd = () => {
    const source = draggedModel();
    const origin = dragOriginModelOrder();
    const current = source
      ? catalog().modelOrderByProvider?.[source.providerId]
      : undefined;
    if (
      !modelDragDropHandled &&
      source &&
      origin &&
      current &&
      current.manual.some((modelId, index) => modelId !== origin.manual[index])
    ) {
      updateCatalogModelOrder(source.providerId, origin);
    }
    setDraggedModel(undefined);
    setDragOriginModelOrder(undefined);
    setModelDropIndicator(undefined);
    modelDragDropHandled = false;
  };

  const reorderModel = (
    providerId: string,
    modelId: string,
    direction: -1 | 1,
  ) => {
    const order = catalog().modelOrderByProvider?.[providerId];
    if (!order || order.mode !== "manual") return;
    const currentIndex = order.manual.indexOf(modelId);
    const nextIndex = currentIndex + direction;
    if (currentIndex < 0 || nextIndex < 0 || nextIndex >= order.manual.length) {
      return;
    }
    const manual = [...order.manual];
    [manual[currentIndex], manual[nextIndex]] = [
      manual[nextIndex],
      manual[currentIndex],
    ];
    const next = { ...order, manual };
    updateCatalogModelOrder(providerId, next);
    void persistModelOrder(providerId, next, order);
  };

  const closeProviderDialog = () => {
    setProviderDialogOpen(false);
    setEditingProvider(undefined);
  };

  const closeModelDialog = () => {
    setModelDialogOpen(false);
    setEditingModel(undefined);
    setEditingModelProviderId(undefined);
  };

  onMount(() => {
    dragPreview = document.createElement("div");
    dragPreview.className = "model-access__drag-preview";
    document.body.append(dragPreview);
    void reload();
  });

  return (
    <section aria-label={t("modelAccess.aria")} class="model-access">
      <div class="model-access__intro">
        <div>
          <h2>{t("modelAccess.title")}</h2>
          <p>{t("settings.modelSubtitle")}</p>
        </div>
      </div>

      <Show
        when={catalogLoaded()}
        fallback={
          <p class="model-access__empty" role="status">
            {t("modelAccess.loadingProviders")}
          </p>
        }
      >
        <div
          aria-label={t("modelAccess.providerList")}
          class="model-access__provider-list"
          role="list"
        >
          <For each={catalog().providers}>
            {(provider) => {
              return (
                <ProviderCard
                  provider={provider}
                  models={modelsForProvider(provider.id)}
                  expanded={expandedProviderIds().includes(provider.id)}
                  busy={busy()}
                  apiKey={apiKeys()[provider.id] ?? ""}
                  modelQuery={modelQueries()[provider.id] ?? ""}
                  onToggleExpanded={() =>
                    setExpanded(
                      provider.id,
                      !expandedProviderIds().includes(provider.id),
                    )
                  }
                  onToggleProvider={() => void toggleProvider(provider)}
                  onToggleModel={(model) =>
                    void toggleModel(model, provider.id)
                  }
                  onLogin={() => void login(provider)}
                  onLogout={() => void logout(provider)}
                  onEditProvider={() => {
                    setEditingProvider(provider);
                    setProviderDialogOpen(true);
                  }}
                  onDeleteProvider={() => void deleteProvider(provider)}
                  onEditModel={(model) => {
                    setEditingModel(model);
                    setEditingModelProviderId(provider.id);
                    setModelDialogOpen(true);
                  }}
                  onDeleteModel={(model) =>
                    void deleteModel(model, provider.id)
                  }
                  onAddModel={() => {
                    setEditingModel(undefined);
                    setEditingModelProviderId(provider.id);
                    setModelDialogOpen(true);
                  }}
                  onApiKeyInput={(value) =>
                    scheduleApiKeySave(provider.id, value)
                  }
                  onModelQueryInput={(value) =>
                    setModelQueries((current) => ({
                      ...current,
                      [provider.id]: value,
                    }))
                  }
                  modelOrderMode={
                    catalog().modelOrderByProvider?.[provider.id]?.mode ??
                    "manual"
                  }
                  onModelOrderModeChange={(mode) =>
                    changeModelOrderMode(provider.id, mode)
                  }
                  onKeyboardModelReorder={(modelId, direction) =>
                    reorderModel(provider.id, modelId, direction)
                  }
                  onModelDragStart={(model, event) =>
                    handleModelDragStart(provider.id, model, event)
                  }
                  onModelDragEnd={handleModelDragEnd}
                  onModelDragOver={(modelId, event) =>
                    handleModelDragOver(provider.id, modelId, event)
                  }
                  onModelDrop={handleModelDrop}
                  modelDraggingId={
                    draggedModel()?.providerId === provider.id
                      ? draggedModel()?.modelId
                      : undefined
                  }
                  modelDropPosition={
                    modelDropIndicator()?.providerId === provider.id
                      ? modelDropIndicator()
                      : undefined
                  }
                  onKeyboardReorder={(direction) =>
                    reorderProvider(provider.id, direction)
                  }
                  onDragStart={(event) =>
                    handleProviderDragStart(provider.id, event)
                  }
                  onDragEnd={handleProviderDragEnd}
                  onDragOver={(event) =>
                    handleProviderDragOver(provider.id, event)
                  }
                  onDrop={handleProviderDrop}
                  dragging={draggedProviderId() === provider.id}
                  dropPosition={
                    dropIndicator()?.providerId === provider.id
                      ? dropIndicator()?.position
                      : undefined
                  }
                />
              );
            }}
          </For>

          <article
            class="model-access__add-card"
            role="listitem"
            onDragOver={handleProviderDragOverEnd}
            onDrop={handleProviderDrop}
          >
            <Show
              when={addProviderOpen()}
              fallback={
                <button
                  aria-label={t("modelAccess.addProvider")}
                  class="model-access__add-card-trigger"
                  type="button"
                  onClick={() => setAddProviderOpen(true)}
                >
                  <span
                    aria-hidden="true"
                    class="model-access__add-card-icon model-access__icon-tile"
                  >
                    <Icon name="plus" size={18} />
                  </span>
                  <span>
                    <Show when={catalog().providers.length === 0}>
                      <strong>{t("modelAccess.emptyTitle")}</strong>
                    </Show>
                    <strong>{t("modelAccess.addProvider")}</strong>
                    <small>
                      {catalog().providers.length === 0
                        ? t("modelAccess.emptyDescription")
                        : t("modelAccess.addProviderDescription")}
                    </small>
                  </span>
                </button>
              }
            >
              <div class="model-access__add-card-content">
                <div>
                  <p class="model-access__detail-eyebrow">
                    {t("modelAccess.addProvider")}
                  </p>
                  <h3>{t("modelAccess.addProviderTypeTitle")}</h3>
                  <p>{t("modelAccess.addProviderTypeDescription")}</p>
                </div>
                <div class="model-access__provider-type-list">
                  <For each={catalog().providerPresets}>
                    {(preset) => (
                      <button
                        aria-label={preset.name}
                        class="model-access__provider-type"
                        disabled={busy()}
                        type="button"
                        onClick={() => void addBuiltinProvider(preset.id)}
                      >
                        <strong>{preset.name}</strong>
                      </button>
                    )}
                  </For>
                  <button
                    class="model-access__provider-type model-access__provider-type--custom"
                    disabled={busy()}
                    type="button"
                    onClick={() => {
                      setAddProviderOpen(false);
                      setEditingProvider(undefined);
                      setProviderDialogOpen(true);
                    }}
                  >
                    <strong>{t("modelAccess.addCustomProvider")}</strong>
                  </button>
                </div>
                <button
                  class="settings-action settings-action--link model-access__add-card-cancel"
                  type="button"
                  onClick={() => setAddProviderOpen(false)}
                >
                  {t("modelAccess.cancelAddProvider")}
                </button>
              </div>
            </Show>
          </article>
        </div>
      </Show>

      <Show when={providerDialogOpen()}>
        <ProviderConfigDialog
          apiKey={
            editingProvider()
              ? (apiKeys()[editingProvider()!.id] ?? "")
              : undefined
          }
          provider={editingProvider()}
          onClose={closeProviderDialog}
          onRevealApiKeyLength={() =>
            revealProviderApiKeyLength(editingProvider()!.id)
          }
          onRevealApiKey={() => revealProviderApiKey(editingProvider()!.id)}
          onSave={(input, apiKey) => void saveProvider(input, apiKey)}
        />
      </Show>
      <Show when={modelDialogOpen() && editingModelProviderId()}>
        <ModelConfigDialog
          model={editingModel()}
          providerId={editingModelProviderId()!}
          onClose={closeModelDialog}
          onSave={(input) => void saveModel(input, editingModelProviderId()!)}
        />
      </Show>
    </section>
  );
}
