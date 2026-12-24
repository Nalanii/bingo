// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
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
    fireEvent.click(screen.getAllByRole("button", { name: "Save draft" })[0]);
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
    fireEvent.click(screen.getAllByRole("button", { name: "Save draft" })[0]);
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
      fireEvent.click(screen.getAllByRole("button", { name: "Save draft" })[0]);
      await waitFor(() => expect(onSaveDraft).toHaveBeenCalledTimes(1));
      const saved = onSaveDraft.mock.calls[0][0] as SquareDraft[];
      expect(saved).toHaveLength(12);
      expect(saved[0].label).toBe("Edited");
      expect(saved.slice(8)).toEqual(allSquares.slice(8));
    });

    it("keeps them when going back", () => {
      const onBack = vi.fn();
      renderStep({ onBack });
      fireEvent.click(screen.getAllByRole("button", { name: /Back/ })[0]);
      expect(onBack.mock.calls[0][0]).toEqual(allSquares);
    });

    it("leaves them out when continuing to review", () => {
      const onComplete = vi.fn();
      renderStep({ onComplete });
      fireEvent.click(screen.getAllByRole("button", { name: "Next" })[0]);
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

describe("SquareEntryStep rows", () => {
  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  });

  it("shows a decorative number badge instead of a Square heading", () => {
    render(
      <SquareEntryStep
        settings={settings}
        defaultValues={[]}
        onComplete={vi.fn()}
        onBack={vi.fn()}
      />,
    );
    expect(screen.queryByText("Square 1")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Square 1 label")).toBeInTheDocument();
    expect(screen.getByText("1")).toHaveAttribute("aria-hidden", "true");
  });

  it("flags the first empty square from the top Next and scrolls it into view", () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    render(
      <SquareEntryStep
        settings={settings}
        defaultValues={[{ label: "Done", kind: "CHECK", goal: 1 }]}
        onComplete={vi.fn()}
        onBack={vi.fn()}
      />,
    );
    const [topNext] = screen.getAllByRole("button", { name: "Next" });
    fireEvent.click(topNext);
    expect(screen.getByLabelText("Square 2 label")).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveTextContent("Give this square a label");
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "center", behavior: "smooth" });
  });

  it("gives the two bars distinct names and the same Back behavior", () => {
    const onBack = vi.fn();
    render(
      <SquareEntryStep
        settings={settings}
        defaultValues={[]}
        onComplete={vi.fn()}
        onBack={onBack}
      />,
    );
    expect(screen.getByRole("navigation", { name: "Card builder steps, top" })).toBeInTheDocument();
    expect(
      screen.getByRole("navigation", { name: "Card builder steps, bottom" }),
    ).toBeInTheDocument();
    for (const back of screen.getAllByRole("button", { name: "← Back" })) fireEvent.click(back);
    expect(onBack).toHaveBeenCalledTimes(2);
  });
});

describe("SquareEntryStep hide from friends", () => {
  const hideToggle = (number: number) =>
    screen.getByRole("button", { name: `Hide square ${number} from friends` });
  const filled: SquareDraft[] = Array.from({ length: 8 }, (_, index) => ({
    label: `Goal ${index + 1}`,
    kind: "CHECK",
    goal: 1,
  }));

  function renderStep(overrides: Partial<CardSettings> = {}, defaultValues = filled) {
    const handlers = {
      onComplete: vi.fn(),
      onBack: vi.fn(),
      onSaveDraft: vi.fn().mockResolvedValue(undefined),
    };
    render(
      <SquareEntryStep
        settings={{ ...settings, ...overrides }}
        defaultValues={defaultValues}
        {...handlers}
      />,
    );
    return handlers;
  }

  it("gives every row a toggle, off by default", () => {
    renderStep();
    const toggles = screen.getAllByRole("button", { name: /^Hide square \d from friends$/ });
    expect(toggles).toHaveLength(8);
    for (const toggle of toggles) {
      expect(toggle).toHaveAttribute("aria-pressed", "false");
      expect(toggle).toHaveAttribute("type", "button");
    }
    expect(screen.getAllByText("Hide from friends")).toHaveLength(8);
  });

  it("switches state and tooltip but keeps its name", () => {
    renderStep();
    fireEvent.click(hideToggle(2));
    expect(hideToggle(2)).toHaveAttribute("aria-pressed", "true");
    expect(hideToggle(1)).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText("Hidden from friends")).toBeInTheDocument();
  });

  it("hands the flag to Next, Back and Save draft, on hidden squares only", async () => {
    const { onComplete, onBack, onSaveDraft } = renderStep();
    fireEvent.click(hideToggle(2));
    const expected = filled.map((square, index) =>
      index === 1 ? { ...square, hiddenFromFriends: true } : square,
    );

    fireEvent.click(screen.getAllByRole("button", { name: "Next" })[0]);
    expect(onComplete.mock.calls[0][0]).toStrictEqual(expected);
    fireEvent.click(screen.getAllByRole("button", { name: "← Back" })[0]);
    expect(onBack.mock.calls[0][0]).toStrictEqual(expected);
    fireEvent.click(screen.getAllByRole("button", { name: "Save draft" })[0]);
    await waitFor(() => expect(onSaveDraft).toHaveBeenCalledTimes(1));
    expect(onSaveDraft.mock.calls[0][0]).toStrictEqual(expected);
  });

  it("drops the flag again when a square is unhidden", () => {
    const { onComplete } = renderStep({}, [
      { ...filled[0], hiddenFromFriends: true },
      ...filled.slice(1),
    ]);
    expect(hideToggle(1)).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(hideToggle(1));
    fireEvent.click(screen.getAllByRole("button", { name: "Next" })[0]);
    expect(onComplete.mock.calls[0][0]).toStrictEqual(filled);
  });

  it("keeps the flag when the square's type changes", () => {
    const { onComplete } = renderStep();
    fireEvent.click(hideToggle(1));
    fireEvent.click(screen.getAllByRole("radio", { name: "Counter" })[0]);
    fireEvent.click(screen.getAllByRole("button", { name: "Next" })[0]);
    expect(onComplete.mock.calls[0][0][0]).toStrictEqual({
      label: "Goal 1",
      kind: "COUNTER",
      goal: 2,
      hiddenFromFriends: true,
    });
  });

  it("notes that the toggles wait for sharing only while the card is hidden", () => {
    renderStep({ visibleToFriends: false });
    expect(screen.getByText(/Your whole card is hidden from friends/)).toBeInTheDocument();
    fireEvent.click(hideToggle(1));
    expect(hideToggle(1)).toHaveAttribute("aria-pressed", "true");
  });

  it("shows no note while the card is visible", () => {
    renderStep();
    expect(screen.queryByText(/Your whole card is hidden/)).not.toBeInTheDocument();
  });
});
