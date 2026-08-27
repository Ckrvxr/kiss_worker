import { fireEvent, screen, waitFor } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { vi } from "vitest";
import { HomeView } from "../src/ui/features/home/HomeView";

describe("HomeView", () => {
  it("guides a user from choosing a folder to creating a task", async () => {
    const onTaskCreated = vi.fn();
    const picker = {
      pick: vi.fn().mockResolvedValue("/Users/me/kiss-worker"),
    };

    render(() => <HomeView picker={picker} onTaskCreated={onTaskCreated} />);

    expect(
      screen.getByRole("heading", { name: "下午好，准备开始吗？" }),
    ).toBeTruthy();
    const sendButton = screen.getByRole("button", { name: "Send task" });
    expect(sendButton.hasAttribute("disabled")).toBe(true);

    await fireEvent.click(
      screen.getByRole("button", { name: "Choose project folder" }),
    );
    await waitFor(() => expect(screen.getByText("kiss-worker")).toBeTruthy());

    const prompt = screen.getByRole("textbox", { name: "Task prompt" });
    await fireEvent.input(prompt, {
      target: { value: "Polish the home experience" },
    });
    expect(sendButton.hasAttribute("disabled")).toBe(false);

    await fireEvent.click(sendButton);

    expect(onTaskCreated).toHaveBeenCalledWith({
      id: expect.any(String),
      title: "Polish the home experience",
      folderPath: "/Users/me/kiss-worker",
      status: "recent",
    });
  });

  it("keeps secondary shortcut buttons out of the Home focus path", () => {
    render(() => (
      <HomeView picker={{ pick: vi.fn() }} onTaskCreated={vi.fn()} />
    ));

    expect(
      screen.queryByRole("button", { name: "Build a feature" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Plan a research sprint" }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Shape an idea" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Tidy things up" })).toBeNull();
  });
});
