// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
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
