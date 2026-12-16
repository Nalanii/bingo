// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CardBuilder } from "./card-builder";
import type { PositionedSquareDraft } from "./positions";
import type { CardSettings, SquareDraft } from "./types";

const settings: CardSettings = {
  name: "My card",
  gridSize: 3,
  hasFreeSpace: true,
  layout: "SET",
  visibleToFriends: true,
  customFreeSpaceLabel: null,
};

describe("CardBuilder drafts", () => {
  it("shows no Save draft button in edit mode", () => {
    const initialSquares: PositionedSquareDraft[] = Array.from({ length: 8 }, (_, i) => ({
      label: `Goal ${i + 1}`,
      kind: "CHECK",
      goal: 1,
      position: i,
    }));
    render(
      <CardBuilder
        mode="edit"
        initialSettings={settings}
        initialSquares={initialSquares}
        onSave={vi.fn()}
        onSaveDraft={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: "Save draft" })).not.toBeInTheDocument();
  });

  it("reopens a draft on the squares step with saved labels filled in", () => {
    const squares: SquareDraft[] = [
      { label: "Run", kind: "CHECK", goal: 1 },
      { label: "Read", kind: "CHECK", goal: 1 },
    ];
    render(
      <CardBuilder
        mode="create"
        initialSettings={settings}
        draft={{ squares, step: 2 }}
        onSave={vi.fn()}
        onSaveDraft={vi.fn()}
      />,
    );
    expect(screen.getByLabelText("Square 1 label")).toHaveValue("Run");
    expect(screen.getByLabelText("Square 2 label")).toHaveValue("Read");
  });

  it("saves the current settings and squares from the squares step", async () => {
    const onSaveDraft = vi.fn().mockResolvedValue(undefined);
    render(
      <CardBuilder
        mode="create"
        initialSettings={settings}
        draft={{ squares: [{ label: "Run", kind: "CHECK", goal: 1 }], step: 2 }}
        onSave={vi.fn()}
        onSaveDraft={onSaveDraft}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(onSaveDraft).toHaveBeenCalledTimes(1));
    const [savedSettings, savedSquares] = onSaveDraft.mock.calls[0];
    expect(savedSettings).toEqual(settings);
    expect(savedSquares).toHaveLength(8);
    expect(savedSquares[0]).toEqual({ label: "Run", kind: "CHECK", goal: 1 });
  });

  it("saves every square from the settings step, even beyond the current grid", async () => {
    const onSaveDraft = vi.fn().mockResolvedValue(undefined);
    const many = Array.from({ length: 24 }, (_, index) => ({
      label: `Goal ${index + 1}`,
      kind: "CHECK" as const,
      goal: 1,
    }));
    render(
      <CardBuilder
        mode="create"
        initialSettings={{ ...settings, gridSize: 3 }}
        draft={{ squares: many, step: 1 }}
        onSave={vi.fn()}
        onSaveDraft={onSaveDraft}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(onSaveDraft).toHaveBeenCalledTimes(1));
    expect(onSaveDraft.mock.calls[0][1]).toEqual(many);
  });
});

describe("CardBuilder browser history", () => {
  const filledSquares: SquareDraft[] = Array.from({ length: 8 }, (_, i) => ({
    label: `Goal ${i + 1}`,
    kind: "CHECK",
    goal: 1,
  }));

  // Waits for the builder to claim the history entry it loaded on.
  const historyReady = () => waitFor(() => expect(window.history.state?.cardBuilder).toBeTruthy());
  const stepParam = () => new URL(window.location.href).searchParams.get("step");
  const browser = (move: "back" | "forward") => act(() => window.history[move]());

  beforeEach(() => {
    window.history.replaceState(null, "", "/dashboard/cards/new");
  });

  it("goes back from the squares step to settings, keeping settings and typed squares", async () => {
    render(<CardBuilder mode="create" onSave={vi.fn()} />);
    await historyReady();
    fireEvent.change(screen.getByLabelText("Card name"), { target: { value: "Summer" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(stepParam()).toBe("2");
    fireEvent.change(screen.getByLabelText("Square 1 label"), { target: { value: "Swim" } });

    await browser("back");
    await waitFor(() => expect(screen.getByLabelText("Card name")).toHaveValue("Summer"));
    expect(stepParam()).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByLabelText("Square 1 label")).toHaveValue("Swim");
  });

  it("goes forward again to the squares step after going back", async () => {
    render(<CardBuilder mode="create" initialSettings={settings} onSave={vi.fn()} />);
    await historyReady();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.change(screen.getByLabelText("Square 1 label"), { target: { value: "Swim" } });

    await browser("back");
    await waitFor(() => expect(screen.getByLabelText("Card name")).toBeInTheDocument());
    await browser("forward");
    await waitFor(() => expect(screen.getByLabelText("Square 1 label")).toHaveValue("Swim"));
    expect(stepParam()).toBe("2");
  });

  it("stays on settings when going forward with settings that don't pass Next", async () => {
    render(<CardBuilder mode="create" initialSettings={settings} onSave={vi.fn()} />);
    await historyReady();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await browser("back");
    await waitFor(() => expect(screen.getByLabelText("Card name")).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText("Card name"), { target: { value: "  " } });

    await browser("forward");
    await waitFor(() => expect(screen.getByText("Give your card a name")).toBeInTheDocument());
    await waitFor(() => expect(stepParam()).toBeNull());
    expect(screen.queryByLabelText("Square 1 label")).not.toBeInTheDocument();
  });

  it("goes back from the review step to the squares step with nothing lost", async () => {
    render(
      <CardBuilder
        mode="create"
        initialSettings={settings}
        draft={{ squares: filledSquares, step: 2 }}
        onSave={vi.fn()}
      />,
    );
    await historyReady();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Review your card")).toBeInTheDocument();
    expect(stepParam()).toBe("3");

    await browser("back");
    await waitFor(() => expect(screen.getByLabelText("Square 8 label")).toHaveValue("Goal 8"));
    expect(stepParam()).toBe("2");
  });

  it("rewinds history with the in-card Back button, so browser forward still works", async () => {
    render(<CardBuilder mode="create" initialSettings={settings} onSave={vi.fn()} />);
    await historyReady();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.change(screen.getByLabelText("Square 1 label"), { target: { value: "Swim" } });
    fireEvent.click(screen.getByRole("button", { name: "← Back" }));
    await waitFor(() => expect(screen.getByLabelText("Card name")).toBeInTheDocument());

    await browser("forward");
    await waitFor(() => expect(screen.getByLabelText("Square 1 label")).toHaveValue("Swim"));
  });

  it("goes back to settings from a draft reopened on the squares step", async () => {
    render(
      <CardBuilder
        mode="create"
        initialSettings={settings}
        draft={{ squares: filledSquares, step: 2 }}
        onSave={vi.fn()}
      />,
    );
    await historyReady();
    fireEvent.click(screen.getByRole("button", { name: "← Back" }));
    expect(screen.getByLabelText("Card name")).toHaveValue("My card");
    expect(stepParam()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByLabelText("Square 1 label")).toHaveValue("Goal 1");
  });

  it("starts at the first step when loaded on a later step's URL", async () => {
    window.history.replaceState(null, "", "/dashboard/cards/new?step=3");
    render(<CardBuilder mode="create" onSave={vi.fn()} />);
    expect(screen.getByLabelText("Card name")).toBeInTheDocument();
    await historyReady();
    expect(stepParam()).toBeNull();
  });

  it("keeps edits through browser back and saves them in edit mode", async () => {
    const onSave = vi.fn().mockResolvedValue({ ok: true });
    const initialSquares: PositionedSquareDraft[] = filledSquares.map((square, position) => ({
      ...square,
      position,
    }));
    render(
      <CardBuilder
        mode="edit"
        initialSettings={settings}
        initialSquares={initialSquares}
        onSave={onSave}
      />,
    );
    await historyReady();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.change(screen.getByLabelText("Square 1 label"), { target: { value: "Swim" } });
    await browser("back");
    await waitFor(() => expect(screen.getByLabelText("Card name")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Review your changes")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const [savedSettings, savedSquares] = onSave.mock.calls[0];
    expect(savedSettings).toEqual(settings);
    expect(savedSquares[0]).toEqual({ label: "Swim", kind: "CHECK", goal: 1, position: 0 });
  });
});
