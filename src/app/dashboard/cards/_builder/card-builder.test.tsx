// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
    fireEvent.click(screen.getAllByRole("button", { name: "Save draft" })[0]);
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
    fireEvent.click(screen.getAllByRole("button", { name: "Save draft" })[0]);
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
    fireEvent.click(screen.getAllByRole("button", { name: "Next" })[0]);
    expect(stepParam()).toBe("2");
    fireEvent.change(screen.getByLabelText("Square 1 label"), { target: { value: "Swim" } });

    await browser("back");
    await waitFor(() => expect(screen.getByLabelText("Card name")).toHaveValue("Summer"));
    expect(stepParam()).toBeNull();

    fireEvent.click(screen.getAllByRole("button", { name: "Next" })[0]);
    expect(screen.getByLabelText("Square 1 label")).toHaveValue("Swim");
  });

  it("goes forward again to the squares step after going back", async () => {
    render(<CardBuilder mode="create" initialSettings={settings} onSave={vi.fn()} />);
    await historyReady();
    fireEvent.click(screen.getAllByRole("button", { name: "Next" })[0]);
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
    fireEvent.click(screen.getAllByRole("button", { name: "Next" })[0]);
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
    fireEvent.click(screen.getAllByRole("button", { name: "Next" })[0]);
    expect(screen.getByText("Review your card")).toBeInTheDocument();
    expect(stepParam()).toBe("3");

    await browser("back");
    await waitFor(() => expect(screen.getByLabelText("Square 8 label")).toHaveValue("Goal 8"));
    expect(stepParam()).toBe("2");
  });

  it("rewinds history with the in-card Back button, so browser forward still works", async () => {
    render(<CardBuilder mode="create" initialSettings={settings} onSave={vi.fn()} />);
    await historyReady();
    fireEvent.click(screen.getAllByRole("button", { name: "Next" })[0]);
    fireEvent.change(screen.getByLabelText("Square 1 label"), { target: { value: "Swim" } });
    fireEvent.click(screen.getAllByRole("button", { name: "← Back" })[0]);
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
    fireEvent.click(screen.getAllByRole("button", { name: "← Back" })[0]);
    expect(screen.getByLabelText("Card name")).toHaveValue("My card");
    expect(stepParam()).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "Next" })[0]);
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
    fireEvent.click(screen.getAllByRole("button", { name: "Next" })[0]);
    fireEvent.change(screen.getByLabelText("Square 1 label"), { target: { value: "Swim" } });
    await browser("back");
    await waitFor(() => expect(screen.getByLabelText("Card name")).toBeInTheDocument());
    fireEvent.click(screen.getAllByRole("button", { name: "Next" })[0]);
    fireEvent.click(screen.getAllByRole("button", { name: "Next" })[0]);
    expect(screen.getByText("Review your changes")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Save changes" })[0]);
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const [savedSettings, savedSquares] = onSave.mock.calls[0];
    expect(savedSettings).toEqual(settings);
    expect(savedSquares[0]).toEqual({ label: "Swim", kind: "CHECK", goal: 1, position: 0 });
  });
});

describe("CardBuilder step bars", () => {
  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  });

  const filledSquares: SquareDraft[] = Array.from({ length: 8 }, (_, i) => ({
    label: `Goal ${i + 1}`,
    kind: "CHECK",
    goal: 1,
  }));
  const bars = () => [
    screen.getByRole("navigation", { name: "Card builder steps, top" }),
    screen.getByRole("navigation", { name: "Card builder steps, bottom" }),
  ];

  beforeEach(() => {
    window.history.replaceState(null, "", "/dashboard/cards/new");
  });

  it("shows a top and a bottom bar on every step with the step indicator", () => {
    render(<CardBuilder mode="create" initialSettings={settings} onSave={vi.fn()} />);
    for (const [number, name] of [
      [1, "Settings"],
      [2, "Squares"],
      [3, "Review"],
    ] as const) {
      for (const bar of bars()) {
        expect(within(bar).getByText(`Step ${number} of 3 · ${name}`)).toBeInTheDocument();
      }
      if (number === 1) {
        fireEvent.click(within(bars()[0]).getByRole("button", { name: "Next" }));
        for (let i = 1; i <= 8; i++) {
          fireEvent.change(screen.getByLabelText(`Square ${i} label`), {
            target: { value: `Goal ${i}` },
          });
        }
      } else if (number === 2) {
        fireEvent.click(within(bars()[1]).getByRole("button", { name: "Next" }));
      }
    }
  });

  it("goes back from either bar", async () => {
    render(
      <CardBuilder
        mode="create"
        initialSettings={settings}
        draft={{ squares: filledSquares, step: 2 }}
        onSave={vi.fn()}
      />,
    );
    fireEvent.click(within(bars()[0]).getByRole("button", { name: "← Back" }));
    expect(screen.getByLabelText("Card name")).toBeInTheDocument();
    fireEvent.click(within(bars()[1]).getByRole("button", { name: "Next" }));
    fireEvent.click(within(bars()[1]).getByRole("button", { name: "Next" }));
    expect(screen.getByText("Review your card")).toBeInTheDocument();
    fireEvent.click(within(bars()[1]).getByRole("button", { name: "← Back" }));
    await waitFor(() => expect(screen.getByLabelText("Square 1 label")).toBeInTheDocument());
  });

  it("saves from either bar on the review step", async () => {
    const onSave = vi.fn().mockResolvedValue({ ok: true });
    render(
      <CardBuilder
        mode="create"
        initialSettings={settings}
        draft={{ squares: filledSquares, step: 2 }}
        onSave={onSave}
      />,
    );
    fireEvent.click(within(bars()[0]).getByRole("button", { name: "Next" }));
    fireEvent.click(within(bars()[0]).getByRole("button", { name: "Publish card" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const bottomSave = within(bars()[1]).getByRole("button", { name: "Publish card" });
    await waitFor(() => expect(bottomSave).toBeEnabled());
    fireEvent.click(bottomSave);
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
  });

  it("focuses the first empty square when Next is pressed in the top bar", () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    render(
      <CardBuilder
        mode="create"
        initialSettings={settings}
        draft={{ squares: [{ label: "Run", kind: "CHECK", goal: 1 }], step: 2 }}
        onSave={vi.fn()}
      />,
    );
    fireEvent.click(within(bars()[0]).getByRole("button", { name: "Next" }));
    expect(screen.getByLabelText("Square 2 label")).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveTextContent("Give this square a label");
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "center", behavior: "smooth" });
  });
});

describe("CardBuilder hidden squares", () => {
  const filledSquares: SquareDraft[] = Array.from({ length: 8 }, (_, i) => ({
    label: `Goal ${i + 1}`,
    kind: "CHECK",
    goal: 1,
  }));
  const customSettings: CardSettings = { ...settings, customFreeSpaceLabel: "Run a marathon" };
  const hiddenSettings = { ...customSettings, customFreeSpaceHiddenFromFriends: true };
  const hiddenSquares = filledSquares.map((square, i) =>
    i === 0 ? { ...square, hiddenFromFriends: true } : square,
  );
  const positioned = (squares: SquareDraft[]): PositionedSquareDraft[] =>
    squares.map((square, i) => ({ ...square, position: i < 4 ? i : i + 1 }));
  const press = (name: string) => fireEvent.click(screen.getAllByRole("button", { name })[0]);
  const hideSquare = () => screen.getByRole("button", { name: "Hide square 1 from friends" });
  const hideCenter = () => screen.getByRole("button", { name: "Hide center square from friends" });

  beforeEach(() => {
    window.history.replaceState(null, "", "/dashboard/cards/new");
  });

  it("carries both flags from the toggles to a saved draft and to publishing", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onSaveDraft = vi.fn().mockResolvedValue(undefined);
    render(
      <CardBuilder
        mode="create"
        initialSettings={customSettings}
        draft={{ squares: filledSquares, step: 1 }}
        onSave={onSave}
        onSaveDraft={onSaveDraft}
      />,
    );
    fireEvent.click(hideCenter());
    press("Next");
    fireEvent.click(hideSquare());
    press("Next");

    press("Save draft");
    await waitFor(() => expect(onSaveDraft).toHaveBeenCalledTimes(1));
    expect(onSaveDraft.mock.calls[0]).toStrictEqual([hiddenSettings, hiddenSquares]);

    await waitFor(() =>
      expect(screen.getAllByRole("button", { name: "Publish card" })[0]).toBeEnabled(),
    );
    press("Publish card");
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0]).toStrictEqual([hiddenSettings, positioned(hiddenSquares)]);
  });

  it("keeps stored flags through an edit, including browser back", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <CardBuilder
        mode="edit"
        initialSettings={hiddenSettings}
        initialSquares={positioned(hiddenSquares)}
        onSave={onSave}
      />,
    );
    await waitFor(() => expect(window.history.state?.cardBuilder).toBeTruthy());
    expect(hideCenter()).toHaveAttribute("aria-pressed", "true");
    press("Next");
    expect(hideSquare()).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Hide square 2 from friends" }));

    await act(() => window.history.back());
    await waitFor(() => expect(hideCenter()).toHaveAttribute("aria-pressed", "true"));
    press("Next");
    press("Next");
    press("Save changes");

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0]).toStrictEqual([
      hiddenSettings,
      positioned(
        hiddenSquares.map((square, i) =>
          i === 1 ? { ...square, hiddenFromFriends: true } : square,
        ),
      ),
    ]);
  });
});

describe("CardBuilder square ids in edit mode", () => {
  const setSettings: CardSettings = { ...settings, layout: "SET" };
  const saved: PositionedSquareDraft[] = Array.from({ length: 8 }, (_, i) => ({
    id: `sq-${i}`,
    label: `Goal ${i + 1}`,
    kind: "CHECK",
    goal: 1,
    position: i < 4 ? i : i + 1,
    ...(i === 0 && { hiddenFromFriends: true }),
  }));
  const press = (name: string) => fireEvent.click(screen.getAllByRole("button", { name })[0]);

  beforeEach(() => {
    window.history.replaceState(null, "", "/dashboard/cards/card-1/edit");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function save(changeSettings?: () => void) {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <CardBuilder
        mode="edit"
        initialSettings={setSettings}
        initialSquares={saved}
        onSave={onSave}
      />,
    );
    changeSettings?.();
    press("Next");
    press("Next");
    press("Save changes");
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    return onSave.mock.calls[0][1] as PositionedSquareDraft[];
  }

  it("sends each square's id when the order is unchanged", async () => {
    expect(await save()).toStrictEqual(saved);
  });

  it("keeps each id with its label and flag when switching to random order", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.1);
    const submitted = await save(() =>
      fireEvent.click(screen.getByRole("radio", { name: "Random" })),
    );

    expect(submitted.map((square) => square.position)).not.toEqual(
      saved.map((square) => square.position),
    );
    const withoutPosition = (squares: PositionedSquareDraft[]) =>
      squares.map((square) => ({ ...square, position: null }));
    expect(withoutPosition(submitted)).toStrictEqual(withoutPosition(saved));
  });
});
