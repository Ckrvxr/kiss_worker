import { fireEvent, screen } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { App } from "../src/ui/app/App";

describe("Kiss Worker app shell", () => {
  it("moves a submitted task into the workspace preview and Recents", async () => {
    render(() => (
      <App
        folderPicker={{
          pick: async () => "/Users/me/kiss-worker",
        }}
      />
    ));

    await fireEvent.click(
      screen.getByRole("button", { name: "Choose project folder" }),
    );
    await fireEvent.input(
      screen.getByRole("textbox", { name: "Task prompt" }),
      {
        target: { value: "Make the welcome screen friendlier" },
      },
    );
    await fireEvent.click(screen.getByRole("button", { name: "Send task" }));

    expect(
      screen.getByRole("heading", { name: "Workspace preview" }),
    ).toBeTruthy();
    expect(
      screen.getAllByText("Make the welcome screen friendlier").length,
    ).toBeGreaterThan(1);
  });
});
