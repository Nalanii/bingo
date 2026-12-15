// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SquareEntryStep } from "./square-entry-step";
import type { CardSettings, SquareDraft } from "./types";

const settings: CardSettings = {
  name: "My card",
  gridSize: 3,
  hasFreeSpace: true,
  layout: "RANDOM",
  visibleToFriends: true,
  customFreeSpaceLabel: null,
};

describe("SquareEntryStep save draft", () => {
  it("saves with empty labels and shows no label error", async () => {
    const onSaveDraft = vi.fn().mockResolvedValue(undefined);
    const defaultValues: SquareDraft[] = [{ label: "  First  ", kind: "CHECK", goal: 1 }];
    render(
      <SquareEntryStep
        settings={settings}
        defaultValues={defaultValues}
        onComplete={vi.fn()}
        onBack={vi.fn()}
        onSaveDraft={onSaveDraft}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(onSaveDraft).toHaveBeenCalledTimes(1));
    const saved = onSaveDraft.mock.calls[0][0] as SquareDraft[];
    expect(saved).toHaveLength(8);
    expect(saved[0]).toEqual({ label: "First", kind: "CHECK", goal: 1 });
    expect(saved[1]).toEqual({ label: "", kind: "CHECK", goal: 1 });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("clamps counter goals", async () => {
    const onSaveDraft = vi.fn().mockResolvedValue(undefined);
    render(
      <SquareEntryStep
        settings={settings}
        defaultValues={[{ label: "x", kind: "COUNTER", goal: 0 }]}
        onComplete={vi.fn()}
        onBack={vi.fn()}
        onSaveDraft={onSaveDraft}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(onSaveDraft).toHaveBeenCalled());
    expect(onSaveDraft.mock.calls[0][0][0]).toEqual({ label: "x", kind: "COUNTER", goal: 2 });
  });

  describe("squares kept from a larger grid", () => {
    const allSquares: SquareDraft[] = Array.from({ length: 12 }, (_, index) => ({
      label: `Goal ${index + 1}`,
      kind: "CHECK",
      goal: 1,
    }));

    function renderStep(handlers: {
      onComplete?: (squares: SquareDraft[]) => void;
      onBack?: (squares: SquareDraft[]) => void;
      onSaveDraft?: (squares: SquareDraft[]) => Promise<undefined>;
    }) {
      render(
        <SquareEntryStep
          settings={settings}
          defaultValues={allSquares}
          onComplete={handlers.onComplete ?? vi.fn()}
          onBack={handlers.onBack ?? vi.fn()}
          onSaveDraft={handlers.onSaveDraft}
        />,
      );
    }

    it("keeps them when saving a draft", async () => {
      const onSaveDraft = vi.fn().mockResolvedValue(undefined);
      renderStep({ onSaveDraft });
      fireEvent.change(screen.getByLabelText("Square 1 label"), { target: { value: "Edited" } });
      fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
      await waitFor(() => expect(onSaveDraft).toHaveBeenCalledTimes(1));
      const saved = onSaveDraft.mock.calls[0][0] as SquareDraft[];
      expect(saved).toHaveLength(12);
      expect(saved[0].label).toBe("Edited");
      expect(saved.slice(8)).toEqual(allSquares.slice(8));
    });

    it("keeps them when going back", () => {
      const onBack = vi.fn();
      renderStep({ onBack });
      fireEvent.click(screen.getByRole("button", { name: /Back/ }));
      expect(onBack.mock.calls[0][0]).toEqual(allSquares);
    });

    it("leaves them out when continuing to review", () => {
      const onComplete = vi.fn();
      renderStep({ onComplete });
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      expect(onComplete.mock.calls[0][0]).toEqual(allSquares.slice(0, 8));
    });
  });

  it("has no Save draft button without onSaveDraft", () => {
    render(
      <SquareEntryStep
        settings={settings}
        defaultValues={[]}
        onComplete={vi.fn()}
        onBack={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: "Save draft" })).not.toBeInTheDocument();
  });
});
