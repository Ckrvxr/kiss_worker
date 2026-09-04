import { fireEvent, screen, within } from "@testing-library/dom";
import { render } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  SegmentedControl,
} from "../src/ui/components/primitives";

describe("shared UI primitives", () => {
  it("keeps button variants and native keyboard semantics reusable", async () => {
    const onClick = vi.fn();
    render(() => (
      <Button onClick={onClick} size="sm" variant="secondary">
        Save
      </Button>
    ));

    const button = screen.getByRole("button", { name: "Save" });
    expect(button.classList.contains("ui-button--secondary")).toBe(true);
    expect(button.classList.contains("ui-button--sm")).toBe(true);
    await fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("composes a labeled page header and card without hiding content", () => {
    render(() => (
      <PageHeader
        description="A small description"
        eyebrow="WORKSPACE"
        id="page-title"
        title="Dashboard"
      >
        <Button>New</Button>
      </PageHeader>
    ));

    expect(screen.getByRole("heading", { name: "Dashboard" }).id).toBe(
      "page-title",
    );
    expect(screen.getByText("WORKSPACE")).toBeTruthy();
    expect(screen.getByRole("button", { name: "New" })).toBeTruthy();

    render(() => (
      <Card as="article" tone="soft">
        <h2>Content</h2>
      </Card>
    ));
    expect(
      screen.getByRole("article").classList.contains("ui-card--soft"),
    ).toBe(true);
  });

  it("exposes status badges, empty states, and a keyboard-friendly segmented control", async () => {
    const onChange = vi.fn();
    render(() => (
      <>
        <Badge tone="success">Ready</Badge>
        <EmptyState description="Nothing here yet" title="Empty" />
        <SegmentedControl
          ariaLabel="View"
          options={[
            { label: "Grid", value: "grid" },
            { label: "List", value: "list" },
          ]}
          value="grid"
          onChange={onChange}
        />
      </>
    ));

    expect(
      screen.getByText("Ready").classList.contains("ui-badge--success"),
    ).toBe(true);
    expect(screen.getByRole("status", { name: "Empty" })).toBeTruthy();
    const list = screen.getByRole("group", { name: "View" });
    expect(
      within(list)
        .getByRole("button", { name: "Grid" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    await fireEvent.click(within(list).getByRole("button", { name: "List" }));
    expect(onChange).toHaveBeenCalledWith("list");
  });
});
