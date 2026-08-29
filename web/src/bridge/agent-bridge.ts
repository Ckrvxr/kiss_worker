import type { AgentBridge } from "./agent-contract";
import { NetworkAgentClient } from "../client/network-client";

export type RuntimeAgentBridge = AgentBridge & {
  pickProjectDirectory?: () => Promise<string | null>;
};

export async function createRuntimeAgentBridge(
  baseUrl?: string,
): Promise<RuntimeAgentBridge> {
  const client = new NetworkAgentClient(baseUrl);
  await client.initialize();
  return client;
}
