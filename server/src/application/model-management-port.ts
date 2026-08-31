import type {
  AgentModelCatalog,
  ApiFormat,
  ModelInput,
  ThinkingLevel,
} from "@kiss-worker/protocol";

export interface ProviderAuthPrompt {
  type: string;
  message: string;
  placeholder?: string;
  options?: Array<{ value: string; label: string }>;
}

export interface CustomProviderConfigInput {
  providerId?: string;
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
  input?: ModelInput[];
  contextWindow?: number;
  maxTokens?: number;
  enabled?: boolean;
}

export interface ModelManagementPort {
  catalog(): Promise<AgentModelCatalog>;
  refresh(providerId?: string): Promise<AgentModelCatalog>;
  setProviderApiKey(
    providerId: string,
    apiKey: string,
  ): Promise<AgentModelCatalog>;
  getProviderApiKey(providerId: string): Promise<string | undefined>;
  getProviderApiKeyLength(providerId: string): Promise<number | undefined>;
  loginProvider(
    providerId: string,
    onPrompt: (promptValue: ProviderAuthPrompt) => Promise<string>,
    onNotify: (event: unknown) => void,
  ): Promise<AgentModelCatalog>;
  logoutProvider(providerId: string): Promise<AgentModelCatalog>;
  addBuiltinProvider(providerId: string): Promise<AgentModelCatalog>;
  deleteBuiltinProvider(providerId: string): Promise<AgentModelCatalog>;
  setProviderOrder(providerIds: readonly string[]): Promise<AgentModelCatalog>;
  setModelOrder(
    providerId: string,
    mode: "manual" | "automatic",
    manual: readonly string[],
    automatic: readonly string[],
  ): Promise<AgentModelCatalog>;
  saveCustomProvider(
    input: CustomProviderConfigInput,
  ): Promise<AgentModelCatalog>;
  deleteCustomProvider(providerId: string): Promise<AgentModelCatalog>;
  setProviderEnabled(
    providerId: string,
    enabled: boolean,
  ): Promise<AgentModelCatalog>;
  saveModel(config: ModelConfigInput): Promise<AgentModelCatalog>;
  deleteModel(providerId: string, modelId: string): Promise<AgentModelCatalog>;
  setModelEnabled(
    providerId: string,
    modelId: string,
    enabled: boolean,
  ): Promise<AgentModelCatalog>;
}
