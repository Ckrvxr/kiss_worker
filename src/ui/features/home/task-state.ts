import type { AgentTask } from "../../../bridge/agent-contract";

export type TaskRecord = AgentTask;

export function canSubmitTask(
  folderPath: string | null,
  prompt: string,
): boolean {
  return Boolean(folderPath && prompt.trim());
}

export function createTaskTitle(prompt: string): string {
  const firstLine = prompt
    .split("\n")
    .map((line) => line.trim())
    .find(Boolean);

  return firstLine ?? "New task";
}

export function createTaskRecord(
  folderPath: string,
  prompt: string,
  createId: () => string = () => crypto.randomUUID(),
): TaskRecord {
  return {
    id: createId(),
    title: createTaskTitle(prompt),
    prompt,
    folderPath,
    status: "recent",
  };
}
