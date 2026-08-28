import type { AgentSessionRecord } from "../../../bridge/agent-contract";

export type SessionRecord = AgentSessionRecord;

export function canSubmitSession(
  folderPath: string | null,
  prompt: string,
): boolean {
  return Boolean(folderPath && prompt.trim());
}

export function createSessionTitle(prompt: string): string {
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
