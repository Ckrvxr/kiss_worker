import { fireEvent, screen, waitFor } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { vi } from "vitest";
import { TaskComposer } from "../src/ui/components/TaskComposer";

describe("TaskComposer", () => {
  it("submits a prompt together with the selected project folder", async () => {
    const onSubmit = vi.fn();
    const picker = {
      pick: vi.fn().mockResolvedValue("/Users/me/kiss-worker"),
    };

    render(() => <TaskComposer picker={picker} onSubmit={onSubmit} />);

    await fireEvent.click(
      screen.getByRole("button", { name: "Open project folder" }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", {
          name: "Selected project folder: kiss-worker",
        }),
      ).toBeTruthy(),
    );

    await fireEvent.input(
      screen.getByRole("textbox", { name: "Task prompt" }),
      {
        target: { value: "Polish the home experience" },
      },
    );
    await fireEvent.click(screen.getByRole("button", { name: "Send task" }));

    expect(onSubmit).toHaveBeenCalledWith({
      folderPath: "/Users/me/kiss-worker",
      prompt: "Polish the home experience",
    });
  });
});
