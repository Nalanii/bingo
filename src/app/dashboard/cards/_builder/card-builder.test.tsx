// @vitest-environment jsdom
import * as React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { redirect } from "next/navigation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UnsavedChangesProvider } from "@/components/unsaved-changes-provider";
import { installEarlyPopState } from "@/lib/leave-popstate";
import { useLeaveGuard, useUnsavedChanges, type LeaveGuard } from "@/lib/use-unsaved-changes";
import { CardBuilder } from "./card-builder";
import type { PositionedSquareDraft } from "./positions";
import type { CardSettings, SaveCardResult, SquareDraft } from "./types";

vi.mock("next/navigation", async (importActual) => {
  const router = { push: vi.fn(), replace: vi.fn() };
  return {
    ...(await importActual<typeof import("next/navigation")>()),
    useRouter: () => router,
  };
});
vi.mock("@/lib/use-unsaved-changes", { spy: true });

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

describe("CardBuilder unsaved changes", () => {
  const MESSAGE = "Leave without saving? Your changes will be lost.";
  const BUILDER_URL = "/dashboard/cards/new?from=nav#top";
  const TREE = "__PRIVATE_NEXTJS_INTERNALS_TREE";
  const DASHBOARD_STATE = { __NA: true, [TREE]: "dashboard tree" };

  const filledSquares: SquareDraft[] = Array.from({ length: 8 }, (_, i) => ({
    label: `Goal ${i + 1}`,
    kind: "CHECK",
    goal: 1,
  }));

  let guard: LeaveGuard;
  // Stands in for Next.js's own popstate listener. Chrome runs popstate listeners
  // in the order they were added, capture or not, which jsdom doesn't. All the
  // listeners here are capture ones, so they run in that order too.
  const nextPopState = vi.fn();
  // Called on every popstate, by a listener the builder's own can't stop because
  // it is registered first.
  let onArrival = () => {};
  let uninstallEarlyPopState = () => {};

  function Probe() {
    const current = useLeaveGuard();
    React.useEffect(() => {
      guard = current;
    });
    return null;
  }

  class Boundary extends React.Component<{ children: React.ReactNode }> {
    state = { failed: false };
    static getDerivedStateFromError() {
      return { failed: true };
    }
    render() {
      return this.state.failed ? null : this.props.children;
    }
  }

  function ui(props: Partial<React.ComponentProps<typeof CardBuilder>> = {}, search = "") {
    return (
      <SearchParamsContext.Provider value={new URLSearchParams(search)}>
        <UnsavedChangesProvider>
          <Probe />
          <Boundary>
            <CardBuilder mode="create" initialSettings={settings} onSave={vi.fn()} {...props} />
          </Boundary>
        </UnsavedChangesProvider>
      </SearchParamsContext.Provider>
    );
  }

  const historyReady = () => waitFor(() => expect(window.history.state?.cardBuilder).toBeTruthy());
  const press = (name: string) => fireEvent.click(screen.getAllByRole("button", { name })[0]);
  const type = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const dialog = () => screen.queryByRole("alertdialog");
  const path = () => window.location.pathname + window.location.search + window.location.hash;

  /** Moves through history and waits for the popstate, which jsdom fires a task later. */
  async function travel(delta: number) {
    await act(async () => {
      const arrived = new Promise<void>((resolve) => {
        onArrival = resolve;
      });
      window.history.go(delta);
      await arrived;
    });
  }

  const back = () => travel(-1);
  const notifyArrival = () => onArrival();

  function redirectError() {
    try {
      redirect("/dashboard");
    } catch (error) {
      return error;
    }
  }

  beforeEach(() => {
    // Next.js's patched methods: an entry written without `__NA` inherits the
    // router state of whichever entry is current.
    for (const method of ["pushState", "replaceState"] as const) {
      const original = History.prototype[method];
      window.history[method] = function (data, unused, url) {
        const current = window.history.state;
        const inherited = !data?.__NA && current?.__NA && { __NA: true, [TREE]: current[TREE] };
        original.call(window.history, { ...data, ...inherited }, unused, url);
      };
    }
    window.history.pushState(DASHBOARD_STATE, "", "/dashboard");
    window.history.pushState({ __NA: true, [TREE]: "builder tree" }, "", BUILDER_URL);
    nextPopState.mockClear();
    window.addEventListener("popstate", notifyArrival, { capture: true });
    // As at startup, where instrumentation-client.ts runs before Next.js listens.
    uninstallEarlyPopState = installEarlyPopState();
    window.addEventListener("popstate", nextPopState, { capture: true });
  });

  afterEach(() => {
    window.removeEventListener("popstate", notifyArrival, { capture: true });
    uninstallEarlyPopState();
    window.removeEventListener("popstate", nextPopState, { capture: true });
    Reflect.deleteProperty(window.history, "pushState");
    Reflect.deleteProperty(window.history, "replaceState");
    vi.restoreAllMocks();
  });

  it("is dirty while something typed differs from what was loaded", () => {
    render(ui());
    expect(guard.isDirty()).toBe(false);

    type("Card name", "Summer");
    expect(guard.isDirty()).toBe(true);

    type("Card name", "My card ");
    expect(guard.isDirty()).toBe(false);
  });

  it("compares a new card with the defaults", () => {
    render(ui({ initialSettings: undefined }));
    expect(guard.isDirty()).toBe(false);

    fireEvent.click(screen.getByRole("radio", { name: "3×3" }));
    expect(guard.isDirty()).toBe(true);

    fireEvent.click(screen.getByRole("radio", { name: "5×5" }));
    expect(guard.isDirty()).toBe(false);
  });

  it("stays clean when stepping through an untouched draft", () => {
    render(ui({ draft: { squares: filledSquares, step: 1 } }));
    press("Next");
    expect(guard.isDirty()).toBe(false);
    press("Next");
    expect(screen.getByText("Review your card")).toBeInTheDocument();
    expect(guard.isDirty()).toBe(false);
  });

  it("stays clean when stepping through an untouched card with a shuffled order", () => {
    const random: CardSettings = { ...settings, layout: "RANDOM" };
    const initialSquares = filledSquares.map((square, i) => ({ ...square, position: 8 - i }));
    render(ui({ mode: "edit", initialSettings: random, initialSquares }));
    press("Next");
    press("Next");
    expect(screen.getByText("Review your changes")).toBeInTheDocument();
    expect(guard.isDirty()).toBe(false);
  });

  it("stays dirty across steps, and clean again once the edit is undone", async () => {
    render(ui({ draft: { squares: filledSquares, step: 1 } }));
    await historyReady();
    type("Card name", "Summer");
    press("Next");
    expect(guard.isDirty()).toBe(true);
    type("Square 1 label", "Swim");
    press("Next");
    expect(guard.isDirty()).toBe(true);

    await back();
    type("Square 1 label", "Goal 1");
    await back();
    expect(guard.isDirty()).toBe(true);
    type("Card name", "My card");
    expect(guard.isDirty()).toBe(false);
  });

  it("doesn't re-render the builder on each keystroke", () => {
    render(ui());
    type("Card name", "S");
    // The builder calls this hook once per render.
    vi.mocked(useUnsavedChanges).mockClear();
    type("Card name", "Su");
    type("Card name", "Sum");
    expect(useUnsavedChanges).not.toHaveBeenCalled();
  });

  describe("saving", () => {
    /** Settles a save and reports whether the form is still guarded, before React re-renders. */
    async function dirtyAfter(settle: () => void) {
      let dirty: boolean | undefined;
      await act(async () => {
        settle();
        for (let i = 0; i < 10; i++) await Promise.resolve();
        dirty = guard.isDirty();
      });
      return dirty;
    }

    const buttons = [
      ["Save draft", 1, {}],
      ["Save draft", 2, {}],
      ["Save draft", 3, {}],
      ["Publish card", 3, {}],
      ["Save changes", 3, { mode: "edit" as const }],
    ] as const;

    function start(
      button: string,
      step: number,
      props: Partial<React.ComponentProps<typeof CardBuilder>>,
    ) {
      const pending = Promise.withResolvers<SaveCardResult>();
      const submit = () => pending.promise;
      const contents =
        props.mode === "edit"
          ? { initialSquares: filledSquares.map((s, i) => ({ ...s, position: i })) }
          : { draft: { squares: filledSquares, step: 1 as const } };
      render(ui({ ...contents, onSave: submit, onSaveDraft: submit, ...props }));
      type("Card name", "Summer");
      for (let i = 1; i < step; i++) press("Next");
      press(button);
      expect(guard.isDirty()).toBe(true);
      return pending;
    }

    it.each(buttons)(
      "%s on step %i releases the guard on redirect",
      async (button, step, props) => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const pending = start(button, step, props);
        expect(await dirtyAfter(() => pending.reject(redirectError()))).toBe(false);
        // The error still reaches React, which is how Next.js follows the redirect.
        expect(screen.queryByRole("button", { name: "Next" })).not.toBeInTheDocument();
        expect(screen.queryByText(/^Review your/)).not.toBeInTheDocument();
      },
    );

    it.each(buttons)("%s on step %i keeps the guard when refused", async (button, step, props) => {
      const pending = start(button, step, props);
      expect(await dirtyAfter(() => pending.resolve({ ok: false, error: "Nope" }))).toBe(true);
      expect(screen.getByRole("alert")).toHaveTextContent("Nope");
      expect(guard.isDirty()).toBe(true);
    });

    it.each(buttons)(
      "%s on step %i keeps what was typed when it can't reach the server",
      async (button, step, props) => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const pending = start(button, step, props);
        expect(await dirtyAfter(() => pending.reject(new Error("Network")))).toBe(true);

        expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong. Try again.");
        expect(guard.isDirty()).toBe(true);
        if (step === 1) expect(screen.getByLabelText("Card name")).toHaveValue("Summer");
        else if (step === 2) expect(screen.getByLabelText("Square 1 label")).toHaveValue("Goal 1");
        else expect(screen.getByText(/Card “Summer”/)).toBeInTheDocument();
      },
    );
  });

  describe("browser back out of the builder", () => {
    it("asks first and puts the builder's entry back", async () => {
      render(ui());
      await historyReady();
      type("Card name", "Summer");
      const saved = window.history.state;

      await back();

      expect(dialog()).toHaveTextContent(MESSAGE);
      expect(nextPopState).not.toHaveBeenCalled();
      expect(path()).toBe(BUILDER_URL);
      expect(window.history.state).toEqual(saved);
      expect(window.history.state[TREE]).toBe("builder tree");
      expect(screen.getByLabelText("Card name")).toHaveValue("Summer");
    });

    it("asks again after Keep editing", async () => {
      render(ui());
      await historyReady();
      type("Card name", "Summer");
      await back();
      press("Keep editing");
      await waitFor(() => expect(dialog()).not.toBeInTheDocument());

      await back();
      expect(dialog()).toBeInTheDocument();
      expect(path()).toBe(BUILDER_URL);
    });

    it("lets Next.js navigate after Discard, leaving the other entry alone", async () => {
      render(ui());
      await historyReady();
      type("Card name", "Summer");
      await back();

      press("Discard");
      await waitFor(() => expect(nextPopState).toHaveBeenCalledTimes(1));
      expect(path()).toBe("/dashboard");
      expect(window.history.state).toEqual(DASHBOARD_STATE);
    });

    it("doesn't ask when nothing changed, and leaves the other entry alone", async () => {
      render(ui());
      await historyReady();

      await back();

      expect(dialog()).not.toBeInTheDocument();
      expect(nextPopState).toHaveBeenCalledTimes(1);
      expect(path()).toBe("/dashboard");
      expect(window.history.state).toEqual(DASHBOARD_STATE);
    });

    it("restores a later step as the builder's first entry", async () => {
      render(ui({ draft: { squares: filledSquares, step: 1 } }));
      await historyReady();
      press("Next");
      type("Square 1 label", "Swim");
      const onStepTwo = path();

      // Past both of the builder's entries at once, as a long press on back can.
      await act(async () => window.history.go(-2));
      await waitFor(() => expect(dialog()).toBeInTheDocument());
      expect(path()).toBe(onStepTwo);
      expect(window.history.state.cardBuilder).toMatchObject({ step: 2, index: 0 });
      expect(screen.getByLabelText("Square 1 label")).toHaveValue("Swim");
      press("Keep editing");

      // There is no earlier builder entry any more, so this must not leave.
      press("← Back");
      expect(screen.getByLabelText("Card name")).toBeInTheDocument();
      expect(path()).toBe(BUILDER_URL);
      press("Next");
      expect(screen.getByLabelText("Square 1 label")).toHaveValue("Swim");
    });

    it("restores the entry as Next.js last rewrote it", async () => {
      const { rerender } = render(ui());
      await historyReady();
      type("Card name", "Summer");
      const rewritten = { ...window.history.state, [TREE]: "newer builder tree" };
      window.history.replaceState(rewritten, "", BUILDER_URL);
      rerender(ui({}, "from=nav"));

      await back();
      expect(window.history.state).toEqual(rewritten);
    });

    it("keeps Next.js's keys when a hash link made the current entry", async () => {
      render(ui());
      await historyReady();
      type("Card name", "Summer");
      await act(async () => {
        window.location.hash = "#main-content";
      });
      // Same page, so nothing is asked and Next.js still hears about it.
      await waitFor(() => expect(nextPopState).toHaveBeenCalledTimes(1));
      expect(dialog()).not.toBeInTheDocument();
      expect(screen.getByLabelText("Card name")).toHaveValue("Summer");

      await act(async () => window.history.go(-2));
      await waitFor(() => expect(dialog()).toBeInTheDocument());
      expect(path()).toBe("/dashboard/cards/new?from=nav#main-content");
      expect(window.history.state).toMatchObject({ __NA: true, [TREE]: "builder tree" });
    });

    it("closes the confirm when a save already in flight succeeds", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const pending = Promise.withResolvers<SaveCardResult>();
      render(ui({ onSaveDraft: () => pending.promise }));
      await historyReady();
      type("Card name", "Summer");
      press("Save draft");
      await back();
      expect(dialog()).toBeInTheDocument();
      const historyBack = vi.spyOn(window.history, "back");

      await act(async () => pending.reject(redirectError()));

      expect(dialog()).not.toBeInTheDocument();
      expect(historyBack).not.toHaveBeenCalled();
      expect(path()).toBe(BUILDER_URL);
    });

    it("claims an older entry with the same index instead of reloading", async () => {
      // Another page ahead of the builder, so leaving forward is possible.
      window.history.pushState(DASHBOARD_STATE, "", "/dashboard");
      await travel(-1);
      render(ui({ draft: { squares: filledSquares, step: 2 } }));
      await historyReady();
      type("Square 1 label", "Swim");
      await travel(1);
      press("Keep editing");
      await waitFor(() => expect(dialog()).not.toBeInTheDocument());
      press("← Back");
      type("Card name", " ");
      const go = vi.spyOn(window.history, "go");

      // Two back is the entry the builder loaded on, which showed step 2.
      await travel(-2);

      expect(go.mock.calls).toEqual([[-2]]);
      expect(screen.getByText("Give your card a name")).toBeInTheDocument();
      expect(window.history.state.cardBuilder).toMatchObject({ step: 1, index: 0 });
      expect(new URL(window.location.href).searchParams.has("step")).toBe(false);
    });

    it("doesn't ask when moving between the builder's own steps", async () => {
      render(ui({ draft: { squares: filledSquares, step: 1 } }));
      await historyReady();
      press("Next");
      type("Square 1 label", "Swim");

      await back();

      expect(screen.getByLabelText("Card name")).toBeInTheDocument();
      expect(dialog()).not.toBeInTheDocument();
      expect(guard.isDirty()).toBe(true);
      expect(nextPopState).toHaveBeenCalledTimes(1);
    });
  });
});
