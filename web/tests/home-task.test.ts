import { describe, expect, it } from "vitest";
import {
  canSubmitTask,
  createTaskTitle,
  createTaskRecord,
} from "../src/ui/features/home/task-state";

describe("Home task creation", () => {
  it("only enables submission when a folder and a non-empty prompt exist", () => {
    expect(canSubmitTask(null, "Build a landing page")).toBe(false);
    expect(canSubmitTask("/Users/me/project", "   ")).toBe(false);
    expect(canSubmitTask("/Users/me/project", "Build a landing page")).toBe(
      true,
    );
  });

  it("uses the first meaningful line as the task title", () => {
    expect(
      createTaskTitle("  Build a landing page\nwith a green button  "),
    ).toBe("Build a landing page");
  });

  it("creates a recent task record from the selected folder and prompt", () => {
    const task = createTaskRecord(
      "/Users/me/kiss-worker",
      "Polish the home experience",
      () => "task-1",
    );

    expect(task).toEqual({
      id: "task-1",
      title: "Polish the home experience",
      prompt: "Polish the home experience",
      folderPath: "/Users/me/kiss-worker",
      status: "recent",
    });
  });
});
