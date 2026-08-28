import { describe, expect, it } from "vitest";
import {
  canSubmitSession,
  createSessionTitle,
  createSessionRecord,
} from "../src/ui/features/home/task-state";

describe("Home session creation", () => {
  it("only enables submission when a folder and a non-empty prompt exist", () => {
    expect(canSubmitSession(null, "Build a landing page")).toBe(false);
    expect(canSubmitSession("/Users/me/project", "   ")).toBe(false);
    expect(canSubmitSession("/Users/me/project", "Build a landing page")).toBe(
      true,
    );
  });

  it("uses the first meaningful line as the session title", () => {
    expect(
      createSessionTitle("  Build a landing page\nwith a green button  "),
    ).toBe("Build a landing page");
  });

  it("creates a recent session record from the selected folder and prompt", () => {
    const session = createSessionRecord(
      "/Users/me/kiss-worker",
      "Polish the home experience",
      () => "session-1",
    );

    expect(session).toEqual({
      id: "session-1",
      title: "Polish the home experience",
      prompt: "Polish the home experience",
      folderPath: "/Users/me/kiss-worker",
      status: "recent",
    });
  });
});
