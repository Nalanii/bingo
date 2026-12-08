// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Square } from "@/lib/firestore/cards";
import {
  getSquareCompletionHistory,
  logSquareCompletion,
  undoSquareCompletion,
  type CompletionHistoryEntry,
} from "@/app/dashboard/cards/[id]/play/actions";
import { BingoGrid, newerIso } from "./bingo-grid";

vi.mock("@/app/dashboard/cards/[id]/play/actions", () => ({
  decrementSquareProgress: vi.fn(),
  getSquareCompletionHistory: vi.fn(),
  logSquareCompletion: vi.fn(),
  removeSquareCompletionPhoto: vi.fn(),
  undoSquareCompletion: vi.fn(),
  updateSquareCompletionDate: vi.fn(),
  updateSquareCompletionNote: vi.fn(),
  uploadSquareCompletionPhoto: vi.fn(),
}));

// The confetti itself is covered by bingo-celebration.test.tsx; here it only
// needs to show whether (and which) celebration fired.
vi.mock("@/components/bingo-celebration", () => ({
  BingoCelebration: ({ variant = "line" }: { variant?: string }) => (
    <div data-testid="celebration" data-variant={variant} />
  ),
}));

const mockGetHistory = vi.mocked(getSquareCompletionHistory);
const mockLog = vi.mocked(logSquareCompletion);
const mockUndo = vi.mocked(undoSquareCompletion);

const cardId = "card-1";

function makeSquare(
  id: string,
  position: number,
  label: string,
  kind: Square["kind"] = "CHECK",
): Square {
  return { id, position, label, kind, goal: kind === "COUNTER" ? 3 : 1, isFreeSpace: false };
}

// 2×2: row 1 is [check, counter], row 2 is [swim, bake].
const squares: Square[] = [
  makeSquare("sq-check", 0, "Read a book"),
  makeSquare("sq-count", 1, "Run 3 times", "COUNTER"),
  makeSquare("sq-swim", 2, "Go swimming"),
  makeSquare("sq-bake", 3, "Bake bread"),
];

const dec1 = new Date(2026, 11, 1, 12).toISOString();
const nov20 = new Date(2026, 10, 20).toISOString();

function renderGrid(
  props: Partial<{
    completed: string[];
    counts: Record<string, number>;
    dates: Record<string, string>;
    readOnly: boolean;
  }> = {},
) {
  render(
    <BingoGrid
      cardId={cardId}
      gridSize={2}
      squares={squares}
      initialCompletedSquareIds={props.completed ?? []}
      initialCounts={props.counts ?? {}}
      initialLatestCompletionDates={props.dates ?? {}}
      readOnly={props.readOnly}
    />,
  );
}

function checkButton(label: string) {
  return screen.getByRole("button", { name: new RegExp(`: ${label} — `) });
}

function loggedEntry(completedAt: string): CompletionHistoryEntry {
  return { id: "entry-new", completedAt };
}

describe("newerIso", () => {
  it("keeps the newer timestamp", () => {
    expect(newerIso("2026-12-03T10:00:00Z", "2026-11-01T00:00:00Z")).toBe("2026-12-03T10:00:00Z");
    expect(newerIso("2026-11-01T00:00:00Z", "2026-12-03T10:00:00Z")).toBe("2026-12-03T10:00:00Z");
    expect(newerIso(undefined, "2026-11-01T00:00:00Z")).toBe("2026-11-01T00:00:00Z");
  });
});

describe("BingoGrid", () => {
  beforeAll(() => {
    // jsdom has no ResizeObserver; the cells only use it to detect label truncation.
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  });

  beforeEach(() => {
    mockGetHistory.mockReset();
    mockLog.mockReset();
    mockUndo.mockReset();
  });

  it("shows completion state without any controls when read-only", () => {
    renderGrid({
      readOnly: true,
      completed: ["sq-check"],
      counts: { "sq-count": 2 },
      dates: { "sq-check": dec1, "sq-count": nov20 },
    });

    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.getByText("— completed")).toBeInTheDocument();
    expect(screen.getAllByText("— not completed yet")).toHaveLength(2);
    expect(screen.getByText("2/3", { exact: false })).toBeInTheDocument();
    expect(screen.getByText(/^Completed: December 1, 2026$/)).toBeInTheDocument();
  });

  it("opens the log form when an incomplete check square is tapped, without logging", () => {
    renderGrid();

    fireEvent.click(checkButton("Read a book"));

    expect(
      screen.getByRole("dialog", { name: "Log completion for Read a book" }),
    ).toBeInTheDocument();
    expect(mockLog).not.toHaveBeenCalled();
    expect(checkButton("Read a book")).toHaveAttribute("aria-pressed", "false");
    expect(checkButton("Read a book")).toHaveAccessibleName(/not completed, tap to log$/);
  });

  it("marks the square done after the form logs it", async () => {
    mockLog.mockResolvedValue({ ok: true, entry: loggedEntry(dec1) });
    renderGrid();

    fireEvent.click(checkButton("Read a book"));
    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => expect(checkButton("Read a book")).toHaveAttribute("aria-pressed", "true"));
    expect(mockLog).toHaveBeenCalledWith(cardId, "sq-check", expect.any(FormData));
    expect(checkButton("Read a book")).toHaveAccessibleName(/completed, tap to view$/);
    expect(screen.getByRole("button", { name: "Completed: December 1, 2026" })).toBeInTheDocument();
  });

  it("counter plus opens the form and counts up only after Add", async () => {
    let resolveLog: (value: Awaited<ReturnType<typeof logSquareCompletion>>) => void = () => {};
    mockLog.mockReturnValue(new Promise((resolve) => (resolveLog = resolve)));
    renderGrid();

    fireEvent.click(screen.getByRole("button", { name: /Increase progress on Run 3 times/ }));
    expect(
      screen.getByRole("dialog", { name: "Log completion for Run 3 times" }),
    ).toBeInTheDocument();
    expect(screen.getByText("0/3")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(mockLog).toHaveBeenCalledWith(cardId, "sq-count", expect.any(FormData));
    expect(screen.getByText("0/3")).toBeInTheDocument();

    resolveLog({ ok: true, entry: loggedEntry(dec1) });
    expect(await screen.findByText("1/3")).toBeInTheDocument();
  });

  it("keeps the newer footer date when a backdated entry is logged", async () => {
    mockLog.mockResolvedValue({ ok: true, entry: loggedEntry(nov20) });
    renderGrid({ counts: { "sq-count": 1 }, dates: { "sq-count": dec1 } });

    fireEvent.click(screen.getByRole("button", { name: /Increase progress on Run 3 times/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByText("2/3")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Last completed: December 1, 2026" }),
    ).toBeInTheDocument();
  });

  it("tapping a completed check square opens its history with Undo", async () => {
    mockGetHistory.mockResolvedValue({ ok: true, entries: [{ id: "entry-1", completedAt: dec1 }] });
    renderGrid({ completed: ["sq-check"], dates: { "sq-check": dec1 } });

    fireEvent.click(checkButton("Read a book"));

    const dialog = screen.getByRole("dialog", { name: "Completion history for Read a book" });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Undo completion" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: /Log completion/ })).not.toBeInTheDocument();
    await waitFor(() => expect(mockGetHistory).toHaveBeenCalledWith(cardId, "sq-check"));
  });

  it("undoes a completed check square once confirmed and clears its date", async () => {
    mockGetHistory.mockResolvedValue({ ok: true, entries: [{ id: "entry-1", completedAt: dec1 }] });
    mockUndo.mockResolvedValue({ ok: true });
    renderGrid({ completed: ["sq-check"], dates: { "sq-check": dec1 } });

    fireEvent.click(checkButton("Read a book"));
    fireEvent.click(screen.getByRole("button", { name: "Undo completion" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));

    await waitFor(() =>
      expect(checkButton("Read a book")).toHaveAttribute("aria-pressed", "false"),
    );
    expect(mockUndo).toHaveBeenCalledWith(cardId, "sq-check");
    expect(screen.queryByRole("dialog", { name: /Completion history/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Completed:/ })).not.toBeInTheDocument();
  });

  it("keeps the square done and shows the error when undo fails", async () => {
    mockGetHistory.mockResolvedValue({ ok: true, entries: [{ id: "entry-1", completedAt: dec1 }] });
    mockUndo.mockResolvedValue({ ok: false, error: "Something went wrong. Try again." });
    renderGrid({ completed: ["sq-check"], dates: { "sq-check": dec1 } });

    fireEvent.click(checkButton("Read a book"));
    fireEvent.click(screen.getByRole("button", { name: "Undo completion" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));

    expect(await screen.findByText("Something went wrong. Try again.")).toBeInTheDocument();
    expect(checkButton("Read a book")).toHaveAttribute("aria-pressed", "true");
  });

  it("celebrates a bingo when a logged completion finishes a line", async () => {
    mockLog.mockResolvedValue({ ok: true, entry: loggedEntry(dec1) });
    renderGrid({ completed: ["sq-swim"] });
    expect(screen.queryByTestId("celebration")).not.toBeInTheDocument();

    fireEvent.click(checkButton("Read a book"));
    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    const celebration = await screen.findByTestId("celebration");
    expect(celebration).toHaveAttribute("data-variant", "line");
  });

  it("celebrates a blackout when a logged completion fills the card", async () => {
    mockLog.mockResolvedValue({ ok: true, entry: loggedEntry(dec1) });
    renderGrid({ completed: ["sq-check", "sq-swim", "sq-bake"], counts: { "sq-count": 2 } });

    fireEvent.click(screen.getByRole("button", { name: /Increase progress on Run 3 times/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    const celebration = await screen.findByTestId("celebration");
    expect(celebration).toHaveAttribute("data-variant", "blackout");
  });
});
