import { fireEvent, screen } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/ui/app/App";

describe("Kiss Worker app shell", () => {
  afterEach(() => {
    window.history.replaceState({}, "", "/");
  });

  it("moves a submitted task into the conversation and Recents", async () => {
    render(() => (
      <App
        folderPicker={{
          pick: async () => "/Users/me/kiss-worker",
        }}
      />
    ));

    await fireEvent.click(
      screen.getByRole("button", { name: "Open project folder" }),
    );
    await fireEvent.input(
      screen.getByRole("textbox", { name: "Task prompt" }),
      {
        target: { value: "Make the welcome screen friendlier" },
      },
    );
    await fireEvent.click(screen.getByRole("button", { name: "Send task" }));

    expect(
      screen.getByRole("heading", {
        name: "Make the welcome screen friendlier",
      }),
    ).toBeTruthy();
    expect(screen.getByRole("log", { name: "Conversation" })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Collapse execution process" }),
    ).toBeTruthy();
    expect(window.location.pathname).toMatch(/^\/conversation\//);
    expect(
      screen.getAllByText("Make the welcome screen friendlier").length,
    ).toBeGreaterThan(1);

    await fireEvent.input(
      screen.getByRole("textbox", { name: "Task prompt" }),
      { target: { value: "Add a friendly progress note" } },
    );
    await fireEvent.click(screen.getByRole("button", { name: "Send message" }));

    expect(screen.getAllByText("Add a friendly progress note").length).toBe(1);

    window.history.replaceState({}, "", "/");
    window.dispatchEvent(new PopStateEvent("popstate"));

    expect(window.location.pathname).toBe("/");
    expect(
      screen.getByRole("heading", { name: "下午好，准备开始吗？" }),
    ).toBeTruthy();
  });

  it("opens a seeded conversation from the sidebar and writes its route", async () => {
    render(() => <App />);

    await fireEvent.click(
      screen.getByRole("button", { name: "Polish the home experience" }),
    );

    expect(window.location.pathname).toBe(
      "/conversation/demo-polish-the-home-experience",
    );
    expect(
      screen.getByRole("heading", { name: "Polish the home experience" }),
    ).toBeTruthy();
  });

  it("renders a conversation when the app is opened at its route", () => {
    window.history.replaceState(
      {},
      "",
      "/conversation/demo-polish-the-home-experience",
    );

    render(() => <App />);

    expect(
      screen.getByRole("heading", { name: "Polish the home experience" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("heading", { name: "下午好，准备开始吗？" }),
    ).toBeNull();
  });
});
