import type { AgentSessionRecord } from "../../../bridge/agent-contract";

export type SessionRecord = AgentSessionRecord;

export const DEFAULT_PROJECT_FOLDER = "/Users/ckrvxr/Documents/KissWorker";

export function canSubmitSession(
  folderPath: string | null,
  prompt: string,
): boolean {
  return Boolean(folderPath && prompt.trim());
}

export function createSessionTitle(prompt: unknown): string {
  if (typeof prompt !== "string") return "New session";
  const firstLine = prompt
    .split("\n")
    .map((line) => line.trim())
    .find(Boolean);

  return firstLine ?? "New session";
}

export function createSessionRecord(
  folderPath: string,
  prompt: string,
  createId: () => string = () => crypto.randomUUID(),
): SessionRecord {
  return {
    id: createId(),
    title: createSessionTitle(prompt),
    prompt,
    folderPath,
    status: "recent",
  };
}
