import type { AgentClient } from "./agent-contract";
import { NetworkAgentClient } from "./network-client";

export type RuntimeAgentClient = AgentClient & {
  pickProjectDirectory?: () => Promise<string | null>;
};

export async function createRuntimeAgentClient(
  baseUrl?: string,
): Promise<RuntimeAgentClient> {
  const client = new NetworkAgentClient(baseUrl);
  await client.initialize();
  return client;
}
