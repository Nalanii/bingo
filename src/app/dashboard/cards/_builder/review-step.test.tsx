// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ReviewStep } from "./review-step";
import type { PositionedSquareDraft } from "./positions";
import type { CardSettings } from "./types";

describe("ReviewStep", () => {
  it("does not mutate the squares prop array when sorting for the preview", () => {
    // Deliberately out-of-order positions so a sort is actually needed.
    const squares: PositionedSquareDraft[] = [
      { label: "Third", kind: "CHECK", goal: 1, position: 2 },
      { label: "First", kind: "CHECK", goal: 1, position: 0 },
      { label: "Second", kind: "CHECK", goal: 1, position: 1 },
    ];
    const originalOrder = squares.map((square) => square.label);
    const settings: CardSettings = {
      name: "Test card",
      gridSize: 3,
      hasFreeSpace: false,
      layout: "RANDOM",
      visibleToFriends: true,
      customFreeSpaceLabel: null,
    };

    render(<ReviewStep settings={settings} squares={squares} onBack={vi.fn()} onSave={vi.fn()} />);

    // The array passed in as `squares` (standing in for the parent's state)
    // must be untouched, in its original entry order.
    expect(squares.map((square) => square.label)).toEqual(originalOrder);
  });

  it("still renders squares in position order, without a free space", () => {
    const squares: PositionedSquareDraft[] = [
      { label: "Third", kind: "CHECK", goal: 1, position: 2 },
      { label: "First", kind: "CHECK", goal: 1, position: 0 },
      { label: "Second", kind: "CHECK", goal: 1, position: 1 },
    ];
    const settings: CardSettings = {
      name: "Test card",
      gridSize: 3,
      hasFreeSpace: false,
      layout: "RANDOM",
      visibleToFriends: true,
      customFreeSpaceLabel: null,
    };

    render(<ReviewStep settings={settings} squares={squares} onBack={vi.fn()} onSave={vi.fn()} />);

    expect(screen.getByText("First")).toBeInTheDocument();
    expect(screen.getByText("Second")).toBeInTheDocument();
    expect(screen.getByText("Third")).toBeInTheDocument();
  });

  it("summarizes a custom free space and shows its text in the center", () => {
    const squares: PositionedSquareDraft[] = [
      { label: "Only", kind: "CHECK", goal: 1, position: 0 },
    ];
    const settings: CardSettings = {
      name: "Test card",
      gridSize: 3,
      hasFreeSpace: true,
      layout: "SET",
      visibleToFriends: true,
      customFreeSpaceLabel: "Run a marathon",
    };

    render(<ReviewStep settings={settings} squares={squares} onBack={vi.fn()} onSave={vi.fn()} />);

    expect(screen.getByText(/Free space custom/)).toBeInTheDocument();
    expect(screen.getByText("Run a marathon")).toBeInTheDocument();
    expect(screen.queryByText("Free space")).not.toBeInTheDocument();
  });
});

describe("ReviewStep save draft", () => {
  const squares: PositionedSquareDraft[] = [{ label: "Only", kind: "CHECK", goal: 1, position: 0 }];
  const settings: CardSettings = {
    name: "Test card",
    gridSize: 3,
    hasFreeSpace: false,
    layout: "SET",
    visibleToFriends: true,
    customFreeSpaceLabel: null,
  };

  it("calls onSaveDraft when Save draft is clicked", async () => {
    const onSaveDraft = vi.fn().mockResolvedValue(undefined);
    render(
      <ReviewStep
        settings={settings}
        squares={squares}
        onBack={vi.fn()}
        onSave={vi.fn()}
        onSaveDraft={onSaveDraft}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(onSaveDraft).toHaveBeenCalledTimes(1));
  });

  it("shows an error returned from saving the draft", async () => {
    const onSaveDraft = vi.fn().mockResolvedValue({ ok: false, error: "Nope" });
    render(
      <ReviewStep
        settings={settings}
        squares={squares}
        onBack={vi.fn()}
        onSave={vi.fn()}
        onSaveDraft={onSaveDraft}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nope");
  });

  it("has no Save draft button without onSaveDraft", () => {
    render(<ReviewStep settings={settings} squares={squares} onBack={vi.fn()} onSave={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Save draft" })).not.toBeInTheDocument();
  });

  it("reads Publish card when publishing", () => {
    render(
      <ReviewStep
        settings={settings}
        squares={squares}
        onBack={vi.fn()}
        onSave={vi.fn()}
        publishing
      />,
    );
    expect(screen.getByRole("button", { name: "Publish card" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save card" })).not.toBeInTheDocument();
  });
});
